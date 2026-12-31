import type {
  BuildConfig,
  CatalystDef,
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
  SubHitBreakdown,
  SubSuitDef,
  TeamBuffDef,
} from '../types';
import {
  calculateHitDamage,
  computeAutoVulnerabilityMult,
  computeCharacterStats,
  computeMethodSubHits,
  getActiveFourPieceSuitId,
  type HitLike,
} from './damageCalculator';
import { getMoveFrameTiming } from './frameData';

export interface RotationEntryInput {
  uid: string;
  skillId: number; // -1 for Elemental Resonance
  skillName: string;
  label: string;
  isRawHit: boolean;
  isResonance?: boolean;
  itemId: number;
  count: number;
}

export const RESONANCE_GAUGE_THRESHOLD = 1000;

export interface AutoResonanceProc {
  name: string;
  label: string;
  count: number;
  nonCrit: number;
  crit: number;
  avg: number;
  result: DamageResult;
}

export interface SimulatedStepResult {
  item: RotationEntryInput;
  lv: number;
  subNonCrit: number;
  subCrit: number;
  subAvg: number;
  stun: number;
  stagger: number;
  durationSec: number;
  activeBuffs: string[];
  subHits: SubHitBreakdown[];
  resBuildupAdded: number;
  resGaugeAfterPct: number;
  autoResonanceProc: AutoResonanceProc | null;
  lastHitResult: DamageResult | null;
}

export interface RotationSimulationOutput {
  entries: SimulatedStepResult[];
  totalNonCrit: number;
  totalCrit: number;
  totalAvg: number;
  totalStun: number;
  totalStagger: number;
  totalDurationSec: number;
  totalDps: number;
  totalCritDps: number;
  breakProgressPct: number;
  simulatedVulnMult: number;
  autoResonanceCount: number;
  autoResonanceName: string;
  autoResonanceNonCrit: number;
  autoResonanceCrit: number;
  autoResonanceAvg: number;
  resGaugeEndPct: number;
}

interface DynamicBuffDeltas {
  atkPct: number;
  critRate: number;
  critDmg: number;
  abnCritRate: number;
  abnCritDmg: number;
  allDmg: number;
  elemDmg: Partial<Record<ElementKey, number>>;
  basicDmg: number;
  chargeDmg: number;
  selfSkillDmg: number;
  chainSkillDmg: number;
  ultDmg: number;
  nonBreakDmg: number;
  finalDmg: number;
  pursueBreakDef: number;
  critOnlyElemDmg: Partial<Record<ElementKey, number>>; // e.g., Cinderella Miracle Fade (+24% Ignis on CRITs)
}

function emptyDeltas(): DynamicBuffDeltas {
  return {
    atkPct: 0,
    critRate: 0,
    critDmg: 0,
    abnCritRate: 0,
    abnCritDmg: 0,
    allDmg: 0,
    elemDmg: {},
    basicDmg: 0,
    chargeDmg: 0,
    selfSkillDmg: 0,
    chainSkillDmg: 0,
    ultDmg: 0,
    nonBreakDmg: 0,
    finalDmg: 0,
    pursueBreakDef: 0,
    critOnlyElemDmg: {},
  };
}

function addStatToDeltas(d: DynamicBuffDeltas, attr: string, rawPermyriad: number) {
  const frac = rawPermyriad / 10000;
  switch (attr) {
    case 'ATK_Multi':
      d.atkPct += frac;
      break;
    case 'ATK_CriticalChance':
      d.critRate += frac;
      break;
    case 'ATK_CriticalDamage':
      d.critDmg += frac;
      break;
    case 'ATK_Abn_CriticalChance':
      d.abnCritRate += frac;
      break;
    case 'ATK_Abn_CriticalDamage':
      d.abnCritDmg += frac;
      break;
    case 'ATK_Damage_Add_Rate':
    case 'ATK_ElementDamage_Add_Rate':
      d.allDmg += frac;
      break;
    case 'ATK_FireDamage_Add_Rate':
      d.elemDmg.Fire = (d.elemDmg.Fire || 0) + frac;
      break;
    case 'ATK_IceDamage_Add_Rate':
      d.elemDmg.Ice = (d.elemDmg.Ice || 0) + frac;
      break;
    case 'ATK_ThunderDamage_Add_Rate':
      d.elemDmg.Thunder = (d.elemDmg.Thunder || 0) + frac;
      break;
    case 'ATK_GravityDamage_Add_Rate':
      d.elemDmg.Gravity = (d.elemDmg.Gravity || 0) + frac;
      break;
    case 'ATK_RadiationDamage_Add_Rate':
      d.elemDmg.Radiation = (d.elemDmg.Radiation || 0) + frac;
      break;
    case 'ATK_SilverDamage_Add_Rate':
      d.elemDmg.Silver = (d.elemDmg.Silver || 0) + frac;
      break;
    case 'ATK_BlackIronDamage_Add_Rate':
      d.elemDmg.BlackIron = (d.elemDmg.BlackIron || 0) + frac;
      break;
    case 'ATK_BasicAttackDamage_Add_Rate':
      d.basicDmg += frac;
      break;
    case 'ATK_ChargedAttackDamage_Add_Rate':
      d.chargeDmg += frac;
      break;
    case 'ATK_SelfSkillDamage_Add_Rate':
      d.selfSkillDmg += frac;
      break;
    case 'ATK_ChainSkillDamage_Add_Rate':
      d.chainSkillDmg += frac;
      break;
    case 'ATK_UltimateDamage_Add_Rate':
      d.ultDmg += frac;
      break;
    case 'ATK_NonBreakDamage':
      d.nonBreakDmg += frac;
      break;
    case 'ATK_FinalDamage_Add_Rate':
      d.finalDmg += frac;
      break;
    case 'ATK_Pursue_BreakDEF':
      d.pursueBreakDef += rawPermyriad;
      break;
  }
}

