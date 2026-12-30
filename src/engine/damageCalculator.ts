import type {
  BuildConfig,
  CatalystDef,
  CatalystSlotConfig,
  CharacterDef,
  ComputedStats,
  DamageResult,
  ElementKey,
  EnchantDef,
  EnemyDef,
  EnemyState,
  EpiphanyDef,
  FormulaConfig,
  GameMeta,
  MotiveDef,
  SkillDef,
  SkillMethod,
  SubEquipmentPieceDef,
  SubEquipmentSlotConfig,
  SubHitBreakdown,
  SubSuitDef,
  TeamBuffDef,
} from '../types';

export const STAT_LABELS: Record<string, string> = {
  ATK: 'Base ATK',
  ATK_Add: 'Flat ATK',
  ATK_Multi: 'ATK %',
  MAXHP: 'Base HP',
  MAXHP_Add: 'Flat HP',
  MAXHP_Multi: 'HP %',
  DEF: 'Base DEF',
  DEF_Add: 'Flat DEF',
  DEF_Multi: 'DEF %',
  ATK_CriticalChance: 'CRIT Rate',
  ATK_CriticalDamage: 'CRIT DMG',
  ATK_Abn_CriticalChance: 'Resonance CRIT Rate',
  ATK_Abn_CriticalDamage: 'Resonance CRIT DMG',
  ATK_Damage_Add_Rate: 'All DMG Bonus',
  ATK_ElementDamage_Add_Rate: 'Elemental DMG Bonus',
  ATK_PhysicalDamage_Add_Rate: 'Physical DMG Bonus',
  ATK_FireDamage_Add_Rate: 'Ignis (Fire) DMG',
  ATK_IceDamage_Add_Rate: 'Glacies (Ice) DMG',
  ATK_ThunderDamage_Add_Rate: 'Fulmen (Thunder) DMG',
  ATK_GravityDamage_Add_Rate: 'Gravitas (Gravity) DMG',
  ATK_RadiationDamage_Add_Rate: 'Radiatio (Radiation) DMG',
  ATK_SilverDamage_Add_Rate: 'Alba (Silver) DMG',
  ATK_BlackIronDamage_Add_Rate: 'Ferrugo (Black Iron) DMG',
  ATK_BasicAttackDamage_Add_Rate: 'Standard Attack DMG',
  ATK_ChargedAttackDamage_Add_Rate: 'Charged Attack DMG',
  ATK_SelfSkillDamage_Add_Rate: 'Skill DMG Bonus',
  ATK_ChainSkillDamage_Add_Rate: 'Tactical Assault DMG',
  ATK_ExecutionDamage_Add_Rate: 'Execute DMG',
  ATK_UltimateDamage_Add_Rate: 'Ultimate DMG',
  ATK_StrafeDamage_Add_Rate: 'Strafe DMG',
  ATK_BasicAttack_Add_Rate: 'Standard MV Bonus',
  ATK_ChargedAttack_Add_Rate: 'Charged MV Bonus',
  ATK_Execution_Add_Rate: 'Execute MV Bonus',
  ATK_Ultimate_Add_Rate: 'Ultimate MV Bonus',
  ATK_FinalDamage_Add_Rate: 'Final DMG Bonus',
  ATK_FinalDamage_Add_Value: 'Final Flat DMG',
  ATK_IgnoreTargetDefence: 'Ignore DEF',
  ATK_NonBreakDamage: 'Break DMG (Unstunned)',
  ATK_Pursue_BreakDEF: 'Break Exploit',
  ATK_Pursue_Catalyst: 'Pursuit Catalyst',
  ATK_Heal_Add_Rate: 'Healing Bonus',
  Liquid_AbsorbRate: 'Ultimate Charge Efficiency',
  ATK_AbnElem_Master: 'Anomaly Mastery',
};

const FLAT_STAT_KEYS = new Set([
  'ATK',
  'ATK_Add',
  'MAXHP',
  'MAXHP_Add',
  'DEF',
  'DEF_Add',
  'ATK_FinalDamage_Add_Value',
  'ATK_Pursue_BreakDEF',
  'ATK_Pursue_Catalyst',
  'ATK_AbnElem_Master',
]);

export const CATALYST_SLOT_COSTS = [1, 2, 4] as const;
export const REACTOR_POWER_LIMIT = 14;

export function makeDefaultCatalystSlots(): [
  CatalystSlotConfig,
  CatalystSlotConfig,
  CatalystSlotConfig
] {
  return [
    { catalystId: null, active: true },
    { catalystId: null, active: true },
    { catalystId: null, active: true },
  ];
}

export function getCharacterReactorCost(catalysts?: CatalystSlotConfig[]): number {
  if (!catalysts || catalysts.length === 0) return 0;
  const equippedCount = catalysts.filter((s) => s && s.catalystId !== null).length;
  let cost = 0;
  for (let i = 0; i < Math.min(equippedCount, CATALYST_SLOT_COSTS.length); i++) {
    cost += CATALYST_SLOT_COSTS[i];
  }
  return cost;
}

export function getEffectiveCatalystStacks(
  cat: CatalystDef,
  slot: CatalystSlotConfig,
  equippedOnCharIds: Set<number>
): number {
  const sc = cat.stackConfig;
  if (!sc) return 0;
  let bonus = 0;
  if (sc.synergyBonusStacks) {
    for (const [synIdStr, extra] of Object.entries(sc.synergyBonusStacks)) {
      if (equippedOnCharIds.has(Number(synIdStr))) {
        bonus += extra;
      }
    }
  }
  const raw = slot.stacks !== undefined ? slot.stacks : sc.defaultStacks + bonus;
  return Math.max(sc.min, Math.min(sc.max, Math.round(raw)));
}

/**
 * Collects active team-wide / enemy-debuff Catalysts equipped on ANY character in the 4-member squad
 * (e.g., Heavy Black Lead, Galena, Wolframite, Starbrite, Aurum Sand, Rhodonite, Asphaltnium)
 * so they automatically buff every squad member without double-counting.
 */
