import type { CharacterDef, ElementKey, MotiveDef } from '../types';

export interface RawGachaPull {
  pool_type_name: string;
  item_name: string;
  item_type_name: string;
  date: string;
  level: number;
}

export interface RawGachaExport {
  uid: string;
  region: string;
  pools: Record<string, RawGachaPull[]>;
}

export interface GachaBannerDef {
  id: string;
  shareId: number;
  poolTypeName: string;
  bannerName: string;
  itemKind: 'Character' | 'Motive';
  isLimited: boolean;
  hardPity: number;
  srPity: number;
  baseSsrRate: number;
  overallSsrRate: number;
  overallUpRate: number;
  selectorAt: number;
  ticketName: string;
  ticketIcon: string;
  portrait: string;
  featuredCharIds: number[];
  featuredMotiveIds: number[];
  srCharIds: number[];
  srMotiveIds: number[];
}

export interface GachaCatalog {
  banners: GachaBannerDef[];
  tickets: Record<string, { id: number; name: string; icon: string }>;
}

export interface EnrichedPull {
  uidKey: string;
  index: number; // 1-based chronological within pool (1 = oldest)
  poolId: string;
  poolTypeName: string;
  itemName: string;
  displayName: string;
  itemType: 'Character' | 'Motive';
  date: string;
  level: number;
  rarity: 3 | 4 | 5;
  isFeatured: boolean;
  pity5: number; // Guarantee counter value at this pull (for limited banners: resets on level===4)
  pity5Any: number; // Pulls since any 5-star (level>=3)
  pity4: number; // Pulls since any 4-star or 5-star
  icon: string;
  elementKey?: ElementKey;
  elementColor?: string;
  charId?: number;
  motiveId?: number;
}

export interface BannerSummary {
  poolId: string;
  poolTypeName: string;
  bannerName: string;
  itemKind: 'Character' | 'Motive';
  isLimited: boolean;
  hardPity: number;
  srPity: number;
  overallSsrRate: number;
  overallUpRate: number;
  selectorAt: number;
  ticketName: string;
  portrait: string;
  totalPulls: number;
  currentPity5: number;
  currentPity5Any: number;
  currentPity4: number;
  fiveStarCount: number;
  featuredFiveStarCount: number;
  offRateFiveStarCount: number;
  fourStarCount: number;
  featuredFourStarCount: number;
  threeStarCount: number;
  avgPity5: number | null;
  fiveStarPulls: EnrichedPull[]; // newest-first
  pulls: EnrichedPull[]; // newest-first
}

export interface CollectionEntry {
  key: string;
  name: string;
  displayName: string;
  itemType: 'Character' | 'Motive';
  rarity: 3 | 4 | 5;
  count: number;
  icon: string;
  elementKey?: ElementKey;
  elementColor?: string;
  charId?: number;
  motiveId?: number;
  firstDate: string;
  lastDate: string;
}

export interface DailyPullBucket {
  day: string; // YYYY-MM-DD
  total: number;
  ssr: number;
  sr: number;
  three: number;
}

export interface PullAnalyticsDataset {
  totalPulls: number;
  total5Stars: number;
  total4Stars: number;
  total3Stars: number;
  pity5Exact: Record<number, number>; // 1..100 -> combined count of 5★ drops at exact pity
  pity5CharLimited?: Record<number, number>; // 1..100 -> Limited Character banners (2001, 2002)
  pity5CharStandard?: Record<number, number>; // 1..80 -> Standard / Debut Character banners (1001, 4001)
  pity5Motive?: Record<number, number>; // 1..80 -> Motive banners (3001, 3002, 1002)
  pity4Exact: Record<number, number>; // 1..10 -> count of 4★ drops at exact pity
  dailyTimeline: DailyPullBucket[]; // sorted ascending YYYY-MM-DD
  maxPity5: number; // 80 or 100 depending on banner/data
  /** Set when already scoped to a single specific banner so the 5★ card hides the bucket tabs */
  scopedBannerLabel?: string;
}

export interface PityDistributionBucket {
  label: string;
  min: number;
  max: number;
  count: number;
  featured: number;
}

