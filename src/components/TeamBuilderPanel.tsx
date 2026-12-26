import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Swords,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BuildConfig,
  CatalystDef,
  CharacterDef,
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
  collectSquadTeamCatalystBuffs,
  computeCharacterStats,
  getActiveFourPieceSuitId,
  getCharacterReactorCost,
  mergeTeamBuffsWithSquadCatalysts,
  REACTOR_POWER_LIMIT,
} from '../engine/damageCalculator';
import { simulateRotation } from '../engine/rotationSimulator';
import { IconDropdown, type IconDropdownOption } from './IconDropdown';
import type { RotationItem } from './SkillsDamageView';

interface Props {
  characters: CharacterDef[];
  motives: MotiveDef[];
  epiphanies: EpiphanyDef[];
  enchants: EnchantDef[];
  suits: SubSuitDef[];
  catalysts: CatalystDef[];
  teamBuffs: TeamBuffDef[];
  meta: GameMeta;
  enemy: EnemyDef;
  enemyState: EnemyState;
  formula: FormulaConfig;
  teamIds: (number | null)[];
  activeCharId: number;
  buildsByChar: Record<number, BuildConfig>;
  getBuildForChar: (char: CharacterDef) => BuildConfig;
  skillLevelsByChar: Record<number, Record<number, number>>;
  rotationsByChar: Record<number, RotationItem[]>;
  activeTeamBuffIds: string[];
  onSetTeamSlot: (slotIdx: number, charId: number | null) => void;
  onSelectActiveChar: (charId: number) => void;
  onToggleTeamBuff: (buffId: string) => void;
  onSetActiveTeamBuffs: (buffIds: string[]) => void;
}

const fmtNum = (n: number) => Math.round(n).toLocaleString();

function formatBuffEffectPills(tb: TeamBuffDef): string[] {
  const pills: string[] = [];
  const e = tb.effects;
  if (e.atkPct) pills.push(`+${e.atkPct}% ATK`);
  if (e.critRate) pills.push(`+${e.critRate}% CR`);
  if (e.critDmg) pills.push(`+${e.critDmg}% CD`);
  if (e.abnCritDmg) pills.push(`+${e.abnCritDmg}% Res CD`);
  if (e.allDmg) pills.push(`+${e.allDmg}% DMG`);
  if (e.elemDmg) pills.push(`+${e.elemDmg}% ${tb.element || 'Elem'} DMG`);
  if (e.finalDmg) pills.push(`+${e.finalDmg}% Final`);
  if (e.enemyDmgTaken) pills.push(`+${e.enemyDmgTaken}% DMG Taken`);
  if (e.defShred) pills.push(`-${e.defShred}% DEF`);
  if (e.resShred) pills.push(`-${e.resShred}% RES`);
  return pills;
}