function applyDeltasToStats(base: ComputedStats, d: DynamicBuffDeltas): ComputedStats {
  const newAtkPct = base.atkPct + d.atkPct;
  // Recompute finalAtk cleanly when dynamic ATK% changes (preserving overrides if user set one)
  const extraAtkDelta = Math.floor(base.totalBaseAtk * d.atkPct);
  const newFinalAtk = base.finalAtk + extraAtkDelta;

  return {
    ...base,
    atkPct: newAtkPct,
    finalAtk: newFinalAtk,
    critRate: base.critRate + d.critRate,
    critDmg: base.critDmg + d.critDmg,
    abnCritRate: base.abnCritRate + d.abnCritRate,
    abnCritDmg: base.abnCritDmg + d.abnCritDmg,
    allDmg: base.allDmg + d.allDmg,
    elementDmg: {
      Fire: base.elementDmg.Fire + (d.elemDmg.Fire || 0),
      Ice: base.elementDmg.Ice + (d.elemDmg.Ice || 0),
      Thunder: base.elementDmg.Thunder + (d.elemDmg.Thunder || 0),
      Gravity: base.elementDmg.Gravity + (d.elemDmg.Gravity || 0),
      Radiation: base.elementDmg.Radiation + (d.elemDmg.Radiation || 0),
      Silver: base.elementDmg.Silver + (d.elemDmg.Silver || 0),
      BlackIron: base.elementDmg.BlackIron + (d.elemDmg.BlackIron || 0),
    },
    basicDmg: base.basicDmg + d.basicDmg,
    chargeDmg: base.chargeDmg + d.chargeDmg,
    selfSkillDmg: base.selfSkillDmg + d.selfSkillDmg,
    chainSkillDmg: base.chainSkillDmg + d.chainSkillDmg,
    ultDmg: base.ultDmg + d.ultDmg,
    nonBreakDmg: base.nonBreakDmg + d.nonBreakDmg,
    finalDmg: base.finalDmg + d.finalDmg,
    pursueBreakDef: base.pursueBreakDef + d.pursueBreakDef,
  };
}

function detectGenericTrigger(desc: string): 'ultimate' | 'tactical' | 'skill' | 'charged' | 'basic' | 'always' {
  const low = desc.toLowerCase();
  if (/unleash(?:ing|es)?\s+(?:an|their)?\s*ultimate|using\s+(?:an|their)?\s*ultimate|after\s+(?:an|using\s+an?)\s*ultimate|ultimate\s+dmg/.test(low)) {
    return 'ultimate';
  }
  if (/tactical\s+assault/.test(low)) return 'tactical';
  if (/charged\s+attack/.test(low)) return 'charged';
  if (/(?:using|uses|hitting.*with)\s+(?:a|their)?\s*skill|each\s+skill\s+use/.test(low)) return 'skill';
  if (/basic\s+attack/.test(low)) return 'basic';
  return 'always';
}

function detectMaxStacks(desc: string): number {
  const m = desc.match(/(?:stack(?:s|ing)?\s+up\s+to|up\s+to)\s+(\d+)\s*(?:times|stacks?)/i);
  if (m) {
    const n = Number(m[1]);
    if (n >= 2 && n <= 15) return n;
  }
  return 1;
}

/**
 * Simulates a full rotation step-by-step, dynamically applying stacking & triggered buffs
 * from the equipped Motive, Epiphany, 4/4 Suit, and Character Passive Skill based on the
 * actual sequence of attacks in the rotation.
 */
