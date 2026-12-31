import type {
  BuildConfig,
  CatalystDef,
  CatalystSlotConfig,
  CharacterDef,
  ComputedStats,
  EnchantDef,
  EnemyDef,
  EnemyState,
  EpiphanyDef,
  FormulaConfig,
  GameMeta,
  MotiveDef,
  SubSuitDef,
  TeamBuffDef,
} from '../types';
import {
  calculateHitDamage,
  computeCharacterStats,
  computeMethodSubHits,
  getActiveFourPieceSuitId,
  getCharacterBasicCombo,
  makeDefaultCatalystSlots,
} from './damageCalculator';
import { simulateRotation, type RotationEntryInput } from './rotationSimulator';
import { getMoveFrameTiming } from './frameData';

export type OptimizerCategory = 'motive' | 'suit' | 'epiphany' | 'catalyst';

export type EvaluationTarget =
  | { kind: 'rotation' }
  | { kind: 'fullBurst' }
  | { kind: 'method'; skillId: number; methodId: number };

export interface OptimizerContext {
  character: CharacterDef;
  build: BuildConfig;
  motives: MotiveDef[];
  epiphanies: EpiphanyDef[];
  enchants: EnchantDef[];
  suits: SubSuitDef[];
  catalysts: CatalystDef[];
  activeTeamBuffs: TeamBuffDef[];
  enemy: EnemyDef;
  enemyState: EnemyState;
  meta: GameMeta;
  formula: FormulaConfig;
  skillLevels: Record<number, number>;
  rotation: RotationEntryInput[];
  target: EvaluationTarget;
  autoSimulateBuffs?: boolean;
  autoTriggerResonance?: boolean;
}

export interface BuildEvalResult {
  avg: number;
  crit: number;
  nonCrit: number;
  durationSec: number;
  dps: number;
  stats: ComputedStats;
  targetLabel: string;
}

export interface RankedOption {
  id: number;
  name: string;
  subtitle: string;
  rarity?: number;
  color?: string;
  icon?: string;
  isEquipped: boolean;
  avg: number;
  crit: number;
  nonCrit: number;
  dps: number;
  deltaAvg: number;
  deltaPct: number;
  keyStatHint: string;
  patch: Partial<BuildConfig>;
}

export interface StatDiffRow {
  key: string;
  label: string;
  valueA: number;
  valueB: number;
  delta: number;
  isPercent: boolean;
}

export interface SkillDiffRow {
  skillId: number;
  skillName: string;
  methodId: number;
  methodName: string;
  avgA: number;
  avgB: number;
  critA: number;
  critB: number;
  deltaAvg: number;
  deltaPct: number;
}

export interface BuildComparisonResult {
  evalA: BuildEvalResult;
  evalB: BuildEvalResult;
  deltaAvg: number;
  deltaPct: number;
  deltaCrit: number;
  deltaNonCrit: number;
  statDiffs: StatDiffRow[];
  skillDiffs: SkillDiffRow[];
  changes: string[];
}

export function buildAutoFullBurstRotation(character: CharacterDef): RotationEntryInput[] {
  const entries: RotationEntryInput[] = [];
  let seq = 0;

  const basicCombo = getCharacterBasicCombo(character);
  if (basicCombo) {
    const s1 = character.skills.find((s) => s.id === basicCombo.skillId);
    if (s1) {
      for (const mid of basicCombo.methodIds) {
        const m = s1.methods.find((x) => x.id === mid);
        if (m && m.calType !== 'Heal') {
          entries.push({
            uid: `auto_${seq++}`,
            skillId: s1.id,
            skillName: s1.name,
            label: m.name,
            isRawHit: false,
            itemId: m.id,
            count: 1,
          });
        }
      }
    }
  }

  for (const stype of [2, 3, 4]) {
    const sk = character.skills.find((s) => s.type === stype);
    if (!sk) continue;
    for (const m of sk.methods) {
      if (m.calType === 'Heal') continue;
      entries.push({
        uid: `auto_${seq++}`,
        skillId: sk.id,
        skillName: sk.name,
        label: m.name,
        isRawHit: false,
        itemId: m.id,
        count: 1,
      });
    }
  }

  // Fallback if a character only has skill hits under other types
  if (entries.length === 0) {
    for (const sk of character.skills) {
      for (const m of sk.methods) {
        if (m.calType === 'Heal') continue;
        entries.push({
          uid: `auto_${seq++}`,
          skillId: sk.id,
          skillName: sk.name,
          label: m.name,
          isRawHit: false,
          itemId: m.id,
          count: 1,
        });
      }
    }
  }

  return entries;
}

