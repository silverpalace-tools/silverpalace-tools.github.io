import { getFirebaseConfig, isFirebaseConfigured } from './firebaseStats';
import { loadFoundPins, saveFoundPins } from './mapCoords';
import type { RawGachaExport } from './pullTracker';

export const CALC_STORAGE_KEY = 'sp_damage_calc_v5';
export const PLANNER_STORAGE_KEY = 'sp_ascension_planner_v1';
export const QUEST_STORAGE_KEY = 'sp_wiki_completed_quests_v1';
export const PULLS_STORAGE_KEY = 'sp_pull_tracker_accounts_v1';
const SYNC_META_STORAGE_KEY = 'sp_cloud_sync_meta_v2';

export interface StoredPullsPayload {
  activeUid: string | null;
  accounts: Record<string, RawGachaExport>;
}

export interface CloudSyncPayload {
  schemaVersion: 1;
  savedAt: number;
  calculator?: {
    selectedCharId?: number;
    buildsByChar?: Record<number, unknown>;
    skillLevelsByChar?: Record<number, Record<number, number>>;
    rotationsByChar?: Record<number, unknown[]>;
    enemyState?: unknown;
    teamIds?: (number | null)[];
    activeTeamBuffIds?: string[];
  };
  planner?: {
    charPlans: unknown[];
    motivePlans: unknown[];
    inventory: Record<number, number>;
    useCrafting: boolean;
    difficultyTier?: number;
  };
  pulls?: StoredPullsPayload;
  mapFoundPins?: string[];
  wikiCompletedQuests?: number[];
}

export interface CloudSyncRecord {
  schemaVersion: number;
  updatedAt: number;
  payload: CloudSyncPayload;
}

export interface SyncCredentials {
  uid: string; // normalized lowercase UID
  uidHash: string; // 64-char hex doc ID for user_sync (1 per UID)
  keyHash: string; // 64-char hex write-lock proof stored in Firestore
  encKeyB64: string; // 32-byte AES-256-GCM key (kept local, never sent to Firestore)
}

export interface LocalSyncMeta extends SyncCredentials {
  lastSyncedAt: number | null;
}

export function isCloudSyncConfigured(): boolean {
  return isFirebaseConfigured();
}