export function simulateRotation(params: {
  character: CharacterDef;
  build: BuildConfig;
  meta: GameMeta;
  motive: MotiveDef | null;
  epiphany: EpiphanyDef | null;
  enchants: EnchantDef[];
  suits: SubSuitDef[];
  catalysts?: CatalystDef[];
  activeTeamBuffs: TeamBuffDef[];
  skillLevels: Record<number, number>;
  enemy: EnemyDef;
  enemyState: EnemyState;
  formula: FormulaConfig;
  rotation: RotationEntryInput[];
  simulateDynamicBuffs?: boolean;
  autoTriggerResonance?: boolean;
}): RotationSimulationOutput {
  const {
    character,
    build,
    meta,
    motive,
    epiphany,
    enchants,
    suits,
    catalysts = [],
    activeTeamBuffs,
    skillLevels,
    enemy,
    enemyState,
    formula,
    rotation,
    simulateDynamicBuffs = true,
    autoTriggerResonance = true,
  } = params;

  // When dynamic buff simulation is ON, strip conditional passives so the rotation activates them accurately.
  // When OFF, keep the user's static sheet build toggles as-is.
  const effectiveBuild: BuildConfig = simulateDynamicBuffs
    ? {
        ...build,
        includePassiveSkill: false,
        includeMotivePassive: false,
        includeEpiphanyPassive: false,
        includeSuitPassive: false,
      }
    : build;
  const baseStats = computeCharacterStats(
    character,
    effectiveBuild,
    meta,
    motive,
    epiphany,
    enchants,
    suits,
    activeTeamBuffs,
    catalysts
  );

  const resDef = meta.resonances?.find((r) => r.elementKey === character.elementKey) ?? null;
  const primaryResHit = resDef?.hits[0] ?? null;

  const motiveRef = motive
    ? motive.refines.find((r) => r.level === build.motiveRefine) ?? motive.refines[0]
    : null;
  const activeSuitId = getActiveFourPieceSuitId(build.subEquipment) ?? build.suitId;
  const activeSuit = suits.find((s) => s.id === activeSuitId) ?? null;
  const passiveSkill = character.skills.find((s) => s.type === 6) ?? null;

  // Stateful combat trackers
  const state = {
    // Motive
    burningStoneStacks: 0, // 0..10
    motiveTriggered: false,
    motiveStacks: 0,
    motiveUltWindow: false, // Little Red Riding Hood

    // Epiphany
    miracleFadeActive: false, // Cinderella: Ultimate applies Miracle Fade -> CRITs get +24% Ignis
    epiStacks: 0,
    epiTriggered: false,
    epiChargedApplied: false, // Song of the Paladin
    epiTacticalActive: false, // Murders in Morgue Street

    // 4/4 Suit
    suitTriggered: false,
    suitStacks: 0,

    // Character Passive
    quenchedState: false, // Ashley Thermal Rampage (+12% ATK)
    passiveTriggered: false,
    passiveStacks: 0,
  };

  let totalNonCrit = 0;
  let totalCrit = 0;
  let totalAvg = 0;
  let totalStun = 0;
  let totalStagger = 0;
  let totalDurationSec = 0;
  let accumulatedPurseRate = 0;
  let resonanceGauge = 0;
  let autoResonanceCount = 0;
  let autoResonanceNonCrit = 0;
  let autoResonanceCrit = 0;
  let autoResonanceAvg = 0;
  const enemyPursuitThreshold = Math.max(1000, (enemy.enterStunPursuit || 40000) / 4);
  let lastBreakExploit = baseStats.pursueBreakDef;
  const entries: SimulatedStepResult[] = [];

  for (const item of rotation) {
    const sk = !item.isResonance ? character.skills.find((s) => s.id === item.skillId) : undefined;
    const baseLv = sk ? skillLevels[sk.id] ?? 10 : 1;
    const effLv = sk ? Math.min(20, baseLv + (baseStats.bonusSkillLevels[sk.type] || 0)) : 1;

    let hitLike: HitLike | null = null;
    let stunPerUse = 0;
    let pursePerUse = 0;
    let staggerPerUse = 0;
    let resBuildupPerUse = 0;
    let skillType = sk?.type ?? 0;

    if (item.isResonance) {
      const rh = resDef?.hits.find((h) => h.id === item.itemId);
      if (rh) {
        hitLike = {
          calType: 'AbnElement_Damage',
          attackType: 'AbnAttack',
          element: rh.element,
          sourceAttr: rh.sourceAttr,
          scales: [rh.mv],
          adds: [0],
        };
      }
    } else if (sk) {
      if (item.isRawHit) {
        const h = sk.hits.find((x) => x.id === item.itemId);
        if (h) {
          hitLike = h;
          stunPerUse = h.stunHit;
          pursePerUse = h.purseRate || h.stunHit * 25;
          staggerPerUse = h.stagger;
          const bArr = h.resBuildup || [];
          resBuildupPerUse = bArr[Math.max(0, Math.min(bArr.length - 1, effLv - 1))] ?? 0;
        }
      } else {
        const m = sk.methods.find((x) => x.id === item.itemId);
        if (m) {
          hitLike = m;
          stunPerUse = m.stunHit;
          pursePerUse = m.purseRate ?? m.stunHit * 25;
          staggerPerUse = m.stagger;
          const bArr = m.resBuildup || [];
          resBuildupPerUse = bArr[Math.max(0, Math.min(bArr.length - 1, effLv - 1))] ?? 0;
        }
      }
    }

    let stepNonCrit = 0;
    let stepCrit = 0;
    let stepAvg = 0;
    let stepResBuildup = 0;
    let stepAutoProcCount = 0;
    let stepAutoProcNonCrit = 0;
    let stepAutoProcCrit = 0;
    let stepAutoProcAvg = 0;
    let stepAutoProcLastRes: DamageResult | null = null;
    let lastHitRes: DamageResult | null = null;
    let lastActiveLabels: string[] = [];
    let lastSubHits: SubHitBreakdown[] = [];

    const repeatCount = Math.max(1, item.count || 1);
    for (let rep = 0; rep < repeatCount; rep++) {
      if (!hitLike) continue;

      const atkType = hitLike.attackType;
      const isBasic = atkType === 'BasicAttack';
      const isCharge = atkType === 'ChargeAttack';
      const isSkill = atkType === 'SelfSkill' || skillType === 2;
      const isUlt = atkType === 'Ultimate' || skillType === 3;
      const isTactical = atkType === 'ChainSkill' || skillType === 4;
      const isQuenchedMove = /quenched/i.test(item.label);

      const d = emptyDeltas();
      const labels: string[] = [];

      if (simulateDynamicBuffs) {
      // ---- 1. PRE-HIT / ON-CAST TRIGGERS ----
      // Motive pre-cast triggers
      if (motive && motiveRef) {
        if (motive.id === 12053001) {
          // The Burning Stone Mystery: Basic Attack cast grants +1 stack; Ultimate immediately grants 10 stacks
          if (isBasic) {
            state.burningStoneStacks = Math.min(10, state.burningStoneStacks + 1);
          } else if (isUlt) {
            state.burningStoneStacks = 10;
          }
        } else if (motive.id === 12053002) {
          // Little Red Riding Hood Mystery: after Ultimate, each hit grants 1 stack (up to 8)
          if (isUlt) state.motiveUltWindow = true;
          if (state.motiveUltWindow) state.motiveStacks = Math.min(8, state.motiveStacks + 1);
        } else {
          const trig = detectGenericTrigger(motiveRef.desc);
          const maxStk = detectMaxStacks(motiveRef.desc);
          const fired =
            trig === 'always' ||
            (trig === 'ultimate' && isUlt) ||
            (trig === 'tactical' && isTactical) ||
            (trig === 'skill' && isSkill) ||
            (trig === 'charged' && isCharge) ||
            (trig === 'basic' && isBasic);
          if (fired) {
            state.motiveTriggered = true;
            state.motiveStacks = Math.min(maxStk, state.motiveStacks + 1);
          }
        }
      }

      // Epiphany pre-cast triggers
      if (epiphany) {
        if (epiphany.id === 18 && isSkill) {
          // Till Death Do Us Part: Each Skill use +8% Ignis DMG (up to 3)
          state.epiStacks = Math.min(3, state.epiStacks + 1);
        } else if (epiphany.id === 23 && (isBasic || isSkill)) {
          // Killing That Which You Love: Basic/Skill +3% Glacies up to 5 + 8% DMG at 5
          state.epiStacks = Math.min(5, state.epiStacks + 1);
        } else if (epiphany.id === 19) {
          // The Murders in Morgue Street
          if (isTactical) state.epiTacticalActive = true;
          if (isSkill) state.epiStacks = Math.min(2, state.epiStacks + 1);
        } else if (epiphany.id === 14) {
          // Song of the Paladin: Charged applies Anticipated Weakness, Skill hits stack Alba up to 8
          if (isCharge) state.epiChargedApplied = true;
          if (state.epiChargedApplied && isSkill) state.epiStacks = Math.min(8, state.epiStacks + 1);
        } else if (epiphany.id === 22 && isBasic) {
          // Thunderous Strike: 5 Basic hits -> +24% Fulmen
          state.epiStacks = Math.min(5, state.epiStacks + 1);
        } else if (epiphany.id !== 17 && epiphany.id !== 9) {
          const trig = detectGenericTrigger(epiphany.desc);
          const maxStk = detectMaxStacks(epiphany.desc);
          const fired =
            trig === 'always' ||
            (trig === 'ultimate' && isUlt) ||
            (trig === 'tactical' && isTactical) ||
            (trig === 'skill' && isSkill) ||
            (trig === 'charged' && isCharge) ||
            (trig === 'basic' && isBasic);
          if (fired) {
            state.epiTriggered = true;
            state.epiStacks = Math.min(maxStk, state.epiStacks + 1);
          }
        }
      }

      // 4/4 Suit pre-cast triggers
      if (activeSuit) {
        if (activeSuit.id === 13 && isUlt) {
          // Embers and Flame: Using an Ultimate increases CRIT DMG by 48%
          state.suitTriggered = true;
        } else if (activeSuit.id === 1 && isTactical) {
          // Queen's Divine Right: Using Tactical Assault -> +15% Skill DMG (+12% All DMG if CR > 50%)
          state.suitTriggered = true;
        } else if (activeSuit.id === 8 && isSkill) {
          // Elitism: Skill use -> +12% Break DMG up to 2 stacks
          state.suitStacks = Math.min(2, state.suitStacks + 1);
        } else if (activeSuit.id === 10 && isSkill) {
          // Hey, Jack: Skill hit -> +8% Break DMG up to 3 stacks
          state.suitStacks = Math.min(3, state.suitStacks + 1);
        } else if (activeSuit.id === 7) {
          // Illusion of Life: Dealing DMG -> +13.5% Res CD up to 3 stacks
          state.suitStacks = Math.min(3, state.suitStacks + 1);
        } else {
          const trig = detectGenericTrigger(activeSuit.desc);
          const fired =
            trig === 'always' ||
            (trig === 'ultimate' && isUlt) ||
            (trig === 'tactical' && isTactical) ||
            (trig === 'skill' && isSkill) ||
            (trig === 'charged' && isCharge) ||
            (trig === 'basic' && isBasic);
          if (fired) state.suitTriggered = true;
        }
      }

      // Character Passive pre-cast triggers
      if (passiveSkill) {
        if (character.id === 1501) {
          // Ashley Thermal Rampage: While in Quenched State (Ultimate or Quenched attacks), ATK +12%
          if (isUlt || isQuenchedMove) state.quenchedState = true;
        } else if (character.id === 1001 || character.id === 1002) {
          // Munin/Hugin Occam's Razor: Hold Skill increases ATK by 6% up to 2 stacks
          if (/hold\s+skill/i.test(item.label) || isSkill) {
            state.passiveStacks = Math.min(2, state.passiveStacks + 1);
          }
        } else if (Object.keys(passiveSkill.parsedStats || {}).length > 0) {
          const trig = detectGenericTrigger(passiveSkill.desc);
          const maxStk = detectMaxStacks(passiveSkill.desc);
          const fired =
            trig === 'always' ||
            (trig === 'ultimate' && isUlt) ||
            (trig === 'tactical' && isTactical) ||
            (trig === 'skill' && isSkill) ||
            (trig === 'charged' && isCharge) ||
            (trig === 'basic' && isBasic);
          if (fired) {
            state.passiveTriggered = true;
            state.passiveStacks = Math.min(maxStk, state.passiveStacks + 1);
          }
        }
      }

      // ---- 2. BUILD ACTIVE BUFF DELTAS FOR THIS EXACT HIT ----
      // Motive active bonuses
      if (motive && motiveRef) {
        if (motive.id === 12053001 && state.burningStoneStacks > 0) {
          const maxFire = motiveRef.parsedStats.ATK_FireDamage_Add_Rate || 2400;
          const maxCd = motiveRef.parsedStats.ATK_CriticalDamage || 3360;
          const fireVal = (maxFire / 10) * state.burningStoneStacks;
          addStatToDeltas(d, 'ATK_FireDamage_Add_Rate', fireVal);
          let lbl = `Burning Stone ${state.burningStoneStacks}/10 (+${(fireVal / 100).toFixed(1)}% Ignis`;
          if (state.burningStoneStacks >= 10) {
            addStatToDeltas(d, 'ATK_CriticalDamage', maxCd);
            lbl += `, +${(maxCd / 100).toFixed(1)}% CD`;
          }
          lbl += ')';
          labels.push(lbl);
        } else if (motive.id === 12053002 && state.motiveStacks > 0) {
          const maxAtk = motiveRef.parsedStats.ATK_Multi || 1600;
          const val = (maxAtk / 8) * state.motiveStacks;
          addStatToDeltas(d, 'ATK_Multi', val);
          labels.push(`Red Riding Hood ${state.motiveStacks}/8 (+${(val / 100).toFixed(1)}% ATK)`);
        } else if (state.motiveTriggered && Object.keys(motiveRef.parsedStats).length > 0) {
          const maxStk = detectMaxStacks(motiveRef.desc);
          const ratio = maxStk > 1 ? state.motiveStacks / maxStk : 1;
          for (const [k, v] of Object.entries(motiveRef.parsedStats)) {
            addStatToDeltas(d, k, v * ratio);
          }
          labels.push(
            maxStk > 1
              ? `${motive.name} (${state.motiveStacks}/${maxStk})`
              : `${motive.name} Passive`
          );
        }
      }

      // Epiphany active bonuses
      if (epiphany) {
        if (epiphany.id === 17 && state.miracleFadeActive) {
          // Cinderella: CRITs landed on enemies affected by Miracle Fade increase Ignis DMG by 24%
          d.critOnlyElemDmg.Fire = (d.critOnlyElemDmg.Fire || 0) + 0.24;
          labels.push('Cinderella: Miracle Fade (+24% Ignis on CRIT)');
        } else if (epiphany.id === 18 && state.epiStacks > 0) {
          addStatToDeltas(d, 'ATK_FireDamage_Add_Rate', state.epiStacks * 800);
          labels.push(`Till Death Do Us Part ${state.epiStacks}/3 (+${state.epiStacks * 8}% Ignis)`);
        } else if (epiphany.id === 23 && state.epiStacks > 0) {
          addStatToDeltas(d, 'ATK_IceDamage_Add_Rate', state.epiStacks * 300);
          if (state.epiStacks >= 5) addStatToDeltas(d, 'ATK_Damage_Add_Rate', 800);
          labels.push(
            `Veil Dance ${state.epiStacks}/5 (+${state.epiStacks * 3}% Glacies${state.epiStacks >= 5 ? ', +8% DMG' : ''})`
          );
        } else if (epiphany.id === 9 && state.epiTriggered) {
          addStatToDeltas(d, 'ATK_CriticalDamage', 5760);
          labels.push('The Last Leaf: Pessimism (+57.6% CD)');
        } else if (epiphany.id === 14 && state.epiStacks > 0) {
          addStatToDeltas(d, 'ATK_SilverDamage_Add_Rate', state.epiStacks * 300);
          labels.push(`Song of the Paladin ${state.epiStacks}/8 (+${state.epiStacks * 3}% Alba)`);
        } else if (epiphany.id === 22 && state.epiStacks >= 5) {
          addStatToDeltas(d, 'ATK_ThunderDamage_Add_Rate', 2400);
          labels.push('Thunderous Strike: Fearless Blade (+24% Fulmen)');
        } else if (epiphany.id === 19) {
          const parts: string[] = [];
          if (state.epiTacticalActive) {
            addStatToDeltas(d, 'ATK_GravityDamage_Add_Rate', 1000);
            parts.push('+10% Gravitas');
          }
          if (state.epiStacks > 0) {
            addStatToDeltas(d, 'ATK_SelfSkillDamage_Add_Rate', state.epiStacks * 700);
            parts.push(`+${state.epiStacks * 7}% Skill`);
          }
          const totalStk = (state.epiTacticalActive ? 1 : 0) + state.epiStacks;
          if (totalStk > 0 && isUlt) {
            addStatToDeltas(d, 'ATK_UltimateDamage_Add_Rate', totalStk * 500);
            parts.push(`+${totalStk * 5}% Ult`);
          }
          if (parts.length > 0) labels.push(`Morgue Street (${parts.join(', ')})`);
        } else if (state.epiTriggered && Object.keys(epiphany.parsedStats).length > 0) {
          const maxStk = detectMaxStacks(epiphany.desc);
          const ratio = maxStk > 1 ? state.epiStacks / maxStk : 1;
          for (const [k, v] of Object.entries(epiphany.parsedStats)) {
            addStatToDeltas(d, k, v * ratio);
          }
          labels.push(epiphany.name);
        }
      }

      // 4/4 Suit active bonuses
      if (activeSuit) {
        if (activeSuit.id === 13 && state.suitTriggered) {
          addStatToDeltas(d, 'ATK_CriticalDamage', 4800);
          labels.push('Embers and Flame 4/4 (+48% CD)');
        } else if (activeSuit.id === 1 && state.suitTriggered) {
          addStatToDeltas(d, 'ATK_SelfSkillDamage_Add_Rate', 1500);
          const effCr = baseStats.critRate + d.critRate;
          if (effCr > 0.5) addStatToDeltas(d, 'ATK_Damage_Add_Rate', 1200);
          labels.push(
            `Queen's Divine Right (+15% Skill${effCr > 0.5 ? ', +12% DMG' : ''})`
          );
        } else if (activeSuit.id === 8 && state.suitStacks > 0) {
          addStatToDeltas(d, 'ATK_NonBreakDamage', state.suitStacks * 1200);
          labels.push(`Elitism ${state.suitStacks}/2 (+${state.suitStacks * 12}% Break DMG (Unstunned))`);
        } else if (activeSuit.id === 10 && state.suitStacks > 0) {
          addStatToDeltas(d, 'ATK_NonBreakDamage', state.suitStacks * 800);
          labels.push(`Hey, Jack ${state.suitStacks}/3 (+${state.suitStacks * 8}% Break DMG (Unstunned))`);
        } else if (activeSuit.id === 6) {
          // Cogs of the City 4/4: +220 Break Exploit always; +8.4% Break DMG (Unstunned) when BE >= 500
          addStatToDeltas(d, 'ATK_Pursue_BreakDEF', 220);
        } else if (activeSuit.id === 7 && state.suitStacks > 0) {
          addStatToDeltas(d, 'ATK_Abn_CriticalDamage', state.suitStacks * 1350);
          labels.push(`Illusion of Life ${state.suitStacks}/3 (+${(state.suitStacks * 13.5).toFixed(1)}% Res CD)`);
        } else if (activeSuit.id === 11 && baseStats.liquidAbsorbRate >= 1.5) {
          addStatToDeltas(d, 'ATK_Multi', 1200);
          labels.push('Hunter and Hunted 4/4 (+12% ATK)');
        } else if (state.suitTriggered && Object.keys(activeSuit.parsedStats).length > 0) {
          for (const [k, v] of Object.entries(activeSuit.parsedStats)) {
            addStatToDeltas(d, k, v);
          }
          labels.push(`${activeSuit.name} 4/4`);
        }
      }

      // Character Passive active bonuses
      if (passiveSkill) {
        if (character.id === 1501 && state.quenchedState) {
          addStatToDeltas(d, 'ATK_Multi', 1200);
          labels.push('Thermal Rampage: Quenched (+12% ATK)');
        } else if ((character.id === 1001 || character.id === 1002) && state.passiveStacks > 0) {
          addStatToDeltas(d, 'ATK_Multi', state.passiveStacks * 600);
          labels.push(`Occam's Razor ${state.passiveStacks}/2 (+${state.passiveStacks * 6}% ATK)`);
        } else if (character.id === 1006 || character.id === 1009 || character.id === 1509) {
          // Breakers (Lorin, Captain Kaboom, Tinsley): enter battle with +250 Break Exploit
          const beGain = passiveSkill.parsedStats?.ATK_Pursue_BreakDEF || 250;
          addStatToDeltas(d, 'ATK_Pursue_BreakDEF', beGain);
          if (state.passiveTriggered && passiveSkill.parsedStats?.ATK_NonBreakDamage) {
            addStatToDeltas(d, 'ATK_NonBreakDamage', passiveSkill.parsedStats.ATK_NonBreakDamage);
            labels.push(
              `Passive: ${passiveSkill.name} (+${beGain} BE, +${(
                passiveSkill.parsedStats.ATK_NonBreakDamage / 100
              ).toFixed(0)}% Break DMG (Unstunned))`
            );
          } else {
            labels.push(`Passive: ${passiveSkill.name} (+${beGain} BE)`);
          }
        } else if (state.passiveTriggered && Object.keys(passiveSkill.parsedStats || {}).length > 0) {
          const maxStk = detectMaxStacks(passiveSkill.desc);
          const ratio = maxStk > 1 ? state.passiveStacks / maxStk : 1;
          for (const [k, v] of Object.entries(passiveSkill.parsedStats || {})) {
            addStatToDeltas(d, k, v * ratio);
          }
          labels.push(`Passive: ${passiveSkill.name}`);
        }
      }

      // Evaluate Break Exploit threshold bonuses dynamically after all BE sources are added
      const liveBreakExploit = baseStats.pursueBreakDef + d.pursueBreakDef;
      lastBreakExploit = liveBreakExploit;
      if (activeSuit?.id === 6) {
        if (liveBreakExploit >= 500) {
          addStatToDeltas(d, 'ATK_NonBreakDamage', 840);
          labels.push(`Cogs of the City 4/4 (+220 BE, +8.4% Break DMG (Unstunned))`);
        } else {
          labels.push(`Cogs of the City 4/4 (+220 BE · ${Math.round(liveBreakExploit)}/500)`);
        }
      }
      if (epiphany?.id === 6 && liveBreakExploit > 300) {
        const resCdBonus = Math.min((liveBreakExploit - 300) * 24, 1920);
        addStatToDeltas(d, 'ATK_Abn_CriticalDamage', resCdBonus);
        labels.push(`Bloodline Feud (+${(resCdBonus / 100).toFixed(1)}% Res CD)`);
      } else if (epiphany?.id === 2 && liveBreakExploit > 180) {
        const crBonus = Math.min((liveBreakExploit - 180) * 12, 960);
        addStatToDeltas(d, 'ATK_CriticalChance', crBonus);
        labels.push(`Resurrected Monstrosity (+${(crBonus / 100).toFixed(1)}% CR)`);
      }
      } // end if (simulateDynamicBuffs)

      // ---- 3. COMPUTE HIT DAMAGE WITH STEP STATS & AUTO VULNERABILITY ----
      const stepStats = applyDeltasToStats(baseStats, d);
      const isExecutionHit =
        hitLike.attackType === 'Execution' || hitLike.calType === 'Pursue_Damage';
      let stepVulnOverride: number | undefined;
      if (isExecutionHit) {
        // Execution only occurs on Stunned enemies; auto-compute Vulnerability Multiplier
        // from accumulated rotation Break progress (or full 100% if Enemy Break State is Stunned)
        const breakProgress = enemyState.isStunned
          ? 1
          : accumulatedPurseRate > 0
          ? Math.min(1, accumulatedPurseRate / enemyPursuitThreshold)
          : 1;
        stepVulnOverride = computeAutoVulnerabilityMult(stepStats.pursueBreakDef, breakProgress);
        const pctShown = Math.floor(stepVulnOverride * 100);
        if (pctShown > 100) {
          labels.push(
            `Vulnerability ×${pctShown}%${pctShown >= 150 ? ' (MAX)' : ''} · Auto (BE ${Math.round(
              stepStats.pursueBreakDef
            )})`
          );
        }
      }

      const res = calculateHitDamage(
        hitLike,
        effLv,
        stepStats,
        enemy,
        enemyState,
        meta,
        formula,
        stepVulnOverride
      );

      // Special handling for CRIT-only conditional buffs (e.g. Cinderella Miracle Fade +24% Ignis on CRITs)
      let finalNonCrit = res.nonCrit;
      let finalCrit = res.crit;
      let finalAvg = res.avg;
      const critOnlyBonus = d.critOnlyElemDmg[hitLike.element] || 0;
      let critStatsForSub: ComputedStats | undefined;
      if (!res.isHeal && critOnlyBonus > 0) {
        critStatsForSub = applyDeltasToStats(stepStats, {
          ...emptyDeltas(),
          elemDmg: { [hitLike.element]: critOnlyBonus },
        });
        const critRes = calculateHitDamage(
          hitLike,
          effLv,
          critStatsForSub,
          enemy,
          enemyState,
          meta,
          formula,
          stepVulnOverride
        );
        finalCrit = critRes.crit;
        finalAvg = finalNonCrit * (1 - res.usedCritRate) + finalCrit * res.usedCritRate;
      }

      if (!item.isResonance && !item.isRawHit && sk) {
        const methodObj = sk.methods.find((x) => x.id === item.itemId);
        if (methodObj) {
          lastSubHits = computeMethodSubHits(
            methodObj,
            sk,
            effLv,
            stepStats,
            enemy,
            enemyState,
            meta,
            formula,
            critStatsForSub,
            stepVulnOverride
          );
        }
      }

      if (!res.isHeal) {
        stepNonCrit += finalNonCrit;
        stepCrit += finalCrit;
        stepAvg += finalAvg;
      }
      lastHitRes = { ...res, nonCrit: finalNonCrit, crit: finalCrit, avg: finalAvg };
      lastActiveLabels = labels;

      // Accumulate enemy Stun/Vulnerability pursuit progress from non-execution hits
      if (!isExecutionHit && pursePerUse > 0) {
        accumulatedPurseRate += pursePerUse;
      }

      // Accumulate Elemental Resonance (Top Gauge) buildup & auto-trigger proc at 1,000
      if (!item.isResonance && !res.isHeal && resBuildupPerUse > 0 && res.resMult > 0) {
        resonanceGauge += resBuildupPerUse;
        stepResBuildup += resBuildupPerUse;

        if (autoTriggerResonance && resDef && primaryResHit) {
          while (resonanceGauge >= RESONANCE_GAUGE_THRESHOLD) {
            resonanceGauge -= RESONANCE_GAUGE_THRESHOLD;
            const procRes = calculateHitDamage(
              {
                calType: 'AbnElement_Damage',
                attackType: 'AbnAttack',
                element: primaryResHit.element,
                sourceAttr: primaryResHit.sourceAttr,
                scales: [primaryResHit.mv],
                adds: [0],
              },
              1,
              stepStats,
              enemy,
              enemyState,
              meta,
              formula
            );
            autoResonanceCount += 1;
            autoResonanceNonCrit += procRes.nonCrit;
            autoResonanceCrit += procRes.crit;
            autoResonanceAvg += procRes.avg;
            stepAutoProcCount += 1;
            stepAutoProcNonCrit += procRes.nonCrit;
            stepAutoProcCrit += procRes.crit;
            stepAutoProcAvg += procRes.avg;
            stepAutoProcLastRes = procRes;
          }
        }
      }

      // ---- 4. POST-HIT TRIGGERS (effects applied AFTER the hit lands) ----
      if (simulateDynamicBuffs && epiphany) {
        // Cinderella: Ultimate DMG dealt applies Miracle Fade for subsequent CRITs
        if (epiphany.id === 17 && isUlt) {
          state.miracleFadeActive = true;
        }
        // The Last Leaf: Skill hits apply Pessimism for subsequent hits
        if (epiphany.id === 9 && isSkill) {
          state.epiTriggered = true;
        }
      }
    }

    const stepAutoProc: AutoResonanceProc | null =
      stepAutoProcCount > 0 && resDef && primaryResHit && stepAutoProcLastRes
        ? {
            name: resDef.name,
            label: primaryResHit.label,
            count: stepAutoProcCount,
            nonCrit: stepAutoProcNonCrit,
            crit: stepAutoProcCrit,
            avg: stepAutoProcAvg,
            result: stepAutoProcLastRes,
          }
        : null;

    const frameTiming =
      !item.isResonance && !item.isRawHit
        ? getMoveFrameTiming(character.id, item.itemId)
        : null;
    const stepDurationSec = frameTiming ? frameTiming.comboSec * repeatCount : 0;

    totalNonCrit += stepNonCrit + stepAutoProcNonCrit;
    totalCrit += stepCrit + stepAutoProcCrit;
    totalAvg += stepAvg + stepAutoProcAvg;
    totalStun += stunPerUse * repeatCount;
    totalStagger += staggerPerUse * repeatCount;
    totalDurationSec += stepDurationSec;

    entries.push({
      item,
      lv: effLv,
      subNonCrit: stepNonCrit,
      subCrit: stepCrit,
      subAvg: stepAvg,
      stun: stunPerUse * repeatCount,
      stagger: staggerPerUse * repeatCount,
      durationSec: stepDurationSec,
      activeBuffs: lastActiveLabels,
      subHits: lastSubHits,
      resBuildupAdded: stepResBuildup,
      resGaugeAfterPct: Math.min(100, (resonanceGauge / RESONANCE_GAUGE_THRESHOLD) * 100),
      autoResonanceProc: stepAutoProc,
      lastHitResult: lastHitRes,
    });
  }

  const breakProgress = enemyState.isStunned
    ? 1
    : Math.min(1, accumulatedPurseRate / enemyPursuitThreshold);
  const simulatedVulnMult = computeAutoVulnerabilityMult(
    lastBreakExploit,
    breakProgress > 0 ? breakProgress : enemyState.isStunned ? 1 : 0
  );

  return {
    entries,
    totalNonCrit,
    totalCrit,
    totalAvg,
    totalStun,
    totalStagger,
    totalDurationSec,
    totalDps: totalDurationSec > 0 ? totalAvg / totalDurationSec : 0,
    totalCritDps: totalDurationSec > 0 ? totalCrit / totalDurationSec : 0,
    breakProgressPct: Math.round(breakProgress * 100),
    simulatedVulnMult,
    autoResonanceCount,
    autoResonanceName: resDef?.name ?? 'Resonance',
    autoResonanceNonCrit,
    autoResonanceCrit,
    autoResonanceAvg,
    resGaugeEndPct: Math.min(100, (resonanceGauge / RESONANCE_GAUGE_THRESHOLD) * 100),
  };
}