export function evaluateBuildMetric(
  ctx: OptimizerContext,
  candidateBuild: BuildConfig
): BuildEvalResult {
  const motive =
    candidateBuild.motiveId != null
      ? ctx.motives.find((m) => m.id === candidateBuild.motiveId) ?? null
      : null;
  const epiphany =
    candidateBuild.epiphanyId != null
      ? ctx.epiphanies.find((e) => e.id === candidateBuild.epiphanyId) ?? null
      : null;

  const stats = computeCharacterStats(
    ctx.character,
    candidateBuild,
    ctx.meta,
    motive,
    epiphany,
    ctx.enchants,
    ctx.suits,
    ctx.activeTeamBuffs,
    ctx.catalysts
  );

  if (ctx.target.kind === 'method') {
    const { skillId, methodId } = ctx.target;
    const sk = ctx.character.skills.find((s) => s.id === skillId);
    const m = sk?.methods.find((x) => x.id === methodId);
    if (sk && m) {
      const baseLv = ctx.skillLevels[sk.id] ?? 10;
      const bonusLv = stats.bonusSkillLevels[sk.type] ?? 0;
      const lv = Math.max(1, Math.min(20, baseLv + bonusLv));
      const subHits = computeMethodSubHits(
        m,
        sk,
        lv,
        stats,
        ctx.enemy,
        ctx.enemyState,
        ctx.meta,
        ctx.formula
      );
      const timing = getMoveFrameTiming(ctx.character.id, m.id);
      const durationSec = timing?.comboSec ?? 0;
      if (subHits && subHits.length > 0) {
        const nonCrit = subHits.reduce((a, sh) => a + sh.nonCrit * sh.count, 0);
        const crit = subHits.reduce((a, sh) => a + sh.crit * sh.count, 0);
        const avg = subHits.reduce((a, sh) => a + sh.avg * sh.count, 0);
        return {
          avg,
          crit,
          nonCrit,
          durationSec,
          dps: durationSec > 0 ? avg / durationSec : 0,
          stats,
          targetLabel: `${sk.name} — ${m.name}`,
        };
      }
      const res = calculateHitDamage(
        m,
        lv,
        stats,
        ctx.enemy,
        ctx.enemyState,
        ctx.meta,
        ctx.formula
      );
      return {
        avg: res.avg,
        crit: res.crit,
        nonCrit: res.nonCrit,
        durationSec,
        dps: durationSec > 0 ? res.avg / durationSec : 0,
        stats,
        targetLabel: `${sk.name} — ${m.name}`,
      };
    }
  }

  const useRotation =
    ctx.target.kind === 'rotation' && ctx.rotation.length > 0
      ? ctx.rotation
      : buildAutoFullBurstRotation(ctx.character);
  const label =
    ctx.target.kind === 'rotation' && ctx.rotation.length > 0
      ? `Active Rotation (${ctx.rotation.length} steps)`
      : `Full Burst Preset (${useRotation.length} moves)`;

  const sim = simulateRotation({
    character: ctx.character,
    build: candidateBuild,
    meta: ctx.meta,
    motive,
    epiphany,
    enchants: ctx.enchants,
    suits: ctx.suits,
    catalysts: ctx.catalysts,
    activeTeamBuffs: ctx.activeTeamBuffs,
    skillLevels: ctx.skillLevels,
    enemy: ctx.enemy,
    enemyState: ctx.enemyState,
    formula: ctx.formula,
    rotation: useRotation,
    simulateDynamicBuffs: ctx.autoSimulateBuffs ?? true,
    autoTriggerResonance: ctx.autoTriggerResonance ?? true,
  });

  return {
    avg: sim.totalAvg,
    crit: sim.totalCrit,
    nonCrit: sim.totalNonCrit,
    durationSec: sim.totalDurationSec,
    dps: sim.totalDps,
    stats,
    targetLabel: label,
  };
}