export interface PullTrackerAnalysis {
  uid: string;
  region: string;
  banners: BannerSummary[];
  allPulls: EnrichedPull[]; // newest-first across all banners
  totalPulls: number;
  estimatedCurrency: number;
  total5Stars: number;
  totalFeatured5Stars: number;
  totalOffRate5Stars: number;
  total4Stars: number;
  totalFeatured4Stars: number;
  total3Stars: number;
  fiveStarRatePct: number;
  fourStarRatePct: number;
  avgPity5Overall: number | null;
  luckLabel: string;
  luckTone: 'emerald' | 'sky' | 'amber' | 'rose' | 'slate';
  pityDistribution: PityDistributionBucket[];
  pity5Exact: Record<number, number>;
  pity5CharLimited: Record<number, number>;
  pity5CharStandard: Record<number, number>;
  pity5Motive: Record<number, number>;
  pity4Exact: Record<number, number>;
  dailyTimeline: DailyPullBucket[];
  collection: CollectionEntry[];
}

// Known API display aliases -> canonical character names in characters.json
const CHARACTER_NAME_ALIASES: Record<string, string> = {
  cinderella: 'ashley',
  'the detective': 'munin',
};

const POOL_DISPLAY_ORDER = ['2001', '2002', '3001', '3002', '1001', '1002', '4001'];

export function mapLevelToRarity(level: number): 3 | 4 | 5 {
  if (level >= 3) return 5;
  if (level >= 1) return 4;
  return 3;
}

export function isLevelFeatured(level: number): boolean {
  return level === 2 || level === 4;
}

export function getPityTone(pity: number, hardPity: number): 'emerald' | 'amber' | 'rose' {
  const ratio = pity / Math.max(1, hardPity);
  if (ratio <= 0.45) return 'emerald';
  if (ratio <= 0.78) return 'amber';
  return 'rose';
}

export function parsePullExportJson(rawText: string): {
  data?: RawGachaExport;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'JSON root must be an object containing your pull history pools.' };
    }

    // Support both standard { uid, region, pools: { "2001": [...] } } AND bare { "2001": [...] } exports
    let rawPools: Record<string, unknown> | null = null;
    if (parsed.pools && typeof parsed.pools === 'object' && !Array.isArray(parsed.pools)) {
      rawPools = parsed.pools as Record<string, unknown>;
    } else {
      const candidateEntries = Object.entries(parsed as Record<string, unknown>).filter(
        ([k, v]) => /^\d{3,6}$/.test(k) && Array.isArray(v)
      );
      if (candidateEntries.length > 0) {
        rawPools = Object.fromEntries(candidateEntries);
      }
    }

    if (!rawPools) {
      return {
        error:
          'Missing pull pools object. Please paste the JSON copied by the PowerShell import script or drop your sp_pulls_<UID>.json file.',
      };
    }

    const pools: Record<string, RawGachaPull[]> = {};
    for (const [poolId, list] of Object.entries(rawPools)) {
      if (!Array.isArray(list)) continue;
      pools[String(poolId)] = list
        .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
        .map((item) => ({
          pool_type_name: String(item.pool_type_name ?? ''),
          item_name: String(item.item_name ?? 'Unknown'),
          item_type_name: String(item.item_type_name ?? 'Motive'),
          date: String(item.date ?? ''),
          level: Number(item.level ?? 0) || 0,
        }));
    }

    const uid = String((parsed as Record<string, unknown>).uid ?? '').trim() || 'Unknown';
    const region =
      String((parsed as Record<string, unknown>).region ?? 'global')
        .trim()
        .toLowerCase() || 'global';

    return { data: { uid, region, pools } };
  } catch (err) {
    return {
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse file'}`,
    };
  }
}

function pullSignature(p: RawGachaPull): string {
  return `${p.date}|${p.item_name}|${p.item_type_name}|${p.level}`;
}

/**
 * Merges a newly exported pull history (`incoming`, newest-first) with an existing saved export
 * (`existing`, newest-first) for the same UID without duplicating overlapping pulls or losing
 * older records that have rolled off the server log window.
 */
