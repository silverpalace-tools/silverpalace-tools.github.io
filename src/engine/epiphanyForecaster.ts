import rawEnchantPools from '../data/enchantPools.json';
import rawEnchants from '../data/enchants.json';
import type { EnchantDef, EnchantPoolDef, EnchantPoolsDataset } from '../types';
import {
  DIFFICULTY_TIERS,
  VITALITY_PER_DAY,
  VITALITY_PER_STANDARD_RUN,
  type FarmingDifficultyTier,
} from './ascensionPlanner';

export const ENCHANT_POOLS = rawEnchantPools as unknown as EnchantPoolsDataset;
export const ENCHANTS_CATALOG = rawEnchants as unknown as EnchantDef[];
const ENCHANT_BY_ID = new Map<number, EnchantDef>(ENCHANTS_CATALOG.map((e) => [e.id, e]));

export const SURPLUS_MATERIALS_ITEM_ID = ENCHANT_POOLS.costItemId; // 13000005
export const VITALITY_PER_HILBERT_CLAIM = 60; // p_wantedpostertable.json OptionalAwardCost = 60

/** Exact DecomposeItems yields from p_mainequipmenttable.json & p_subequipmenttable.json */
export const EPIPHANY_SALVAGE_SM: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 3,
  2: 4,
  3: 5,
  4: 6,
  5: 10,
};

export const SUB_EQUIPMENT_SALVAGE_SM: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 1,
  2: 2,
  3: 3,
  4: 4,
  5: 5,
};

/** Exact Hilbert's Hotel Wing ChooseDrop mapping from p_droptable_system.json (311906/312906/313906) */
export const HILBERT_HOTEL_WINGS: Record<number, { wingId: number; name: string }> = {
  // Wing 101: Tiers of Glory
  9: { wingId: 101, name: 'Tiers of Glory' },
  13: { wingId: 101, name: 'Tiers of Glory' },
  17: { wingId: 101, name: 'Tiers of Glory' },
  19: { wingId: 101, name: 'Tiers of Glory' },
  20: { wingId: 101, name: 'Tiers of Glory' },
  25: { wingId: 101, name: 'Tiers of Glory' },
  26: { wingId: 101, name: 'Tiers of Glory' },
  // Wing 102: Tiers of Hardship
  11: { wingId: 102, name: 'Tiers of Hardship' },
  12: { wingId: 102, name: 'Tiers of Hardship' },
  15: { wingId: 102, name: 'Tiers of Hardship' },
  24: { wingId: 102, name: 'Tiers of Hardship' },
  28: { wingId: 102, name: 'Tiers of Hardship' },
  29: { wingId: 102, name: 'Tiers of Hardship' },
  30: { wingId: 102, name: 'Tiers of Hardship' },
  // Wing 103: Tiers of Modernity
  10: { wingId: 103, name: 'Tiers of Modernity' },
  14: { wingId: 103, name: 'Tiers of Modernity' },
  18: { wingId: 103, name: 'Tiers of Modernity' },
  21: { wingId: 103, name: 'Tiers of Modernity' },
  22: { wingId: 103, name: 'Tiers of Modernity' },
  23: { wingId: 103, name: 'Tiers of Modernity' },
  27: { wingId: 103, name: 'Tiers of Modernity' },
};

export type SurplusFarmingSource = 'implement' | 'hilbert';

export interface HilbertSalvageYieldConfig {
  /** Average salvageable 3★ Exquisite Epiphanies per 60-Vit claim (5 SM each) */
  rare3PerClaim: number;
  /** Average salvageable 4★ Epic Epiphanies per 60-Vit claim (6 SM each) */
  rare4PerClaim: number;
  /** Average salvageable 5★ Masterwork Epiphanies per 60-Vit claim (10 SM each) */
  rare5PerClaim: number;
}

export function computeHilbertSmPerClaim(cfg: HilbertSalvageYieldConfig): number {
  const r3 = Math.max(0, cfg.rare3PerClaim || 0);
  const r4 = Math.max(0, cfg.rare4PerClaim || 0);
  const r5 = Math.max(0, cfg.rare5PerClaim || 0);
  return (
    r3 * EPIPHANY_SALVAGE_SM[3] +
    r4 * EPIPHANY_SALVAGE_SM[4] +
    r5 * EPIPHANY_SALVAGE_SM[5]
  );
}