export interface RankGearOptions {
  /** Override refinement when testing Motives: 'current' keeps user's refine, or 1..5 */
  motiveRefineMode?: 'current' | 1 | 5 | 'r1_5s_r5_4s';
  /** Which catalyst slot (0, 1, 2) to test when ranking catalysts */
  catalystSlotIndex?: 0 | 1 | 2;
}

export function rankGearCategory(
  ctx: OptimizerContext,
  category: OptimizerCategory,
  options: RankGearOptions = {}
): { baseline: BuildEvalResult; ranked: RankedOption[] } {
  // Strip manual sheet overrides during gear ranking so gear differences actually show up!
  const cleanBaseBuild: BuildConfig = {
    ...ctx.build,
    overrideAtk: '',
    overrideHp: '',
    overrideDef: '',
    overrideCritRate: '',
    overrideCritDmg: '',
    overrideAbnCritRate: '',
    overrideAbnCritDmg: '',
  };
  const baseline = evaluateBuildMetric(ctx, cleanBaseBuild);
  const baseAvg = baseline.avg;
  const ranked: RankedOption[] = [];

  if (category === 'motive') {
    const compatible = ctx.motives.filter((m) => m.identityId === ctx.character.identityId);
    const refMode = options.motiveRefineMode ?? 'current';

    for (const mot of compatible) {
      let testRefine = cleanBaseBuild.motiveRefine;
      if (refMode === 1) testRefine = 1;
      else if (refMode === 5) testRefine = 5;
      else if (refMode === 'r1_5s_r5_4s') testRefine = mot.rarity >= 5 ? 1 : 5;
      const maxRef = Math.max(1, mot.refines?.length || 5);
      testRefine = Math.min(maxRef, Math.max(1, testRefine));

      const patch: Partial<BuildConfig> = {
        motiveId: mot.id,
        motiveRefine: testRefine,
        includeMotivePassive: true,
      };
      const ev = evaluateBuildMetric(ctx, { ...cleanBaseBuild, ...patch });
      const deltaAvg = ev.avg - baseAvg;
      const deltaPct = baseAvg > 0 ? deltaAvg / baseAvg : 0;

      ranked.push({
        id: mot.id,
        name: mot.name,
        subtitle: `${mot.rarity}★ · R${testRefine} · ${mot.subStatType.replace(/^ATK_/, '').replace(/_/g, ' ')}`,
        rarity: mot.rarity,
        icon: mot.icon,
        isEquipped: ctx.build.motiveId === mot.id && ctx.build.motiveRefine === testRefine,
        avg: ev.avg,
        crit: ev.crit,
        nonCrit: ev.nonCrit,
        dps: ev.dps,
        deltaAvg,
        deltaPct,
        keyStatHint: `ATK ${Math.round(ev.stats.finalAtk).toLocaleString()} · CR ${(ev.stats.critRate * 100).toFixed(1)}% · CD ${(ev.stats.critDmg * 100).toFixed(0)}%`,
        patch,
      });
    }
  } else if (category === 'suit') {
    const activeSuitId = getActiveFourPieceSuitId(ctx.build.subEquipment);
    for (const suit of ctx.suits) {
      const nextSub = cleanBaseBuild.subEquipment.map((s) => ({
        ...s,
        suitId: suit.id,
      })) as BuildConfig['subEquipment'];
      const patch: Partial<BuildConfig> = {
        suitId: suit.id,
        includeSuitPassive: true,
        subEquipment: nextSub,
      };
      const ev = evaluateBuildMetric(ctx, { ...cleanBaseBuild, ...patch });
      const deltaAvg = ev.avg - baseAvg;
      const deltaPct = baseAvg > 0 ? deltaAvg / baseAvg : 0;

      ranked.push({
        id: suit.id,
        name: suit.name,
        subtitle: '4-Piece Set Bonus + Piece Substats',
        rarity: 5,
        icon: suit.icon,
        isEquipped: activeSuitId === suit.id,
        avg: ev.avg,
        crit: ev.crit,
        nonCrit: ev.nonCrit,
        dps: ev.dps,
        deltaAvg,
        deltaPct,
        keyStatHint: suit.desc.slice(0, 72) + (suit.desc.length > 72 ? '…' : ''),
        patch,
      });
    }
  } else if (category === 'epiphany') {
    for (const epi of ctx.epiphanies) {
      const patch: Partial<BuildConfig> = {
        epiphanyId: epi.id,
        includeEpiphanyPassive: true,
      };
      const ev = evaluateBuildMetric(ctx, { ...cleanBaseBuild, ...patch });
      const deltaAvg = ev.avg - baseAvg;
      const deltaPct = baseAvg > 0 ? deltaAvg / baseAvg : 0;

      ranked.push({
        id: epi.id,
        name: epi.name,
        subtitle: `${epi.mainStat.attr.replace(/^ATK_/, '')} / ${epi.subStat.attr.replace(/^ATK_/, '')}`,
        rarity: cleanBaseBuild.epiphanyRarity,
        icon: epi.icon,
        isEquipped: ctx.build.epiphanyId === epi.id,
        avg: ev.avg,
        crit: ev.crit,
        nonCrit: ev.nonCrit,
        dps: ev.dps,
        deltaAvg,
        deltaPct,
        keyStatHint: epi.desc ? epi.desc.slice(0, 76) + (epi.desc.length > 76 ? '…' : '') : 'Stat Epiphany',
        patch,
      });
    }
  } else if (category === 'catalyst') {
    const slotIdx = options.catalystSlotIndex ?? 0;
    const baseSlots = cleanBaseBuild.catalysts
      ? (cleanBaseBuild.catalysts.map((s) => ({ ...s })) as [
          CatalystSlotConfig,
          CatalystSlotConfig,
          CatalystSlotConfig
        ])
      : makeDefaultCatalystSlots();
    const otherIds = new Set(
      baseSlots
        .filter((_, idx) => idx !== slotIdx)
        .map((s) => s.catalystId)
        .filter((id): id is number => id != null)
    );

    for (const cat of ctx.catalysts) {
      // Skip catalysts already equipped in another slot of this character
      if (otherIds.has(cat.id)) continue;

      const nextSlots = baseSlots.map((s) => ({ ...s })) as [
        CatalystSlotConfig,
        CatalystSlotConfig,
        CatalystSlotConfig
      ];
      nextSlots[slotIdx] = {
        catalystId: cat.id,
        active: true,
        mode: cat.modes?.[0]?.id ?? 'primary',
        stacks: cat.stackConfig?.defaultStacks,
      };
      const patch: Partial<BuildConfig> = { catalysts: nextSlots };
      const ev = evaluateBuildMetric(ctx, { ...cleanBaseBuild, ...patch });
      const deltaAvg = ev.avg - baseAvg;
      const deltaPct = baseAvg > 0 ? deltaAvg / baseAvg : 0;

      ranked.push({
        id: cat.id,
        name: cat.name,
        subtitle: `${cat.effectTag} · Slot ${slotIdx + 1}`,
        color: cat.color,
        icon: cat.icon,
        isEquipped: baseSlots[slotIdx]?.catalystId === cat.id && baseSlots[slotIdx]?.active,
        avg: ev.avg,
        crit: ev.crit,
        nonCrit: ev.nonCrit,
        dps: ev.dps,
        deltaAvg,
        deltaPct,
        keyStatHint: cat.summary,
        patch,
      });
    }
  }

  ranked.sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name));
  return { baseline, ranked };
}

