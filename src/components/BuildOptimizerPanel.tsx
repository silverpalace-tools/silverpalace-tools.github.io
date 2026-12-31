import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  Crown,
  RotateCcw,
  Scale,
  Sparkles,
  Trophy,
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
import type { RotationEntryInput } from '../engine/rotationSimulator';
import {
  compareBuilds,
  rankGearCategory,
  type EvaluationTarget,
  type OptimizerCategory,
  type OptimizerContext,
  type RankGearOptions,
} from '../engine/buildOptimizer';

interface Props {
  character: CharacterDef;
  build: BuildConfig;
  onChangeBuild: (patch: Partial<BuildConfig>) => void;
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
  autoSimulateBuffs: boolean;
  autoTriggerResonance: boolean;
}

type SubMode = 'ranker' | 'compare';

const fmtDmg = (n: number) => Math.ceil(n).toLocaleString();
const fmtSignedPct = (pct: number) => {
  const v = pct * 100;
  if (Math.abs(v) < 0.05) return '0.0%';
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
};

function getRarityRing(rarity?: number): string {
  if (rarity === 5) return 'border-[#d4af68]/60 bg-[#d4af68]/10 text-[#f3d99d]';
  if (rarity === 4) return 'border-purple-400/55 bg-purple-500/12 text-purple-200';
  if (rarity === 3) return 'border-sky-400/55 bg-sky-500/12 text-sky-200';
  return 'border-white/15 bg-white/5 text-slate-200';
}

function cloneBuild(b: BuildConfig): BuildConfig {
  return JSON.parse(JSON.stringify(b)) as BuildConfig;
}