/**
 * Exact expected Surplus Materials (13000005) per 30-Vitality Implement Overhaul run
 * computed from s_droptable.json (337011..337015) + DecomposeItems in p_subequipmenttable
 * (1★=1, 2★=2, 3★=3, 4★=4, 5★=5) & p_mainequipmenttable (5★=10).
 */
export interface ImplementOverhaulTierYield {
  tier: FarmingDifficultyTier;
  /** Disassembling all dropped Sub-Equipment + Epiphanies */
  smPerRunAll: number;
  /** Keeping 5★ Sub-Equipment & 5★ Epiphanies, disassembling 1★–4★ only */
  smPerRunKeepFiveStar: number;
  /** Expected 5★ Epiphany drops per 30-Vitality run */
  epiphaniesPerRun: number;
}

export const IMPLEMENT_OVERHAUL_YIELDS: Record<FarmingDifficultyTier, ImplementOverhaulTierYield> = {
  1: { tier: 1, smPerRunAll: 12.0, smPerRunKeepFiveStar: 9.0, epiphaniesPerRun: 0.3 },
  2: { tier: 2, smPerRunAll: 14.75, smPerRunKeepFiveStar: 11.75, epiphaniesPerRun: 0.3 },
  3: { tier: 3, smPerRunAll: 15.8, smPerRunKeepFiveStar: 12.8, epiphaniesPerRun: 0.3 },
  4: { tier: 4, smPerRunAll: 17.25, smPerRunKeepFiveStar: 14.25, epiphaniesPerRun: 0.3 },
  5: { tier: 5, smPerRunAll: 25.0, smPerRunKeepFiveStar: 16.5, epiphaniesPerRun: 0.3 },
};

export interface EpiphanyTargetGoal {
  enchantId: number;
  /** Current pips already on the Epiphany (0 = not yet equipped) */
  currentPips: number;
  /** Desired minimum pips (1..5 for stat effects, 1..3 for skill levels) */
  targetPips: number;
}

export interface EpiphanyForecastInput {
  pityPoolId: number;
  targets: EpiphanyTargetGoal[];
  /** Current pity counter (0..5 consecutive non-Effective rolls) */
  initialPity: number;
  ownedSurplusMaterials: number;
  ownedOunce: number;
  difficultyTier: FarmingDifficultyTier;
  /** Primary farming source for Surplus Materials: Implement Overhaul (30 Vit) or Hilbert's Hotel (60 Vit) */
  farmingSource?: SurplusFarmingSource;
  /** If true (Implement Overhaul), includes 5★ drops when computing Surplus Materials / run */
  disassembleFiveStars: boolean;
  /** Salvageable Epiphany counts per 60-Vit Hilbert's Hotel claim (when farmingSource === 'hilbert') */
  hilbertSalvage?: HilbertSalvageYieldConfig;
  /** If true, adds Funds Gathering (Ounce) Vitality on top of Surplus Material farming Vitality */
  includeOunceFarming: boolean;
  /** Number of Monte Carlo trials (default 6000) */
  trials?: number;
}

export interface ForecastResourceSnapshot {
  rolls: number;
  surplusMaterialsTotal: number;
  surplusMaterialsMissing: number;
  ounceTotal: number;
  ounceMissing: number;
  /** Number of primary SM farming runs/claims (Implement Overhaul 30 Vit OR Hilbert's Hotel 60 Vit) */
  smRuns: number;
  /** Vitality spent on primary SM farming runs/claims */
  smVitality: number;
  /** Legacy alias for smRuns */
  implementRuns: number;
  ounceRuns: number;
  ounceVitality: number;
  totalRuns: number;
  totalVitality: number;
  estimatedDays: number;
}