export function mergePullExports(
  existing: RawGachaExport | null,
  incoming: RawGachaExport
): { merged: RawGachaExport; addedCount: number } {
  if (!existing) {
    const total = Object.values(incoming.pools).reduce((s, arr) => s + arr.length, 0);
    return { merged: incoming, addedCount: total };
  }

  const allPoolIds = new Set([
    ...Object.keys(existing.pools),
    ...Object.keys(incoming.pools),
  ]);
  const mergedPools: Record<string, RawGachaPull[]> = {};
  let addedCount = 0;

  for (const pid of allPoolIds) {
    const oldList = existing.pools[pid] ?? [];
    const newList = incoming.pools[pid] ?? [];
    if (oldList.length === 0) {
      mergedPools[pid] = [...newList];
      addedCount += newList.length;
      continue;
    }
    if (newList.length === 0) {
      mergedPools[pid] = [...oldList];
      continue;
    }

    // Both arrays are newest-first. Find the longest overlap suffix of `newList` matching a prefix of `oldList`
    // (or exact subset if incoming is older/identical).
    const oldSigs = oldList.map(pullSignature);
    const newSigs = newList.map(pullSignature);

    // Check if incoming is completely contained inside existing
    if (newList.length <= oldList.length) {
      let exactSub = false;
      for (let start = 0; start <= oldList.length - newList.length; start++) {
        let ok = true;
        for (let k = 0; k < newList.length; k++) {
          if (oldSigs[start + k] !== newSigs[k]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          exactSub = true;
          break;
        }
      }
      if (exactSub) {
        mergedPools[pid] = [...oldList];
        continue;
      }
    }

    // Find maximum k where suffix of newList of length k equals prefix of oldList of length k
    const maxOverlap = Math.min(newList.length, oldList.length);
    let overlap = 0;
    for (let k = maxOverlap; k >= 1; k--) {
      let match = true;
      for (let i = 0; i < k; i++) {
        if (newSigs[newList.length - k + i] !== oldSigs[i]) {
          match = false;
          break;
        }
      }
      if (match) {
        overlap = k;
        break;
      }
    }

    if (overlap > 0) {
      const freshPrefix = newList.slice(0, newList.length - overlap);
      mergedPools[pid] = [...freshPrefix, ...oldList];
      addedCount += freshPrefix.length;
    } else {
      // Disjoint timestamp ranges: keep strictly newer items in front of oldList
      const newestOldDate = oldList[0]?.date ?? '';
      const strictlyNewer = newList.filter((p) => p.date > newestOldDate);
      const strictlyOlder = newList.filter((p) => p.date < (oldList[oldList.length - 1]?.date ?? ''));
      if (strictlyNewer.length > 0 || strictlyOlder.length > 0) {
        mergedPools[pid] = [...strictlyNewer, ...oldList, ...strictlyOlder];
        addedCount += strictlyNewer.length + strictlyOlder.length;
      } else {
        // Fallback: prefer incoming if it has more pulls
        if (newList.length > oldList.length) {
          mergedPools[pid] = [...newList];
          addedCount += newList.length - oldList.length;
        } else {
          mergedPools[pid] = [...oldList];
        }
      }
    }
  }

  return {
    merged: {
      uid: incoming.uid || existing.uid,
      region: incoming.region || existing.region,
      pools: mergedPools,
    },
    addedCount,
  };
}

export function analyzePullExport(
  exp: RawGachaExport,
  gacha: GachaCatalog,
  characters: CharacterDef[],
  motives: MotiveDef[]
): PullTrackerAnalysis {
  // Build fast lookup tables for Characters & Motives
  const charByLower = new Map<string, CharacterDef>();
  for (const c of characters) {
    charByLower.set(c.name.toLowerCase(), c);
    if (c.code) charByLower.set(c.code.toLowerCase(), c);
  }
  const motiveByLower = new Map<string, MotiveDef>();
  for (const m of motives) {
    motiveByLower.set(m.name.toLowerCase(), m);
  }
  const bannerById = new Map<string, GachaBannerDef>();
  for (const b of gacha.banners) {
    bannerById.set(b.id, b);
  }

  // Decide which pool IDs to display: always include the 4 main pools (2001, 3001, 1001, 1002)
  // plus any other pool present with pulls (e.g. 2002, 3002, 4001)
  const poolIdSet = new Set<string>(['2001', '3001', '1001', '1002']);
  for (const [pid, arr] of Object.entries(exp.pools)) {
    if (arr.length > 0 || poolIdSet.has(pid)) {
      poolIdSet.add(pid);
    }
  }

  const orderedPoolIds = Array.from(poolIdSet).sort((a, b) => {
    const ia = POOL_DISPLAY_ORDER.indexOf(a);
    const ib = POOL_DISPLAY_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
  });

  const banners: BannerSummary[] = [];
  const allPullsChron: EnrichedPull[] = [];
  const collectionMap = new Map<string, CollectionEntry>();
  const dailyMap = new Map<string, DailyPullBucket>();

  let totalPulls = 0;
  let total5Stars = 0;
  let totalFeatured5Stars = 0;
  let totalOffRate5Stars = 0;
  let total4Stars = 0;
  let totalFeatured4Stars = 0;
  let total3Stars = 0;
  const allFiveStarPities: { pity: number; isFeatured: boolean }[] = [];
  const pity5Exact: Record<number, number> = {};
  const pity5CharLimited: Record<number, number> = {};
  const pity5CharStandard: Record<number, number> = {};
  const pity5Motive: Record<number, number> = {};
  const pity4Exact: Record<number, number> = {};

  for (const poolId of orderedPoolIds) {
    const rawNewestFirst = exp.pools[poolId] ?? [];
    const def = bannerById.get(poolId);
    const fallbackKind: 'Character' | 'Motive' =
      poolId.startsWith('3') || poolId === '1002' ? 'Motive' : 'Character';
    const isLimited = def ? def.isLimited : poolId.startsWith('2') || poolId.startsWith('3');
    const hardPity = def ? def.hardPity : poolId.startsWith('2') ? 100 : poolId.startsWith('4') ? 50 : 80;
    const srPity = def?.srPity ?? 10;
    const poolTypeName =
      rawNewestFirst[0]?.pool_type_name ||
      def?.poolTypeName ||
      (isLimited
        ? fallbackKind === 'Character'
          ? 'Limited-Time Repertoire'
          : 'Limited-Time Monologue'
        : fallbackKind === 'Character'
        ? 'Standard Repertoire'
        : 'Standard Monologue');

    // Reverse to chronological (oldest -> newest) for accurate pity tracking
    const chron = [...rawNewestFirst].reverse();
    let pity5Guarantee = 0; // Official Silver Palace guarantee counter (for limited: resets on level===4)
    let pity5Any = 0;       // Pulls since any 5-star
    let pity4 = 0;          // Pulls since any 4-star or 5-star

    let fiveStarCount = 0;
    let featuredFiveStarCount = 0;
    let offRateFiveStarCount = 0;
    let fourStarCount = 0;
    let featuredFourStarCount = 0;
    let threeStarCount = 0;
    const fiveStarPullsChron: EnrichedPull[] = [];
    const enrichedChron: EnrichedPull[] = [];

    for (let i = 0; i < chron.length; i++) {
      const raw = chron[i];
      pity5Guarantee += 1;
      pity5Any += 1;
      pity4 += 1;

      const rarity = mapLevelToRarity(raw.level);
      const featured = isLevelFeatured(raw.level);
      const itemType: 'Character' | 'Motive' =
        raw.item_type_name.toLowerCase().includes('char') ? 'Character' : 'Motive';

      // Resolve icon, display name, and element metadata
      const lowName = raw.item_name.trim().toLowerCase();
      let icon = '';
      let displayName = raw.item_name;
      let elementKey: ElementKey | undefined;
      let elementColor: string | undefined;
      let charId: number | undefined;
      let motiveId: number | undefined;

      if (itemType === 'Character') {
        const aliasTarget = CHARACTER_NAME_ALIASES[lowName];
        const ch = charByLower.get(lowName) ?? (aliasTarget ? charByLower.get(aliasTarget) : undefined);
        if (ch) {
          icon = ch.headIcon || ch.bustIcon;
          charId = ch.id;
          elementKey = ch.elementKey;
          elementColor = ch.elementColor;
          displayName =
            ch.name.toLowerCase() !== lowName ? `${ch.name} (${raw.item_name})` : ch.name;
        }
      } else {
        const mv = motiveByLower.get(lowName);
        if (mv) {
          icon = mv.icon;
          motiveId = mv.id;
        }
      }

      const enriched: EnrichedPull = {
        uidKey: `${poolId}-${i + 1}-${raw.date}-${raw.item_name}`,
        index: i + 1,
        poolId,
        poolTypeName: raw.pool_type_name || poolTypeName,
        itemName: raw.item_name,
        displayName,
        itemType,
        date: raw.date,
        level: raw.level,
        rarity,
        isFeatured: featured,
        pity5: pity5Guarantee,
        pity5Any,
        pity4,
        icon,
        elementKey,
        elementColor,
        charId,
        motiveId,
      };
      enrichedChron.push(enriched);
      allPullsChron.push(enriched);

      // Update daily timeline
      const day = raw.date.slice(0, 10) || 'Unknown';
      const bucket = dailyMap.get(day) ?? { day, total: 0, ssr: 0, sr: 0, three: 0 };
      bucket.total += 1;
      if (rarity === 5) bucket.ssr += 1;
      else if (rarity === 4) bucket.sr += 1;
      else bucket.three += 1;
      dailyMap.set(day, bucket);

      // Update collection counts
      const colKey = `${itemType}:${charId ?? motiveId ?? lowName}`;
      const existingCol = collectionMap.get(colKey);
      if (!existingCol) {
        collectionMap.set(colKey, {
          key: colKey,
          name: raw.item_name,
          displayName,
          itemType,
          rarity,
          count: 1,
          icon,
          elementKey,
          elementColor,
          charId,
          motiveId,
          firstDate: raw.date,
          lastDate: raw.date,
        });
      } else {
        existingCol.count += 1;
        if (raw.date > existingCol.lastDate) existingCol.lastDate = raw.date;
        if (raw.date < existingCol.firstDate) existingCol.firstDate = raw.date;
      }

      // Count rarities & reset counters per official Silver Palace rules
      if (rarity === 5) {
        fiveStarCount += 1;
        total5Stars += 1;
        if (featured) {
          featuredFiveStarCount += 1;
          totalFeatured5Stars += 1;
        } else {
          offRateFiveStarCount += 1;
          totalOffRate5Stars += 1;
        }
        fiveStarPullsChron.push(enriched);
        const effPity5 = Math.max(1, Math.min(100, pity5Any));
        allFiveStarPities.push({
          pity: effPity5,
          isFeatured: featured,
        });
        pity5Exact[effPity5] = (pity5Exact[effPity5] || 0) + 1;
        const bannerKind = def?.itemKind || fallbackKind;
        if (bannerKind === 'Motive') {
          const clampedM = Math.min(80, effPity5);
          pity5Motive[clampedM] = (pity5Motive[clampedM] || 0) + 1;
        } else if (isLimited) {
          pity5CharLimited[effPity5] = (pity5CharLimited[effPity5] || 0) + 1;
        } else {
          const clampedS = Math.min(80, effPity5);
          pity5CharStandard[clampedS] = (pity5CharStandard[clampedS] || 0) + 1;
        }

        pity5Any = 0;
        pity4 = 0; // Verified on Pool 1001 (#71 Rex -> #81 Firtho = exact 10 pulls)
        if (!isLimited || featured) {
          // On Limited banners, official guarantee counter ONLY resets when featured Limited 5-star is obtained!
          pity5Guarantee = 0;
        }
      } else if (rarity === 4) {
        fourStarCount += 1;
        total4Stars += 1;
        if (featured) {
          featuredFourStarCount += 1;
          totalFeatured4Stars += 1;
        }
        const effPity4 = Math.max(1, Math.min(10, pity4));
        pity4Exact[effPity4] = (pity4Exact[effPity4] || 0) + 1;
        pity4 = 0;
      } else {
        threeStarCount += 1;
        total3Stars += 1;
      }
    }

    totalPulls += chron.length;
    const avgPity5 =
      fiveStarPullsChron.length > 0
        ? fiveStarPullsChron.reduce((s, p) => s + p.pity5Any, 0) /
          fiveStarPullsChron.length
        : null;

    banners.push({
      poolId,
      poolTypeName,
      bannerName: def?.bannerName || poolTypeName,
      itemKind: def?.itemKind || fallbackKind,
      isLimited,
      hardPity,
      srPity,
      overallSsrRate: def?.overallSsrRate ?? 1.8,
      overallUpRate: def?.overallUpRate ?? 1.8,
      selectorAt: def?.selectorAt ?? 0,
      ticketName: def?.ticketName ?? 'Shot',
      portrait: def?.portrait ?? '',
      totalPulls: chron.length,
      currentPity5: pity5Guarantee,
      currentPity5Any: pity5Any,
      currentPity4: pity4,
      fiveStarCount,
      featuredFiveStarCount,
      offRateFiveStarCount,
      fourStarCount,
      featuredFourStarCount,
      threeStarCount,
      avgPity5,
      fiveStarPulls: [...fiveStarPullsChron].reverse(),
      pulls: [...enrichedChron].reverse(),
    });
  }

  // Global newest-first history sorted by date desc, then pull index desc
  const allPulls = [...allPullsChron].sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    if (cmp !== 0) return cmp;
    return b.index - a.index;
  });

  const fiveStarRatePct = totalPulls > 0 ? (total5Stars / totalPulls) * 100 : 0;
  const fourStarRatePct = totalPulls > 0 ? (total4Stars / totalPulls) * 100 : 0;
  const avgPity5Overall =
    allFiveStarPities.length > 0
      ? allFiveStarPities.reduce((s, x) => s + x.pity, 0) / allFiveStarPities.length
      : null;

  // Luck rating compared to Silver Palace's blended ~1.70% overall 5-star rate (~59 avg pity)
  let luckLabel = 'No 5★ Yet';
  let luckTone: PullTrackerAnalysis['luckTone'] = 'slate';
  if (totalPulls > 0) {
    if (total5Stars === 0) {
      luckLabel = totalPulls >= 70 ? 'Building Pity' : 'Just Starting';
      luckTone = totalPulls >= 70 ? 'amber' : 'slate';
    } else if (fiveStarRatePct >= 2.8 || (avgPity5Overall !== null && avgPity5Overall <= 38)) {
      luckLabel = 'Top Luck';
      luckTone = 'emerald';
    } else if (fiveStarRatePct >= 2.0 || (avgPity5Overall !== null && avgPity5Overall <= 54)) {
      luckLabel = 'Lucky';
      luckTone = 'sky';
    } else if (fiveStarRatePct >= 1.45 || (avgPity5Overall !== null && avgPity5Overall <= 68)) {
      luckLabel = 'Average';
      luckTone = 'amber';
    } else {
      luckLabel = 'Unlucky';
      luckTone = 'rose';
    }
  }

  // Pity distribution buckets (1-20, 21-40, 41-60, 61-80, 81-100)
  const pityDistribution: PityDistributionBucket[] = [
    { label: '1–20', min: 1, max: 20, count: 0, featured: 0 },
    { label: '21–40', min: 21, max: 40, count: 0, featured: 0 },
    { label: '41–60', min: 41, max: 60, count: 0, featured: 0 },
    { label: '61–80', min: 61, max: 80, count: 0, featured: 0 },
    { label: '81–100', min: 81, max: 100, count: 0, featured: 0 },
  ];
  for (const item of allFiveStarPities) {
    const b =
      pityDistribution.find((x) => item.pity >= x.min && item.pity <= x.max) ??
      pityDistribution[pityDistribution.length - 1];
    b.count += 1;
    if (item.isFeatured) b.featured += 1;
  }

  const dailyTimeline = Array.from(dailyMap.values()).sort((a, b) => a.day.localeCompare(b.day));
  const collection = Array.from(collectionMap.values()).sort(
    (a, b) =>
      b.rarity - a.rarity ||
      (a.itemType === 'Character' ? 0 : 1) - (b.itemType === 'Character' ? 0 : 1) ||
      b.count - a.count ||
      a.displayName.localeCompare(b.displayName)
  );

  return {
    uid: exp.uid,
    region: exp.region.toUpperCase(),
    banners,
    allPulls,
    totalPulls,
    estimatedCurrency: totalPulls * 160,
    total5Stars,
    totalFeatured5Stars,
    totalOffRate5Stars,
    total4Stars,
    totalFeatured4Stars,
    total3Stars,
    fiveStarRatePct,
    fourStarRatePct,
    avgPity5Overall,
    luckLabel,
    luckTone,
    pityDistribution,
    pity5Exact,
    pity5CharLimited,
    pity5CharStandard,
    pity5Motive,
    pity4Exact,
    dailyTimeline,
    collection,
  };
}

