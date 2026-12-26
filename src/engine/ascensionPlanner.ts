export interface MapJumpTarget {
  category: string;
  pinId?: string;
  label?: string;
}

export type MaterialGroup =
  | 'currency'
  | 'exp_char'
  | 'exp_motive'
  | 'boss'
  | 'specialty'
  | 'method'
  | 'enemy'
  | 'weekly'
  | 'key'
  | 'other';

export interface AscensionItem {
  id: number;
  name: string;
  rarity: number;
  group: MaterialGroup;
  icon: string;
  sourceLabel: string;
  mapTarget?: MapJumpTarget;
  menuHint?: string;
  expValue?: number;
  craftFrom?: { itemId: number; count: number };
}

export interface BreakStep {
  fromBreak: number;
  toBreak: number;
  atLevel: number;
  ounce: number;
  items: [number, number][];
}

export interface SkillStep {
  step: number;
  reqBreak: number;
  ounce: number;
  items: [number, number][];
}

export interface CharacterSkillCostDef {
  nodeId: number;
  label: string;
  skillName: string;
  isPassive: boolean;
  maxLevel: number;
  steps: SkillStep[];
}

export interface CharacterAttrNodeCostDef {
  nodeId: number;
  label: string;
  ounce: number;
  items: [number, number][];
}

export interface CharacterAscensionDef {
  rarity: number;
  breaks: BreakStep[];
  skills: CharacterSkillCostDef[];
  attrNodes: CharacterAttrNodeCostDef[];
}

export interface MotiveAscensionDef {
  rarity: number;
  breaks: BreakStep[];
}

export interface ExpCurve {
  exp: number[];
  ounce: number[];
}

export interface AscensionDataset {
  charLevelCaps: number[];
  motiveLevelCaps: number[];
  charExpCurve: Record<string, ExpCurve>;
  motiveExpCurve: Record<string, ExpCurve>;
  items: Record<string, AscensionItem>;
  characters: Record<string, CharacterAscensionDef>;
  motives: Record<string, MotiveAscensionDef>;
}

export interface CharacterPlanEntry {
  id: string;
  charId: number;
  enabled: boolean;
  curLevel: number;
  curBreak: number;
  targetLevel: number;
  targetBreak: number;
  /** nodeId -> { cur, target } (1..10 for active skills, 0..1 for passive) */
  skills: Record<number, { cur: number; target: number }>;
  /** nodeId -> { cur, target } for stat method nodes 6..17 */
  attrNodes: Record<number, { cur: boolean; target: boolean }>;
}

export interface MotivePlanEntry {
  id: string;
  motiveId: number;
  enabled: boolean;
  curLevel: number;
  curBreak: number;
  targetLevel: number;
  targetBreak: number;
}

export type MaterialInventory = Record<number, number>;

export interface MaterialUsageSource {
  kind: 'character' | 'motive';
  refId: number;
  amount: number;
}

export interface ComputedMaterialNeed {
  item: AscensionItem;
  need: number;
  have: number;
  craftable: number;
  consumedByHigherCraft: number;
  missing: number;
  status: 'done' | 'craftable' | 'missing';
  sources: MaterialUsageSource[];
}

export interface ExpRequirementSummary {
  totalExpNeeded: number;
  haveExpFromItems: number;
  missingExp: number;
  levelUpOunce: number;
  items: { item: AscensionItem; have: number; expValue: number; equivMissingCount: number }[];
}

export interface AscensionPlanSummary {
  totalOunceNeeded: number;
  ounceHave: number;
  ounceMissing: number;
  charExp: ExpRequirementSummary;
  motiveExp: ExpRequirementSummary;
  materials: ComputedMaterialNeed[];
  totalRequiredUnits: number;
  totalSatisfiedUnits: number;
  completionPct: number;
}

export const CHAR_EXP_ITEM_IDS = [11201001, 11201002, 11201003, 11201004] as const;
export const MOTIVE_EXP_ITEM_IDS = [12220001, 12230001, 12240001, 12250001] as const;
export const OUNCE_ITEM_ID = 1;

