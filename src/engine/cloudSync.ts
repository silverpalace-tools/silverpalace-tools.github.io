import { getFirebaseConfig, isFirebaseConfigured } from './firebaseStats';
import { loadFoundPins, saveFoundPins } from './mapCoords';

export const CALC_STORAGE_KEY = 'sp_damage_calc_v5';
export const PLANNER_STORAGE_KEY = 'sp_ascension_planner_v1';
export const QUEST_STORAGE_KEY = 'sp_wiki_completed_quests_v1';
export const PULLS_STORAGE_KEY = 'sp_pull_tracker_accounts_v1';
const SYNC_META_STORAGE_KEY = 'sp_cloud_sync_meta_v1';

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
  mapFoundPins?: string[];
  wikiCompletedQuests?: number[];
}

export interface CloudSyncRecord {
  schemaVersion: number;
  updatedAt: number;
  payload: CloudSyncPayload;
}

export interface LocalSyncMeta {
  uid: string;
  syncHash: string;
  lastSyncedAt: number | null;
}

export function isCloudSyncConfigured(): boolean {
  return isFirebaseConfigured();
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

export function loadLocalSyncMeta(): LocalSyncMeta | null {
  try {
    const raw = JSON.parse(localStorage.getItem(SYNC_META_STORAGE_KEY) || 'null');
    if (raw && typeof raw.uid === 'string' && typeof raw.syncHash === 'string') {
      return {
        uid: raw.uid,
        syncHash: raw.syncHash,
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

/**
 * Derives an irreversible 64-char hex Doc ID from Game UID + Sync Code using PBKDF2-SHA256.
 */
export async function deriveSyncHash(uid: string, syncCode: string): Promise<string> {
  const cleanUid = uid.trim();
  const cleanCode = syncCode.trim();
  const enc = new TextEncoder();

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(cleanCode),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(`sp_user_sync_v1:${cleanUid}`),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function firestoreDocUrl(collection: 'user_sync' | 'sync_recovery', docId: string): string {
  const { projectId, apiKey } = getFirebaseConfig();
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/${collection}/${docId}`;
  return apiKey ? `${base}?key=${encodeURIComponent(apiKey)}` : base;
}

/** Collects Calculator, Ascension Planner, Map Found Pins, and Wiki Quests into one snapshot */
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
    mapFoundPins,
    wikiCompletedQuests,
  };
}

/** Applies Planner, Map Pins, and Wiki Quests from cloud payload into localStorage */
export function applyNonCalcSyncPayload(payload: CloudSyncPayload): void {
  try {
    if (payload.planner) {
      localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(payload.planner));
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

/** Uploads builds/planner/map/quests to user_sync + admin-only recovery entry to sync_recovery */
export async function saveCloudSync(
  uid: string,
  syncCode: string | null,
  syncHash: string,
  payload: CloudSyncPayload
): Promise<{ ok: boolean; updatedAt?: number; error?: string }> {
  if (!isCloudSyncConfigured()) {
    return { ok: false, error: 'Firebase is not configured on this build.' };
  }

  const updatedAt = Date.now();
  const payloadJson = JSON.stringify({ ...payload, schemaVersion: 1, savedAt: updatedAt });
  if (payloadJson.length > 295_000) {
    return { ok: false, error: 'Backup exceeds 295 KB Firestore limit.' };
  }

  const res = await fetch(firestoreDocUrl('user_sync', syncHash), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        schemaVersion: { integerValue: '1' },
        updatedAt: { integerValue: String(updatedAt) },
        payloadJson: { stringValue: payloadJson },
      },
    }),
  });

  if (!res.ok) {
    return { ok: false, error: `Cloud save failed (HTTP ${res.status}).` };
  }

  // Write admin-only recovery record whenever the user entered a Sync Code
  if (syncCode && syncCode.trim().length >= 6 && uid.trim().length >= 4) {
    try {
      await fetch(firestoreDocUrl('sync_recovery', syncHash), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            uid: { stringValue: uid.trim() },
            syncCode: { stringValue: syncCode.trim() },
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
  syncHash: string
): Promise<{ record: CloudSyncRecord | null; notFound?: boolean; error?: string }> {
  if (!isCloudSyncConfigured()) {
    return { record: null, error: 'Firebase is not configured on this build.' };
  }

  const res = await fetch(firestoreDocUrl('user_sync', syncHash));
  if (res.status === 404) {
    return { record: null, notFound: true };
  }
  if (!res.ok) {
    return { record: null, error: `Cloud load failed (HTTP ${res.status}).` };
  }

  const json = await res.json();
  const fields = json?.fields;
  const payloadStr = fields?.payloadJson?.stringValue;
  if (!payloadStr) {
    return { record: null, error: 'Cloud backup is empty or malformed.' };
  }

  try {
    return {
      record: {
        schemaVersion: Number(fields?.schemaVersion?.integerValue ?? 1),
        updatedAt: Number(fields?.updatedAt?.integerValue ?? 0),
        payload: JSON.parse(payloadStr) as CloudSyncPayload,
      },
    };
  } catch {
    return { record: null, error: 'Could not parse cloud backup JSON.' };
  }
}