export function normalizeUid(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUid(raw: string): boolean {
  return /^[a-z0-9_-]{4,32}$/.test(normalizeUid(raw));
}

/** Generate an easy-to-type 8-char random Sync Code (e.g. "K7M4-P9X2") */
export function generateSyncCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

/** Pre-fills the UID input if the user already imported pulls in Pull Tracker */
export function getDetectedPullTrackerUid(): string {
  try {
    const raw = JSON.parse(localStorage.getItem(PULLS_STORAGE_KEY) || 'null');
    if (raw && typeof raw.activeUid === 'string' && raw.activeUid.trim()) {
      return raw.activeUid.trim();
    }
    if (raw?.accounts && typeof raw.accounts === 'object') {
      const first = Object.keys(raw.accounts)[0];
      if (first) return first;
    }
  } catch {
    // ignore
  }
  return '';
}

export function countSyncedPulls(pulls?: StoredPullsPayload): number {
  if (!pulls?.accounts || typeof pulls.accounts !== 'object') return 0;
  let total = 0;
  for (const acc of Object.values(pulls.accounts)) {
    if (!acc?.pools || typeof acc.pools !== 'object') continue;
    for (const arr of Object.values(acc.pools)) {
      if (Array.isArray(arr)) total += arr.length;
    }
  }
  return total;
}

export function loadLocalSyncMeta(): LocalSyncMeta | null {
  try {
    const raw = JSON.parse(localStorage.getItem(SYNC_META_STORAGE_KEY) || 'null');
    if (
      raw &&
      typeof raw.uid === 'string' &&
      typeof raw.uidHash === 'string' &&
      typeof raw.keyHash === 'string' &&
      typeof raw.encKeyB64 === 'string'
    ) {
      return {
        uid: raw.uid,
        uidHash: raw.uidHash,
        keyHash: raw.keyHash,
        encKeyB64: raw.encKeyB64,
        lastSyncedAt: typeof raw.lastSyncedAt === 'number' ? raw.lastSyncedAt : null,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveLocalSyncMeta(meta: LocalSyncMeta | null): void {
  try {
    if (!meta) {
      localStorage.removeItem(SYNC_META_STORAGE_KEY);
    } else {
      localStorage.setItem(SYNC_META_STORAGE_KEY, JSON.stringify(meta));
    }
  } catch {
    // ignore
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function gzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('gzip');
  const stream = new Blob([toArrayBuffer(bytes)]).stream().pipeThrough(cs);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([toArrayBuffer(bytes)]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Derives:
 * - uidHash: 1-to-1 Firestore doc ID for `user_sync/{uidHash}` (prevents duplicate saves per UID)
 * - keyHash: 64-char hex write-lock proof checked by Firestore rules
 * - encKeyB64: independent 256-bit AES-GCM key for client-side payload encryption
 */
export async function deriveSyncCredentials(
  rawUid: string,
  syncCode: string
): Promise<SyncCredentials> {
  const uid = normalizeUid(rawUid);
  const cleanCode = syncCode.trim();
  const enc = new TextEncoder();

  // 1. Deterministic 1-per-UID document ID
  const uidDigest = await crypto.subtle.digest(
    'SHA-256',
    toArrayBuffer(enc.encode(`sp_uid_v1:${uid}`))
  );
  const uidHash = bytesToHex(new Uint8Array(uidDigest));

  // 2. Derive 512 bits via PBKDF2-SHA256: first 256 bits = keyHash, second 256 bits = AES-GCM key
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(enc.encode(cleanCode)),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(enc.encode(`sp_sync_key_v1:${uid}`)),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    512
  );

  const allBytes = new Uint8Array(derivedBits);
  const keyHash = bytesToHex(allBytes.subarray(0, 32));
  const encKeyB64 = bytesToBase64(allBytes.subarray(32, 64));

  return { uid, uidHash, keyHash, encKeyB64 };
}

async function encryptPayload(jsonStr: string, encKeyB64: string): Promise<string> {
  const rawKey = base64ToBytes(encKeyB64);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKey),
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);

  const utf8Bytes = new TextEncoder().encode(jsonStr);
  let version = 'v1';
  let plainBytes: Uint8Array = utf8Bytes;

  // Compress with native gzip when supported (shrinks large pull histories by ~10x)
  if (typeof CompressionStream !== 'undefined') {
    try {
      plainBytes = await gzipBytes(utf8Bytes);
      version = 'v2';
    } catch {
      plainBytes = utf8Bytes;
      version = 'v1';
    }
  }

  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    cryptoKey,
    toArrayBuffer(plainBytes)
  );
  return `${version}:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

async function decryptPayload(payloadEnc: string, encKeyB64: string): Promise<string> {
  const parts = payloadEnc.split(':');
  const version = parts[0];
  if (parts.length !== 3 || (version !== 'v1' && version !== 'v2')) {
    throw new Error('Unsupported cloud payload format.');
  }
  const iv = base64ToBytes(parts[1]);
  const cipherBytes = base64ToBytes(parts[2]);
  const rawKey = base64ToBytes(encKeyB64);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKey),
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    cryptoKey,
    toArrayBuffer(cipherBytes)
  );
  const decryptedBytes = new Uint8Array(plainBuf);
  if (version === 'v2') {
    const inflated = await gunzipBytes(decryptedBytes);
    return new TextDecoder().decode(inflated);
  }
  return new TextDecoder().decode(decryptedBytes);
}

function firestoreDocUrl(collection: 'user_sync' | 'sync_recovery', docId: string): string {
  const { projectId, apiKey } = getFirebaseConfig();
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/${collection}/${encodeURIComponent(docId)}`;
  return apiKey ? `${base}?key=${encodeURIComponent(apiKey)}` : base;
}

/** Collects Calculator, Ascension Planner, Pull Tracker, Map Found Pins, and Wiki Quests */
export function collectLocalSyncPayload(
  calculatorState: NonNullable<CloudSyncPayload['calculator']>
): CloudSyncPayload {
  let planner: CloudSyncPayload['planner'] | undefined;
  try {
    const rawPlanner = JSON.parse(localStorage.getItem(PLANNER_STORAGE_KEY) || 'null');
    if (rawPlanner && typeof rawPlanner === 'object') {
      planner = {
        charPlans: Array.isArray(rawPlanner.charPlans) ? rawPlanner.charPlans : [],
        motivePlans: Array.isArray(rawPlanner.motivePlans) ? rawPlanner.motivePlans : [],
        inventory:
          rawPlanner.inventory && typeof rawPlanner.inventory === 'object'
            ? rawPlanner.inventory
            : {},
        useCrafting: Boolean(rawPlanner.useCrafting ?? true),
        difficultyTier:
          typeof rawPlanner.difficultyTier === 'number' ? rawPlanner.difficultyTier : 5,
      };
    }
  } catch {
    // ignore
  }

  let pulls: StoredPullsPayload | undefined;
  try {
    const rawPulls = JSON.parse(localStorage.getItem(PULLS_STORAGE_KEY) || 'null');
    if (rawPulls && typeof rawPulls === 'object' && rawPulls.accounts && typeof rawPulls.accounts === 'object') {
      pulls = {
        activeUid: typeof rawPulls.activeUid === 'string' ? rawPulls.activeUid : null,
        accounts: rawPulls.accounts as Record<string, RawGachaExport>,
      };
    }
  } catch {
    // ignore
  }

  let mapFoundPins: string[] = [];
  try {
    mapFoundPins = Array.from(loadFoundPins());
  } catch {
    // ignore
  }

  let wikiCompletedQuests: number[] = [];
  try {
    const rawQuests = JSON.parse(localStorage.getItem(QUEST_STORAGE_KEY) || '[]');
    if (Array.isArray(rawQuests)) {
      wikiCompletedQuests = rawQuests.filter((x): x is number => typeof x === 'number');
    }
  } catch {
    // ignore
  }

  return {
    schemaVersion: 1,
    savedAt: Date.now(),
    calculator: calculatorState,
    planner,
    pulls,
    mapFoundPins,
    wikiCompletedQuests,
  };
}

/** Applies Planner, Pulls, Map Pins, and Wiki Quests from cloud payload into localStorage */
export function applyNonCalcSyncPayload(payload: CloudSyncPayload): void {
  try {
    if (payload.planner) {
      localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(payload.planner));
    }
  } catch {
    // ignore
  }

  try {
    if (payload.pulls && payload.pulls.accounts && typeof payload.pulls.accounts === 'object') {
      localStorage.setItem(PULLS_STORAGE_KEY, JSON.stringify(payload.pulls));
    }
  } catch {
    // ignore
  }

  try {
    if (Array.isArray(payload.mapFoundPins)) {
      saveFoundPins(new Set(payload.mapFoundPins));
    }
  } catch {
    // ignore
  }

  try {
    if (Array.isArray(payload.wikiCompletedQuests)) {
      localStorage.setItem(QUEST_STORAGE_KEY, JSON.stringify(payload.wikiCompletedQuests));
    }
  } catch {
    // ignore
  }
}

/**
 * Saves compressed + encrypted backup to `user_sync/{uidHash}` (strictly 1 doc per UID).
 * If the UID already exists with a different Sync Code, Firestore returns 403 and blocks the overwrite.
 */
export async function saveCloudSync(
  creds: SyncCredentials,
  syncCode: string | null,
  payload: CloudSyncPayload
): Promise<{ ok: boolean; updatedAt?: number; wrongCode?: boolean; error?: string }> {
  if (!isCloudSyncConfigured()) {
    return { ok: false, error: 'Firebase is not configured on this build.' };
  }

  const updatedAt = Date.now();
  const payloadJson = JSON.stringify({ ...payload, schemaVersion: 1, savedAt: updatedAt });
  const payloadEnc = await encryptPayload(payloadJson, creds.encKeyB64);

  if (payloadEnc.length > 890_000) {
    return { ok: false, error: 'Backup exceeds Firestore size limit.' };
  }

  const res = await fetch(firestoreDocUrl('user_sync', creds.uidHash), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        schemaVersion: { integerValue: '1' },
        keyHash: { stringValue: creds.keyHash },
        updatedAt: { integerValue: String(updatedAt) },
        payloadEnc: { stringValue: payloadEnc },
      },
    }),
  });

  if (res.status === 403) {
    return {
      ok: false,
      wrongCode: true,
      error:
        'This UID already has a Cloud Backup with a different Sync Code. Enter your original Sync Code to update it (or contact the site admin if you forgot it).',
    };
  }
  if (!res.ok) {
    return { ok: false, error: `Cloud save failed (HTTP ${res.status}).` };
  }

  // Save 1-per-UID admin-only recovery record when user provided a Sync Code
  if (syncCode && syncCode.trim().length >= 6 && isValidUid(creds.uid)) {
    try {
      await fetch(firestoreDocUrl('sync_recovery', creds.uid), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            uid: { stringValue: creds.uid },
            syncCode: { stringValue: syncCode.trim() },
            keyHash: { stringValue: creds.keyHash },
            updatedAt: { integerValue: String(updatedAt) },
          },
        }),
      });
    } catch {
      // Non-fatal: main user_sync backup already succeeded
    }
  }

  return { ok: true, updatedAt };
}