export function compareBuilds(
  ctx: OptimizerContext,
  buildA: BuildConfig,
  buildB: BuildConfig
): BuildComparisonResult {
  const evalA = evaluateBuildMetric(ctx, buildA);
  const evalB = evaluateBuildMetric(ctx, buildB);

  const elemKey = ctx.character.elementKey;
  const elemA = evalA.stats.allDmg + evalA.stats.allElemDmg + (evalA.stats.elementDmg[elemKey] ?? 0);
  const elemB = evalB.stats.allDmg + evalB.stats.allElemDmg + (evalB.stats.elementDmg[elemKey] ?? 0);

  const statDiffs: StatDiffRow[] = [
    { key: 'atk', label: 'Total ATK', valueA: evalA.stats.finalAtk, valueB: evalB.stats.finalAtk, delta: evalB.stats.finalAtk - evalA.stats.finalAtk, isPercent: false },
    { key: 'hp', label: 'Total HP', valueA: evalA.stats.finalHp, valueB: evalB.stats.finalHp, delta: evalB.stats.finalHp - evalA.stats.finalHp, isPercent: false },
    { key: 'def', label: 'Total DEF', valueA: evalA.stats.finalDef, valueB: evalB.stats.finalDef, delta: evalB.stats.finalDef - evalA.stats.finalDef, isPercent: false },
    { key: 'critRate', label: 'CRIT Rate', valueA: evalA.stats.critRate, valueB: evalB.stats.critRate, delta: evalB.stats.critRate - evalA.stats.critRate, isPercent: true },
    { key: 'critDmg', label: 'CRIT DMG', valueA: evalA.stats.critDmg, valueB: evalB.stats.critDmg, delta: evalB.stats.critDmg - evalA.stats.critDmg, isPercent: true },
    { key: 'abnCritRate', label: 'Resonance CRIT Rate', valueA: evalA.stats.abnCritRate, valueB: evalB.stats.abnCritRate, delta: evalB.stats.abnCritRate - evalA.stats.abnCritRate, isPercent: true },
    { key: 'abnCritDmg', label: 'Resonance CRIT DMG', valueA: evalA.stats.abnCritDmg, valueB: evalB.stats.abnCritDmg, delta: evalB.stats.abnCritDmg - evalA.stats.abnCritDmg, isPercent: true },
    { key: 'elemDmg', label: `${ctx.character.elementName} + All DMG`, valueA: elemA, valueB: elemB, delta: elemB - elemA, isPercent: true },
    { key: 'ignoreDef', label: 'DEF Ignore', valueA: evalA.stats.ignoreDef, valueB: evalB.stats.ignoreDef, delta: evalB.stats.ignoreDef - evalA.stats.ignoreDef, isPercent: true },
    { key: 'finalDmg', label: 'Final DMG Bonus', valueA: evalA.stats.finalDmg, valueB: evalB.stats.finalDmg, delta: evalB.stats.finalDmg - evalA.stats.finalDmg, isPercent: true },
  ];

  // Per-skill method breakdown
  const skillDiffs: SkillDiffRow[] = [];
  for (const sk of ctx.character.skills) {
    if (sk.methods.length === 0) continue;
    const baseLv = ctx.skillLevels[sk.id] ?? 10;
    const lvA = Math.max(1, Math.min(20, baseLv + (evalA.stats.bonusSkillLevels[sk.type] ?? 0)));
    const lvB = Math.max(1, Math.min(20, baseLv + (evalB.stats.bonusSkillLevels[sk.type] ?? 0)));

    for (const m of sk.methods) {
      if (m.calType === 'Heal') continue;
      const calcOne = (lv: number, st: ComputedStats) => {
        const sub = computeMethodSubHits(m, sk, lv, st, ctx.enemy, ctx.enemyState, ctx.meta, ctx.formula);
        if (sub && sub.length > 0) {
          return {
            avg: sub.reduce((a, x) => a + x.avg * x.count, 0),
            crit: sub.reduce((a, x) => a + x.crit * x.count, 0),
          };
        }
        const r = calculateHitDamage(m, lv, st, ctx.enemy, ctx.enemyState, ctx.meta, ctx.formula);
        return { avg: r.avg, crit: r.crit };
      };
      const resA = calcOne(lvA, evalA.stats);
      const resB = calcOne(lvB, evalB.stats);
      const dAvg = resB.avg - resA.avg;
      skillDiffs.push({
        skillId: sk.id,
        skillName: sk.name,
        methodId: m.id,
        methodName: m.name,
        avgA: resA.avg,
        avgB: resB.avg,
        critA: resA.crit,
        critB: resB.crit,
        deltaAvg: dAvg,
        deltaPct: resA.avg > 0 ? dAvg / resA.avg : 0,
      });
    }
  }

  // Human-readable diff of configuration changes
  const changes: string[] = [];
  if (buildA.charLevel !== buildB.charLevel || buildA.charBreak !== buildB.charBreak) {
    changes.push(`Character Lv.${buildA.charLevel} (B${buildA.charBreak}) → Lv.${buildB.charLevel} (B${buildB.charBreak})`);
  }
  if (buildA.constellationLevel !== buildB.constellationLevel) {
    changes.push(`Traits C${buildA.constellationLevel} → C${buildB.constellationLevel}`);
  }
  if (buildA.motiveId !== buildB.motiveId || buildA.motiveRefine !== buildB.motiveRefine || buildA.motiveLevel !== buildB.motiveLevel) {
    const mA = ctx.motives.find((m) => m.id === buildA.motiveId)?.name ?? 'None';
    const mB = ctx.motives.find((m) => m.id === buildB.motiveId)?.name ?? 'None';
    changes.push(`Motive: ${mA} (Lv.${buildA.motiveLevel} R${buildA.motiveRefine}) → ${mB} (Lv.${buildB.motiveLevel} R${buildB.motiveRefine})`);
  }
  if (buildA.epiphanyId !== buildB.epiphanyId || buildA.epiphanyRarity !== buildB.epiphanyRarity || buildA.epiphanySubRefine !== buildB.epiphanySubRefine) {
    const eA = ctx.epiphanies.find((e) => e.id === buildA.epiphanyId)?.name ?? 'None';
    const eB = ctx.epiphanies.find((e) => e.id === buildB.epiphanyId)?.name ?? 'None';
    changes.push(`Epiphany: ${eA} (${buildA.epiphanyRarity}★ +${buildA.epiphanySubRefine}) → ${eB} (${buildB.epiphanyRarity}★ +${buildB.epiphanySubRefine})`);
  }
  if (JSON.stringify(buildA.endingEffects) !== JSON.stringify(buildB.endingEffects)) {
    changes.push('Ending Effects changed');
  }
  const sA = getActiveFourPieceSuitId(buildA.subEquipment);
  const sB = getActiveFourPieceSuitId(buildB.subEquipment);
  if (sA !== sB) {
    const nA = ctx.suits.find((s) => s.id === sA)?.name ?? 'None';
    const nB = ctx.suits.find((s) => s.id === sB)?.name ?? 'None';
    changes.push(`4-pc Suit: ${nA} → ${nB}`);
  }
  if (JSON.stringify(buildA.catalysts) !== JSON.stringify(buildB.catalysts)) {
    changes.push('Reactor Catalysts changed');
  }

  const deltaAvg = evalB.avg - evalA.avg;
  const deltaPct = evalA.avg > 0 ? deltaAvg / evalA.avg : 0;

  return {
    evalA,
    evalB,
    deltaAvg,
    deltaPct,
    deltaCrit: evalB.crit - evalA.crit,
    deltaNonCrit: evalB.nonCrit - evalA.nonCrit,
    statDiffs,
    skillDiffs,
    changes,
  };
}