export function collectSquadTeamCatalystBuffs(
  squadBuilds: BuildConfig[],
  catalystsCatalog: CatalystDef[]
): TeamBuffDef[] {
  if (!catalystsCatalog.length) return [];
  const catMap = new Map(catalystsCatalog.map((c) => [c.id, c]));
  const bestByCatId = new Map<number, TeamBuffDef>();

  for (const b of squadBuilds) {
    const slots = b.catalysts || [];
    const charEquippedIds = new Set(
      slots.map((s) => s?.catalystId).filter((id): id is number => id !== null && id !== undefined)
    );
    for (const slot of slots) {
      if (!slot || !slot.active || slot.catalystId === null) continue;
      const cat = catMap.get(slot.catalystId);
      if (!cat || (cat.scope !== 'team' && cat.scope !== 'enemy')) continue;

      const effects: TeamBuffDef['effects'] = {};
      if (cat.stats.ATK_CriticalDamage) effects.critDmg = cat.stats.ATK_CriticalDamage / 100;
      if (cat.stats.ATK_Abn_CriticalDamage) effects.abnCritDmg = cat.stats.ATK_Abn_CriticalDamage / 100;
      if (cat.stats.ATK_Damage_Add_Rate) effects.allDmg = cat.stats.ATK_Damage_Add_Rate / 100;
      if (cat.enemyDmgTakenPct) effects.enemyDmgTaken = cat.enemyDmgTakenPct;

      let labelSuffix = '';
      if (cat.stackConfig) {
        const stacks = getEffectiveCatalystStacks(cat, slot, charEquippedIds);
        const pct = (stacks * cat.stackConfig.perStackValue) / 100;
        if (cat.stackConfig.perStackAttr === 'ATK_Multi') {
          effects.atkPct = pct;
        }
        labelSuffix = ` (${stacks} ${cat.stackConfig.label})`;
      }

      const prev = bestByCatId.get(cat.id);
      const prevScore =
        (prev?.effects.atkPct || 0) +
        (prev?.effects.critDmg || 0) +
        (prev?.effects.abnCritDmg || 0) +
        (prev?.effects.allDmg || 0) +
        (prev?.effects.enemyDmgTaken || 0);
      const nextScore =
        (effects.atkPct || 0) +
        (effects.critDmg || 0) +
        (effects.abnCritDmg || 0) +
        (effects.allDmg || 0) +
        (effects.enemyDmgTaken || 0);

      if (!prev || nextScore > prevScore) {
        bestByCatId.set(cat.id, {
          id: `squad_cat_${cat.id}`,
          category: 'Catalyst',
          name: `${cat.name}${labelSuffix}`,
          source: 'Squad Reactor',
          desc: cat.desc,
          icon: cat.icon,
          catalystId: cat.id,
          effects,
        });
      }
    }
  }

  return Array.from(bestByCatId.values());
}

/**
 * Merges manually-selected Team Buffs with automatic Squad Reactor team Catalysts,
 * preventing any Catalyst from double-counting if both equipped in Reactor and toggled in Team Buffs.
 */
export function mergeTeamBuffsWithSquadCatalysts(
  manualTeamBuffs: TeamBuffDef[],
  squadCatalystBuffs: TeamBuffDef[]
): TeamBuffDef[] {
  if (squadCatalystBuffs.length === 0) return manualTeamBuffs;
  const squadCatIds = new Set(
    squadCatalystBuffs
      .map((b) => b.catalystId)
      .filter((id): id is number => id !== undefined)
  );
  const filteredManual = manualTeamBuffs.filter(
    (b) => b.catalystId === undefined || !squadCatIds.has(b.catalystId)
  );
  return [...filteredManual, ...squadCatalystBuffs];
}

export function formatRawStatValue(attr: string, rawValue: number): string {
  if (!attr) return '';
  const sign = rawValue < 0 ? '-' : '+';
  const abs = Math.abs(rawValue);
  if (FLAT_STAT_KEYS.has(attr)) {
    return `${sign}${Math.round(abs).toLocaleString()}`;
  }
  if (attr === 'ATK_IgnoreTargetDefence' && abs <= 100) {
    return `${sign}${abs.toFixed(1)}%`;
  }
  return `${sign}${(abs / 100).toFixed(2)}%`;
}

export function getCharLevelScale(meta: GameMeta, level: number, breakLevel?: number) {
  const clampedLv = Math.max(1, Math.min(80, Math.round(level)));
  const candidates = meta.charLevelCurve.filter((r) => r.level === clampedLv);
  if (candidates.length === 0) {
    return meta.charLevelCurve[meta.charLevelCurve.length - 1];
  }
  if (breakLevel !== undefined) {
    const exact = candidates.find((r) => r.breakLevel === breakLevel);
    if (exact) return exact;
  }
  return candidates[candidates.length - 1];
}

export function getMotiveLevelScale(meta: GameMeta, level: number, breakLevel?: number) {
  const clampedLv = Math.max(1, Math.min(80, Math.round(level)));
  const candidates = meta.motiveLevelCurve.filter((r) => r.level === clampedLv);
  if (candidates.length === 0) {
    return meta.motiveLevelCurve[meta.motiveLevelCurve.length - 1];
  }
  if (breakLevel !== undefined) {
    const exact = candidates.find((r) => r.breakLevel === breakLevel);
    if (exact) return exact;
  }
  return candidates[candidates.length - 1];
}

export function getEnemyDefAtLevel(meta: GameMeta, enemy: EnemyDef, level: number): number {
  const clampedLv = Math.max(1, Math.min(120, Math.round(level)));
  const row =
    meta.monsterLevelCurve.find((r) => r.level === clampedLv) ??
    meta.monsterLevelCurve[meta.monsterLevelCurve.length - 1];
  return enemy.baseDef * (row.def / 10000) * enemy.defScale;
}

export function getEnemyHpAtLevel(meta: GameMeta, enemy: EnemyDef, level: number): number {
  const clampedLv = Math.max(1, Math.min(120, Math.round(level)));
  const row =
    meta.monsterLevelCurve.find((r) => r.level === clampedLv) ??
    meta.monsterLevelCurve[meta.monsterLevelCurve.length - 1];
  return Math.round(500 * (row.hp / 10000) * enemy.hpScale);
}

function applyPermyriadBag(bag: Record<string, number>, attr: string, value: number) {
  if (!attr || !Number.isFinite(value) || value === 0) return;
  bag[attr] = (bag[attr] || 0) + value;
}