export interface TargetRateBreakdown {
  enchantId: number;
  currentPips: number;
  targetPips: number;
  remainingPips: number;
  maxPips: number;
  inPityPool: boolean;
  normalPct: number;
  pityPct: number;
  blendedPct: number;
  soloExpectedRolls: number;
  isBottleneck: boolean;
}

export interface ForecastHistogramBucket {
  minRolls: number;
  maxRolls: number;
  count: number;
  pct: number;
  cumulativePct: number;
}

export interface EpiphanyForecastResult {
  pityPoolId: number;
  trials: number;
  farmingSource: SurplusFarmingSource;
  smRunVitalityCost: number;
  smPerRun: number;
  ouncePerRun: number;
  totalRemainingPips: number;
  cappedTrials: number;
  mean: ForecastResourceSnapshot;
  p10: ForecastResourceSnapshot;
  p25: ForecastResourceSnapshot;
  p50: ForecastResourceSnapshot;
  p75: ForecastResourceSnapshot;
  p90: ForecastResourceSnapshot;
  histogram: ForecastHistogramBucket[];
  targetBreakdown: TargetRateBreakdown[];
}

export function getEnchantMaxPips(enchantId: number): number {
  const ench = ENCHANT_BY_ID.get(enchantId);
  if (!ench) return 5;
  const count = Object.keys(ench.factors || {}).length;
  return count > 0 ? count : ench.kind === 'skillLevel' ? 3 : 5;
}

interface CompiledPool {
  totalWeight: number;
  cumWeights: Int32Array;
  enchantIds: Int32Array;
  effectiveFlags: Uint8Array;
}

function compilePool(pool: EnchantPoolDef): CompiledPool {
  const n = pool.entries.length;
  const cumWeights = new Int32Array(n);
  const enchantIds = new Int32Array(n);
  const effectiveFlags = new Uint8Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const e = pool.entries[i];
    acc += e.weight;
    cumWeights[i] = acc;
    enchantIds[i] = e.enchantId;
    effectiveFlags[i] = e.effective ? 1 : 0;
  }
  return { totalWeight: acc, cumWeights, enchantIds, effectiveFlags };
}

const COMPILED_POOLS = new Map<number, CompiledPool>(
  ENCHANT_POOLS.pools.map((p) => [p.id, compilePool(p)])
);

function rollFromPool(pool: CompiledPool, rand01: number): number {
  const target = Math.floor(rand01 * pool.totalWeight) + 1;
  const cw = pool.cumWeights;
  const n = cw.length;
  for (let i = 0; i < n; i++) {
    if (target <= cw[i]) return i;
  }
  return n - 1;
}

/** Deterministic Mulberry32 PRNG so results are reproducible and never flicker on re-render */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(poolId: number, initialPity: number, targets: EpiphanyTargetGoal[]): number {
  let h = (2166136261 ^ poolId) >>> 0;
  h = Math.imul(h ^ initialPity, 16777619) >>> 0;
  for (const t of targets) {
    h = Math.imul(h ^ t.enchantId, 16777619) >>> 0;
    h = Math.imul(h ^ ((t.currentPips << 4) | t.targetPips), 16777619) >>> 0;
  }
  return h || 1337;
}

export function computeResourceSnapshot(
  rolls: number,
  ownedSM: number,
  ownedOunce: number,
  smPerRun: number,
  smRunVitalityCost: number,
  ouncePerRun: number,
  includeOunceFarming: boolean
): ForecastResourceSnapshot {
  const cleanRolls = Math.max(0, Math.round(rolls));
  const smTotal = cleanRolls * ENCHANT_POOLS.costItemCount;
  const ounceTotal = cleanRolls * ENCHANT_POOLS.costMoneyCount;
  const smMissing = Math.max(0, smTotal - Math.max(0, Math.floor(ownedSM)));
  const ounceMissing = Math.max(0, ounceTotal - Math.max(0, Math.floor(ownedOunce)));
  const safeSmPerRun = Math.max(1, smPerRun);
  const smRuns = smMissing > 0 ? Math.ceil(smMissing / safeSmPerRun) : 0;
  const smVitality = smRuns * smRunVitalityCost;
  const ounceRuns =
    includeOunceFarming && ounceMissing > 0 ? Math.ceil(ounceMissing / ouncePerRun) : 0;
  const ounceVitality = ounceRuns * VITALITY_PER_STANDARD_RUN;
  const totalRuns = smRuns + ounceRuns;
  const totalVitality = smVitality + ounceVitality;
  const estimatedDays = totalVitality / VITALITY_PER_DAY;

  return {
    rolls: cleanRolls,
    surplusMaterialsTotal: smTotal,
    surplusMaterialsMissing: smMissing,
    ounceTotal,
    ounceMissing,
    smRuns,
    smVitality,
    implementRuns: smRuns,
    ounceRuns,
    ounceVitality,
    totalRuns,
    totalVitality,
    estimatedDays,
  };
}