/**
 * Builds chart-ready pull analytics scoped to either all banners (`poolId === 'all'`)
 * or a single banner pool from an already-computed PullTrackerAnalysis.
 */
export function buildPersonalChartDataset(
  analysis: PullTrackerAnalysis,
  poolId: string = 'all'
): PullAnalyticsDataset {
  if (poolId === 'all') {
    const has100Banner = analysis.banners.some((b) => b.totalPulls > 0 && b.hardPity > 80);
    const maxObserved = Object.keys(analysis.pity5Exact).reduce(
      (m, k) => Math.max(m, Number(k) || 0),
      0
    );
    return {
      totalPulls: analysis.totalPulls,
      total5Stars: analysis.total5Stars,
      total4Stars: analysis.total4Stars,
      total3Stars: analysis.total3Stars,
      pity5Exact: analysis.pity5Exact,
      pity5CharLimited: analysis.pity5CharLimited,
      pity5CharStandard: analysis.pity5CharStandard,
      pity5Motive: analysis.pity5Motive,
      pity4Exact: analysis.pity4Exact,
      dailyTimeline: analysis.dailyTimeline,
      maxPity5: has100Banner || maxObserved > 80 ? 100 : 80,
    };
  }

  const banner = analysis.banners.find((b) => b.poolId === poolId);
  if (!banner) {
    return {
      totalPulls: 0,
      total5Stars: 0,
      total4Stars: 0,
      total3Stars: 0,
      pity5Exact: {},
      pity4Exact: {},
      dailyTimeline: [],
      maxPity5: 80,
    };
  }

  const pity5Exact: Record<number, number> = {};
  const pity4Exact: Record<number, number> = {};
  const dailyMap = new Map<string, DailyPullBucket>();

  for (const p of banner.pulls) {
    const day = p.date.slice(0, 10) || 'Unknown';
    const bkt = dailyMap.get(day) ?? { day, total: 0, ssr: 0, sr: 0, three: 0 };
    bkt.total += 1;
    if (p.rarity === 5) {
      bkt.ssr += 1;
      const eff5 = Math.max(1, Math.min(100, p.pity5Any));
      pity5Exact[eff5] = (pity5Exact[eff5] || 0) + 1;
    } else if (p.rarity === 4) {
      bkt.sr += 1;
      const eff4 = Math.max(1, Math.min(10, p.pity4));
      pity4Exact[eff4] = (pity4Exact[eff4] || 0) + 1;
    } else {
      bkt.three += 1;
    }
    dailyMap.set(day, bkt);
  }

  const dailyTimeline = Array.from(dailyMap.values()).sort((a, b) => a.day.localeCompare(b.day));
  return {
    totalPulls: banner.totalPulls,
    total5Stars: banner.fiveStarCount,
    total4Stars: banner.fourStarCount,
    total3Stars: banner.threeStarCount,
    pity5Exact,
    pity4Exact,
    dailyTimeline,
    maxPity5: Math.max(50, banner.hardPity || 80),
    scopedBannerLabel: banner.poolTypeName,
  };
}