export function aggregateTeamBuffsForChar(
  char: CharacterDef,
  activeTeamBuffs: TeamBuffDef[]
) {
  let atkPct = 0;
  let critRate = 0;
  let critDmg = 0;
  let abnCritRate = 0;
  let abnCritDmg = 0;
  let allDmg = 0;
  let elemDmg = 0;
  let finalDmg = 0;
  let defShred = 0;
  let resShred = 0;
  let enemyDmgTaken = 0;

  for (const tb of activeTeamBuffs) {
    // Enemy debuffs always apply regardless of character element
    defShred += tb.effects.defShred || 0;
    resShred += tb.effects.resShred || 0;
    enemyDmgTaken += tb.effects.enemyDmgTaken || 0;

    // If buff is restricted to a specific element, only apply to matching character
    if (tb.element && tb.element !== char.elementKey) {
      continue;
    }
    atkPct += tb.effects.atkPct || 0;
    critRate += tb.effects.critRate || 0;
    critDmg += tb.effects.critDmg || 0;
    abnCritRate += tb.effects.abnCritRate || 0;
    abnCritDmg += tb.effects.abnCritDmg || 0;
    allDmg += tb.effects.allDmg || 0;
    elemDmg += tb.effects.elemDmg || 0;
    finalDmg += tb.effects.finalDmg || 0;
  }

  return {
    atkPct,
    critRate,
    critDmg,
    abnCritRate,
    abnCritDmg,
    allDmg,
    elemDmg,
    finalDmg,
    defShred,
    resShred,
    enemyDmgTaken,
  };
}

export function getSubEquipmentPieceStats(
  piece: SubEquipmentPieceDef,
  slotCfg: SubEquipmentSlotConfig,
  meta: GameMeta
): { mainAttr: string; mainValue: number; mainValueRaw: number; subAttr: string; subValue: number } {
  const rareKey = String(Math.max(1, Math.min(5, Math.round(slotCfg.rarity || 5))));
  const lvKey = String(slotCfg.level || 60);
  const scale = meta.subEquipmentMainScales?.[rareKey]?.[lvKey] ?? 1000;
  // EquipmentData.lua L308 stores float attr_value * attr_scale * 1e-4; UI displays floored integer
  const mainValueRaw = (piece.mainBaseValue * scale) / 10000;
  const mainValue = Math.floor(mainValueRaw);

  const subBase = piece.subBaseByRarity?.[rareKey] ?? 0;
  const refKey = String(Math.max(0, Math.min(5, Math.round(slotCfg.refine ?? 0))));
  const refScale = meta.subEquipmentRefineScales?.[refKey] ?? 10000;
  const subValue = (subBase * refScale) / 10000;

  return {
    mainAttr: piece.mainAttr,
    mainValue,
    mainValueRaw,
    subAttr: piece.subAttr,
    subValue,
  };
}

export function getActiveFourPieceSuitId(
  subEquipment: SubEquipmentSlotConfig[] | undefined
): number | null {
  if (!subEquipment || subEquipment.length < 4) return null;
  const first = subEquipment[0]?.suitId ?? null;
  if (first === null) return null;
  for (let i = 1; i < 4; i++) {
    if (subEquipment[i]?.suitId !== first) return null;
  }
  return first;
}