export const BuildOptimizerPanel: React.FC<Props> = ({
  character,
  build,
  onChangeBuild,
  motives,
  epiphanies,
  enchants,
  suits,
  catalysts,
  activeTeamBuffs,
  enemy,
  enemyState,
  meta,
  formula,
  skillLevels,
  rotation,
  autoSimulateBuffs,
  autoTriggerResonance,
}) => {
  const [subMode, setSubMode] = useState<SubMode>('ranker');
  const [category, setCategory] = useState<OptimizerCategory>('motive');
  const [motiveRefineMode, setMotiveRefineMode] =
    useState<RankGearOptions['motiveRefineMode']>('current');
  const [catalystSlotIndex, setCatalystSlotIndex] = useState<0 | 1 | 2>(0);
  const [targetKey, setTargetKey] = useState<string>('auto');

  // Build A snapshots keyed by character ID so switching characters keeps each snapshot cleanly
  const [snapshotsByChar, setSnapshotsByChar] = useState<Record<number, BuildConfig>>({});

  // Auto-seed Build A snapshot when opening Compare for a character with no snapshot yet
  useEffect(() => {
    if (subMode === 'compare' && !snapshotsByChar[character.id]) {
      setSnapshotsByChar((prev) => ({
        ...prev,
        [character.id]: cloneBuild(build),
      }));
    }
  }, [subMode, character.id, snapshotsByChar, build]);

  // Reset method target when switching character
  useEffect(() => {
    setTargetKey('auto');
  }, [character.id]);

  // Build selectable target list
  const targetOptions = useMemo(() => {
    const list: { key: string; label: string; target: EvaluationTarget }[] = [];
    if (rotation.length > 0) {
      list.push({
        key: 'auto',
        label: `Active Rotation (${rotation.reduce((a, r) => a + r.count, 0)} hits)`,
        target: { kind: 'rotation' },
      });
      list.push({
        key: 'fullBurst',
        label: 'Full Burst Preset (Basic + Skill + Ult + Tactical)',
        target: { kind: 'fullBurst' },
      });
    } else {
      list.push({
        key: 'auto',
        label: 'Full Burst Preset (Basic + Skill + Ult + Tactical)',
        target: { kind: 'fullBurst' },
      });
    }
    for (const sk of character.skills) {
      for (const m of sk.methods) {
        if (m.calType === 'Heal') continue;
        list.push({
          key: `m:${sk.id}:${m.id}`,
          label: `${sk.typeLabel}: ${m.name}`,
          target: { kind: 'method', skillId: sk.id, methodId: m.id },
        });
      }
    }
    return list;
  }, [character.skills, rotation]);

  const activeTarget = useMemo<EvaluationTarget>(() => {
    return (
      targetOptions.find((o) => o.key === targetKey)?.target ??
      targetOptions[0]?.target ?? { kind: 'fullBurst' }
    );
  }, [targetOptions, targetKey]);

  const ctx = useMemo<OptimizerContext>(
    () => ({
      character,
      build,
      motives,
      epiphanies,
      enchants,
      suits,
      catalysts,
      activeTeamBuffs,
      enemy,
      enemyState,
      meta,
      formula,
      skillLevels,
      rotation,
      target: activeTarget,
      autoSimulateBuffs,
      autoTriggerResonance,
    }),
    [
      character,
      build,
      motives,
      epiphanies,
      enchants,
      suits,
      catalysts,
      activeTeamBuffs,
      enemy,
      enemyState,
      meta,
      formula,
      skillLevels,
      rotation,
      activeTarget,
      autoSimulateBuffs,
      autoTriggerResonance,
    ]
  );

  const rankData = useMemo(() => {
    if (subMode !== 'ranker') return null;
    return rankGearCategory(ctx, category, {
      motiveRefineMode,
      catalystSlotIndex,
    });
  }, [subMode, ctx, category, motiveRefineMode, catalystSlotIndex]);

  const buildA = snapshotsByChar[character.id] ?? build;
  const comparison = useMemo(() => {
    if (subMode !== 'compare') return null;
    return compareBuilds(ctx, buildA, build);
  }, [subMode, ctx, buildA, build]);

  const bestAvg = rankData?.ranked[0]?.avg ?? 1;

  return (
    <div className="space-y-4">
      {/* WIP Disclaimer Banner */}
      <div className="rounded-xl bg-amber-500/12 border border-amber-400/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-100">
        <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
        <div>
          <strong className="text-amber-200 uppercase tracking-wide text-[11px]">
            Work in Progress — Take with a Big Grain of Salt:
          </strong>{' '}
          <span className="text-amber-100/90">
            Rankings simulate static/rotation math against your current target and settings. Real
            combat performance can vary significantly based on passive uptime, animation timings,
            Energy generation, and team rotation.
          </span>
        </div>
      </div>

      {/* Header Controls Bar */}
      <section className="sp-panel rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Sub-mode Toggle */}
          <div className="flex items-center gap-1 bg-[#0a0d14] p-1 rounded-xl border border-white/10">
            <button
              type="button"
              onClick={() => setSubMode('ranker')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                subMode === 'ranker'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Auto Gear Ranker</span>
            </button>
            <button
              type="button"
              onClick={() => setSubMode('compare')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                subMode === 'compare'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Build A vs Build B</span>
            </button>
          </div>

          {/* Target Metric Selector */}
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400 whitespace-nowrap">Optimize for:</span>
            <select
              value={targetKey}
              onChange={(e) => setTargetKey(e.target.value)}
              className="bg-[#0a0d14] border border-white/12 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-[#d4af68]/60 max-w-[260px]"
            >
              {targetOptions.map((opt) => (
                <option key={opt.key} value={opt.key} className="bg-[#121826]">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Category Pills & Options when in Ranker mode */}
        {subMode === 'ranker' && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-white/8">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'motive', label: 'Motives' },
                  { id: 'suit', label: '4-pc Suits' },
                  { id: 'epiphany', label: 'Epiphanies' },
                  { id: 'catalyst', label: 'Catalysts' },
                ] as { id: OptimizerCategory; label: string }[]
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition border ${
                    category === c.id
                      ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                      : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 border-white/10'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {category === 'motive' && (
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-400">Refine test:</span>
                {(
                  [
                    { id: 'current', label: `Current (R${build.motiveRefine})` },
                    { id: 'r1_5s_r5_4s', label: '5★ R1 / 4★ R5' },
                    { id: 1, label: 'All R1' },
                    { id: 5, label: 'All R5' },
                  ] as { id: RankGearOptions['motiveRefineMode']; label: string }[]
                ).map((opt) => (
                  <button
                    key={String(opt.id)}
                    type="button"
                    onClick={() => setMotiveRefineMode(opt.id)}
                    className={`px-2 py-1 rounded-md border font-medium transition ${
                      motiveRefineMode === opt.id
                        ? 'bg-amber-400/20 text-amber-200 border-amber-400/45'
                        : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 border-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {category === 'catalyst' && (
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-400">Test in slot:</span>
                {([0, 1, 2] as const).map((idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCatalystSlotIndex(idx)}
                    className={`px-2.5 py-1 rounded-md border font-medium transition ${
                      catalystSlotIndex === idx
                        ? 'bg-amber-400/20 text-amber-200 border-amber-400/45'
                        : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 border-white/10'
                    }`}
                  >
                    Slot {idx + 1}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Snapshot Controls when in Build A vs Build B mode */}
        {subMode === 'compare' && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/8 text-xs">
            <p className="text-slate-300">
              <strong className="text-[#f3d99d]">Build A</strong> is your saved snapshot. Adjust any
              gear, substats, Motive, Suit, Catalyst, or Traits on the left to compare live as{' '}
              <strong className="text-sky-300">Build B</strong>.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setSnapshotsByChar((prev) => ({
                    ...prev,
                    [character.id]: cloneBuild(build),
                  }))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#d4af68]/20 hover:bg-[#d4af68]/32 text-[#f3d99d] border border-[#d4af68]/45 font-semibold transition"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Snapshot Current as A</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeBuild(cloneBuild(buildA))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/12 font-medium transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Revert Live to A</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* =================================================================== */}
      {/* SUB-TAB 1: AUTO GEAR RANKER                                         */}
      {/* =================================================================== */}
      {subMode === 'ranker' && rankData && (
        <section className="sp-panel rounded-2xl p-3.5 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-1 border-b border-white/8">
            <div className="flex items-center gap-2 text-slate-300">
              <Sparkles className="w-3.5 h-3.5 text-[#d4af68]" />
              <span>
                Ranking <strong className="text-white">{rankData.ranked.length}</strong> options for{' '}
                <strong className="text-[#f3d99d]">{character.name}</strong> ·{' '}
                <span className="text-slate-400">{rankData.baseline.targetLabel}</span>
              </span>
            </div>
            <div className="font-mono-num text-slate-400">
              Current Baseline Avg:{' '}
              <strong className="text-white">{fmtDmg(rankData.baseline.avg)}</strong>
            </div>
          </div>

          <div className="space-y-2">
            {rankData.ranked.map((opt, idx) => {
              const barPct = bestAvg > 0 ? Math.max(4, Math.min(100, (opt.avg / bestAvg) * 100)) : 0;
              const isGain = opt.deltaPct > 0.0005;
              const isLoss = opt.deltaPct < -0.0005;
              return (
                <div
                  key={`${category}_${opt.id}`}
                  className={`relative overflow-hidden rounded-xl border p-2.5 sm:p-3 transition ${
                    opt.isEquipped
                      ? 'border-[#d4af68]/65 bg-[#d4af68]/[0.08]'
                      : idx === 0
                      ? 'border-emerald-400/45 bg-emerald-500/[0.05]'
                      : 'border-white/10 bg-[#0a0d14]/75 hover:border-white/20'
                  }`}
                >
                  {/* Relative performance background bar */}
                  <div
                    className={`pointer-events-none absolute inset-y-0 left-0 opacity-20 ${
                      idx === 0
                        ? 'bg-gradient-to-r from-emerald-500/70 to-emerald-400/10'
                        : opt.isEquipped
                        ? 'bg-gradient-to-r from-[#d4af68]/70 to-[#d4af68]/10'
                        : 'bg-gradient-to-r from-sky-500/50 to-transparent'
                    }`}
                    style={{ width: `${barPct}%` }}
                  />

                  <div className="relative flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {/* Rank Badge */}
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono-num text-xs font-bold shrink-0 border ${
                          idx === 0
                            ? 'bg-amber-400/20 text-amber-200 border-amber-400/50'
                            : idx === 1
                            ? 'bg-slate-300/15 text-slate-200 border-slate-400/35'
                            : idx === 2
                            ? 'bg-orange-500/15 text-orange-200 border-orange-400/35'
                            : 'bg-white/5 text-slate-400 border-white/10'
                        }`}
                      >
                        {idx === 0 ? <Crown className="w-3.5 h-3.5" /> : `#${idx + 1}`}
                      </div>

                      {/* Item Icon */}
                      {opt.icon && (
                        <div
                          className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 overflow-hidden ${getRarityRing(
                            opt.rarity
                          )}`}
                        >
                          <img
                            src={`./${opt.icon}`}
                            alt={opt.name}
                            className="w-8 h-8 object-contain"
                          />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs sm:text-sm font-semibold text-white truncate">
                            {opt.name}
                          </span>
                          {opt.isEquipped && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#d4af68]/25 text-[#f3d99d] border border-[#d4af68]/50">
                              <Check className="w-2.5 h-2.5" /> Equipped
                            </span>
                          )}
                          {idx === 0 && !opt.isEquipped && (
                            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/45">
                              Best
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          <span>{opt.subtitle}</span>
                          {opt.keyStatHint && (
                            <span className="text-slate-500"> · {opt.keyStatHint}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Damage & Delta + Equip CTA */}
                    <div className="flex items-center gap-3 shrink-0 ml-auto">
                      <div className="text-right font-mono-num">
                        <div className="text-xs sm:text-sm font-bold text-white">
                          {fmtDmg(opt.avg)}
                          <span className="text-[10px] font-normal text-slate-400 ml-1">AVG</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {opt.dps > 0 ? (
                            <span className="text-emerald-300/90 font-semibold mr-1.5">
                              {fmtDmg(opt.dps)}/s
                            </span>
                          ) : null}
                          CRIT {fmtDmg(opt.crit)}
                        </div>
                      </div>

                      <div
                        className={`min-w-[64px] text-center font-mono-num text-xs font-bold px-2 py-1 rounded-lg border ${
                          isGain
                            ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/45'
                            : isLoss
                            ? 'bg-rose-500/15 text-rose-200 border-rose-400/40'
                            : 'bg-white/6 text-slate-300 border-white/15'
                        }`}
                      >
                        {fmtSignedPct(opt.deltaPct)}
                      </div>

                      <button
                        type="button"
                        disabled={opt.isEquipped}
                        onClick={() => onChangeBuild(opt.patch)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition border ${
                          opt.isEquipped
                            ? 'bg-white/5 text-slate-500 border-white/8 cursor-default'
                            : 'bg-[#d4af68]/20 hover:bg-[#d4af68]/35 text-[#f3d99d] border-[#d4af68]/45'
                        }`}
                      >
                        {opt.isEquipped ? 'Active' : 'Equip'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: BUILD A VS BUILD B COMPARATOR                            */}
      {/* =================================================================== */}
      {subMode === 'compare' && comparison && (
        <div className="space-y-4">
          {/* Headline Summary Card */}
          <section className="sp-panel rounded-2xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <div className="rounded-xl bg-[#0a0d14] border border-[#d4af68]/35 p-3">
                <div className="text-[10px] uppercase tracking-wider font-bold text-[#f3d99d]">
                  Build A (Snapshot)
                </div>
                <div className="text-xl font-bold font-mono-num text-white mt-0.5">
                  {fmtDmg(comparison.evalA.avg)}
                </div>
                <div className="text-[11px] font-mono-num text-slate-400">
                  {comparison.evalA.dps > 0 && (
                    <span className="text-emerald-300 font-semibold mr-2">
                      {fmtDmg(comparison.evalA.dps)}/s ({comparison.evalA.durationSec.toFixed(2)}s)
                    </span>
                  )}
                  CRIT {fmtDmg(comparison.evalA.crit)}
                </div>
              </div>

              <div className="flex flex-col items-center justify-center text-center py-1">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  {comparison.evalB.targetLabel}
                </div>
                <div
                  className={`mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-mono-num text-base font-bold border ${
                    comparison.deltaPct > 0.0005
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                      : comparison.deltaPct < -0.0005
                      ? 'bg-rose-500/18 text-rose-200 border-rose-400/45'
                      : 'bg-white/8 text-slate-300 border-white/15'
                  }`}
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>{fmtSignedPct(comparison.deltaPct)}</span>
                </div>
                <div className="text-[11px] font-mono-num text-slate-400 mt-1">
                  {comparison.deltaAvg >= 0 ? '+' : ''}
                  {Math.round(comparison.deltaAvg).toLocaleString()} AVG DMG
                </div>
              </div>

              <div className="rounded-xl bg-[#0a0d14] border border-sky-400/40 p-3">
                <div className="text-[10px] uppercase tracking-wider font-bold text-sky-300">
                  Build B (Live Current)
                </div>
                <div className="text-xl font-bold font-mono-num text-white mt-0.5">
                  {fmtDmg(comparison.evalB.avg)}
                </div>
                <div className="text-[11px] font-mono-num text-slate-400">
                  {comparison.evalB.dps > 0 && (
                    <span className="text-emerald-300 font-semibold mr-2">
                      {fmtDmg(comparison.evalB.dps)}/s ({comparison.evalB.durationSec.toFixed(2)}s)
                    </span>
                  )}
                  CRIT {fmtDmg(comparison.evalB.crit)}
                </div>
              </div>
            </div>

            {comparison.changes.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/8 text-[11px]">
                <span className="text-slate-400 font-semibold">Changes:</span>
                {comparison.changes.map((ch) => (
                  <span
                    key={ch}
                    className="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-200 border border-sky-400/35"
                  >
                    {ch}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 pt-2 border-t border-white/8">
                Build A and Build B are currently identical. Change any Motive, Epiphany, substat,
                4-pc Suit, Catalyst, or Trait level on the left panel to see the live damage diff!
              </p>
            )}
          </section>

          {/* Stat Diff Grid */}
          <section className="sp-panel rounded-2xl p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#e6c88a]">
              Stat Comparison (A → B)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {comparison.statDiffs.map((row) => {
                const fmtVal = (v: number) =>
                  row.isPercent ? `${(v * 100).toFixed(1)}%` : Math.round(v).toLocaleString();
                const changed = Math.abs(row.delta) > (row.isPercent ? 0.0005 : 0.5);
                return (
                  <div
                    key={row.key}
                    className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs ${
                      changed
                        ? 'bg-white/[0.04] border-white/15'
                        : 'bg-[#0a0d14]/60 border-white/6 opacity-75'
                    }`}
                  >
                    <span className="text-slate-300 font-medium">{row.label}</span>
                    <div className="flex items-center gap-2 font-mono-num">
                      <span className="text-slate-400">{fmtVal(row.valueA)}</span>
                      <span className="text-slate-600">→</span>
                      <span className="text-white font-semibold">{fmtVal(row.valueB)}</span>
                      {changed && (
                        <span
                          className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                            row.delta > 0
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {row.delta > 0 ? '+' : ''}
                          {fmtVal(row.delta)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Per-Skill Damage Diff Table */}
          <section className="sp-panel rounded-2xl p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#e6c88a]">
              Skill-by-Skill Damage Diff
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3">Move</th>
                    <th className="py-2 px-2 text-right">Build A Avg</th>
                    <th className="py-2 px-2 text-right">Build B Avg</th>
                    <th className="py-2 pl-2 text-right">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6 font-mono-num">
                  {comparison.skillDiffs.map((sk) => {
                    const isGain = sk.deltaPct > 0.0005;
                    const isLoss = sk.deltaPct < -0.0005;
                    return (
                      <tr key={`${sk.skillId}_${sk.methodId}`} className="hover:bg-white/[0.02]">
                        <td className="py-2 pr-3 font-sans">
                          <div className="text-slate-200 font-medium">{sk.methodName}</div>
                          <div className="text-[10px] text-slate-500">{sk.skillName}</div>
                        </td>
                        <td className="py-2 px-2 text-right text-slate-400">{fmtDmg(sk.avgA)}</td>
                        <td className="py-2 px-2 text-right text-white font-semibold">
                          {fmtDmg(sk.avgB)}
                        </td>
                        <td className="py-2 pl-2 text-right">
                          <span
                            className={`inline-block px-2 py-0.5 rounded font-bold text-[11px] ${
                              isGain
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : isLoss
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'text-slate-400'
                            }`}
                          >
                            {fmtSignedPct(sk.deltaPct)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
