import type { DailyPullBucket, PullTrackerAnalysis } from './pullTracker';

export interface FirebaseConfig {
  projectId: string;
  apiKey: string;
}

export interface BannerSubmissionStats {
  totalPulls: number;
  fiveStars: number;
  featuredFiveStars: number;
  fourStars: number;
  pitySum: number;
}

export interface DailySubmissionStats {
  t: number;
  ssr: number;
  sr: number;
}

export interface AnonymizedPullSubmission {
  region: string;
  updatedAt: string;
  totalPulls: number;
  total5Stars: number;
  totalFeatured5Stars: number;
  totalOffRate5Stars: number;
  total4Stars: number;
  total3Stars: number;
  banners: Record<string, BannerSubmissionStats>;
  pityCounts: Record<string, number>;
  pity5CharLimited?: Record<string, number>;
  pity5CharStandard?: Record<string, number>;
  pity5Motive?: Record<string, number>;
  pity4Counts?: Record<string, number>;
  dailyCounts?: Record<string, DailySubmissionStats>;
  fiveStarItems: Record<string, number>;
  /** Exact per-item pull counts across 3★/4★/5★ Characters & Motives ("Type|Rarity|ID|Name" -> count) */
  itemCounts?: Record<string, number>;
}

export interface GlobalBannerAggregate {
  poolId: string;
  totalPulls: number;
  fiveStars: number;
  featuredFiveStars: number;
  fourStars: number;
  fiveStarRatePct: number;
  avgPity5: number | null;
}

export interface GlobalItemAggregate {
  key: string; // "Character:Name" or "Motive:Name"
  itemType: 'Character' | 'Motive';
  name: string;
  count: number;
  sharePct: number;
}

export interface GlobalPityBin {
  label: string;
  min: number;
  max: number;
  count: number;
}

export interface GlobalCommunityStats {
  contributorCount: number;
  totalPulls: number;
  total5Stars: number;
  totalFeatured5Stars: number;
  totalOffRate5Stars: number;
  total4Stars: number;
  total3Stars: number;
  fiveStarRatePct: number;
  fourStarRatePct: number;
  avgPity5: number | null;
  pityBins: GlobalPityBin[];
  pity5Exact: Record<number, number>;
  pity5CharLimited: Record<number, number>;
  pity5CharStandard: Record<number, number>;
  pity5Motive: Record<number, number>;
  pity4Exact: Record<number, number>;
  dailyTimeline: DailyPullBucket[];
  maxPity5: number;
  banners: GlobalBannerAggregate[];
  topCharacters: GlobalItemAggregate[];
  topMotives: GlobalItemAggregate[];
  regions: Record<string, number>;
  fetchedAt: string;
}

const CACHE_KEY = 'sp_firebase_global_stats_cache_v3';
const CACHE_TTL_MS = 3 * 60 * 1000;

export const DEFAULT_EXTRACTOR_DOWNLOAD_URL =
  'https://github.com/silverpalace-tools/silverpalace-tools.github.io/releases/latest/download/sp_pull_tracker.exe';

export function getExtractorDownloadUrl(): string {
  const envUrl = (import.meta.env?.VITE_EXTRACTOR_DOWNLOAD_URL as string | undefined)?.trim();
  return envUrl || DEFAULT_EXTRACTOR_DOWNLOAD_URL;
}