export function computeCharacterStats(
  char: CharacterDef,
  build: BuildConfig,
  meta: GameMeta,
  motive: MotiveDef | null,
  epiphany: EpiphanyDef | null,
  enchantsCatalog: EnchantDef[],
  suitsCatalog: SubSuitDef[],
  activeTeamBuffs: TeamBuffDef[] = [],
  catalystsCatalog: CatalystDef[] = []
): ComputedStats {
  const tb = aggregateTeamBuffsForChar(char, activeTeamBuffs);
  const lvScale = getCharLevelScale(meta, build.charLevel, build.charBreak);
  const charBaseHpRaw = (char.baseStats.MAXHP * lvScale.hp) / 10000;
  const charBaseAtkRaw = (char.baseStats.ATK * lvScale.atk) / 10000;
  const charBaseDefRaw = (char.baseStats.DEF * lvScale.def) / 10000;
  const charBaseHp = Math.floor(charBaseHpRaw);
  const charBaseAtk = Math.floor(charBaseAtkRaw);
  const charBaseDef = Math.floor(charBaseDefRaw);

  let motiveBaseHpRaw = 0;
  let motiveBaseAtkRaw = 0;
  let motiveBaseHp = 0;
  let motiveBaseAtk = 0;
  const bag: Record<string, number> = {};
  const bonusSkillLevels: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

  // Character innate base combat stats (permyriad)
  applyPermyriadBag(bag, 'ATK_CriticalChance', char.baseStats.ATK_CriticalChance || 500);
  applyPermyriadBag(bag, 'ATK_CriticalDamage', char.baseStats.ATK_CriticalDamage || 5000);
  applyPermyriadBag(bag, 'ATK_Abn_CriticalChance', char.baseStats.ATK_Abn_CriticalChance || 500);
  applyPermyriadBag(bag, 'ATK_Abn_CriticalDamage', char.baseStats.ATK_Abn_CriticalDamage || 5000);
  applyPermyriadBag(bag, 'ATK_IgnoreTargetDefence', char.baseStats.ATK_IgnoreTargetDefence || 0);
  applyPermyriadBag(bag, 'ATK_NonBreakDamage', char.baseStats.ATK_NonBreakDamage || 0);
  applyPermyriadBag(bag, 'ATK_Pursue_BreakDEF', char.baseStats.ATK_Pursue_BreakDEF || 0);
  applyPermyriadBag(bag, 'Liquid_AbsorbRate', char.baseStats.Liquid_AbsorbRate || 10000);

  // Talent Tree passive attribute nodes (individually selectable when enabledTalentNodes is set)
  if (Array.isArray(build.enabledTalentNodes)) {
    const enabledSet = new Set(build.enabledTalentNodes);
    for (const node of char.talentNodes || []) {
      if (enabledSet.has(node.nodeId)) {
        applyPermyriadBag(bag, node.attr, node.value);
      }
    }
  } else if (build.includeTalents) {
    for (const [k, v] of Object.entries(char.talentTotals)) {
      applyPermyriadBag(bag, k, v);
    }
  }

  // Character Passive Skill (Type 6, e.g., Thermal Rampage +12% ATK in Quenched State)
  if (build.includePassiveSkill) {
    for (const sk of char.skills) {
      if (sk.type === 6 && sk.parsedStats) {
        for (const [k, v] of Object.entries(sk.parsedStats)) {
          applyPermyriadBag(bag, k, v);
        }
      }
    }
  }

  // Constellations C1..C6 parsed stats
  if (build.includeConstellationStats && build.constellationLevel > 0) {
    for (const c of char.constellations) {
      if (c.point <= build.constellationLevel) {
        for (const [k, v] of Object.entries(c.parsedStats)) {
          applyPermyriadBag(bag, k, v);
        }
      }
    }
  }

  // Motive (Weapon)
  if (motive) {
    const mScale = getMotiveLevelScale(meta, build.motiveLevel, build.motiveBreak);
    motiveBaseHpRaw = (motive.rawHP * mScale.hp) / 10000;
    motiveBaseAtkRaw = (motive.rawATK * mScale.atk) / 10000;
    motiveBaseHp = Math.floor(motiveBaseHpRaw);
    motiveBaseAtk = Math.floor(motiveBaseAtkRaw);
    if (motive.subStatType && motive.subStatValue) {
      applyPermyriadBag(bag, motive.subStatType, motive.subStatValue);
    }
    if (build.includeMotivePassive) {
      const ref =
        motive.refines.find((r) => r.level === build.motiveRefine) ?? motive.refines[0];
      if (ref) {
        for (const [k, v] of Object.entries(ref.parsedStats)) {
          applyPermyriadBag(bag, k, v);
        }
      }
    }
  }

  // Epiphany (Main Equipment): 1 Fixed Main Stat + 1 Scaling Flower Substat + up to 4 Ending Effects
  if (epiphany) {
    const variant =
      epiphany.rarities?.[String(build.epiphanyRarity || 5)] ??
      epiphany.rarities?.['5'] ??
      null;
    const mainStat = variant ? variant.mainStat : epiphany.mainStat;
    const subStat = variant ? variant.subStat : epiphany.subStat;

    if (mainStat?.attr) {
      applyPermyriadBag(bag, mainStat.attr, mainStat.value);
    }
    if (subStat?.attr) {
      const scale =
        subStat.refineScales[String(build.epiphanySubRefine ?? 0)] ??
        subStat.refineScales['0'] ??
        10000;
      applyPermyriadBag(bag, subStat.attr, (subStat.baseValue * scale) / 10000);
    }
    if (build.includeEpiphanyPassive) {
      for (const [k, v] of Object.entries(epiphany.parsedStats)) {
        applyPermyriadBag(bag, k, v);
      }
    }

    // Apply all 4 Ending Effect slots (each slot has 1..maxPips pips -> 1..3 for Skill Lv, 1..5 for stats)
    for (const slot of build.endingEffects || []) {
      if (!slot || !slot.enchantId) continue;
      const ench = enchantsCatalog.find((e) => e.id === slot.enchantId);
      if (!ench) continue;
      const maxPips = Math.max(1, Object.keys(ench.factors || {}).length || 5);
      const pips = Math.max(1, Math.min(maxPips, Math.round(slot.pips || 1)));
      const fac = ench.factors[String(pips - 1)] ?? pips * 10000;
      if (ench.kind === 'skillLevel') {
        const lvGain = Math.round((ench.baseValue * fac) / 10000);
        for (const st of ench.skillTypes) {
          bonusSkillLevels[st] = (bonusSkillLevels[st] || 0) + lvGain;
        }
      } else {
        applyPermyriadBag(bag, ench.attr, (ench.baseValue * fac) / 10000);
      }
    }
  }

  // Sub-Equipment (4 individual slots: Head, Neck, Secondary Weapon, Accessory) + 4/4 Set Effect
  const slots = build.subEquipment || [];
  let equippedPiecesCount = 0;
  for (let idx = 0; idx < 4; idx++) {
    const slotCfg = slots[idx];
    if (!slotCfg || !slotCfg.suitId) continue;
    const suitObj = suitsCatalog.find((s) => s.id === slotCfg.suitId);
    if (!suitObj) continue;
    const piece = suitObj.pieces?.find((p) => p.slot === idx + 1);
    if (!piece) continue;
    equippedPiecesCount++;
    const { mainAttr, mainValueRaw, subAttr, subValue } = getSubEquipmentPieceStats(
      piece,
      slotCfg,
      meta
    );
    if (mainAttr && mainValueRaw) {
      applyPermyriadBag(bag, mainAttr, mainValueRaw);
    }
    if (subAttr && subValue) {
      applyPermyriadBag(bag, subAttr, subValue);
    }
  }

  // Activate 4/4 Set Effect when all 4 slots belong to the same Suit
  const activeFourPcSuitId =
    equippedPiecesCount > 0 ? getActiveFourPieceSuitId(slots) : build.suitId;
  if (activeFourPcSuitId !== null && build.includeSuitPassive) {
    const activeSuit = suitsCatalog.find((s) => s.id === activeFourPcSuitId);
    if (activeSuit) {
      for (const [k, v] of Object.entries(activeSuit.parsedStats)) {
        // Cogs of the City (Suit #6): +8.4% Break DMG (Unstunned) only applies when Break Exploit >= 500
        if (activeSuit.id === 6 && k === 'ATK_NonBreakDamage') continue;
        applyPermyriadBag(bag, k, v);
      }
    }
  }

  // Evaluate Break Exploit threshold passives dynamically after all Break Exploit sources are summed
  const totalBreakExploit = bag.ATK_Pursue_BreakDEF || 0;
  if (activeFourPcSuitId === 6 && build.includeSuitPassive && totalBreakExploit >= 500) {
    // Cogs of the City 4/4: >= 500 Break Exploit -> +8.4% Break DMG (Unstunned)
    applyPermyriadBag(bag, 'ATK_NonBreakDamage', 840);
  }
  if (epiphany && build.includeEpiphanyPassive) {
    if (epiphany.id === 6 && totalBreakExploit > 300) {
      // Bloodline Feud: > 300 Break Exploit -> +0.24% Resonance CRIT DMG per point, up to +19.2%
      applyPermyriadBag(
        bag,
        'ATK_Abn_CriticalDamage',
        Math.min((totalBreakExploit - 300) * 24, 1920)
      );
    } else if (epiphany.id === 2 && totalBreakExploit > 180) {
      // Resurrected Monstrosity: > 180 Break Exploit -> +0.12% CRIT Rate per point, up to +9.6%
      applyPermyriadBag(
        bag,
        'ATK_CriticalChance',
        Math.min((totalBreakExploit - 180) * 12, 960)
      );
    }
  }

  // Reactor Catalysts (up to 3 slots per character)
  let chargeCritDmgBonus = 0;
  let catalystEnemyDmgTaken = 0;
  const catSlots = build.catalysts || [];
  if (catSlots.length > 0 && catalystsCatalog.length > 0) {
    const catMap = new Map(catalystsCatalog.map((c) => [c.id, c]));
    const activeTeamCatIds = new Set(
      activeTeamBuffs
        .map((b) => b.catalystId)
        .filter((id): id is number => id !== undefined)
    );
    const equippedCatIds = new Set(
      catSlots
        .map((s) => s?.catalystId)
        .filter((id): id is number => id !== null && id !== undefined)
    );
    const appliedCatIds = new Set<number>();

    for (const slot of catSlots) {
      if (!slot || !slot.active || slot.catalystId === null) continue;
      if (appliedCatIds.has(slot.catalystId)) continue;
      const cat = catMap.get(slot.catalystId);
      if (!cat) continue;
      // Avoid double-counting team/enemy Catalysts already supplied via activeTeamBuffs
      if ((cat.scope === 'team' || cat.scope === 'enemy') && activeTeamCatIds.has(cat.id)) {
        continue;
      }
      appliedCatIds.add(cat.id);

      // Static catalyst stats
      for (const [k, v] of Object.entries(cat.stats || {})) {
        applyPermyriadBag(bag, k, v);
      }

      // Dual-mode catalyst stats (e.g., Limestone Compression vs Internal Combustion, Hexogen Detonator vs Misfire)
      if (cat.modes && cat.modes.length > 0) {
        const chosenMode =
          cat.modes.find((m) => m.id === (slot.mode || 'primary')) ?? cat.modes[0];
        for (const [k, v] of Object.entries(chosenMode.stats || {})) {
          applyPermyriadBag(bag, k, v);
        }
      }

      // Stackable catalyst stats (e.g., Tiger's Eye Predation, Golden Topaz Stardust, Wolframite Devotion)
      if (cat.stackConfig) {
        const stacks = getEffectiveCatalystStacks(cat, slot, equippedCatIds);
        const totalRaw = stacks * cat.stackConfig.perStackValue;
        if (
          cat.stackConfig.attackTypes?.includes('ChargeAttack') &&
          cat.stackConfig.perStackAttr === 'ATK_CriticalDamage'
        ) {
          chargeCritDmgBonus += totalRaw / 10000;
        } else {
          applyPermyriadBag(bag, cat.stackConfig.perStackAttr, totalRaw);
        }
      }

      // Enemy damage taken debuff (Asphaltnium Trauma: +3% DMG taken)
      if (cat.enemyDmgTakenPct) {
        catalystEnemyDmgTaken += cat.enemyDmgTakenPct / 100;
      }
    }
  }

  // OutsideAttributeData.lua L816-820:
  // BaseValue_NoRatio = floor(base_float)
  // ExtraValue_NoRatio = floor(base_float * multi + add_float)
  // Value_NoRatio = BaseValue_NoRatio + ExtraValue_NoRatio
  const totalBaseHpRaw = charBaseHpRaw + motiveBaseHpRaw;
  const totalBaseAtkRaw = charBaseAtkRaw + motiveBaseAtkRaw;
  const totalBaseDefRaw = charBaseDefRaw;

  const totalBaseHp = Math.floor(totalBaseHpRaw);
  const totalBaseAtk = Math.floor(totalBaseAtkRaw);
  const totalBaseDef = Math.floor(totalBaseDefRaw);

  const atkPct =
    (bag.ATK_Multi || 0) / 10000 + (build.subAtkPct + build.buffAtkPct + tb.atkPct) / 100;
  const hpPct = (bag.MAXHP_Multi || 0) / 10000 + build.subHpPct / 100;
  const defPct = (bag.DEF_Multi || 0) / 10000 + build.subDefPct / 100;

  const flatAtk = (bag.ATK_Add || 0) + build.subFlatAtk;
  const flatHp = (bag.MAXHP_Add || 0) + build.subFlatHp;
  const flatDef = (bag.DEF_Add || 0) + build.subFlatDef;

  const extraAtk = Math.floor(totalBaseAtkRaw * atkPct + flatAtk);
  const extraHp = Math.floor(totalBaseHpRaw * hpPct + flatHp);
  const extraDef = Math.floor(totalBaseDefRaw * defPct + flatDef);

  const calcFinalAtk = totalBaseAtk + extraAtk;
  const calcFinalHp = totalBaseHp + extraHp;
  const calcFinalDef = totalBaseDef + extraDef;

  const parsedOvAtk = build.overrideAtk.trim() !== '' ? Number(build.overrideAtk) : NaN;
  const parsedOvHp = build.overrideHp.trim() !== '' ? Number(build.overrideHp) : NaN;
  const parsedOvDef = build.overrideDef.trim() !== '' ? Number(build.overrideDef) : NaN;
  const parsedOvCr = build.overrideCritRate.trim() !== '' ? Number(build.overrideCritRate) : NaN;
  const parsedOvCd = build.overrideCritDmg.trim() !== '' ? Number(build.overrideCritDmg) : NaN;
  const parsedOvAbnCr =
    (build.overrideAbnCritRate ?? '').trim() !== '' ? Number(build.overrideAbnCritRate) : NaN;
  const parsedOvAbnCd =
    (build.overrideAbnCritDmg ?? '').trim() !== '' ? Number(build.overrideAbnCritDmg) : NaN;

  const finalAtk = Number.isFinite(parsedOvAtk) ? parsedOvAtk : calcFinalAtk;
  const finalHp = Number.isFinite(parsedOvHp) ? parsedOvHp : calcFinalHp;
  const finalDef = Number.isFinite(parsedOvDef) ? parsedOvDef : calcFinalDef;

  const rawCritRate =
    (bag.ATK_CriticalChance || 0) / 10000 +
    (build.subCritRate + build.buffCritRate + tb.critRate) / 100;
  const rawCritDmg =
    (bag.ATK_CriticalDamage || 0) / 10000 +
    (build.subCritDmg + build.buffCritDmg + tb.critDmg) / 100;

  const critRate = Number.isFinite(parsedOvCr) ? parsedOvCr / 100 : rawCritRate;
  const critDmg = Number.isFinite(parsedOvCd) ? parsedOvCd / 100 : rawCritDmg;

  const rawAbnCritRate =
    (bag.ATK_Abn_CriticalChance || 0) / 10000 +
    ((build.subAbnCritRate || 0) + (build.buffAbnCritRate || 0) + tb.abnCritRate) / 100;
  const rawAbnCritDmg =
    (bag.ATK_Abn_CriticalDamage || 0) / 10000 +
    ((build.subAbnCritDmg || 0) + (build.buffAbnCritDmg || 0) + tb.abnCritDmg) / 100;

  const abnCritRate = Number.isFinite(parsedOvAbnCr) ? parsedOvAbnCr / 100 : rawAbnCritRate;
  const abnCritDmg = Number.isFinite(parsedOvAbnCd) ? parsedOvAbnCd / 100 : rawAbnCritDmg;
  const enemyDmgTakenBonus = catalystEnemyDmgTaken + tb.enemyDmgTaken / 100;

  const elementDmg: Record<ElementKey, number> = {
    Fire: (bag.ATK_FireDamage_Add_Rate || 0) / 10000,
    Ice: (bag.ATK_IceDamage_Add_Rate || 0) / 10000,
    Thunder: (bag.ATK_ThunderDamage_Add_Rate || 0) / 10000,
    Gravity: (bag.ATK_GravityDamage_Add_Rate || 0) / 10000,
    Radiation: (bag.ATK_RadiationDamage_Add_Rate || 0) / 10000,
    Silver: (bag.ATK_SilverDamage_Add_Rate || 0) / 10000,
    BlackIron: (bag.ATK_BlackIronDamage_Add_Rate || 0) / 10000,
  };
  // Apply manual sub-equipment + team Elemental DMG% to the character's primary element
  elementDmg[char.elementKey] += (build.subElemDmg + tb.elemDmg) / 100;

  const rawIg = bag.ATK_IgnoreTargetDefence || 0;
  const igFromBag = rawIg <= 100 ? rawIg / 100 : rawIg / 10000;
  const ignoreDef = Math.min(1, Math.max(0, igFromBag + build.subIgnoreDef / 100));

  return {
    charLevel: build.charLevel,
    charBaseAtk,
    charBaseHp,
    charBaseDef,
    motiveBaseAtk,
    motiveBaseHp,
    totalBaseAtk,
    totalBaseHp,
    totalBaseDef,
    atkPct,
    hpPct,
    defPct,
    flatAtk,
    flatHp,
    flatDef,
    finalAtk,
    finalHp,
    finalDef,
    critRate,
    critDmg,
    chargeCritDmgBonus,
    abnCritRate,
    abnCritDmg,
    enemyDmgTakenBonus,
    allDmg:
      (bag.ATK_Damage_Add_Rate || 0) / 10000 +
      (build.subAllDmg + build.buffDmgBonus + tb.allDmg) / 100,
    allElemDmg: (bag.ATK_ElementDamage_Add_Rate || 0) / 10000,
    elementDmg,
    basicDmg: (bag.ATK_BasicAttackDamage_Add_Rate || 0) / 10000,
    chargeDmg: (bag.ATK_ChargedAttackDamage_Add_Rate || 0) / 10000,
    selfSkillDmg: (bag.ATK_SelfSkillDamage_Add_Rate || 0) / 10000,
    chainSkillDmg: (bag.ATK_ChainSkillDamage_Add_Rate || 0) / 10000,
    execDmg: (bag.ATK_ExecutionDamage_Add_Rate || 0) / 10000,
    ultDmg: (bag.ATK_UltimateDamage_Add_Rate || 0) / 10000,
    skillDmg: build.subSkillDmg / 100,
    nonBreakDmg: (bag.ATK_NonBreakDamage || 0) / 10000 + build.subNonBreakDmg / 100,
    finalDmg:
      (bag.ATK_FinalDamage_Add_Rate || 0) / 10000 +
      (build.subFinalDmg + build.buffFinalDmg + tb.finalDmg) / 100,
    finalFlatAdd: bag.ATK_FinalDamage_Add_Value || 0,
    bonusSkillLevels,
    basicMvBonus: (bag.ATK_BasicAttack_Add_Rate || 0) / 10000,
    chargeMvBonus: (bag.ATK_ChargedAttack_Add_Rate || 0) / 10000,
    execMvBonus: (bag.ATK_Execution_Add_Rate || 0) / 10000,
    ultMvBonus: (bag.ATK_Ultimate_Add_Rate || 0) / 10000,
    globalMvBonus: build.buffSkillMvBonus / 100,
    ignoreDef,
    healBonus: (bag.ATK_Heal_Add_Rate || 0) / 10000,
    pursueBreakDef: bag.ATK_Pursue_BreakDEF || 0,
    liquidAbsorbRate: (bag.Liquid_AbsorbRate || 10000) / 10000,
  };
}