function percentileSorted(sorted: Int32Array, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return sorted[idx];
}

export function simulateEpiphanyForecast(input: EpiphanyForecastInput): EpiphanyForecastResult {
  const normalPool = COMPILED_POOLS.get(ENCHANT_POOLS.normalPoolId)!;
  const pityPoolDef =
    ENCHANT_POOLS.pools.find((p) => p.id === input.pityPoolId && p.poolType === 2) ??
    ENCHANT_POOLS.pools.find((p) => p.poolType === 2)!;
  const pityPool = COMPILED_POOLS.get(pityPoolDef.id)!;

  const farmingSource: SurplusFarmingSource = input.farmingSource ?? 'implement';
  const tierYield = IMPLEMENT_OVERHAUL_YIELDS[input.difficultyTier] ?? IMPLEMENT_OVERHAUL_YIELDS[5];
  const tierSpec =
    DIFFICULTY_TIERS.find((t) => t.tier === input.difficultyTier) ??
    DIFFICULTY_TIERS[DIFFICULTY_TIERS.length - 1];
  const smRunVitalityCost =
    farmingSource === 'hilbert' ? VITALITY_PER_HILBERT_CLAIM : VITALITY_PER_STANDARD_RUN;
  const smPerRun =
    farmingSource === 'hilbert'
      ? Math.max(
          1,
          computeHilbertSmPerClaim(
            input.hilbertSalvage ?? { rare3PerClaim: 0, rare4PerClaim: 4, rare5PerClaim: 1 }
          )
        )
      : input.disassembleFiveStars
      ? tierYield.smPerRunAll
      : tierYield.smPerRunKeepFiveStar;
  const ouncePerRun = tierSpec.ouncePerRun;

  // Deduplicate & sanitize targets (up to 4 slots)
  const seen = new Set<number>();
  const cleanTargets: EpiphanyTargetGoal[] = [];
  for (const t of input.targets) {
    if (seen.has(t.enchantId) || !ENCHANT_BY_ID.has(t.enchantId)) continue;
    seen.add(t.enchantId);
    const maxPips = getEnchantMaxPips(t.enchantId);
    const cur = Math.max(0, Math.min(maxPips, Math.floor(t.currentPips)));
    const tgt = Math.max(1, Math.min(maxPips, Math.floor(t.targetPips)));
    cleanTargets.push({ enchantId: t.enchantId, currentPips: cur, targetPips: tgt });
    if (cleanTargets.length >= ENCHANT_POOLS.maxSlots) break;
  }

  const blendedById = new Map(pityPoolDef.blendedRates.map((b) => [b.enchantId, b]));
  const rawBreakdown: TargetRateBreakdown[] = cleanTargets.map((t) => {
    const maxPips = getEnchantMaxPips(t.enchantId);
    const remainingPips = Math.max(0, t.targetPips - t.currentPips);
    const br = blendedById.get(t.enchantId);
    const blendedPct = br?.blendedPct ?? 0;
    const soloExpectedRolls =
      remainingPips > 0 && blendedPct > 0 ? remainingPips / (blendedPct / 100) : 0;
    return {
      enchantId: t.enchantId,
      currentPips: t.currentPips,
      targetPips: t.targetPips,
      remainingPips,
      maxPips,
      inPityPool: br?.inPityPool ?? false,
      normalPct: br?.normalPct ?? 0,
      pityPct: br?.pityPct ?? 0,
      blendedPct,
      soloExpectedRolls,
      isBottleneck: false,
    };
  });

  let maxSolo = 0;
  for (const b of rawBreakdown) {
    if (b.soloExpectedRolls > maxSolo) maxSolo = b.soloExpectedRolls;
  }
  if (maxSolo > 0) {
    for (const b of rawBreakdown) {
      if (b.soloExpectedRolls >= maxSolo - 1e-6) b.isBottleneck = true;
    }
  }

  const activeNeeds = rawBreakdown
    .filter((b) => b.remainingPips > 0)
    .map((b) => ({ enchantId: b.enchantId, need: b.remainingPips }));
  const totalRemainingPips = activeNeeds.reduce((s, x) => s + x.need, 0);

  const makeSnap = (rolls: number) =>
    computeResourceSnapshot(
      rolls,
      input.ownedSurplusMaterials,
      input.ownedOunce,
      smPerRun,
      smRunVitalityCost,
      ouncePerRun,
      input.includeOunceFarming
    );

  if (totalRemainingPips === 0) {
    const zero = makeSnap(0);
    return {
      pityPoolId: pityPoolDef.id,
      trials: 0,
      farmingSource,
      smRunVitalityCost,
      smPerRun,
      ouncePerRun,
      totalRemainingPips: 0,
      cappedTrials: 0,
      mean: zero,
      p10: zero,
      p25: zero,
      p50: zero,
      p75: zero,
      p90: zero,
      histogram: [],
      targetBreakdown: rawBreakdown,
    };
  }

  const trials = Math.max(500, Math.min(20000, Math.floor(input.trials ?? 6000)));
  const maxRollsCap = 25000;
  const pityThreshold = ENCHANT_POOLS.pityThreshold;
  const startPity = Math.max(0, Math.min(pityThreshold, Math.floor(input.initialPity)));

  // Fast lookup table: enchantId (0..32) -> active target index (or -1)
  const targetIndexById = new Int8Array(64).fill(-1);
  const needCounts = new Int8Array(activeNeeds.length);
  for (let i = 0; i < activeNeeds.length; i++) {
    targetIndexById[activeNeeds[i].enchantId] = i;
    needCounts[i] = activeNeeds[i].need;
  }

  const rng = mulberry32(hashSeed(pityPoolDef.id, startPity, cleanTargets));
  const results = new Int32Array(trials);
  const rem = new Int8Array(activeNeeds.length);
  let sumRolls = 0;
  let cappedTrials = 0;

  for (let tr = 0; tr < trials; tr++) {
    let pity = startPity;
    let remainingTargets = activeNeeds.length;
    for (let i = 0; i < activeNeeds.length; i++) {
      rem[i] = needCounts[i];
    }

    let rolls = 0;
    while (remainingTargets > 0 && rolls < maxRollsCap) {
      rolls++;
      const pool = pity >= pityThreshold ? pityPool : normalPool;
      const idx = rollFromPool(pool, rng());
      pity = pool.effectiveFlags[idx] === 1 ? 0 : pity + 1;
      const eid = pool.enchantIds[idx];
      const tIdx = eid < 64 ? targetIndexById[eid] : -1;
      if (tIdx >= 0 && rem[tIdx] > 0) {
        rem[tIdx]--;
        if (rem[tIdx] === 0) {
          remainingTargets--;
        }
      }
    }
    if (remainingTargets > 0) cappedTrials++;
    results[tr] = rolls;
    sumRolls += rolls;
  }

  results.sort();
  const meanRolls = sumRolls / trials;
  const p10Rolls = percentileSorted(results, 0.1);
  const p25Rolls = percentileSorted(results, 0.25);
  const p50Rolls = percentileSorted(results, 0.5);
  const p75Rolls = percentileSorted(results, 0.75);
  const p90Rolls = percentileSorted(results, 0.9);
  const p01Rolls = percentileSorted(results, 0.01);
  const p98Rolls = percentileSorted(results, 0.98);

  // Build 14 evenly spaced histogram buckets spanning [p01..p98] so the right tail tapers cleanly
  const bucketCount = 14;
  const minVal = Math.max(1, p01Rolls);
  const maxVal = Math.max(minVal + bucketCount, p98Rolls);
  const step = Math.max(1, Math.ceil((maxVal - minVal) / bucketCount));
  const counts = new Int32Array(bucketCount);
  let belowCount = 0;
  for (let i = 0; i < trials; i++) {
    const v = results[i];
    if (v < minVal) {
      belowCount++;
      continue;
    }
    const b = Math.floor((v - minVal) / step);
    if (b >= 0 && b < bucketCount) {
      counts[b]++;
    }
  }
  const histogram: ForecastHistogramBucket[] = [];
  let cum = belowCount;
  for (let b = 0; b < bucketCount; b++) {
    cum += counts[b];
    const lo = minVal + b * step;
    const hi = lo + step - 1;
    histogram.push({
      minRolls: lo,
      maxRolls: hi,
      count: counts[b],
      pct: (counts[b] / trials) * 100,
      cumulativePct: (cum / trials) * 100,
    });
  }

  return {
    pityPoolId: pityPoolDef.id,
    trials,
    farmingSource,
    smRunVitalityCost,
    smPerRun,
    ouncePerRun,
    totalRemainingPips,
    cappedTrials,
    mean: makeSnap(meanRolls),
    p10: makeSnap(p10Rolls),
    p25: makeSnap(p25Rolls),
    p50: makeSnap(p50Rolls),
    p75: makeSnap(p75Rolls),
    p90: makeSnap(p90Rolls),
    histogram,
    targetBreakdown: rawBreakdown,
  };
}