export async function loadCloudSync(
  creds: SyncCredentials
): Promise<{
  record: CloudSyncRecord | null;
  notFound?: boolean;
  wrongCode?: boolean;
  error?: string;
}> {
  if (!isCloudSyncConfigured()) {
    return { record: null, error: 'Firebase is not configured on this build.' };
  }

  const res = await fetch(firestoreDocUrl('user_sync', creds.uidHash));
  if (res.status === 404) {
    return { record: null, notFound: true };
  }
  if (!res.ok) {
    return { record: null, error: `Cloud load failed (HTTP ${res.status}).` };
  }

  const json = await res.json();
  const fields = json?.fields;
  const storedKeyHash = fields?.keyHash?.stringValue;
  const payloadEnc = fields?.payloadEnc?.stringValue;

  if (!payloadEnc || !storedKeyHash) {
    return { record: null, error: 'Cloud backup is empty or malformed.' };
  }

  if (storedKeyHash !== creds.keyHash) {
    return {
      record: null,
      wrongCode: true,
      error:
        'Wrong Sync Code for this UID. Double-check your code or contact the site admin to recover it.',
    };
  }

  try {
    const plainJson = await decryptPayload(payloadEnc, creds.encKeyB64);
    return {
      record: {
        schemaVersion: Number(fields?.schemaVersion?.integerValue ?? 1),
        updatedAt: Number(fields?.updatedAt?.integerValue ?? 0),
        payload: JSON.parse(plainJson) as CloudSyncPayload,
      },
    };
  } catch {
    return {
      record: null,
      wrongCode: true,
      error: 'Could not decrypt cloud backup — verify your Sync Code.',
    };
  }
}