export interface HitLike {
  calType: string;
  attackType: string;
  element: ElementKey;
  sourceAttr: string;
  scales: number[];
  adds: number[];
}

export interface ComboPreset {
  id: string;
  label: string;
  shortLabel: string;
  skillId: number;
  skillName: string;
  methodIds: number[];
}

export function getCharacterBasicCombo(char: CharacterDef): ComboPreset | null {
  const s1 = char.skills.find((s) => s.type === 1) ?? char.skills[0];
  if (!s1) return null;
  const numbered = s1.methods.filter(
    (m) =>
      /^\d+(?:st|nd|rd|th)-strike\s+dmg$/i.test(m.name.trim()) ||
      /^strike\s+\d+\s+dmg$/i.test(m.name.trim())
  );
  if (numbered.length === 0) return null;
  return {
    id: `basic-1-${numbered.length}`,
    label: `Basic Attack Combo (1–${numbered.length})`,
    shortLabel: `Basic 1–${numbered.length}`,
    skillId: s1.id,
    skillName: s1.name,
    methodIds: numbered.map((m) => m.id),
  };
}

export function getCharacterExtraCombos(char: CharacterDef): ComboPreset[] {
  const combos: ComboPreset[] = [];
  const s1 = char.skills.find((s) => s.type === 1);
  if (s1) {
    const quenched = s1.methods.filter((m) => /^quenched\s+ba\d+/i.test(m.name.trim()));
    if (quenched.length >= 2) {
      combos.push({
        id: `quenched-1-${quenched.length}`,
        label: `Quenched Basic Combo (1–${quenched.length})`,
        shortLabel: `Quenched 1–${quenched.length}`,
        skillId: s1.id,
        skillName: s1.name,
        methodIds: quenched.map((m) => m.id),
      });
    }
    const chargedChain = s1.methods.filter((m) =>
      /^charged\s+attack\s+strike\s+\d+/i.test(m.name.trim())
    );
    if (chargedChain.length >= 2) {
      combos.push({
        id: `charged-chain-1-${chargedChain.length}`,
        label: `Charged Attack Chain (1–${chargedChain.length})`,
        shortLabel: `Charged 1–${chargedChain.length}`,
        skillId: s1.id,
        skillName: s1.name,
        methodIds: chargedChain.map((m) => m.id),
      });
    }
    const whirling = s1.methods.filter((m) => /^whirling\s+strike:/i.test(m.name.trim()));
    if (whirling.length >= 2) {
      combos.push({
        id: `whirling-1-${whirling.length}`,
        label: `Whirling Strike Combo (1–${whirling.length})`,
        shortLabel: `Whirling 1–${whirling.length}`,
        skillId: s1.id,
        skillName: s1.name,
        methodIds: whirling.map((m) => m.id),
      });
    }
  }

  const s2 = char.skills.find((s) => s.type === 2);
  if (s2) {
    const pressChain = s2.methods.filter((m) =>
      /press\s+skill.*\d+(?:st|nd|rd|th)|strike\s+\d+/i.test(m.name)
    );
    if (pressChain.length >= 2) {
      combos.push({
        id: `skill-chain-1-${pressChain.length}`,
        label: `Press Skill Chain (1–${pressChain.length})`,
        shortLabel: `Skill Chain 1–${pressChain.length}`,
        skillId: s2.id,
        skillName: s2.name,
        methodIds: pressChain.map((m) => m.id),
      });
    }
  }

  return combos;
}