/** Curated 1-click preset goals tailored to each Pity Pool */
export interface EpiphanyPresetDef {
  id: string;
  label: string;
  desc: string;
  targets: EpiphanyTargetGoal[];
}

export function getPresetsForPityPool(pityPoolId: number): EpiphanyPresetDef[] {
  if (pityPoolId === 201) {
    // CRIT DPS: CRIT Rate (7), CRIT DMG (8), ATK% (5), All Skills Lv (22)
    return [
      {
        id: 'starter4',
        label: '4-Slot Starter (1 Pip)',
        desc: 'CRIT Rate + CRIT DMG + ATK% + All Skills Lv (1 pip each)',
        targets: [
          { enchantId: 7, currentPips: 0, targetPips: 1 },
          { enchantId: 8, currentPips: 0, targetPips: 1 },
          { enchantId: 5, currentPips: 0, targetPips: 1 },
          { enchantId: 22, currentPips: 0, targetPips: 1 },
        ],
      },
      {
        id: 'critPair3',
        label: 'CRIT Pair (3 Pips)',
        desc: 'CRIT Rate 3/5 + CRIT DMG 3/5',
        targets: [
          { enchantId: 7, currentPips: 0, targetPips: 3 },
          { enchantId: 8, currentPips: 0, targetPips: 3 },
        ],
      },
      {
        id: 'endgame4',
        label: 'Endgame CRIT (3/3/3/2)',
        desc: 'CRIT Rate 3 + CRIT DMG 3 + ATK% 3 + All Skills +2',
        targets: [
          { enchantId: 7, currentPips: 0, targetPips: 3 },
          { enchantId: 8, currentPips: 0, targetPips: 3 },
          { enchantId: 5, currentPips: 0, targetPips: 3 },
          { enchantId: 22, currentPips: 0, targetPips: 2 },
        ],
      },
      {
        id: 'maxSkills',
        label: 'Max All Skills (+3)',
        desc: 'All Skills Lv 3/3',
        targets: [{ enchantId: 22, currentPips: 0, targetPips: 3 }],
      },
    ];
  }

  if (pityPoolId === 301) {
    // Resonance CRIT: Res CRIT Rate (16), Res CRIT DMG (17), ATK% (5), All Skills Lv (22)
    return [
      {
        id: 'starter4',
        label: '4-Slot Starter (1 Pip)',
        desc: 'Res CRIT Rate + Res CRIT DMG + ATK% + All Skills Lv (1 pip each)',
        targets: [
          { enchantId: 16, currentPips: 0, targetPips: 1 },
          { enchantId: 17, currentPips: 0, targetPips: 1 },
          { enchantId: 5, currentPips: 0, targetPips: 1 },
          { enchantId: 22, currentPips: 0, targetPips: 1 },
        ],
      },
      {
        id: 'resPair3',
        label: 'Res CRIT Pair (3 Pips)',
        desc: 'Resonance CRIT Rate 3/5 + Resonance CRIT DMG 3/5',
        targets: [
          { enchantId: 16, currentPips: 0, targetPips: 3 },
          { enchantId: 17, currentPips: 0, targetPips: 3 },
        ],
      },
      {
        id: 'endgame4',
        label: 'Endgame Res (3/3/3/2)',
        desc: 'Res CR 3 + Res CD 3 + ATK% 3 + All Skills +2',
        targets: [
          { enchantId: 16, currentPips: 0, targetPips: 3 },
          { enchantId: 17, currentPips: 0, targetPips: 3 },
          { enchantId: 5, currentPips: 0, targetPips: 3 },
          { enchantId: 22, currentPips: 0, targetPips: 2 },
        ],
      },
    ];
  }

  if (pityPoolId === 401) {
    // Break / ATK: ATK% (5), Break DMG (15), Flat ATK (2), All Skills Lv (22)
    return [
      {
        id: 'starter4',
        label: '4-Slot Starter (1 Pip)',
        desc: 'ATK% + Break DMG + Flat ATK + All Skills Lv (1 pip each)',
        targets: [
          { enchantId: 5, currentPips: 0, targetPips: 1 },
          { enchantId: 15, currentPips: 0, targetPips: 1 },
          { enchantId: 2, currentPips: 0, targetPips: 1 },
          { enchantId: 22, currentPips: 0, targetPips: 1 },
        ],
      },
      {
        id: 'atkBreak3',
        label: 'ATK% + Break (3 Pips)',
        desc: 'ATK% 3/5 + Break DMG (Unstunned) 3/5',
        targets: [
          { enchantId: 5, currentPips: 0, targetPips: 3 },
          { enchantId: 15, currentPips: 0, targetPips: 3 },
        ],
      },
      {
        id: 'offPoolCrit',
        label: 'Off-Pool CRIT (2 Pips)',
        desc: 'CRIT Rate 2/5 + CRIT DMG 2/5 (note: not in Pool 401 pity)',
        targets: [
          { enchantId: 7, currentPips: 0, targetPips: 2 },
          { enchantId: 8, currentPips: 0, targetPips: 2 },
        ],
      },
    ];
  }

  // Pool 501 Sustain / Support: Ult Charge Eff (23), HP% (4), ATK% (5), All Skills Lv (22)
  return [
    {
      id: 'starter4',
      label: '4-Slot Support (1 Pip)',
      desc: 'Ult Charge Eff + HP% + ATK% + All Skills Lv (1 pip each)',
      targets: [
        { enchantId: 23, currentPips: 0, targetPips: 1 },
        { enchantId: 4, currentPips: 0, targetPips: 1 },
        { enchantId: 5, currentPips: 0, targetPips: 1 },
        { enchantId: 22, currentPips: 0, targetPips: 1 },
      ],
    },
    {
      id: 'erHp3',
      label: 'ER + HP% (3 Pips)',
      desc: 'Ultimate Charge Efficiency 3/5 + HP% 3/5',
      targets: [
        { enchantId: 23, currentPips: 0, targetPips: 3 },
        { enchantId: 4, currentPips: 0, targetPips: 3 },
      ],
    },
    {
      id: 'endgameSupport',
      label: 'Endgame Support (3/3/2)',
      desc: 'Ult Charge Eff 3/5 + ATK% 3/5 + All Skills +2',
      targets: [
        { enchantId: 23, currentPips: 0, targetPips: 3 },
        { enchantId: 5, currentPips: 0, targetPips: 3 },
        { enchantId: 22, currentPips: 0, targetPips: 2 },
      ],
    },
  ];
}