export const TeamBuilderPanel: React.FC<Props> = ({
  characters,
  motives,
  epiphanies,
  enchants,
  suits,
  catalysts,
  teamBuffs,
  meta,
  enemy,
  enemyState,
  formula,
  teamIds,
  activeCharId,
  getBuildForChar,
  skillLevelsByChar,
  rotationsByChar,
  activeTeamBuffIds,
  onSetTeamSlot,
  onSelectActiveChar,
  onToggleTeamBuff,
  onSetActiveTeamBuffs,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [buffCat, setBuffCat] = useState<string>('All');
  const [dmgMode, setDmgMode] = useState<'burst' | 'rotation'>('burst');

  const activeBuffSet = useMemo(() => new Set(activeTeamBuffIds), [activeTeamBuffIds]);
  const activeBuffObjs = useMemo(
    () => teamBuffs.filter((b) => activeBuffSet.has(b.id)),
    [teamBuffs, activeBuffSet]
  );

  // Squad characters
  const squadChars = useMemo(
    () =>
      teamIds.map((id) =>
        id !== null ? characters.find((c) => c.id === id) ?? null : null
      ),
    [teamIds, characters]
  );

  // Squad builds, Reactor Power Cost, and automatic team-wide Catalyst auras
  const squadBuilds = useMemo(
    () => squadChars.filter((c): c is CharacterDef => c !== null).map((c) => getBuildForChar(c)),
    [squadChars, getBuildForChar]
  );

  const squadReactorCost = useMemo(
    () => squadBuilds.reduce((sum, b) => sum + getCharacterReactorCost(b.catalysts), 0),
    [squadBuilds]
  );

  const squadCatalystBuffs = useMemo(
    () => collectSquadTeamCatalystBuffs(squadBuilds, catalysts),
    [squadBuilds, catalysts]
  );

  const mergedBuffObjs = useMemo(
    () => mergeTeamBuffsWithSquadCatalysts(activeBuffObjs, squadCatalystBuffs),
    [activeBuffObjs, squadCatalystBuffs]
  );

  // Detect buffs that naturally match characters / gear currently in the 4-person squad
  const squadMatchedBuffIds = useMemo(() => {
    const charIdSet = new Set(teamIds.filter((x): x is number => x !== null));
    const motiveIdSet = new Set<number>();
    const epiIdSet = new Set<number>();
    const suitIdSet = new Set<number>();
    const catalystIdSet = new Set<number>();

    for (const c of squadChars) {
      if (!c) continue;
      const b = getBuildForChar(c);
      if (b.motiveId) motiveIdSet.add(b.motiveId);
      if (b.epiphanyId) epiIdSet.add(b.epiphanyId);
      const activeSuitId = getActiveFourPieceSuitId(b.subEquipment) ?? b.suitId;
      if (activeSuitId) suitIdSet.add(activeSuitId);
      for (const slot of b.catalysts || []) {
        if (slot?.catalystId) catalystIdSet.add(slot.catalystId);
      }
    }

    const matched = new Set<string>();
    for (const tb of teamBuffs) {
      if (tb.charIds && tb.charIds.some((cid) => charIdSet.has(cid))) matched.add(tb.id);
      if (tb.motiveId && motiveIdSet.has(tb.motiveId)) matched.add(tb.id);
      if (tb.epiphanyId && epiIdSet.has(tb.epiphanyId)) matched.add(tb.id);
      if (tb.suitId && suitIdSet.has(tb.suitId)) matched.add(tb.id);
      if (tb.catalystId && catalystIdSet.has(tb.catalystId)) matched.add(tb.id);
    }
    return matched;
  }, [teamIds, squadChars, getBuildForChar, teamBuffs]);

  // Effective enemy state with active team debuffs (DEF/RES shred)
  const teamEnemyState = useMemo<EnemyState>(() => {
    let extraDefShred = 0;
    let extraResShred = 0;
    for (const b of mergedBuffObjs) {
      extraDefShred += b.effects.defShred || 0;
      extraResShred += b.effects.resShred || 0;
    }
    return {
      ...enemyState,
      defShredPct: enemyState.defShredPct + extraDefShred,
      resShredPct: enemyState.resShredPct + extraResShred,
    };
  }, [enemyState, mergedBuffObjs]);

  // Compute damage summary for every squad member!
  const squadResults = useMemo(() => {
    return squadChars.map((c, slotIdx) => {
      if (!c) return null;
      const build = getBuildForChar(c);
      const motive = motives.find((m) => m.id === build.motiveId) ?? null;
      const epiphany = epiphanies.find((e) => e.id === build.epiphanyId) ?? null;
      const activeSuitId = getActiveFourPieceSuitId(build.subEquipment) ?? build.suitId;
      const suit = suits.find((s) => s.id === activeSuitId) ?? null;

      const stats = computeCharacterStats(
        c,
        build,
        meta,
        motive,
        epiphany,
        enchants,
        suits,
        mergedBuffObjs,
        catalysts
      );
      const equippedCatalysts = (build.catalysts || [])
        .filter((s) => s && s.catalystId !== null)
        .map((s) => ({
          slot: s,
          def: catalysts.find((x) => x.id === s.catalystId) ?? null,
        }))
        .filter((x): x is { slot: NonNullable<typeof x.slot>; def: CatalystDef } => x.def !== null);

      const skLvs = skillLevelsByChar[c.id] ?? {};
      const rot = rotationsByChar[c.id] ?? [];

      // Mode 1: Standardized 1-cycle Full Kit Burst:
      // 1 full Basic combo (first 5 non-heal basic moves or all basic strikes) + all Skill moves + Ultimate + Tactical Assault
      let basicAvg = 0;
      let skillAvg = 0;
      let ultAvg = 0;
      let chainAvg = 0;
      let burstNonCrit = 0;
      let burstCrit = 0;
      let burstAvg = 0;

      for (const sk of c.skills) {
        const lv = Math.min(20, (skLvs[sk.id] ?? 10) + (stats.bonusSkillLevels[sk.type] || 0));
        if (sk.methods.length === 0) continue;
        // Pick primary moves per skill type
        const moves =
          sk.type === 1
            ? sk.methods.filter((m) =>
                /strike|basic|1st|2nd|3rd|4th|5th/i.test(m.name)
              )
            : sk.methods;
        const chosen = moves.length > 0 ? moves : sk.methods.slice(0, 1);

        for (const m of chosen) {
          const r = calculateHitDamage(m, lv, stats, enemy, teamEnemyState, meta, formula);
          if (r.isHeal) continue;
          burstNonCrit += r.nonCrit;
          burstCrit += r.crit;
          burstAvg += r.avg;
          if (sk.type === 1) basicAvg += r.avg;
          else if (sk.type === 2) skillAvg += r.avg;
          else if (sk.type === 3) ultAvg += r.avg;
          else if (sk.type === 4) chainAvg += r.avg;
        }
      }

      // Mode 2: Custom Rotation (statefully simulates rotation buffs & stacks!)
      let rotNonCrit = 0;
      let rotCrit = 0;
      let rotAvg = 0;
      const rotCount = rot.reduce((acc, item) => acc + item.count, 0);
      if (rotCount > 0) {
        const sim = simulateRotation({
          character: c,
          build,
          meta,
          motive,
          epiphany,
          enchants,
          suits,
          catalysts,
          activeTeamBuffs: mergedBuffObjs,
          skillLevels: skLvs,
          enemy,
          enemyState: teamEnemyState,
          formula,
          rotation: rot,
        });
        rotNonCrit = sim.totalNonCrit;
        rotCrit = sim.totalCrit;
        rotAvg = sim.totalAvg;
      }

      const useRot = dmgMode === 'rotation' && rotCount > 0;
      const nonCrit = useRot ? rotNonCrit : burstNonCrit;
      const crit = useRot ? rotCrit : burstCrit;
      const avg = useRot ? rotAvg : burstAvg;

      return {
        slotIdx,
        char: c,
        motive,
        epiphany,
        suit,
        equippedCatalysts,
        stats,
        basicAvg,
        skillAvg,
        ultAvg,
        chainAvg,
        nonCrit,
        crit,
        avg,
        usingCustomRot: useRot,
        rotCount,
      };
    });
  }, [
    squadChars,
    getBuildForChar,
    motives,
    epiphanies,
    enchants,
    suits,
    catalysts,
    meta,
    mergedBuffObjs,
    skillLevelsByChar,
    rotationsByChar,
    enemy,
    teamEnemyState,
    formula,
    dmgMode,
  ]);

  const teamTotals = useMemo(() => {
    let nonCrit = 0;
    let crit = 0;
    let avg = 0;
    for (const r of squadResults) {
      if (!r) continue;
      nonCrit += r.nonCrit;
      crit += r.crit;
      avg += r.avg;
    }
    return { nonCrit, crit, avg };
  }, [squadResults]);

  const charOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      characters.map((c) => ({
        value: c.id,
        label: c.name,
        sublabel: `${c.elementName} · ${c.identityName}`,
        icon: c.headIcon,
        badge: `${c.rarity}★`,
        badgeTone: c.rarity >= 5 ? 'gold' : 'violet',
        keywords: `${c.elementName} ${c.identityName} ${c.code}`,
      })),
    [characters]
  );

  const visibleBuffs = useMemo(() => {
    if (buffCat === 'Squad') {
      return teamBuffs.filter((b) => squadMatchedBuffIds.has(b.id));
    }
    if (buffCat === 'All') return teamBuffs;
    return teamBuffs.filter((b) => b.category === buffCat);
  }, [teamBuffs, buffCat, squadMatchedBuffIds]);

  const buffTotalsSummary = useMemo(() => {
    const t = {
      atkPct: 0,
      critRate: 0,
      critDmg: 0,
      abnCritDmg: 0,
      allDmg: 0,
      elemDmg: 0,
      enemyDmgTaken: 0,
      defShred: 0,
      resShred: 0,
    };
    for (const b of mergedBuffObjs) {
      t.atkPct += b.effects.atkPct || 0;
      t.critRate += b.effects.critRate || 0;
      t.critDmg += b.effects.critDmg || 0;
      t.abnCritDmg += b.effects.abnCritDmg || 0;
      t.allDmg += b.effects.allDmg || 0;
      t.elemDmg += b.effects.elemDmg || 0;
      t.enemyDmgTaken += b.effects.enemyDmgTaken || 0;
      t.defShred += b.effects.defShred || 0;
      t.resShred += b.effects.resShred || 0;
    }
    return t;
  }, [mergedBuffObjs]);

  return (
    <section className="sp-panel rounded-2xl overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 py-3 bg-gradient-to-r from-[#d4af68]/12 via-white/[0.02] to-sky-500/10 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-[#d4af68]/20 border border-[#d4af68]/40 flex items-center justify-center text-[#f3d99d]">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-sm tracking-widest uppercase text-[#e6c88a]">
                Team Builder & Total Squad DMG
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/8 text-slate-300 font-mono-num">
                {teamIds.filter((x) => x !== null).length}/4 Members
              </span>
              {squadReactorCost > 0 && (
                <span
                  title="Squad Reactor Catalyst Power Limit (Slot costs: 1 / 2 / 4)"
                  className={`text-[11px] px-2 py-0.5 rounded-full border font-mono-num ${
                    squadReactorCost > REACTOR_POWER_LIMIT
                      ? 'bg-rose-500/20 text-rose-300 border-rose-400/45'
                      : 'bg-[#d4af68]/18 text-[#f3d99d] border-[#d4af68]/35'
                  }`}
                >
                  Reactor {squadReactorCost}/{REACTOR_POWER_LIMIT}
                </span>
              )}
              {mergedBuffObjs.length > 0 && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/18 text-emerald-300 border border-emerald-500/30 font-mono-num">
                  {mergedBuffObjs.length} Team Buffs Active
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-400">
              Total Team Avg DMG:{' '}
              <strong className="font-mono-num text-sky-300">{fmtNum(teamTotals.avg)}</strong>{' '}
              <span className="text-slate-500">
                (Crit: {fmtNum(teamTotals.crit)} · Non-Crit: {fmtNum(teamTotals.nonCrit)})
              </span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#0a0d14] p-0.5 rounded-lg border border-white/10 text-[11px]">
            <button
              type="button"
              onClick={() => setDmgMode('burst')}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                dmgMode === 'burst'
                  ? 'bg-[#d4af68]/25 text-[#f3d99d]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Full Kit Burst
            </button>
            <button
              type="button"
              onClick={() => setDmgMode('rotation')}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                dmgMode === 'rotation'
                  ? 'bg-[#d4af68]/25 text-[#f3d99d]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Custom Rotations
            </button>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="p-1.5 rounded-lg bg-white/6 hover:bg-white/12 text-slate-300"
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-4 space-y-4">
          {/* 4-CHARACTER SQUAD CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((slotIdx) => {
              const res = squadResults[slotIdx];
              const isSelected = res?.char.id === activeCharId;
              const share =
                res && teamTotals.avg > 0 ? (res.avg / teamTotals.avg) * 100 : 0;

              return (
                <div
                  key={slotIdx}
                  className={`rounded-xl p-3 border transition flex flex-col gap-2.5 ${
                    isSelected
                      ? 'bg-gradient-to-b from-[#d4af68]/15 to-[#0c0f17] border-[#e6c88a]/80 shadow-[0_0_18px_rgba(212,175,104,0.16)]'
                      : 'bg-[#0c0f17] border-white/10 hover:border-white/22'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                      {slotIdx === 0 ? 'Slot 1 · Main' : `Slot ${slotIdx + 1} · Ally`}
                    </span>
                    {res && (
                      <button
                        type="button"
                        onClick={() => onSelectActiveChar(res.char.id)}
                        className={`text-[10.5px] px-2 py-0.5 rounded-md font-medium transition ${
                          isSelected
                            ? 'bg-[#d4af68]/25 text-[#f3d99d]'
                            : 'bg-white/6 text-slate-300 hover:bg-white/12'
                        }`}
                      >
                        {isSelected ? 'Editing' : 'Edit Build'}
                      </button>
                    )}
                  </div>

                  <IconDropdown
                    options={charOptions}
                    value={teamIds[slotIdx]}
                    onChange={(val) => onSetTeamSlot(slotIdx, val)}
                    allowEmpty={slotIdx > 0}
                    emptyLabel="— Empty Slot —"
                    placeholder="Add Teammate..."
                    searchPlaceholder="Search character..."
                    fallbackIcon={<Users className="w-4 h-4 text-slate-500" />}
                  />

                  {res ? (
                    <>
                      {/* Equipped Gear Mini-Row */}
                      <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-400">
                        <div className="flex items-center gap-1.5">
                          {res.char.elementIcon && (
                            <img
                              src={`./${res.char.elementIcon}`}
                              alt={res.char.elementName}
                              className="w-4 h-4 object-contain"
                              title={res.char.elementName}
                            />
                          )}
                          {res.motive?.icon && (
                            <img
                              src={`./${res.motive.icon}`}
                              alt={res.motive.name}
                              title={`Motive: ${res.motive.name}`}
                              className="w-5 h-5 rounded bg-white/5 border border-white/10 object-contain"
                            />
                          )}
                          {res.epiphany?.icon && (
                            <img
                              src={`./${res.epiphany.icon}`}
                              alt={res.epiphany.name}
                              title={`Epiphany: ${res.epiphany.name}`}
                              className="w-5 h-5 rounded bg-white/5 border border-white/10 object-contain"
                            />
                          )}
                          {res.suit?.icon && (
                            <img
                              src={`./${res.suit.icon}`}
                              alt={res.suit.name}
                              title={`Suit: ${res.suit.name}`}
                              className="w-5 h-5 rounded bg-white/5 border border-white/10 object-contain"
                            />
                          )}
                          {res.equippedCatalysts.map((ec, cIdx) => (
                            <img
                              key={`${ec.def.id}-${cIdx}`}
                              src={`./${ec.def.icon}`}
                              alt={ec.def.name}
                              title={`Catalyst: ${ec.def.name}${ec.slot.active ? '' : ' (OFF)'}`}
                              className={`w-5 h-5 rounded-full bg-white/5 border object-contain ${
                                ec.slot.active
                                  ? 'border-[#d4af68]/50'
                                  : 'border-white/10 opacity-45'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="font-mono-num text-slate-300">
                          ATK {fmtNum(res.stats.finalAtk)}
                        </span>
                      </div>

                      {/* Member Damage Breakdown */}
                      <div className="bg-[#090b10] rounded-lg p-2 border border-white/6 space-y-1">
                        <div className="flex items-baseline justify-between">
                          <span className="text-[10px] uppercase text-slate-400">
                            {res.usingCustomRot ? `Rotation (${res.rotCount})` : 'Kit Burst Avg'}
                          </span>
                          <span className="font-mono-num text-sm font-bold text-sky-300">
                            {fmtNum(res.avg)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10.5px] font-mono-num text-slate-400">
                          <span>Crit: <strong className="text-[#f3d99d]">{fmtNum(res.crit)}</strong></span>
                          <span>Share: <strong className="text-slate-200">{share.toFixed(1)}%</strong></span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-white/8 overflow-hidden mt-1">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.min(100, share)}%`,
                              backgroundColor: res.char.elementColor,
                            }}
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="flex-1 flex items-center justify-center py-5 text-[11px] text-slate-500 border border-dashed border-white/8 rounded-lg">
                      Select a character to include in Total Team DMG
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* TOTAL TEAM DAMAGE BAR */}
          <div className="rounded-xl bg-[#090b10] border border-[#d4af68]/25 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Swords className="w-4 h-4 text-[#e6c88a]" />
                <span className="text-xs font-semibold uppercase tracking-wider text-[#e6c88a]">
                  Total Team Damage ({dmgMode === 'burst' ? 'Full Kit Burst Cycle' : 'Custom Rotations'})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 font-mono-num text-xs">
                <span className="text-slate-400">
                  Non-Crit: <strong className="text-slate-100 text-sm">{fmtNum(teamTotals.nonCrit)}</strong>
                </span>
                <span className="text-[#e6c88a]">
                  Crit: <strong className="text-[#f3d99d] text-sm">{fmtNum(teamTotals.crit)}</strong>
                </span>
                <span className="text-sky-300">
                  Average: <strong className="text-sky-200 text-base">{fmtNum(teamTotals.avg)}</strong>
                </span>
              </div>
            </div>

            {/* Stacked Multi-Color Team Contribution Bar */}
            <div className="w-full h-3 rounded-full bg-white/6 overflow-hidden flex">
              {squadResults.map((r) => {
                if (!r || teamTotals.avg <= 0) return null;
                const pct = (r.avg / teamTotals.avg) * 100;
                return (
                  <div
                    key={r.char.id}
                    title={`${r.char.name}: ${fmtNum(r.avg)} (${pct.toFixed(1)}%)`}
                    className="h-full transition-all border-r border-[#090b10] last:border-r-0"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: r.char.elementColor,
                    }}
                  />
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3 text-[11px]">
              {squadResults.map((r) => {
                if (!r || teamTotals.avg <= 0) return null;
                const pct = (r.avg / teamTotals.avg) * 100;
                return (
                  <div key={r.char.id} className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: r.char.elementColor }}
                    />
                    <span className="text-slate-200 font-medium">{r.char.name}</span>
                    <span className="font-mono-num text-slate-400">
                      {pct.toFixed(1)}% ({fmtNum(r.avg)})
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* SELECTABLE TEAM-WIDE DAMAGE BOOSTS & DEBUFFS */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-300" />
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Selectable Team Damage Boosts & Enemy Debuffs
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {squadMatchedBuffIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onSetActiveTeamBuffs(
                        Array.from(new Set([...activeTeamBuffIds, ...squadMatchedBuffIds]))
                      )
                    }
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/18 hover:bg-emerald-500/28 text-emerald-200 border border-emerald-500/35 transition"
                  >
                    <Wand2 className="w-3 h-3" />
                    Auto-Enable Squad Buffs ({squadMatchedBuffIds.size})
                  </button>
                )}
                {activeTeamBuffIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSetActiveTeamBuffs([])}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-white/6 hover:bg-white/12 text-slate-300 border border-white/10"
                  >
                    <X className="w-3 h-3" />
                    Clear ({activeTeamBuffIds.length})
                  </button>
                )}
              </div>
            </div>

            {/* Active Team Buff Summary Pills */}
            {mergedBuffObjs.length > 0 && (
              <div className="flex flex-wrap gap-1.5 text-[10.5px] font-mono-num">
                {buffTotalsSummary.atkPct > 0 && (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    Team ATK +{buffTotalsSummary.atkPct.toFixed(1)}%
                  </span>
                )}
                {buffTotalsSummary.critRate > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Team CR +{buffTotalsSummary.critRate.toFixed(1)}%
                  </span>
                )}
                {buffTotalsSummary.critDmg > 0 && (
                  <span className="px-2 py-0.5 rounded bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/35">
                    Team CD +{buffTotalsSummary.critDmg.toFixed(1)}%
                  </span>
                )}
                {buffTotalsSummary.abnCritDmg > 0 && (
                  <span className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                    Team Res CD +{buffTotalsSummary.abnCritDmg.toFixed(1)}%
                  </span>
                )}
                {buffTotalsSummary.allDmg > 0 && (
                  <span className="px-2 py-0.5 rounded bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/30">
                    Team DMG +{buffTotalsSummary.allDmg.toFixed(1)}%
                  </span>
                )}
                {buffTotalsSummary.elemDmg > 0 && (
                  <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    Elem Buffs +{buffTotalsSummary.elemDmg.toFixed(1)}%
                  </span>
                )}
                {buffTotalsSummary.enemyDmgTaken > 0 && (
                  <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                    Enemy DMG Taken +{buffTotalsSummary.enemyDmgTaken.toFixed(1)}%
                  </span>
                )}
                {buffTotalsSummary.defShred > 0 && (
                  <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                    Enemy DEF -{buffTotalsSummary.defShred.toFixed(0)}%
                  </span>
                )}
                {buffTotalsSummary.resShred > 0 && (
                  <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                    Enemy RES -{buffTotalsSummary.resShred.toFixed(0)}%
                  </span>
                )}
              </div>
            )}

            {/* Category Filter Pills */}
            <div className="flex flex-wrap gap-1">
              {['All', 'Squad', 'Catalyst', 'Suit', 'Epiphany', 'Motive', 'Character', 'Consumable', 'Debuff'].map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setBuffCat(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition border ${
                      buffCat === cat
                        ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/45'
                        : 'bg-white/4 text-slate-400 border-transparent hover:bg-white/10 hover:text-slate-200'
                    }`}
                  >
                    {cat === 'Squad' ? `In Squad (${squadMatchedBuffIds.size})` : cat}
                  </button>
                )
              )}
            </div>

            {/* Selectable Buff Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 max-h-60 overflow-y-auto pr-1">
              {visibleBuffs.map((tb) => {
                const isOn = activeBuffSet.has(tb.id);
                const inSquad = squadMatchedBuffIds.has(tb.id);
                const pills = formatBuffEffectPills(tb);

                return (
                  <button
                    key={tb.id}
                    type="button"
                    onClick={() => onToggleTeamBuff(tb.id)}
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition ${
                      isOn
                        ? 'bg-emerald-500/12 border-emerald-400/55 shadow-[0_0_12px_rgba(16,185,129,0.14)]'
                        : 'bg-[#0b0e15] border-white/8 hover:border-white/22 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="relative w-9 h-9 rounded-lg bg-[#141824] border border-white/10 shrink-0 overflow-hidden flex items-center justify-center">
                      {tb.icon ? (
                        <img
                          src={`./${tb.icon}`}
                          alt={tb.name}
                          className="w-full h-full object-contain p-0.5"
                          loading="lazy"
                        />
                      ) : (
                        <Sparkles className="w-4 h-4 text-slate-500" />
                      )}
                      {isOn && (
                        <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 text-[#090b10] flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[11.5px] font-semibold text-slate-100 truncate">
                          {tb.name}
                        </span>
                        {inSquad && (
                          <span className="text-[9px] uppercase font-bold px-1.5 py-0.2 rounded bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/35">
                            Squad
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {pills.map((p) => (
                          <span
                            key={p}
                            className="text-[9.5px] font-mono-num px-1.5 py-0.2 rounded bg-white/8 text-emerald-300"
                          >
                            {p}
                          </span>
                        ))}
                        <span className="text-[9.5px] px-1 py-0.2 rounded bg-white/4 text-slate-400">
                          {tb.category}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 line-clamp-2 mt-1 leading-snug">
                        {tb.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