/**
 * Auto-calculates the enemy Vulnerability / Execution Multiplier (DEF_Pursue_BreakDEF, 1.00x -> 1.50x cap)
 * from the attacker's Break Exploit (ATK_Pursue_BreakDEF) and break progress (0..1).
 * - Non-Breaker baseline (100 Break Exploit) stays at 1.00x (verified on live 60fps Punk Boss footage).
 * - Scales linearly to the 1.50x (150%) hard cap at >= 500 Break Exploit (c_battleattributetable #1168).
 */
export function computeAutoVulnerabilityMult(pursueBreakDef: number, progress = 1): number {
  const be = Math.max(0, pursueBreakDef || 0);
  const fullBonus = Math.min(0.5, Math.max(0, (be - 100) / 800));
  const clampedProgress = Math.min(1, Math.max(0, progress));
  return 1 + fullBonus * clampedProgress;
}

export function calculateHitDamage(
  hit: HitLike,
  skillLevel: number,
  stats: ComputedStats,
  enemy: EnemyDef,
  enemyState: EnemyState,
  meta: GameMeta,
  formula: FormulaConfig,
  vulnMultOverride?: number
): DamageResult {
  const lvIdx = Math.max(0, Math.min(hit.scales.length - 1, Math.round(skillLevel) - 1));
  const mv = hit.scales[lvIdx] ?? 0;
  const flatAdd = hit.adds[lvIdx] ?? 0;

  let scalingStatValue = stats.finalAtk;
  let scalingStatLabel = 'ATK';
  if (hit.sourceAttr === 'Causer_MAXHP') {
    scalingStatValue = stats.finalHp;
    scalingStatLabel = 'HP';
  } else if (hit.sourceAttr === 'Causer_DEF') {
    scalingStatValue = stats.finalDef;
    scalingStatLabel = 'DEF';
  } else if (hit.sourceAttr === 'Target_MAXHP') {
    scalingStatValue = enemyState.customHp > 0 ? enemyState.customHp : getEnemyHpAtLevel(meta, enemy, enemyState.level);
    scalingStatLabel = 'Target HP';
  }

  let mvBonus = stats.globalMvBonus;
  if (hit.attackType === 'BasicAttack') mvBonus += stats.basicMvBonus;
  else if (hit.attackType === 'ChargeAttack') mvBonus += stats.chargeMvBonus;
  else if (hit.attackType === 'Execution') mvBonus += stats.execMvBonus;
  else if (hit.attackType === 'Ultimate') mvBonus += stats.ultMvBonus;

  const baseHit = scalingStatValue * mv * (1 + mvBonus) + flatAdd;

  const isHeal = hit.calType === 'Heal';
  const isTruth = hit.calType === 'Truth_Damage';
  const isExecution = hit.attackType === 'Execution' || hit.calType === 'Pursue_Damage';
  const isAbn =
    hit.calType === 'AbnElement_Damage' ||
    hit.calType === 'AbnElement_Dot_Damage' ||
    hit.attackType === 'AbnAttack';

  const autoStunVulnMult = computeAutoVulnerabilityMult(stats.pursueBreakDef, 1);

  if (isHeal) {
    const healMult = 1 + stats.healBonus;
    const totalHeal = baseHit * healMult;
    return {
      isHeal: true,
      isTruth: false,
      isAbn: false,
      isExecution: false,
      nonCrit: totalHeal,
      crit: totalHeal,
      avg: totalHeal,
      mv,
      flatAdd,
      scalingStatLabel,
      scalingStatValue,
      mvBonus,
      baseHit,
      dmgBonusMult: healMult,
      enemyDef: 0,
      effDef: 0,
      usedDefK: 0,
      defMult: 1,
      baseRes: 0,
      effRes: 0,
      resMult: 1,
      unstunDr: 0,
      unstunMult: 1,
      enemyDmgTakenMult: 1,
      vulnMult: 1,
      autoStunVulnMult,
      finalMult: 1,
      usedCritRate: 0,
      usedCritDmg: 0,
    };
  }

  // Skill-type DMG bonus
  let skillTypeDmg = stats.skillDmg;
  if (hit.attackType === 'BasicAttack') skillTypeDmg += stats.basicDmg;
  else if (hit.attackType === 'ChargeAttack') skillTypeDmg += stats.chargeDmg;
  else if (hit.attackType === 'SelfSkill') skillTypeDmg += stats.selfSkillDmg;
  else if (hit.attackType === 'ChainSkill') skillTypeDmg += stats.chainSkillDmg;
  else if (hit.attackType === 'Execution') skillTypeDmg += stats.execDmg;
  else if (hit.attackType === 'Ultimate') skillTypeDmg += stats.ultDmg;

  const elemDmg = stats.allElemDmg + (stats.elementDmg[hit.element] ?? 0);
  const nonBreak = enemyState.isStunned ? 0 : stats.nonBreakDmg;
  const dmgBonusMult = Math.max(0.05, 1 + stats.allDmg + elemDmg + skillTypeDmg + nonBreak);

  // Defense Multiplier
  const ovDef = enemyState.customDefOverride.trim() !== '' ? Number(enemyState.customDefOverride) : NaN;
  const enemyDef = Number.isFinite(ovDef) ? ovDef : getEnemyDefAtLevel(meta, enemy, enemyState.level);
  const defShred = Math.min(1, Math.max(0, enemyState.defShredPct / 100));
  const effDef = isTruth ? 0 : Math.max(0, enemyDef * (1 - defShred) * (1 - stats.ignoreDef));
  // Verified against live Lv.41 Punk Boss (DEF = 100 + 5*EnemyLv) & Lv.60 Ashley:
  // K(CharLv) = 100 + 5 * CharLv -> exact 50% DEF mult when CharLv == EnemyLv
  const usedDefK =
    formula.defFormulaMode === 'fixed'
      ? Math.max(1, formula.defK || 400)
      : 100 + 5 * (stats.charLevel || 80);
  const defMult = isTruth ? 1 : usedDefK / (usedDefK + effDef);

  // Resistance Multiplier
  const ovRes = enemyState.customResOverride.trim() !== '' ? Number(enemyState.customResOverride) : NaN;
  const baseRes = Number.isFinite(ovRes)
    ? ovRes / 100
    : (enemy.resistances[hit.element] ?? 0);
  const effRes = isTruth ? 0 : baseRes - enemyState.resShredPct / 100;
  let resMult = 1;
  if (!isTruth) {
    if (baseRes >= 9.9) {
      resMult = 0;
    } else if (effRes < 0 && formula.halveNegativeRes) {
      resMult = 1 - effRes / 2;
    } else {
      resMult = Math.max(0, 1 - effRes);
    }
  }

  // Unstunned DR Multiplier
  const ovUnstun =
    enemyState.customUnstunDrOverride.trim() !== ''
      ? Number(enemyState.customUnstunDrOverride)
      : NaN;
  const rawUnstun = Number.isFinite(ovUnstun) ? ovUnstun / 100 : enemy.unstunDr;
  const unstunDr = enemyState.isStunned || isTruth ? 0 : Math.max(0, Math.min(0.99, rawUnstun));
  const unstunMult = 1 - unstunDr;

  // Auto-calculated Vulnerability / Execution Multiplier (1.00x -> 1.50x cap when Stunned)
  const vulnMult =
    !isExecution || isTruth
      ? 1
      : vulnMultOverride !== undefined
      ? Math.min(1.5, Math.max(1, vulnMultOverride))
      : enemyState.isStunned
      ? autoStunVulnMult
      : 1;

  // Enemy Damage Taken debuff multiplier (e.g., Asphaltnium Trauma: DEF_Damage_Sub_Rate -3% -> 1.03x)
  const enemyDmgTakenMult = isTruth
    ? 1
    : Math.max(0.05, 1 + (stats.enemyDmgTakenBonus || 0));

  // Final Damage Multiplier × Casual Mode Assist Rate (s_CSM_BC_AdaptiveDifficultySystem.lua L206-223)
  const assistRate =
    1 - (formula.parryAssist ? 0.04 : 0) - (formula.attackAssist ? 0.04 : 0);
  const finalMult = Math.max(0, (1 + stats.finalDmg) * assistRate);

  const usedCritRate = Math.min(1, Math.max(0, isAbn ? stats.abnCritRate : stats.critRate));
  const extraChargeCd =
    !isAbn && hit.attackType === 'ChargeAttack' ? stats.chargeCritDmgBonus || 0 : 0;
  const usedCritDmg = Math.max(0, (isAbn ? stats.abnCritDmg : stats.critDmg) + extraChargeCd);

  const nonCrit = Math.max(
    0,
    baseHit *
      dmgBonusMult *
      defMult *
      resMult *
      unstunMult *
      enemyDmgTakenMult *
      vulnMult *
      finalMult +
      stats.finalFlatAdd
  );
  const crit = nonCrit * (1 + usedCritDmg);
  const avg = nonCrit * (1 + usedCritRate * usedCritDmg);

  return {
    isHeal: false,
    isTruth,
    isAbn,
    isExecution,
    nonCrit,
    crit,
    avg,
    mv,
    flatAdd,
    scalingStatLabel,
    scalingStatValue,
    mvBonus,
    baseHit,
    dmgBonusMult,
    enemyDef,
    effDef,
    usedDefK,
    defMult,
    baseRes,
    effRes,
    resMult,
    unstunDr,
    unstunMult,
    enemyDmgTakenMult,
    vulnMult,
    autoStunVulnMult,
    finalMult,
    usedCritRate,
    usedCritDmg,
  };
}