/** Returns valid [minBreak, maxBreak] for a given level and break cap table. */
export function getValidBreakRange(level: number, caps: number[]): [number, number] {
  const lv = Math.max(1, Math.min(80, Math.round(level)));
  let minB = 0;
  for (let b = 0; b < caps.length; b++) {
    if (lv <= caps[b]) {
      minB = b;
      break;
    }
  }
  let maxB = minB;
  // At exact cap thresholds (20, 30, 40, 50, 60, 70, or 80 for Motive break 7), next break is also valid
  for (let b = minB; b < caps.length - 1; b++) {
    if (lv === caps[b]) {
      maxB = b + 1;
    } else {
      break;
    }
  }
  return [minB, maxB];
}

export function clampBreakForLevel(level: number, brk: number, caps: number[]): number {
  const [minB, maxB] = getValidBreakRange(level, caps);
  return Math.max(minB, Math.min(maxB, brk));
}

export function makeDefaultCharacterPlan(
  charId: number,
  def: CharacterAscensionDef,
  init?: Partial<CharacterPlanEntry>
): CharacterPlanEntry {
  const skills: Record<number, { cur: number; target: number }> = {};
  for (const sk of def.skills) {
    skills[sk.nodeId] = sk.isPassive
      ? { cur: 0, target: 1 }
      : { cur: 1, target: Math.min(10, sk.maxLevel) };
  }
  const attrNodes: Record<number, { cur: boolean; target: boolean }> = {};
  for (const n of def.attrNodes) {
    attrNodes[n.nodeId] = { cur: false, target: true };
  }
  return {
    id: `char_${charId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    charId,
    enabled: true,
    curLevel: 1,
    curBreak: 0,
    targetLevel: 80,
    targetBreak: 6,
    skills,
    attrNodes,
    ...init,
  };
}

export function makeDefaultMotivePlan(
  motiveId: number,
  init?: Partial<MotivePlanEntry>
): MotivePlanEntry {
  return {
    id: `motive_${motiveId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    motiveId,
    enabled: true,
    curLevel: 1,
    curBreak: 0,
    targetLevel: 80,
    targetBreak: 6,
    ...init,
  };
}

function sumExpCurve(curve: ExpCurve | undefined, fromLv: number, toLv: number): { exp: number; ounce: number } {
  if (!curve) return { exp: 0, ounce: 0 };
  const start = Math.max(1, Math.min(80, Math.round(fromLv)));
  const end = Math.max(start, Math.min(80, Math.round(toLv)));
  let exp = 0;
  let ounce = 0;
  for (let lv = start; lv < end; lv++) {
    const idx = lv - 1;
    exp += curve.exp[idx] ?? 0;
    ounce += curve.ounce[idx] ?? 0;
  }
  return { exp, ounce };
}

export function calculateAscensionPlan(
  dataset: AscensionDataset,
  charPlans: CharacterPlanEntry[],
  motivePlans: MotivePlanEntry[],
  inventory: MaterialInventory,
  useCrafting: boolean = true
): AscensionPlanSummary {
  const needs = new Map<number, number>();
  const sourceMap = new Map<number, Map<string, MaterialUsageSource>>();

  let totalOunce = 0;
  let charExpTotal = 0;
  let charLvOunce = 0;
  let motiveExpTotal = 0;
  let motiveLvOunce = 0;

  const addMat = (itemId: number, qty: number, kind: 'character' | 'motive', refId: number) => {
    if (qty <= 0) return;
    needs.set(itemId, (needs.get(itemId) ?? 0) + qty);
    let sm = sourceMap.get(itemId);
    if (!sm) {
      sm = new Map();
      sourceMap.set(itemId, sm);
    }
    const sk = `${kind}:${refId}`;
    const prev = sm.get(sk);
    if (prev) prev.amount += qty;
    else sm.set(sk, { kind, refId, amount: qty });
  };

  for (const plan of charPlans) {
    if (!plan.enabled) continue;
    const def = dataset.characters[String(plan.charId)];
    if (!def) continue;

    const curLv = Math.max(1, Math.min(80, Math.round(plan.curLevel)));
    const tgtLv = Math.max(curLv, Math.min(80, Math.round(plan.targetLevel)));
    const curBrk = clampBreakForLevel(curLv, plan.curBreak, dataset.charLevelCaps);
    const tgtBrk = Math.max(curBrk, clampBreakForLevel(tgtLv, plan.targetBreak, dataset.charLevelCaps));

    // Character EXP & level-up Ounce
    const lvCost = sumExpCurve(dataset.charExpCurve[String(def.rarity)] ?? dataset.charExpCurve['5'], curLv, tgtLv);
    charExpTotal += lvCost.exp;
    charLvOunce += lvCost.ounce;
    totalOunce += lvCost.ounce;

    // Character Breakthroughs
    for (const brk of def.breaks) {
      if (brk.fromBreak >= curBrk && brk.toBreak <= tgtBrk) {
        totalOunce += brk.ounce;
        for (const [iid, qty] of brk.items) {
          addMat(iid, qty, 'character', plan.charId);
        }
      }
    }

    // Character Skills (NodeID 1..5)
    for (const sk of def.skills) {
      const cfg = plan.skills[sk.nodeId];
      if (!cfg) continue;
      if (sk.isPassive) {
        if (cfg.cur < 1 && cfg.target >= 1 && sk.steps[0]) {
          totalOunce += sk.steps[0].ounce;
          for (const [iid, qty] of sk.steps[0].items) {
            addMat(iid, qty, 'character', plan.charId);
          }
        }
      } else {
        const cLv = Math.max(1, Math.min(sk.maxLevel, Math.round(cfg.cur)));
        const tLv = Math.max(cLv, Math.min(sk.maxLevel, Math.round(cfg.target)));
        // step 1 = Lv 1 -> 2, ..., step 9 = Lv 9 -> 10
        for (const st of sk.steps) {
          if (st.step >= cLv && st.step < tLv) {
            totalOunce += st.ounce;
            for (const [iid, qty] of st.items) {
              addMat(iid, qty, 'character', plan.charId);
            }
          }
        }
      }
    }

    // Stat Method Nodes (6..17)
    for (const node of def.attrNodes) {
      const st = plan.attrNodes[node.nodeId];
      if (st && !st.cur && st.target) {
        totalOunce += node.ounce;
        for (const [iid, qty] of node.items) {
          addMat(iid, qty, 'character', plan.charId);
        }
      }
    }
  }

  for (const plan of motivePlans) {
    if (!plan.enabled) continue;
    const def = dataset.motives[String(plan.motiveId)];
    if (!def) continue;

    const curLv = Math.max(1, Math.min(80, Math.round(plan.curLevel)));
    const tgtLv = Math.max(curLv, Math.min(80, Math.round(plan.targetLevel)));
    const curBrk = clampBreakForLevel(curLv, plan.curBreak, dataset.motiveLevelCaps);
    const tgtBrk = Math.max(curBrk, clampBreakForLevel(tgtLv, plan.targetBreak, dataset.motiveLevelCaps));

    const lvCost = sumExpCurve(dataset.motiveExpCurve[String(def.rarity)] ?? dataset.motiveExpCurve['5'], curLv, tgtLv);
    motiveExpTotal += lvCost.exp;
    motiveLvOunce += lvCost.ounce;
    totalOunce += lvCost.ounce;

    for (const brk of def.breaks) {
      if (brk.fromBreak >= curBrk && brk.toBreak <= tgtBrk) {
        totalOunce += brk.ounce;
        for (const [iid, qty] of brk.items) {
          addMat(iid, qty, 'motive', plan.motiveId);
        }
      }
    }
  }

  // Crafting-aware inventory resolution (bottom-up by rarity so surplus green crafts blue, surplus blue crafts purple, etc.)
  const allRelevantIds = new Set<number>(needs.keys());
  if (useCrafting) {
    // Include lower-tier ingredients that might be in inventory even if not directly needed
    let added = true;
    while (added) {
      added = false;
      for (const iid of Array.from(allRelevantIds)) {
        const it = dataset.items[String(iid)];
        if (it?.craftFrom && !allRelevantIds.has(it.craftFrom.itemId)) {
          if ((inventory[it.craftFrom.itemId] ?? 0) > 0) {
            allRelevantIds.add(it.craftFrom.itemId);
            added = true;
          }
        }
      }
    }
  }

  // Track surplus available for crafting up (sorted lowest rarity -> highest rarity)
  const sortedIds = Array.from(allRelevantIds).sort((a, b) => {
    const ia = dataset.items[String(a)];
    const ib = dataset.items[String(b)];
    return (ia?.rarity ?? 0) - (ib?.rarity ?? 0) || a - b;
  });

  const surplusPool = new Map<number, number>();
  const craftableMap = new Map<number, number>();
  const consumedForCraftMap = new Map<number, number>();

  for (const iid of sortedIds) {
    const it = dataset.items[String(iid)];
    const need = needs.get(iid) ?? 0;
    const have = Math.max(0, Math.floor(inventory[iid] ?? 0));
    let craftable = 0;

    if (useCrafting && it?.craftFrom && have < need) {
      const deficit = need - have;
      const lowerSurplus = surplusPool.get(it.craftFrom.itemId) ?? 0;
      const ratio = Math.max(1, it.craftFrom.count);
      const maxCraft = Math.floor(lowerSurplus / ratio);
      craftable = Math.min(deficit, maxCraft);
      if (craftable > 0) {
        const usedLower = craftable * ratio;
        surplusPool.set(it.craftFrom.itemId, lowerSurplus - usedLower);
        consumedForCraftMap.set(
          it.craftFrom.itemId,
          (consumedForCraftMap.get(it.craftFrom.itemId) ?? 0) + usedLower
        );
      }
    }

    craftableMap.set(iid, craftable);
    const remainingSurplus = Math.max(0, have + craftable - need);
    // Also allow crafting surplus higher even if this tier wasn't directly needed (e.g. 9 Green -> 3 Blue -> 1 Purple!)
    if (useCrafting && it?.craftFrom) {
      const lowerSurplus = surplusPool.get(it.craftFrom.itemId) ?? 0;
      const ratio = Math.max(1, it.craftFrom.count);
      const extraCraft = Math.floor(lowerSurplus / ratio);
      // Only propagate virtual craftable surplus if a higher tier actually exists and needs it
      const hasHigherNeed = sortedIds.some(
        (hid) => dataset.items[String(hid)]?.craftFrom?.itemId === iid && (needs.get(hid) ?? 0) > (inventory[hid] ?? 0)
      );
      if (hasHigherNeed && extraCraft > 0) {
        surplusPool.set(iid, remainingSurplus + extraCraft);
        // Note: only count lower items as consumed when higher tier actually consumes them
      } else {
        surplusPool.set(iid, remainingSurplus);
      }
    } else {
      surplusPool.set(iid, remainingSurplus);
    }
  }

  // Emit only materials with actual need > 0
  const materials: ComputedMaterialNeed[] = [];
  let totalRequiredUnits = 0;
  let totalSatisfiedUnits = 0;

  for (const iid of Array.from(needs.keys())) {
    const item = dataset.items[String(iid)];
    if (!item) continue;
    const need = needs.get(iid) ?? 0;
    const have = Math.max(0, Math.floor(inventory[iid] ?? 0));
    const craftable = craftableMap.get(iid) ?? 0;
    const missing = Math.max(0, need - have - craftable);
    const status: ComputedMaterialNeed['status'] =
      have >= need ? 'done' : missing === 0 ? 'craftable' : 'missing';

    totalRequiredUnits += need;
    totalSatisfiedUnits += Math.min(need, have + craftable);

    materials.push({
      item,
      need,
      have,
      craftable,
      consumedByHigherCraft: consumedForCraftMap.get(iid) ?? 0,
      missing,
      status,
      sources: Array.from(sourceMap.get(iid)?.values() ?? []).sort((a, b) => b.amount - a.amount),
    });
  }

  const groupOrder: Record<MaterialGroup, number> = {
    boss: 1,
    specialty: 2,
    method: 3,
    enemy: 4,
    weekly: 5,
    key: 6,
    currency: 7,
    exp_char: 8,
    exp_motive: 9,
    other: 10,
  };
  materials.sort(
    (a, b) =>
      (groupOrder[a.item.group] ?? 99) - (groupOrder[b.item.group] ?? 99) ||
      a.item.id - b.item.id
  );

  // EXP Summaries
  const buildExpSummary = (
    itemIds: readonly number[],
    totalExpNeeded: number,
    levelUpOunce: number
  ): ExpRequirementSummary => {
    let haveExpFromItems = 0;
    const entries = itemIds
      .map((id) => dataset.items[String(id)])
      .filter((x): x is AscensionItem => !!x)
      .map((item) => {
        const have = Math.max(0, Math.floor(inventory[item.id] ?? 0));
        const expValue = item.expValue ?? 0;
        haveExpFromItems += have * expValue;
        return { item, have, expValue, equivMissingCount: 0 };
      });
    const missingExp = Math.max(0, totalExpNeeded - haveExpFromItems);
    for (const e of entries) {
      e.equivMissingCount = e.expValue > 0 ? Math.ceil(missingExp / e.expValue) : 0;
    }
    return {
      totalExpNeeded,
      haveExpFromItems,
      missingExp,
      levelUpOunce,
      items: entries,
    };
  };

  const charExp = buildExpSummary(CHAR_EXP_ITEM_IDS, charExpTotal, charLvOunce);
  const motiveExp = buildExpSummary(MOTIVE_EXP_ITEM_IDS, motiveExpTotal, motiveLvOunce);

  const ounceHave = Math.max(0, Math.floor(inventory[OUNCE_ITEM_ID] ?? 0));
  const ounceMissing = Math.max(0, totalOunce - ounceHave);

  // Weighted progress including materials + Ounce + EXP
  const parts: number[] = [];
  if (totalRequiredUnits > 0) parts.push(totalSatisfiedUnits / totalRequiredUnits);
  if (totalOunce > 0) parts.push(Math.min(1, ounceHave / totalOunce));
  if (charExpTotal > 0) parts.push(Math.min(1, charExp.haveExpFromItems / charExpTotal));
  if (motiveExpTotal > 0) parts.push(Math.min(1, motiveExp.haveExpFromItems / motiveExpTotal));
  const completionPct =
    parts.length > 0 ? (parts.reduce((s, p) => s + p, 0) / parts.length) * 100 : 100;

  return {
    totalOunceNeeded: totalOunce,
    ounceHave,
    ounceMissing,
    charExp,
    motiveExp,
    materials,
    totalRequiredUnits,
    totalSatisfiedUnits,
    completionPct,
  };
}

/* -------------------------------------------------------------------------- */
/* VITALITY (STAMINA) ESTIMATOR — FROM GAME TABLES                            */
/* p_dungeonstypetable.json, s_droptable.json, p_serverglobalconfig.json      */
/* -------------------------------------------------------------------------- */

export type FarmingDifficultyTier = 1 | 2 | 3 | 4 | 5;

export interface DifficultyTierSpec {
  tier: FarmingDifficultyTier;
  label: string;
  shortLabel: string;
  charExpPerRun: number;     // Daily Routine 20101 (30 Vitality)
  motiveExpPerRun: number;   // Daily Routine 20102 (30 Vitality)
  ouncePerRun: number;       // Daily Routine 20103 (30 Vitality)
  methodT1EqPerRun: number;  // Method Mastery 20301..20306 (30 Vitality, in T1 green-book equiv)
  bossDropsPerRun: number;   // Potential Exploration 20601..20607 (30 Vitality)
  weeklyDropsPerRun: number; // Case Review 20201..20202 (60 Vitality, max 3 runs/week)
}

/** Exact natural regen rate from p_serverglobalconfig.json: 1 Vitality per 360s (6 min) = 240/day */
export const VITALITY_PER_DAY = 240;
export const VITALITY_PER_STANDARD_RUN = 30;
export const VITALITY_PER_WEEKLY_RUN = 60;
export const WEEKLY_BOSS_MAX_RUNS_PER_WEEK = 3;

export const DIFFICULTY_TIERS: DifficultyTierSpec[] = [
  {
    tier: 1,
    label: 'Difficulty I (Lv.10–20)',
    shortLabel: 'Diff I',
    charExpPerRun: 20_000,
    motiveExpPerRun: 20_000,
    ouncePerRun: 33_000,
    methodT1EqPerRun: 15.7,
    bossDropsPerRun: 1.8,
    weeklyDropsPerRun: 2.8,
  },
  {
    tier: 2,
    label: 'Difficulty II (Lv.20–30)',
    shortLabel: 'Diff II',
    charExpPerRun: 40_000,
    motiveExpPerRun: 40_000,
    ouncePerRun: 46_500,
    methodT1EqPerRun: 31.5,
    bossDropsPerRun: 2.2,
    weeklyDropsPerRun: 3.8,
  },
  {
    tier: 3,
    label: 'Difficulty III (Lv.30–40)',
    shortLabel: 'Diff III',
    charExpPerRun: 80_000,
    motiveExpPerRun: 80_000,
    ouncePerRun: 61_500,
    methodT1EqPerRun: 44.2,
    bossDropsPerRun: 2.3,
    weeklyDropsPerRun: 4.7,
  },
  {
    tier: 4,
    label: 'Difficulty IV (Lv.40–50)',
    shortLabel: 'Diff IV',
    charExpPerRun: 90_000,
    motiveExpPerRun: 90_000,
    ouncePerRun: 76_500,
    methodT1EqPerRun: 53.0,
    bossDropsPerRun: 2.7,
    weeklyDropsPerRun: 5.3,
  },
  {
    tier: 5,
    label: 'Difficulty V+ (Lv.50–60+ Max)',
    shortLabel: 'Diff V+',
    charExpPerRun: 100_000,
    motiveExpPerRun: 100_000,
    ouncePerRun: 100_000,
    methodT1EqPerRun: 63.1,
    bossDropsPerRun: 3.1,
    weeklyDropsPerRun: 5.7,
  },
];

export interface VitalityBreakdownRow {
  id: string;
  label: string;
  runs: number;
  vitality: number;
  costPerRun: number;
  detail: string;
}

export interface VitalityEstimate {
  tier: DifficultyTierSpec;
  totalVitality: number;
  totalRuns: number;
  estimatedDays: number;
  weeklyRuns: number;
  estimatedWeeks: number;
  breakdown: VitalityBreakdownRow[];
}

export function calculateVitalityEstimate(
  summary: AscensionPlanSummary,
  tierNumber: FarmingDifficultyTier = 5
): VitalityEstimate {
  const tier =
    DIFFICULTY_TIERS.find((t) => t.tier === tierNumber) ??
    DIFFICULTY_TIERS[DIFFICULTY_TIERS.length - 1];

  const breakdown: VitalityBreakdownRow[] = [];

  // 1. Potential Exploration (Elemental Bosses — each boss domain is farmed separately)
  let bossRuns = 0;
  let bossItemsMissing = 0;
  for (const m of summary.materials) {
    if (m.item.group === 'boss' && m.missing > 0) {
      bossRuns += Math.ceil(m.missing / tier.bossDropsPerRun);
      bossItemsMissing += m.missing;
    }
  }
  if (bossRuns > 0) {
    breakdown.push({
      id: 'boss',
      label: 'Potential Exploration',
      runs: bossRuns,
      vitality: bossRuns * VITALITY_PER_STANDARD_RUN,
      costPerRun: VITALITY_PER_STANDARD_RUN,
      detail: `${bossItemsMissing} drops (~${tier.bossDropsPerRun}/run)`,
    });
  }

  // 2. Method Mastery (group by role family via sourceLabel, convert T1/T2/T3/T4 to T1 green-book equiv)
  const methodT1ByDomain = new Map<string, number>();
  for (const m of summary.materials) {
    if (m.item.group === 'method' && m.missing > 0) {
      const weight =
        m.item.rarity >= 5 ? 27 : m.item.rarity === 4 ? 9 : m.item.rarity === 3 ? 3 : 1;
      const domKey = m.item.sourceLabel || 'Method Mastery';
      methodT1ByDomain.set(domKey, (methodT1ByDomain.get(domKey) ?? 0) + m.missing * weight);
    }
  }
  let methodRuns = 0;
  let methodTotalT1 = 0;
  methodT1ByDomain.forEach((t1Need) => {
    methodRuns += Math.ceil(t1Need / tier.methodT1EqPerRun);
    methodTotalT1 += t1Need;
  });
  if (methodRuns > 0) {
    breakdown.push({
      id: 'method',
      label: 'Method Mastery',
      runs: methodRuns,
      vitality: methodRuns * VITALITY_PER_STANDARD_RUN,
      costPerRun: VITALITY_PER_STANDARD_RUN,
      detail: `${methodTotalT1.toLocaleString()} T1-eq (~${tier.methodT1EqPerRun}/run)`,
    });
  }

  // 3. Combat Training (Character EXP)
  const charExpRuns =
    summary.charExp.missingExp > 0
      ? Math.ceil(summary.charExp.missingExp / tier.charExpPerRun)
      : 0;
  if (charExpRuns > 0) {
    breakdown.push({
      id: 'char_exp',
      label: 'Combat Training (Char EXP)',
      runs: charExpRuns,
      vitality: charExpRuns * VITALITY_PER_STANDARD_RUN,
      costPerRun: VITALITY_PER_STANDARD_RUN,
      detail: `${summary.charExp.missingExp.toLocaleString()} EXP`,
    });
  }

  // 4. Motive Analysis (Motive EXP)
  const motiveExpRuns =
    summary.motiveExp.missingExp > 0
      ? Math.ceil(summary.motiveExp.missingExp / tier.motiveExpPerRun)
      : 0;
  if (motiveExpRuns > 0) {
    breakdown.push({
      id: 'motive_exp',
      label: 'Motive Analysis (Motive EXP)',
      runs: motiveExpRuns,
      vitality: motiveExpRuns * VITALITY_PER_STANDARD_RUN,
      costPerRun: VITALITY_PER_STANDARD_RUN,
      detail: `${summary.motiveExp.missingExp.toLocaleString()} EXP`,
    });
  }

  // 5. Funds Gathering (Ounce)
  const ounceRuns =
    summary.ounceMissing > 0 ? Math.ceil(summary.ounceMissing / tier.ouncePerRun) : 0;
  if (ounceRuns > 0) {
    breakdown.push({
      id: 'ounce',
      label: 'Funds Gathering (Ounce)',
      runs: ounceRuns,
      vitality: ounceRuns * VITALITY_PER_STANDARD_RUN,
      costPerRun: VITALITY_PER_STANDARD_RUN,
      detail: `${summary.ounceMissing.toLocaleString()} Ounce`,
    });
  }

  // 6. Case Review (Weekly Boss drops only — excludes Crown/Rare non-vitality items)
  let weeklyRuns = 0;
  let weeklyItemsMissing = 0;
  for (const m of summary.materials) {
    if (
      m.item.group === 'weekly' &&
      m.missing > 0 &&
      (m.item.id === 11300001 || m.item.id === 11300002)
    ) {
      weeklyRuns += Math.ceil(m.missing / tier.weeklyDropsPerRun);
      weeklyItemsMissing += m.missing;
    }
  }
  if (weeklyRuns > 0) {
    breakdown.push({
      id: 'weekly',
      label: 'Case Review (Weekly Boss)',
      runs: weeklyRuns,
      vitality: weeklyRuns * VITALITY_PER_WEEKLY_RUN,
      costPerRun: VITALITY_PER_WEEKLY_RUN,
      detail: `${weeklyItemsMissing} drops (~${tier.weeklyDropsPerRun}/run · max 3/wk)`,
    });
  }

  const totalVitality = breakdown.reduce((s, r) => s + r.vitality, 0);
  const totalRuns = breakdown.reduce((s, r) => s + r.runs, 0);
  const estimatedDays = totalVitality / VITALITY_PER_DAY;
  const estimatedWeeks = weeklyRuns > 0 ? Math.ceil(weeklyRuns / WEEKLY_BOSS_MAX_RUNS_PER_WEEK) : 0;

  return {
    tier,
    totalVitality,
    totalRuns,
    estimatedDays,
    weeklyRuns,
    estimatedWeeks,
    breakdown,
  };
}