export function getFirebaseConfig(): FirebaseConfig {
  const projectId = (import.meta.env?.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || '';
  const apiKey = (import.meta.env?.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || '';
  return { projectId, apiKey };
}

export function isFirebaseConfigured(): boolean {
  return getFirebaseConfig().projectId.length > 0;
}

/**
 * Hashes the player's UID locally with SHA-256 so raw UIDs are never stored in Firebase,
 * while ensuring repeat uploads from the same account update the exact same document.
 */
export async function hashUidAnonymously(uid: string): Promise<string> {
  const normalized = `sp-global-v1:${uid.trim().toLowerCase()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
  }
  // Deterministic fallback for non-browser test environments
  let h1 = 0x811c9dc5;
  let h2 = 0x12345678;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function buildAnonymizedSubmission(
  analysis: PullTrackerAnalysis
): AnonymizedPullSubmission {
  const banners: Record<string, BannerSubmissionStats> = {};
  const pityCounts: Record<string, number> = {};
  const fiveStarItems: Record<string, number> = {};
  const itemCounts: Record<string, number> = {};

  for (const b of analysis.banners) {
    if (b.totalPulls <= 0) continue;
    let pitySum = 0;
    for (const p of b.fiveStarPulls) {
      const pityVal = Math.max(1, Math.min(100, p.pity5Any));
      pitySum += pityVal;
      const pk = String(pityVal);
      pityCounts[pk] = (pityCounts[pk] || 0) + 1;

      const itemKey = `${p.itemType}:${p.itemName}`;
      fiveStarItems[itemKey] = (fiveStarItems[itemKey] || 0) + 1;
    }

    banners[b.poolId] = {
      totalPulls: b.totalPulls,
      fiveStars: b.fiveStarCount,
      featuredFiveStars: b.featuredFiveStarCount,
      fourStars: b.fourStarCount,
      pitySum,
    };
  }

  // Archive exact copy counts for every pulled Character & Motive across all rarities (3★, 4★, 5★)
  // Key format: "Character|5|1501|Ashley" or "Motive|4|12041001|Name" (ID preserved for future rename safety)
  for (const entry of analysis.collection || []) {
    if (!entry || entry.count <= 0) continue;
    const rawCanonical = (entry.displayName || entry.name || 'Unknown')
      .replace(/\s*\([^)]*\)$/, '')
      .replace(/[.~*/[\]]/g, '')
      .trim()
      .slice(0, 72);
    const idPart = entry.charId ?? entry.motiveId ?? 0;
    const mapKey = `${entry.itemType}|${entry.rarity}|${idPart}|${rawCanonical || 'Unknown'}`;
    itemCounts[mapKey] = (itemCounts[mapKey] || 0) + Math.floor(entry.count);
  }

  const pity5CharLimited: Record<string, number> = {};
  for (const [pk, cnt] of Object.entries(analysis.pity5CharLimited || {})) {
    const pVal = Number(pk);
    if (pVal >= 1 && pVal <= 100 && cnt > 0) pity5CharLimited[String(pVal)] = cnt;
  }

  const pity5CharStandard: Record<string, number> = {};
  for (const [pk, cnt] of Object.entries(analysis.pity5CharStandard || {})) {
    const pVal = Number(pk);
    if (pVal >= 1 && pVal <= 80 && cnt > 0) pity5CharStandard[String(pVal)] = cnt;
  }

  const pity5Motive: Record<string, number> = {};
  for (const [pk, cnt] of Object.entries(analysis.pity5Motive || {})) {
    const pVal = Number(pk);
    if (pVal >= 1 && pVal <= 80 && cnt > 0) pity5Motive[String(pVal)] = cnt;
  }

  const pity4Counts: Record<string, number> = {};
  for (const [pk, cnt] of Object.entries(analysis.pity4Exact || {})) {
    const pVal = Number(pk);
    if (pVal >= 1 && pVal <= 10 && cnt > 0) {
      pity4Counts[String(pVal)] = cnt;
    }
  }

  // Keep up to the 180 most recent active days to keep Firestore docs compact
  const dailyCounts: Record<string, DailySubmissionStats> = {};
  const recentDays = (analysis.dailyTimeline || [])
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.day) && d.total > 0)
    .slice(-180);
  for (const d of recentDays) {
    dailyCounts[d.day] = {
      t: d.total,
      ssr: d.ssr,
      sr: d.sr,
    };
  }

  return {
    region: analysis.region || 'GLOBAL',
    updatedAt: new Date().toISOString(),
    totalPulls: analysis.totalPulls,
    total5Stars: analysis.total5Stars,
    totalFeatured5Stars: analysis.totalFeatured5Stars,
    totalOffRate5Stars: analysis.totalOffRate5Stars,
    total4Stars: analysis.total4Stars,
    total3Stars: analysis.total3Stars,
    banners,
    pityCounts,
    pity5CharLimited,
    pity5CharStandard,
    pity5Motive,
    pity4Counts,
    dailyCounts,
    fiveStarItems,
    itemCounts,
  };
}

/* ---- Lightweight Firestore REST Value Encoder / Decoder ---- */
type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { mapValue: { fields: Record<string, FsValue> } };

function encodeFsValue(val: unknown): FsValue {
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'boolean') return { booleanValue: val };
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined && v !== null) fields[k] = encodeFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val ?? '') };
}

function decodeFsValue(val: Record<string, unknown> | undefined): unknown {
  if (!val) return undefined;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('mapValue' in val && val.mapValue && typeof val.mapValue === 'object') {
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFsValue(v);
    }
    return out;
  }
  return undefined;
}

export function aggregateSubmissions(
  subs: AnonymizedPullSubmission[]
): GlobalCommunityStats {
  let totalPulls = 0;
  let total5Stars = 0;
  let totalFeatured5Stars = 0;
  let totalOffRate5Stars = 0;
  let total4Stars = 0;
  let total3Stars = 0;
  let totalPitySum = 0;
  let totalPityCount = 0;

  const pityBins: GlobalPityBin[] = Array.from({ length: 10 }, (_, idx) => ({
    label: `${idx * 10 + 1}–${(idx + 1) * 10}`,
    min: idx * 10 + 1,
    max: (idx + 1) * 10,
    count: 0,
  }));
  const pity5Exact: Record<number, number> = {};
  const pity5CharLimited: Record<number, number> = {};
  const pity5CharStandard: Record<number, number> = {};
  const pity5Motive: Record<number, number> = {};
  const pity4Exact: Record<number, number> = {};
  const dailyMap = new Map<string, DailyPullBucket>();

  const bannerMap = new Map<string, BannerSubmissionStats>();
  const charItemCounts = new Map<string, number>();
  const motiveItemCounts = new Map<string, number>();
  const regions: Record<string, number> = {};

  for (const s of subs) {
    if (!s || s.totalPulls <= 0) continue;
    totalPulls += s.totalPulls;
    total5Stars += s.total5Stars || 0;
    totalFeatured5Stars += s.totalFeatured5Stars || 0;
    totalOffRate5Stars += s.totalOffRate5Stars || 0;
    total4Stars += s.total4Stars || 0;
    total3Stars += s.total3Stars || 0;

    const reg = (s.region || 'GLOBAL').toUpperCase();
    regions[reg] = (regions[reg] || 0) + 1;

    for (const [poolId, bs] of Object.entries(s.banners || {})) {
      const cur = bannerMap.get(poolId) ?? {
        totalPulls: 0,
        fiveStars: 0,
        featuredFiveStars: 0,
        fourStars: 0,
        pitySum: 0,
      };
      cur.totalPulls += bs.totalPulls || 0;
      cur.fiveStars += bs.fiveStars || 0;
      cur.featuredFiveStars += bs.featuredFiveStars || 0;
      cur.fourStars += bs.fourStars || 0;
      cur.pitySum += bs.pitySum || 0;
      bannerMap.set(poolId, cur);
    }

    for (const [pityStr, cnt] of Object.entries(s.pityCounts || {})) {
      const pVal = Number(pityStr);
      const cVal = Number(cnt) || 0;
      if (!Number.isFinite(pVal) || pVal < 1 || cVal <= 0) continue;
      const clamped5 = Math.min(100, Math.max(1, Math.round(pVal)));
      totalPitySum += clamped5 * cVal;
      totalPityCount += cVal;
      pity5Exact[clamped5] = (pity5Exact[clamped5] || 0) + cVal;
      const binIdx = Math.min(9, Math.max(0, Math.floor((clamped5 - 1) / 10)));
      pityBins[binIdx].count += cVal;
    }

    for (const [pityStr, cnt] of Object.entries(s.pity5CharLimited || {})) {
      const pVal = Number(pityStr);
      const cVal = Number(cnt) || 0;
      if (!Number.isFinite(pVal) || pVal < 1 || cVal <= 0) continue;
      const k = Math.min(100, Math.max(1, Math.round(pVal)));
      pity5CharLimited[k] = (pity5CharLimited[k] || 0) + cVal;
    }

    for (const [pityStr, cnt] of Object.entries(s.pity5CharStandard || {})) {
      const pVal = Number(pityStr);
      const cVal = Number(cnt) || 0;
      if (!Number.isFinite(pVal) || pVal < 1 || cVal <= 0) continue;
      const k = Math.min(80, Math.max(1, Math.round(pVal)));
      pity5CharStandard[k] = (pity5CharStandard[k] || 0) + cVal;
    }

    for (const [pityStr, cnt] of Object.entries(s.pity5Motive || {})) {
      const pVal = Number(pityStr);
      const cVal = Number(cnt) || 0;
      if (!Number.isFinite(pVal) || pVal < 1 || cVal <= 0) continue;
      const k = Math.min(80, Math.max(1, Math.round(pVal)));
      pity5Motive[k] = (pity5Motive[k] || 0) + cVal;
    }

    for (const [pityStr, cnt] of Object.entries(s.pity4Counts || {})) {
      const pVal = Number(pityStr);
      const cVal = Number(cnt) || 0;
      if (!Number.isFinite(pVal) || pVal < 1 || pVal > 10 || cVal <= 0) continue;
      const clamped4 = Math.round(pVal);
      pity4Exact[clamped4] = (pity4Exact[clamped4] || 0) + cVal;
    }

    for (const [day, d] of Object.entries(s.dailyCounts || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !d) continue;
      const t = Number(d.t) || 0;
      const ssr = Number(d.ssr) || 0;
      const sr = Number(d.sr) || 0;
      if (t <= 0) continue;
      const bkt = dailyMap.get(day) ?? { day, total: 0, ssr: 0, sr: 0, three: 0 };
      bkt.total += t;
      bkt.ssr += ssr;
      bkt.sr += sr;
      bkt.three += Math.max(0, t - ssr - sr);
      dailyMap.set(day, bkt);
    }

    for (const [key, cnt] of Object.entries(s.fiveStarItems || {})) {
      const cVal = Number(cnt) || 0;
      if (cVal <= 0) continue;
      if (key.startsWith('Character:')) {
        const nm = key.slice('Character:'.length);
        charItemCounts.set(nm, (charItemCounts.get(nm) || 0) + cVal);
      } else if (key.startsWith('Motive:')) {
        const nm = key.slice('Motive:'.length);
        motiveItemCounts.set(nm, (motiveItemCounts.get(nm) || 0) + cVal);
      }
    }
  }

  const order = ['2001', '2002', '3001', '3002', '1001', '1002', '4001'];
  const banners: GlobalBannerAggregate[] = Array.from(bannerMap.entries())
    .sort(([a], [b]) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    })
    .map(([poolId, bs]) => ({
      poolId,
      totalPulls: bs.totalPulls,
      fiveStars: bs.fiveStars,
      featuredFiveStars: bs.featuredFiveStars,
      fourStars: bs.fourStars,
      fiveStarRatePct: bs.totalPulls > 0 ? (bs.fiveStars / bs.totalPulls) * 100 : 0,
      avgPity5: bs.fiveStars > 0 ? bs.pitySum / bs.fiveStars : null,
    }));

  const totalChars5 = Array.from(charItemCounts.values()).reduce((a, b) => a + b, 0);
  const topCharacters: GlobalItemAggregate[] = Array.from(charItemCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({
      key: `Character:${name}`,
      itemType: 'Character',
      name,
      count,
      sharePct: totalChars5 > 0 ? (count / totalChars5) * 100 : 0,
    }));

  const totalMotives5 = Array.from(motiveItemCounts.values()).reduce((a, b) => a + b, 0);
  const topMotives: GlobalItemAggregate[] = Array.from(motiveItemCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({
      key: `Motive:${name}`,
      itemType: 'Motive',
      name,
      count,
      sharePct: totalMotives5 > 0 ? (count / totalMotives5) * 100 : 0,
    }));

  const dailyTimeline = Array.from(dailyMap.values()).sort((a, b) => a.day.localeCompare(b.day));
  const has100Banner = banners.some((b) => b.poolId.startsWith('2') && b.totalPulls > 0);
  const maxObserved5 = Object.keys(pity5Exact).reduce((m, k) => Math.max(m, Number(k) || 0), 0);

  return {
    contributorCount: subs.filter((s) => s.totalPulls > 0).length,
    totalPulls,
    total5Stars,
    totalFeatured5Stars,
    totalOffRate5Stars,
    total4Stars,
    total3Stars,
    fiveStarRatePct: totalPulls > 0 ? (total5Stars / totalPulls) * 100 : 0,
    fourStarRatePct: totalPulls > 0 ? (total4Stars / totalPulls) * 100 : 0,
    avgPity5: totalPityCount > 0 ? totalPitySum / totalPityCount : null,
    pityBins,
    pity5Exact,
    pity5CharLimited,
    pity5CharStandard,
    pity5Motive,
    pity4Exact,
    dailyTimeline,
    maxPity5: has100Banner || maxObserved5 > 80 ? 100 : 80,
    banners,
    topCharacters,
    topMotives,
    regions,
    fetchedAt: new Date().toISOString(),
  };
}

export async function submitAnonymizedPullStats(
  analysis: PullTrackerAnalysis
): Promise<{ ok: boolean; error?: string }> {
  const { projectId, apiKey } = getFirebaseConfig();
  if (!projectId) {
    return { ok: false, error: 'Firebase Project ID is not configured yet.' };
  }
  if (analysis.totalPulls <= 0) {
    return { ok: false, error: 'No pulls to submit.' };
  }

  try {
    const uidHash = await hashUidAnonymously(analysis.uid);
    const payload = buildAnonymizedSubmission(analysis);
    const encoded = encodeFsValue(payload);
    const fields = 'mapValue' in encoded ? encoded.mapValue.fields : {};

    const qs = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/(default)/documents/pull_submissions/${uidHash}${qs}`;

    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Firestore returned HTTP ${res.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`,
      };
    }

    // Invalidate local session cache so next fetch immediately includes this submission
    try {
      sessionStorage.removeItem(CACHE_KEY);
    } catch {
      // ignore
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error submitting stats.',
    };
  }
}

export async function fetchGlobalPullStats(forceRefresh = false): Promise<{
  stats?: GlobalCommunityStats;
  error?: string;
}> {
  const { projectId, apiKey } = getFirebaseConfig();
  if (!projectId) {
    return { error: 'Firebase Project ID is not configured.' };
  }

  if (!forceRefresh) {
    try {
      const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
      if (cached && cached.ts && Date.now() - cached.ts < CACHE_TTL_MS && cached.stats) {
        return { stats: cached.stats as GlobalCommunityStats };
      }
    } catch {
      // ignore
    }
  }

  try {
    const submissions: AnonymizedPullSubmission[] = [];
    let pageToken = '';
    const maxPages = 5; // up to 1,500 contributors per refresh

    for (let page = 0; page < maxPages; page++) {
      const params = new URLSearchParams({ pageSize: '300' });
      if (apiKey) params.set('key', apiKey);
      if (pageToken) params.set('pageToken', pageToken);

      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/(default)/documents/pull_submissions?${params.toString()}`;

      const res = await fetch(url);
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          error: `Could not load global stats (HTTP ${res.status})${
            errText ? `: ${errText.slice(0, 140)}` : ''
          }`,
        };
      }
      const json = (await res.json()) as {
        documents?: { fields?: Record<string, Record<string, unknown>> }[];
        nextPageToken?: string;
      };

      for (const doc of json.documents || []) {
        const decoded = decodeFsValue({ mapValue: { fields: doc.fields || {} } }) as
          | AnonymizedPullSubmission
          | undefined;
        if (decoded && typeof decoded.totalPulls === 'number') {
          submissions.push(decoded);
        }
      }

      if (!json.nextPageToken) break;
      pageToken = json.nextPageToken;
    }

    const stats = aggregateSubmissions(submissions);
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), stats }));
    } catch {
      // ignore
    }
    return { stats };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Network error loading global stats.',
    };
  }
}