export function computeMethodSubHits(
  method: SkillMethod,
  skill: SkillDef,
  skillLevel: number,
  stats: ComputedStats,
  enemy: EnemyDef,
  enemyState: EnemyState,
  meta: GameMeta,
  formula: FormulaConfig,
  critOnlyStats?: ComputedStats,
  vulnMultOverride?: number
): SubHitBreakdown[] {
  if (method.hitCount <= 1 && (method.matchedDamageIds?.length ?? 0) <= 1) {
    return [];
  }

  const out: SubHitBreakdown[] = [];
  if (method.matchedDamageIds && method.matchedDamageIds.length > 0) {
    for (const entry of method.matchedDamageIds) {
      const rawHit = skill.hits.find((h) => h.id === entry.damageId);
      if (!rawHit) continue;
      const r = calculateHitDamage(
        rawHit,
        skillLevel,
        stats,
        enemy,
        enemyState,
        meta,
        formula,
        vulnMultOverride
      );
      let critVal = r.crit;
      let avgVal = r.avg;
      if (critOnlyStats && !r.isHeal) {
        const cr = calculateHitDamage(
          rawHit,
          skillLevel,
          critOnlyStats,
          enemy,
          enemyState,
          meta,
          formula,
          vulnMultOverride
        );
        critVal = cr.crit;
        avgVal = r.nonCrit * (1 - r.usedCritRate) + critVal * r.usedCritRate;
      }
      out.push({
        damageId: entry.damageId,
        count: entry.count,
        mv: r.mv,
        nonCrit: r.nonCrit,
        crit: critVal,
        avg: avgVal,
      });
    }
  }

  if (out.length === 0 && method.hitCount > 1) {
    // Fallback: split evenly across hitCount
    const r = calculateHitDamage(
      method,
      skillLevel,
      stats,
      enemy,
      enemyState,
      meta,
      formula,
      vulnMultOverride
    );
    let critVal = r.crit;
    let avgVal = r.avg;
    if (critOnlyStats && !r.isHeal) {
      const cr = calculateHitDamage(
        method,
        skillLevel,
        critOnlyStats,
        enemy,
        enemyState,
        meta,
        formula,
        vulnMultOverride
      );
      critVal = cr.crit;
      avgVal = r.nonCrit * (1 - r.usedCritRate) + critVal * r.usedCritRate;
    }
    out.push({
      damageId: 0,
      count: method.hitCount,
      mv: r.mv / method.hitCount,
      nonCrit: r.nonCrit / method.hitCount,
      crit: critVal / method.hitCount,
      avg: avgVal / method.hitCount,
    });
  }

  return out;
}
