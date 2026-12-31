import React, { useMemo, useState } from 'react';
import {
  Calculator,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Flame,
  Heart,
  Info,
  Layers,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type {
  BuildConfig,
  CatalystDef,
  CharacterDef,
  ComputedStats,
  DamageResult,
  ElementDef,
  EnchantDef,
  EnemyDef,
  EnemyState,
  EpiphanyDef,
  FormulaConfig,
  GameMeta,
  MotiveDef,
  SkillDef,
  SubHitBreakdown,
  SubSuitDef,
  TeamBuffDef,
} from '../types';
import {
  calculateHitDamage,
  computeMethodSubHits,
  formatRawStatValue,
  getActiveFourPieceSuitId,
  getCharacterBasicCombo,
  getCharacterExtraCombos,
  STAT_LABELS,
} from '../engine/damageCalculator';
import { simulateRotation, type RotationEntryInput } from '../engine/rotationSimulator';
import { formatFrameTooltip, getMoveFrameTiming } from '../engine/frameData';
import { BuildOptimizerPanel } from './BuildOptimizerPanel';

export type RotationItem = RotationEntryInput;

interface InspectedHit {
  title: string;
  subtitle: string;
  elementKey: string;
  result: DamageResult;
  subHits?: SubHitBreakdown[];
}

interface Props {
  character: CharacterDef;
  build: BuildConfig;
  onChangeBuild: (patch: Partial<BuildConfig>) => void;
  selectedMotive: MotiveDef | null;
  selectedEpiphany: EpiphanyDef | null;
  motives: MotiveDef[];
  epiphanies: EpiphanyDef[];
  enchants: EnchantDef[];
  suits: SubSuitDef[];
  catalysts: CatalystDef[];
  activeTeamBuffs: TeamBuffDef[];
  stats: ComputedStats;
  enemy: EnemyDef;
  enemyState: EnemyState;
  meta: GameMeta;
  formula: FormulaConfig;
  skillLevels: Record<number, number>;
  onChangeSkillLevel: (skillId: number, lv: number) => void;
  onSetAllSkillLevels: (lv: number) => void;
  rotation: RotationItem[];
  onAddToRotation: (item: Omit<RotationItem, 'uid' | 'count'>) => void;
  onAddBatchToRotation: (items: Omit<RotationItem, 'uid' | 'count'>[]) => void;
  onMoveRotationItem: (fromIdx: number, toIdx: number) => void;
  onUpdateRotationCount: (uid: string, count: number) => void;
  onRemoveRotationItem: (uid: string) => void;
  onClearRotation: () => void;
}

type ViewTab = 'skills' | 'raw' | 'rotation' | 'optimizer';

const fmtNum = (n: number) => Math.round(n).toLocaleString();
const fmtDmg = (n: number) => Math.ceil(n).toLocaleString();
const fmtPct = (n: number, digits = 2) => `${(n * 100).toFixed(digits)}%`;

function formatSubHitLine(
  subHits: SubHitBreakdown[],
  field: 'mv' | 'nonCrit' | 'crit'
): string {
  return subHits
    .map((sh) => {
      const val =
        field === 'mv'
          ? `${(sh.mv * 100).toFixed(2)}%`
          : fmtDmg(field === 'nonCrit' ? sh.nonCrit : sh.crit);
      return sh.count > 1 ? `${val}×${sh.count}` : val;
    })
    .join(' + ');
}

export const SkillsDamageView: React.FC<Props> = ({
  character,
  build,
  onChangeBuild,
  selectedMotive,
  selectedEpiphany,
  motives,
  epiphanies,
  enchants,
  suits,
  catalysts,
  activeTeamBuffs,
  stats,
  enemy,
  enemyState,
  meta,
  formula,
  skillLevels,
  onChangeSkillLevel,
  onSetAllSkillLevels,
  rotation,
  onAddToRotation,
  onAddBatchToRotation,
  onMoveRotationItem,
  onUpdateRotationCount,
  onRemoveRotationItem,
  onClearRotation,
}) => {
  const [viewTab, setViewTab] = useState<ViewTab>('skills');
  const [expandedDescs, setExpandedDescs] = useState<Record<number, boolean>>({});
  const [rawSearch, setRawSearch] = useState('');
  const [rawSkillFilter, setRawSkillFilter] = useState<number | 'all'>('all');
  const [inspected, setInspected] = useState<InspectedHit | null>(null);
  const [globalLv, setGlobalLv] = useState(10);
  const [autoSimulateBuffs, setAutoSimulateBuffs] = useState(true);
  const [autoTriggerResonance, setAutoTriggerResonance] = useState(true);

  const elemByKey = useMemo(() => {
    const map: Record<string, ElementDef> = {};
    for (const el of meta.elements) map[el.key] = el;
    return map;
  }, [meta.elements]);

  const primaryElemBonus =
    stats.allDmg + stats.allElemDmg + (stats.elementDmg[character.elementKey] ?? 0);

  const basicCombo = useMemo(() => getCharacterBasicCombo(character), [character]);
  const extraCombos = useMemo(() => getCharacterExtraCombos(character), [character]);

  const handleAddComboPreset = (
    skillId: number,
    skillName: string,
    methodIds: number[]
  ) => {
    const sk = character.skills.find((s) => s.id === skillId);
    if (!sk) return;
    const batch: Omit<RotationItem, 'uid' | 'count'>[] = [];
    for (const mid of methodIds) {
      const m = sk.methods.find((x) => x.id === mid);
      if (!m) continue;
      batch.push({
        skillId: sk.id,
        skillName,
        label: m.name,
        isRawHit: false,
        itemId: m.id,
      });
    }
    if (batch.length > 0) onAddBatchToRotation(batch);
  };

  const handleAddFullBurst = () => {
    const batch: Omit<RotationItem, 'uid' | 'count'>[] = [];
    // 1. Basic Combo 1-N
    if (basicCombo) {
      const s1 = character.skills.find((s) => s.id === basicCombo.skillId);
      if (s1) {
        for (const mid of basicCombo.methodIds) {
          const m = s1.methods.find((x) => x.id === mid);
          if (m) {
            batch.push({
              skillId: s1.id,
              skillName: s1.name,
              label: m.name,
              isRawHit: false,
              itemId: m.id,
            });
          }
        }
      }
    }
    // 2. Skill, Ultimate, Tactical Assault (all non-heal moves)
    for (const stype of [2, 3, 4]) {
      const sk = character.skills.find((s) => s.type === stype);
      if (!sk) continue;
      for (const m of sk.methods) {
        if (m.calType === 'Heal') continue;
        batch.push({
          skillId: sk.id,
          skillName: sk.name,
          label: m.name,
          isRawHit: false,
          itemId: m.id,
        });
      }
    }
    if (batch.length > 0) onAddBatchToRotation(batch);
  };

  // Sample damage mult preview (for stat bar)
  const sampleMults = useMemo(() => {
    const dummyHit = {
      calType: 'Normal',
      attackType: 'BasicAttack',
      element: character.elementKey,
      sourceAttr: 'Causer_ATK',
      scales: [1],
      adds: [0],
    };
    return calculateHitDamage(dummyHit, 1, stats, enemy, enemyState, meta, formula);
  }, [character.elementKey, stats, enemy, enemyState, meta, formula]);

  // All raw engine hits flattened
  const allRawHits = useMemo(() => {
    const rows: {
      skill: SkillDef;
      hit: SkillDef['hits'][number];
      lv: number;
      res: DamageResult;
    }[] = [];
    const q = rawSearch.trim().toLowerCase();
    for (const sk of character.skills) {
      if (rawSkillFilter !== 'all' && sk.id !== rawSkillFilter) continue;
      const lv = Math.min(20, (skillLevels[sk.id] ?? 10) + (stats.bonusSkillLevels[sk.type] || 0));
      for (const h of sk.hits) {
        if (
          q &&
          !String(h.id).includes(q) &&
          !h.attackType.toLowerCase().includes(q) &&
          !h.calType.toLowerCase().includes(q) &&
          !h.element.toLowerCase().includes(q) &&
          !sk.name.toLowerCase().includes(q)
        ) {
          continue;
        }
        rows.push({
          skill: sk,
          hit: h,
          lv,
          res: calculateHitDamage(h, lv, stats, enemy, enemyState, meta, formula),
        });
      }
    }
    return rows;
  }, [character.skills, rawSkillFilter, rawSearch, skillLevels, stats, enemy, enemyState, meta, formula]);

  // Rotation totals (stateful step-by-step buffs, auto Vulnerability, and auto Elemental Resonance procs)
  const rotationComputed = useMemo(() => {
    return simulateRotation({
      character,
      build,
      meta,
      motive: selectedMotive,
      epiphany: selectedEpiphany,
      enchants,
      suits,
      catalysts,
      activeTeamBuffs,
      skillLevels,
      enemy,
      enemyState,
      formula,
      rotation,
      simulateDynamicBuffs: autoSimulateBuffs,
      autoTriggerResonance,
    });
  }, [
    autoSimulateBuffs,
    autoTriggerResonance,
    character,
    build,
    meta,
    selectedMotive,
    selectedEpiphany,
    enchants,
    suits,
    catalysts,
    activeTeamBuffs,
    rotation,
    skillLevels,
    enemy,
    enemyState,
    formula,
  ]);

  return (
    <div className="flex flex-col gap-4">
      {/* CHARACTER HERO & LIVE COMPUTED STAT SHEET */}
      <section
        className="sp-panel rounded-2xl relative overflow-hidden p-4 sm:p-5"
        style={{
          borderColor: `${character.elementColor}55`,
        }}
      >
        {/* Subtle Element Glow + Character Illustration Backdrop */}
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full blur-3xl opacity-20"
          style={{ backgroundColor: character.elementColor }}
        />
        {character.illustration && (
          <img
            src={`./${character.illustration}`}
            alt=""
            className="pointer-events-none hidden md:block absolute right-0 top-0 h-full max-w-[340px] object-contain object-right opacity-25 select-none"
          />
        )}

        <div className="relative z-10 flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden bg-[#0a0d14] shrink-0 border-2 shadow-lg"
              style={{ borderColor: character.rarity >= 5 ? '#e6c88a' : '#a78bfa' }}
            >
              {character.bustIcon || character.headIcon ? (
                <img
                  src={`./${character.bustIcon || character.headIcon}`}
                  alt={character.name}
                  className="w-full h-full object-cover object-top"
                />
              ) : null}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-wide">
                  {character.name}
                </h1>
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border"
                  style={{
                    backgroundColor: `${character.elementColor}28`,
                    borderColor: `${character.elementColor}88`,
                    color: '#f8fafc',
                  }}
                >
                  {character.elementIcon && (
                    <img
                      src={`./${character.elementIcon}`}
                      alt={character.elementName}
                      className="w-3.5 h-3.5 object-contain"
                    />
                  )}
                  {character.elementName}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-white/8 text-slate-200 border border-white/12">
                  {character.identityIcon && (
                    <img
                      src={`./${character.identityIcon}`}
                      alt={character.identityName}
                      className="w-3.5 h-3.5 object-contain"
                    />
                  )}
                  {character.identityName}
                </span>
                <span
                  className={`text-xs font-mono-num font-bold ${
                    character.rarity >= 5 ? 'text-[#e6c88a]' : 'text-violet-300'
                  }`}
                >
                  {'★'.repeat(character.rarity)}
                </span>
              </div>
              {character.title && (
                <p className="text-xs text-slate-400 mt-0.5">{character.title}</p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400 font-mono-num">
                <span>
                  Base ATK: <strong className="text-slate-200">{stats.totalBaseAtk}</strong>{' '}
                  <span className="text-slate-500">
                    ({stats.charBaseAtk}+{stats.motiveBaseAtk})
                  </span>
                </span>
                <span>
                  Base HP: <strong className="text-slate-200">{stats.totalBaseHp.toLocaleString()}</strong>
                </span>
                <span>
                  Base DEF: <strong className="text-slate-200">{stats.totalBaseDef}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Live Computed Combat Stats Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              {
                label: 'Final ATK',
                val: fmtNum(stats.finalAtk),
                sub: `${stats.totalBaseAtk} +${Math.round(stats.finalAtk - stats.totalBaseAtk)}`,
                accent: 'text-white',
              },
              {
                label: 'Final HP',
                val: fmtNum(stats.finalHp),
                sub: `${stats.totalBaseHp.toLocaleString()} +${Math.round(stats.finalHp - stats.totalBaseHp).toLocaleString()}`,
                accent: 'text-emerald-300',
              },
              {
                label: 'Final DEF',
                val: fmtNum(stats.finalDef),
                sub: `${stats.totalBaseDef} +${Math.round(stats.finalDef - stats.totalBaseDef)}`,
                accent: 'text-sky-300',
              },
              {
                label: 'CRIT Rate',
                val: `${(Math.min(1, Math.max(0, stats.critRate)) * 100).toFixed(2)}%`,
                sub: '',
                accent: 'text-amber-300',
              },
              {
                label: 'CRIT DMG',
                val: `${(stats.critDmg * 100).toFixed(2)}%`,
                sub:
                  stats.chargeCritDmgBonus > 0
                    ? `Chg +${(stats.chargeCritDmgBonus * 100).toFixed(1)}%`
                    : '',
                accent: 'text-[#f3d99d]',
              },
              {
                label: 'Res CRIT Rate',
                val: `${(Math.min(1, Math.max(0, stats.abnCritRate)) * 100).toFixed(2)}%`,
                sub: 'Elemental Resonance',
                accent: 'text-violet-300',
              },
              {
                label: 'Res CRIT DMG',
                val: `${(stats.abnCritDmg * 100).toFixed(2)}%`,
                sub: 'Resonance Multiplier',
                accent: 'text-purple-300',
              },
              {
                label: `${character.elementName} DMG`,
                val: `+${(primaryElemBonus * 100).toFixed(2)}%`,
                sub:
                  stats.selfSkillDmg > 0
                    ? `Skill +${(stats.selfSkillDmg * 100).toFixed(2)}%`
                    : '',
                accent: 'text-fuchsia-300',
              },
              {
                label: 'DEF Mult',
                val: `${(sampleMults.defMult * 100).toFixed(1)}%`,
                sub: `Eff DEF ${Math.round(sampleMults.effDef)}`,
                accent: 'text-slate-200',
              },
              {
                label: 'RES × Break',
                val: `${(sampleMults.resMult * sampleMults.unstunMult * 100).toFixed(1)}%`,
                sub: enemyState.isStunned
                  ? `Stunned · Exec ×${Math.floor(sampleMults.autoStunVulnMult * 100)}%`
                  : `Unstunned · BE ${Math.round(stats.pursueBreakDef)}`,
                accent:
                  sampleMults.resMult * sampleMults.unstunMult >= 1
                    ? 'text-emerald-300'
                    : 'text-rose-300',
              },
            ].map((cell) => (
              <div
                key={cell.label}
                className="rounded-xl bg-[#0a0d14]/85 border border-white/8 px-2.5 py-2 backdrop-blur-sm"
              >
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  {cell.label}
                </div>
                <div className={`text-sm font-mono-num font-bold mt-0.5 ${cell.accent}`}>
                  {cell.val}
                </div>
                {cell.sub && (
                  <div className="text-[9.5px] font-mono-num text-slate-500 mt-0.5 truncate">
                    {cell.sub}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Selectable Self-Passives & Conditional Gear Combat Buffs Strip */}
          {(() => {
            const passiveSkill = character.skills.find((s) => s.type === 6 || s.type === 5);
            const motiveRef = selectedMotive
              ? selectedMotive.refines.find((r) => r.level === build.motiveRefine) ??
                selectedMotive.refines[0]
              : null;
            const activeSuitId = getActiveFourPieceSuitId(build.subEquipment) ?? build.suitId;
            const activeSuit = suits.find((s) => s.id === activeSuitId) ?? null;

            const fmtStats = (st?: Record<string, number>) => {
              if (!st) return '';
              const entries = Object.entries(st);
              if (entries.length === 0) return '';
              return entries
                .map(([k, v]) => `${STAT_LABELS[k] || k} ${formatRawStatValue(k, v)}`)
                .join(', ');
            };

            const toggles: {
              key: string;
              label: string;
              statsText: string;
              active: boolean;
              onToggle: () => void;
            }[] = [];

            if (passiveSkill && Object.keys(passiveSkill.parsedStats || {}).length > 0) {
              toggles.push({
                key: 'passive',
                label: `Passive: ${passiveSkill.name}`,
                statsText: fmtStats(passiveSkill.parsedStats),
                active: !!build.includePassiveSkill,
                onToggle: () =>
                  onChangeBuild({ includePassiveSkill: !build.includePassiveSkill }),
              });
            }
            if (selectedMotive && motiveRef && Object.keys(motiveRef.parsedStats || {}).length > 0) {
              toggles.push({
                key: 'motive',
                label: `Motive: ${selectedMotive.name}`,
                statsText: fmtStats(motiveRef.parsedStats),
                active: !!build.includeMotivePassive,
                onToggle: () =>
                  onChangeBuild({ includeMotivePassive: !build.includeMotivePassive }),
              });
            }
            if (selectedEpiphany && Object.keys(selectedEpiphany.parsedStats || {}).length > 0) {
              toggles.push({
                key: 'epiphany',
                label: `Epiphany: ${selectedEpiphany.name}`,
                statsText: fmtStats(selectedEpiphany.parsedStats),
                active: !!build.includeEpiphanyPassive,
                onToggle: () =>
                  onChangeBuild({ includeEpiphanyPassive: !build.includeEpiphanyPassive }),
              });
            }
            if (activeSuit && Object.keys(activeSuit.parsedStats || {}).length > 0) {
              toggles.push({
                key: 'suit',
                label: `4/4 Suit: ${activeSuit.name}`,
                statsText: fmtStats(activeSuit.parsedStats),
                active: !!build.includeSuitPassive,
                onToggle: () =>
                  onChangeBuild({ includeSuitPassive: !build.includeSuitPassive }),
              });
            }

            if (toggles.length === 0) return null;

            return (
              <div className="rounded-xl bg-[#090b10]/85 border border-white/8 px-3 py-2 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-400">
                    In-Combat Self & Gear Buffs (toggle OFF to match Character Sheet)
                  </span>
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeBuild({
                          includePassiveSkill: false,
                          includeMotivePassive: false,
                          includeEpiphanyPassive: false,
                          includeSuitPassive: false,
                        })
                      }
                      className="px-2 py-0.5 rounded bg-white/6 hover:bg-white/14 text-slate-300 border border-white/10 transition"
                    >
                      Sheet Only (All Off)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeBuild({
                          includePassiveSkill: true,
                          includeMotivePassive: true,
                          includeEpiphanyPassive: true,
                          includeSuitPassive: true,
                        })
                      }
                      className="px-2 py-0.5 rounded bg-emerald-500/18 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/35 font-medium transition"
                    >
                      Enable All Combat Buffs
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {toggles.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={t.onToggle}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border transition ${
                        t.active
                          ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/50'
                          : 'bg-white/[0.03] text-slate-400 border-white/10 hover:border-white/25 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          t.active ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-slate-600'
                        }`}
                      />
                      <span className="font-medium">{t.label}</span>
                      <span className="font-mono-num text-[10px] opacity-85">
                        ({t.statsText})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      </section>

      {/* VIEW MODE BAR & GLOBAL SKILL LEVEL */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-1 bg-[#0e111a] p-1 rounded-xl border border-white/10 w-full sm:w-auto">
          {[
            { id: 'skills' as ViewTab, label: 'All Skills & Moves', icon: Flame },
            {
              id: 'raw' as ViewTab,
              label: `Engine Hits (${character.skills.reduce((a, s) => a + s.hits.length, 0)})`,
              icon: Database,
            },
            {
              id: 'rotation' as ViewTab,
              label: `Rotation (${rotation.reduce((a, r) => a + r.count, 0)})`,
              icon: Layers,
            },
            {
              id: 'optimizer' as ViewTab,
              label: 'Ranker & Compare (WIP)',
              icon: Trophy,
            },
          ].map(({ id, label, icon: Icon }) => {
            const active = viewTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setViewTab(id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  active
                    ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 bg-[#0e111a] px-3 py-1.5 rounded-xl border border-white/10 text-xs">
          <span className="text-slate-400">Set All Skills Lv:</span>
          <input
            type="range"
            min={1}
            max={20}
            value={globalLv}
            onChange={(e) => {
              const lv = Number(e.target.value);
              setGlobalLv(lv);
              onSetAllSkillLevels(lv);
            }}
            className="w-24 accent-[#d4af68]"
          />
          <span className="font-mono-num font-bold text-[#f3d99d] w-7 text-right">
            Lv.{globalLv}
          </span>
        </div>
      </div>

      {/* 1-CLICK QUICK COMBO PRESET BAR */}
      <div className="sp-panel rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-2">
        <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-400 mr-1">
          Quick Add to Rotation:
        </span>
        {basicCombo && (
          <button
            type="button"
            onClick={() =>
              handleAddComboPreset(basicCombo.skillId, basicCombo.skillName, basicCombo.methodIds)
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#d4af68]/18 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/40 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            {basicCombo.shortLabel}
          </button>
        )}
        {extraCombos.map((ec) => (
          <button
            key={ec.id}
            type="button"
            onClick={() => handleAddComboPreset(ec.skillId, ec.skillName, ec.methodIds)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/14 text-slate-200 border border-white/12 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            {ec.shortLabel}
          </button>
        ))}
        {[
          { type: 2, label: 'Skill' },
          { type: 3, label: 'Ultimate' },
          { type: 4, label: 'Tactical' },
        ].map(({ type, label }) => {
          const sk = character.skills.find((s) => s.type === type);
          const dmgMoves = sk?.methods.filter((m) => m.calType !== 'Heal') ?? [];
          if (!sk || dmgMoves.length === 0) return null;
          return (
            <button
              key={type}
              type="button"
              onClick={() =>
                handleAddComboPreset(
                  sk.id,
                  sk.name,
                  dmgMoves.map((m) => m.id)
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/14 text-slate-200 border border-white/12 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              {label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={handleAddFullBurst}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-sky-500/18 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 transition ml-auto"
        >
          <Sparkles className="w-3.5 h-3.5" />
          + Full Burst Cycle
        </button>
      </div>

      {/* TAB A: ALL SKILLS & NAMED ATTACK MOVES */}
      {viewTab === 'skills' && (
        <div className="space-y-4">
          {character.skills.map((skill) => {
            const baseLv = skillLevels[skill.id] ?? 10;
            const bonusLv = stats.bonusSkillLevels[skill.type] || 0;
            const lv = Math.min(20, baseLv + bonusLv);
            const isPassiveOnly = skill.methods.length === 0 && skill.hits.length === 0;
            const isExpanded = !!expandedDescs[skill.id];

            // Compute skill combo sum for active combat moves (non-heal)
            const methodRows = skill.methods.map((m) => ({
              method: m,
              res: calculateHitDamage(m, lv, stats, enemy, enemyState, meta, formula),
              subHits: computeMethodSubHits(m, skill, lv, stats, enemy, enemyState, meta, formula),
              timing: getMoveFrameTiming(character.id, m.id),
            }));

            // Check if this skill has the numbered Basic Combo (1-N)
            const skillBasicCombo =
              basicCombo && basicCombo.skillId === skill.id ? basicCombo : null;
            const basicComboSummary = skillBasicCombo
              ? methodRows
                  .filter((row) => skillBasicCombo.methodIds.includes(row.method.id))
                  .reduce(
                    (acc, row) => ({
                      mv: acc.mv + row.res.mv,
                      hits: acc.hits + row.method.hitCount,
                      nonCrit: acc.nonCrit + row.res.nonCrit,
                      crit: acc.crit + row.res.crit,
                      avg: acc.avg + row.res.avg,
                      stun: acc.stun + row.method.stunHit,
                      durationSec: acc.durationSec + (row.timing?.comboSec ?? 0),
                    }),
                    { mv: 0, hits: 0, nonCrit: 0, crit: 0, avg: 0, stun: 0, durationSec: 0 }
                  )
              : null;

            return (
              <section key={skill.id} className="sp-panel rounded-2xl overflow-hidden">
                {/* Skill Header */}
                <div className="p-3.5 sm:p-4 bg-white/[0.02] border-b border-white/8 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-[#0a0d14] border border-white/12 flex items-center justify-center shrink-0 overflow-hidden">
                      {skill.icon ? (
                        <img
                          src={`./${skill.icon}`}
                          alt={skill.name}
                          className="w-9 h-9 object-contain"
                        />
                      ) : (
                        <Sparkles className="w-5 h-5 text-[#e6c88a]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded bg-[#d4af68]/15 text-[#f3d99d] border border-[#d4af68]/30">
                          {skill.typeLabel}
                        </span>
                        <h3 className="text-sm sm:text-base font-semibold text-white truncate">
                          {skill.name}
                        </h3>
                      </div>
                      {skill.desc && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDescs((prev) => ({ ...prev, [skill.id]: !prev[skill.id] }))
                          }
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                        >
                          {isExpanded ? (
                            <>
                              Hide description <ChevronUp className="w-3 h-3" />
                            </>
                          ) : (
                            <>
                              Show skill details <ChevronDown className="w-3 h-3" />
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {isPassiveOnly ? (
                    Object.keys(skill.parsedStats || {}).length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeBuild({ includePassiveSkill: !build.includePassiveSkill })
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                          build.includePassiveSkill
                            ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                            : 'bg-white/5 text-slate-400 border-white/12 hover:bg-white/10 hover:text-slate-200'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            build.includePassiveSkill ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                        {build.includePassiveSkill ? 'Passive Buff Active' : 'Enable Passive Buff'}
                      </button>
                    )
                  ) : (
                    <div className="flex items-center gap-2 bg-[#0a0d14] px-2.5 py-1.5 rounded-lg border border-white/10">
                      <span className="text-[11px] text-slate-400">Skill Lv</span>
                      <input
                        type="range"
                        min={1}
                        max={20}
                        value={baseLv}
                        onChange={(e) => onChangeSkillLevel(skill.id, Number(e.target.value))}
                        className="w-20 accent-[#d4af68]"
                      />
                      <span className="font-mono-num text-xs font-bold text-[#f3d99d] min-w-[24px] text-right">
                        {baseLv}
                      </span>
                      {bonusLv > 0 && (
                        <span
                          title={`Effective Lv.${lv} (+${bonusLv} from Ending Effect)`}
                          className="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
                        >
                          +{bonusLv}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {isExpanded && skill.desc && (
                  <div className="px-4 py-3 bg-[#0a0d14]/70 border-b border-white/8 text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {skill.desc}
                  </div>
                )}

                {isPassiveOnly ? (
                  <div className="px-4 py-3 text-xs text-slate-300 leading-relaxed whitespace-pre-line space-y-2">
                    <div>{skill.desc || skill.brief || 'Passive trait with no direct damage hits.'}</div>
                    {Object.keys(skill.parsedStats || {}).length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {Object.entries(skill.parsedStats || {}).map(([k, v]) => (
                          <span
                            key={k}
                            className={`text-[10.5px] font-mono-num px-2 py-0.5 rounded border ${
                              build.includePassiveSkill
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                                : 'bg-white/5 text-slate-400 border-white/10'
                            }`}
                          >
                            {STAT_LABELS[k] || k} {formatRawStatValue(k, v)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : methodRows.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/8 text-[10.5px] uppercase tracking-wider text-slate-400 bg-[#0b0e15]/70">
                          <th className="py-2.5 pl-4 pr-2">Attack / Move</th>
                          <th className="py-2.5 px-2 text-right">MV (Lv.{lv})</th>
                          <th className="py-2.5 px-2 text-right">Non-Crit</th>
                          <th className="py-2.5 px-2 text-right text-[#f3d99d]">Crit</th>
                          <th className="py-2.5 px-2 text-right text-sky-300">Average</th>
                          <th className="py-2.5 px-2 text-right hidden sm:table-cell">Stun</th>
                          <th className="py-2.5 pl-2 pr-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06] text-xs">
                        {skillBasicCombo && basicComboSummary && (
                          <tr className="bg-gradient-to-r from-[#d4af68]/14 via-[#d4af68]/6 to-transparent border-b border-[#d4af68]/30">
                            <td className="py-2.5 pl-4 pr-2">
                              <div className="flex items-center gap-2">
                                <Sparkles className="w-4 h-4 text-[#f3d99d] shrink-0" />
                                <div>
                                  <div className="font-bold text-[#f3d99d]">
                                    {skillBasicCombo.label}
                                  </div>
                                  <div className="text-[10px] text-amber-200/75 font-mono-num mt-0.5 flex items-center gap-1.5 flex-wrap">
                                    <span>
                                      Full {skillBasicCombo.methodIds.length}-strike chain ·{' '}
                                      {basicComboSummary.hits} total hits
                                    </span>
                                    {basicComboSummary.durationSec > 0 && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-200 border border-sky-400/35">
                                        <Clock className="w-2.5 h-2.5" />
                                        {basicComboSummary.durationSec.toFixed(2)}s
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num font-semibold text-[#f3d99d]">
                              {fmtPct(basicComboSummary.mv)}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num font-semibold text-white">
                              {fmtDmg(basicComboSummary.nonCrit)}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num font-bold text-[#f3d99d]">
                              {fmtDmg(basicComboSummary.crit)}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num font-bold text-sky-300">
                              <div>{fmtDmg(basicComboSummary.avg)}</div>
                              {basicComboSummary.durationSec > 0 && (
                                <div className="text-[9.5px] font-semibold text-emerald-300/90">
                                  {fmtDmg(basicComboSummary.avg / basicComboSummary.durationSec)}/s
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num text-amber-200/80 hidden sm:table-cell">
                              {basicComboSummary.stun > 0 ? basicComboSummary.stun.toFixed(0) : '—'}
                            </td>
                            <td className="py-2.5 pl-2 pr-4 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  handleAddComboPreset(
                                    skillBasicCombo.skillId,
                                    skillBasicCombo.skillName,
                                    skillBasicCombo.methodIds
                                  )
                                }
                                title={`Add all ${skillBasicCombo.methodIds.length} basic strikes to Rotation in 1 click`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#d4af68]/25 hover:bg-[#d4af68]/40 text-[#f3d99d] border border-[#d4af68]/50 transition"
                              >
                                <Plus className="w-3 h-3" />
                                Add 1–{skillBasicCombo.methodIds.length}
                              </button>
                            </td>
                          </tr>
                        )}
                        {methodRows.map(({ method, res, subHits, timing }) => {
                          const el = elemByKey[method.element];
                          return (
                            <tr
                              key={method.id}
                              className="hover:bg-white/[0.03] transition-colors group"
                            >
                              <td className="py-2.5 pl-4 pr-2">
                                <div className="flex items-center gap-2">
                                  {res.isHeal ? (
                                    <Heart className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  ) : el?.icon ? (
                                    <img
                                      src={`./${el.icon}`}
                                      alt={el.name}
                                      className="w-4 h-4 object-contain shrink-0"
                                      title={el.name}
                                    />
                                  ) : null}
                                  <div>
                                    <div className="font-medium text-slate-100">{method.name}</div>
                                    <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono-num mt-0.5 flex-wrap">
                                      <span>{method.attackType}</span>
                                      {timing && timing.comboSec > 0 && (
                                        <span
                                          title={formatFrameTooltip(timing)}
                                          className="inline-flex items-center gap-0.5 px-1.5 rounded bg-sky-500/15 text-sky-200 border border-sky-400/30 cursor-help"
                                        >
                                          <Clock className="w-2.5 h-2.5" />
                                          {timing.comboSec.toFixed(2)}s ({timing.comboFrames}f)
                                        </span>
                                      )}
                                      {method.hitCount > 1 && (
                                        <span className="px-1 rounded bg-white/8 text-slate-300">
                                          {method.hitCount} hits
                                        </span>
                                      )}
                                      {res.scalingStatLabel !== 'ATK' && (
                                        <span className="px-1 rounded bg-emerald-500/15 text-emerald-300">
                                          {res.scalingStatLabel}
                                        </span>
                                      )}
                                      {res.isTruth && (
                                        <span className="px-1 rounded bg-fuchsia-500/20 text-fuchsia-200">
                                          True DMG
                                        </span>
                                      )}
                                      {res.isExecution && res.vulnMult > 1.001 && (
                                        <span
                                          title={`Auto-calculated Execution Vulnerability from ${Math.round(stats.pursueBreakDef)} Break Exploit`}
                                          className="px-1 rounded bg-amber-500/20 text-amber-200 border border-amber-400/35"
                                        >
                                          Vuln ×{Math.floor(res.vulnMult * 100)}%
                                        </span>
                                      )}
                                      {res.isExecution && !enemyState.isStunned && res.autoStunVulnMult > 1.001 && (
                                        <span
                                          title="Toggle Enemy Break State to Stunned to apply Execution Vulnerability"
                                          className="px-1 rounded bg-white/6 text-slate-400"
                                        >
                                          ×{Math.floor(res.autoStunVulnMult * 100)}% on Stun
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num text-slate-300">
                                <div>{fmtPct(res.mv)}</div>
                                {subHits.length > 0 && (
                                  <div className="text-[9.5px] text-slate-500">
                                    {formatSubHitLine(subHits, 'mv')}
                                  </div>
                                )}
                                {res.flatAdd > 0 && (
                                  <div className="text-[10px] text-slate-500">
                                    +{res.flatAdd.toFixed(1)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num text-slate-200">
                                <div>
                                  {res.isHeal ? (
                                    <span className="text-emerald-300">+{fmtDmg(res.nonCrit)}</span>
                                  ) : (
                                    fmtDmg(res.nonCrit)
                                  )}
                                </div>
                                {!res.isHeal && subHits.length > 0 && (
                                  <div className="text-[9.5px] text-slate-500">
                                    {formatSubHitLine(subHits, 'nonCrit')}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num font-semibold text-[#f3d99d]">
                                <div>{res.isHeal ? '—' : fmtDmg(res.crit)}</div>
                                {!res.isHeal && subHits.length > 0 && (
                                  <div className="text-[9.5px] font-normal text-[#e6c88a]/70">
                                    {formatSubHitLine(subHits, 'crit')}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num font-bold text-sky-300">
                                <div>
                                  {res.isHeal ? (
                                    <span className="text-emerald-300">+{fmtDmg(res.avg)}</span>
                                  ) : (
                                    fmtDmg(res.avg)
                                  )}
                                </div>
                                {!res.isHeal && timing && timing.comboSec > 0 && (
                                  <div
                                    title={`Average DPS based on ${timing.comboSec.toFixed(2)}s (${timing.comboFrames}f) combo/action duration`}
                                    className="text-[9.5px] font-semibold text-emerald-300/85"
                                  >
                                    {fmtDmg(res.avg / timing.comboSec)}/s
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num text-slate-400 hidden sm:table-cell">
                                {method.stunHit > 0 ? method.stunHit.toFixed(0) : '—'}
                              </td>
                              <td className="py-2.5 pl-2 pr-4 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setInspected({
                                        title: `${skill.name} — ${method.name}`,
                                        subtitle: `Lv.${lv} · ${method.formulaLv1} · ${method.attackType} (${method.calType})`,
                                        elementKey: method.element,
                                        result: res,
                                        subHits,
                                      })
                                    }
                                    title="Inspect exact damage formula"
                                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white transition"
                                  >
                                    <Info className="w-3.5 h-3.5" />
                                  </button>
                                  {!res.isHeal && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onAddToRotation({
                                          skillId: skill.id,
                                          skillName: skill.name,
                                          label: method.name,
                                          isRawHit: false,
                                          itemId: method.id,
                                        })
                                      }
                                      title="Add to Rotation Builder"
                                      className="p-1.5 rounded-lg bg-[#d4af68]/15 hover:bg-[#d4af68]/30 text-[#f3d99d] transition"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="px-4 py-3 text-xs text-slate-400">
                    This skill has {skill.hits.length} raw engine hits (switch to the{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setRawSkillFilter(skill.id);
                        setViewTab('raw');
                      }}
                      className="text-[#f3d99d] underline"
                    >
                      Engine Hits tab
                    </button>{' '}
                    to inspect them).
                  </div>
                )}
              </section>
            );
          })}

          {/* TOP-OF-HP-BAR ELEMENTAL RESONANCE (ANOMALY) DAMAGE CARD */}
          {(() => {
            const resDef = meta.resonances?.find((r) => r.elementKey === character.elementKey);
            if (!resDef) return null;
            const resEl = elemByKey[resDef.elementKey];
            const resRows = resDef.hits.map((rh) => ({
              hit: rh,
              res: calculateHitDamage(
                {
                  calType: 'AbnElement_Damage',
                  attackType: 'AbnAttack',
                  element: rh.element,
                  sourceAttr: rh.sourceAttr,
                  scales: [rh.mv],
                  adds: [0],
                },
                1,
                stats,
                enemy,
                enemyState,
                meta,
                formula
              ),
            }));

            return (
              <section
                className="sp-panel rounded-2xl overflow-hidden"
                style={{ borderColor: `${character.elementColor}55` }}
              >
                <div className="p-3.5 sm:p-4 bg-white/[0.02] border-b border-white/8 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-11 h-11 rounded-xl bg-[#0a0d14] border flex items-center justify-center shrink-0 overflow-hidden"
                      style={{ borderColor: `${character.elementColor}88` }}
                    >
                      {resEl?.icon ? (
                        <img src={`./${resEl.icon}`} alt={resDef.name} className="w-7 h-7 object-contain" />
                      ) : (
                        <Flame className="w-5 h-5 text-[#e6c88a]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded border"
                          style={{
                            backgroundColor: `${character.elementColor}28`,
                            borderColor: `${character.elementColor}77`,
                            color: '#f8fafc',
                          }}
                        >
                          Elemental Resonance (Top Gauge)
                        </span>
                        <h3 className="text-sm sm:text-base font-semibold text-white">
                          {resDef.name}
                        </h3>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                        {resDef.desc}{' '}
                        <span className="text-amber-200/80">
                          (Auto-triggers at 1,000 gauge in Rotation tab, or click + to add manually.)
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="text-[11px] font-mono-num bg-[#0a0d14] px-2.5 py-1.5 rounded-lg border border-white/10 text-slate-300">
                    Res. CRIT:{' '}
                    <strong className="text-amber-300">{(stats.abnCritRate * 100).toFixed(1)}%</strong>{' '}
                    / <strong className="text-[#f3d99d]">+{(stats.abnCritDmg * 100).toFixed(1)}%</strong>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-white/8 text-[10.5px] uppercase tracking-wider text-slate-400 bg-[#0b0e15]/70">
                        <th className="py-2.5 pl-4 pr-2">Resonance Trigger Hit</th>
                        <th className="py-2.5 px-2 text-right">MV</th>
                        <th className="py-2.5 px-2 text-right">Non-Crit</th>
                        <th className="py-2.5 px-2 text-right text-[#f3d99d]">Res. Crit</th>
                        <th className="py-2.5 px-2 text-right text-sky-300">Average</th>
                        <th className="py-2.5 pl-2 pr-4 text-right">Info</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] text-xs">
                      {resRows.map(({ hit, res }) => (
                        <tr key={hit.id} className="hover:bg-white/[0.03] transition-colors">
                          <td className="py-2.5 pl-4 pr-2">
                            <div className="flex items-center gap-2">
                              {resEl?.icon && (
                                <img src={`./${resEl.icon}`} alt={resEl.name} className="w-4 h-4 object-contain shrink-0" />
                              )}
                              <div>
                                <div className="font-medium text-slate-100">{hit.label}</div>
                                <div className="text-[10px] text-slate-400 font-mono-num mt-0.5">
                                  DamageID #{hit.damageId} · AbnElement_Damage
                                  {hit.hitCount > 1 ? ` · ${hit.hitCount} ticks` : ''}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono-num text-slate-300">
                            {fmtPct(res.mv)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono-num text-slate-200">
                            {fmtDmg(res.nonCrit)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono-num font-semibold text-[#f3d99d]">
                            {fmtDmg(res.crit)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono-num font-bold text-sky-300">
                            {fmtDmg(res.avg)}
                          </td>
                          <td className="py-2.5 pl-2 pr-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setInspected({
                                    title: `${resDef.name} — ${hit.label}`,
                                    subtitle: `Elemental Resonance · DamageID #${hit.damageId} · Uses Resonance CRIT`,
                                    elementKey: hit.element,
                                    result: res,
                                  })
                                }
                                title="Inspect exact Resonance damage formula"
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white transition"
                              >
                                <Info className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onAddToRotation({
                                    skillId: -1,
                                    skillName: `Resonance: ${resDef.name}`,
                                    label: hit.label,
                                    isRawHit: false,
                                    isResonance: true,
                                    itemId: hit.id,
                                  })
                                }
                                title="Add Resonance trigger to Rotation"
                                className="p-1.5 rounded-lg bg-[#d4af68]/15 hover:bg-[#d4af68]/30 text-[#f3d99d] transition"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })()}
        </div>
      )}

      {/* TAB B: RAW ENGINE HITS (c_damageinfo.json) */}
      {viewTab === 'raw' && (
        <section className="sp-panel rounded-2xl overflow-hidden">
          <div className="p-3.5 border-b border-white/8 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRawSkillFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                  rawSkillFilter === 'all'
                    ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                    : 'bg-white/5 text-slate-400 border border-transparent hover:bg-white/10'
                }`}
              >
                All Skills
              </button>
              {character.skills
                .filter((s) => s.hits.length > 0)
                .map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setRawSkillFilter(s.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                      rawSkillFilter === s.id
                        ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                        : 'bg-white/5 text-slate-400 border border-transparent hover:bg-white/10'
                    }`}
                  >
                    {s.typeLabel} ({s.hits.length})
                  </button>
                ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rawSearch}
                onChange={(e) => setRawSearch(e.target.value)}
                placeholder="Search DamageID, type..."
                className="sp-input pl-8 pr-2.5 py-1 text-xs w-48"
              />
            </div>
          </div>

          <div className="overflow-x-auto max-h-[640px]">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[#0b0e15] border-b border-white/10 text-[10.5px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2.5 pl-4 pr-2">DamageID</th>
                  <th className="py-2.5 px-2">Skill / Type</th>
                  <th className="py-2.5 px-2">Element / Scale</th>
                  <th className="py-2.5 px-2 text-right">MV</th>
                  <th className="py-2.5 px-2 text-right">Non-Crit</th>
                  <th className="py-2.5 px-2 text-right text-[#f3d99d]">Crit</th>
                  <th className="py-2.5 px-2 text-right text-sky-300">Avg</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Info</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs">
                {allRawHits.map(({ skill, hit, lv, res }) => {
                  const el = elemByKey[hit.element];
                  return (
                    <tr key={`${skill.id}-${hit.id}`} className="hover:bg-white/[0.03]">
                      <td className="py-2 pl-4 pr-2 font-mono-num text-slate-300">#{hit.id}</td>
                      <td className="py-2 px-2">
                        <div className="text-slate-100 font-medium">{skill.typeLabel}</div>
                        <div className="text-[10.5px] text-slate-400 font-mono-num">
                          {hit.attackType} · {hit.calType}
                        </div>
                      </td>
                      <td className="py-2 px-2">
                        <div className="flex items-center gap-1.5">
                          {el?.icon && (
                            <img src={`./${el.icon}`} alt={el.name} className="w-3.5 h-3.5" />
                          )}
                          <span className="text-slate-200">{el?.name || hit.element}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono-num">
                          {hit.sourceAttr}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono-num text-slate-300">
                        <div>{fmtPct(res.mv)}</div>
                        {res.flatAdd > 0 && (
                          <div className="text-[10px] text-slate-500">+{res.flatAdd.toFixed(1)}</div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-mono-num text-slate-200">
                        {res.isHeal ? (
                          <span className="text-emerald-300">+{fmtNum(res.nonCrit)}</span>
                        ) : (
                          fmtNum(res.nonCrit)
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-mono-num font-semibold text-[#f3d99d]">
                        {res.isHeal ? '—' : fmtNum(res.crit)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono-num font-bold text-sky-300">
                        {res.isHeal ? (
                          <span className="text-emerald-300">+{fmtNum(res.avg)}</span>
                        ) : (
                          fmtNum(res.avg)
                        )}
                      </td>
                      <td className="py-2 pl-2 pr-4 text-right">
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setInspected({
                                title: `${skill.name} — Engine Hit #${hit.id}`,
                                subtitle: `Lv.${lv} · ${hit.attackType} · ${hit.calType} · ${hit.sourceAttr}`,
                                elementKey: hit.element,
                                result: res,
                              })
                            }
                            className="p-1 rounded bg-white/5 hover:bg-white/15 text-slate-300"
                          >
                            <Info className="w-3.5 h-3.5" />
                          </button>
                          {!res.isHeal && (
                            <button
                              type="button"
                              onClick={() =>
                                onAddToRotation({
                                  skillId: skill.id,
                                  skillName: skill.name,
                                  label: `Hit #${hit.id} (${hit.attackType})`,
                                  isRawHit: true,
                                  itemId: hit.id,
                                })
                              }
                              className="p-1 rounded bg-[#d4af68]/15 hover:bg-[#d4af68]/30 text-[#f3d99d]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB C: ROTATION / COMBO BUILDER */}
      {viewTab === 'rotation' && (
        <section className="sp-panel rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base text-[#e6c88a]">Custom Combo / Rotation</h3>
              <p className="text-xs text-slate-400">
                Click <span className="text-[#f3d99d]">+</span> on any attack or Resonance trigger
                to build your sequence. Use ▲ / ▼ to reorder steps.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAutoSimulateBuffs((v) => !v)}
                className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-semibold border transition ${
                  autoSimulateBuffs
                    ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/45'
                    : 'bg-white/5 text-slate-400 border-white/12 hover:bg-white/10'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {autoSimulateBuffs ? 'Auto-Simulate Buffs & Stacks: ON' : 'Static Sheet Stats Only'}
              </button>
              <button
                type="button"
                onClick={() => setAutoTriggerResonance((v) => !v)}
                title="Automatically tracks BloodDamageElement buildup (1,000 gauge) and adds Elemental Resonance explosions to total rotation damage"
                className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-semibold border transition ${
                  autoTriggerResonance
                    ? 'bg-amber-500/18 text-amber-200 border-amber-400/45'
                    : 'bg-white/5 text-slate-400 border-white/12 hover:bg-white/10'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                {autoTriggerResonance ? 'Auto Resonance Procs: ON' : 'Auto Resonance: OFF'}
              </button>
              {rotation.length > 0 && (
                <button
                  type="button"
                  onClick={onClearRotation}
                  className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Rotation
                </button>
              )}
            </div>
          </div>

          {/* Rotation Totals */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
            <div className="bg-[#0b0e15] rounded-xl p-3 border border-emerald-500/35">
              <div className="text-[10.5px] uppercase text-emerald-300 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                Rotation DPS
              </div>
              <div className="text-lg font-mono-num font-bold text-emerald-300 mt-0.5">
                {rotationComputed.totalDurationSec > 0
                  ? `${fmtNum(rotationComputed.totalDps)}/s`
                  : '—'}
              </div>
              <div className="text-[10px] font-mono-num text-slate-400">
                {rotationComputed.totalDurationSec > 0
                  ? `${rotationComputed.totalDurationSec.toFixed(2)}s (${Math.round(
                      rotationComputed.totalDurationSec * 60
                    )}f @ 60fps)`
                  : 'No timed moves'}
              </div>
            </div>
            <div className="bg-[#0b0e15] rounded-xl p-3 border border-sky-500/30">
              <div className="text-[10.5px] uppercase text-sky-300">Total Average</div>
              <div className="text-lg font-mono-num font-bold text-sky-300 mt-0.5">
                {fmtNum(rotationComputed.totalAvg)}
              </div>
              <div className="text-[10px] font-mono-num text-slate-500">
                Non-Crit {fmtNum(rotationComputed.totalNonCrit)}
              </div>
            </div>
            <div className="bg-[#0b0e15] rounded-xl p-3 border border-[#d4af68]/30">
              <div className="text-[10.5px] uppercase text-[#e6c88a]">Total Crit</div>
              <div className="text-lg font-mono-num font-bold text-[#f3d99d] mt-0.5">
                {fmtNum(rotationComputed.totalCrit)}
              </div>
              {rotationComputed.totalDurationSec > 0 && (
                <div className="text-[10px] font-mono-num text-[#e6c88a]/75">
                  {fmtNum(rotationComputed.totalCritDps)}/s CRIT
                </div>
              )}
            </div>
            <div
              className="bg-[#0b0e15] rounded-xl p-3 border"
              style={{
                borderColor:
                  rotationComputed.autoResonanceCount > 0
                    ? `${character.elementColor}77`
                    : 'rgba(255,255,255,0.08)',
              }}
            >
              <div className="text-[10.5px] uppercase text-slate-400 truncate">
                {rotationComputed.autoResonanceName} Procs
              </div>
              <div className="text-lg font-mono-num font-bold text-white mt-0.5">
                {rotationComputed.autoResonanceCount}×
                {rotationComputed.autoResonanceCount > 0 && (
                  <span className="text-xs ml-1.5 text-sky-300 font-semibold">
                    +{fmtDmg(rotationComputed.autoResonanceAvg)}
                  </span>
                )}
              </div>
              <div className="text-[10px] font-mono-num text-slate-500">
                Gauge: {rotationComputed.resGaugeEndPct.toFixed(0)}% / 100%
              </div>
            </div>
            <div className="bg-[#0b0e15] rounded-xl p-3 border border-white/8">
              <div className="text-[10.5px] uppercase text-slate-400">Auto Vulnerability</div>
              <div className="text-lg font-mono-num font-bold text-amber-200 mt-0.5">
                ×{Math.floor(rotationComputed.simulatedVulnMult * 100)}%
                {Math.floor(rotationComputed.simulatedVulnMult * 100) >= 150 && (
                  <span className="text-[10px] ml-1 text-emerald-300 align-middle">MAX</span>
                )}
              </div>
              <div className="text-[10px] font-mono-num text-slate-500">
                Break {rotationComputed.breakProgressPct}% · Stun {rotationComputed.totalStun.toFixed(0)}
              </div>
            </div>
            <div className="bg-[#0b0e15] rounded-xl p-3 border border-white/8">
              <div className="text-[10.5px] uppercase text-slate-400">Total Stagger</div>
              <div className="text-lg font-mono-num font-bold text-violet-200 mt-0.5">
                {rotationComputed.totalStagger.toFixed(1)}
              </div>
            </div>
          </div>

          {rotationComputed.entries.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-400 bg-[#0b0e15]/60 rounded-xl border border-dashed border-white/10">
              No moves added yet. Switch to{' '}
              <button
                type="button"
                onClick={() => setViewTab('skills')}
                className="text-[#f3d99d] underline"
              >
                All Skills & Moves
              </button>{' '}
              and click <span className="text-[#f3d99d] font-bold">+</span> on any attack to build
              your rotation.
            </div>
          ) : (
            <div className="space-y-2">
              {rotationComputed.entries.map(
                (
                  {
                    item,
                    lv,
                    subNonCrit,
                    subCrit,
                    subAvg,
                    durationSec,
                    activeBuffs,
                    subHits,
                    resBuildupAdded,
                    resGaugeAfterPct,
                    autoResonanceProc,
                  },
                  idx
                ) => {
                  const combinedAvg = subAvg + (autoResonanceProc?.avg || 0);
                  const share =
                    rotationComputed.totalAvg > 0
                      ? (combinedAvg / rotationComputed.totalAvg) * 100
                      : 0;
                  return (
                    <div
                      key={item.uid}
                      className="p-3 rounded-xl bg-[#0c0f17] border border-white/8 flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="flex flex-col gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => onMoveRotationItem(idx, idx - 1)}
                              title="Move step earlier"
                              className="p-0.5 rounded bg-white/5 hover:bg-white/15 disabled:opacity-25 text-slate-300"
                            >
                              <ChevronUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === rotationComputed.entries.length - 1}
                              onClick={() => onMoveRotationItem(idx, idx + 1)}
                              title="Move step later"
                              className="p-0.5 rounded bg-white/5 hover:bg-white/15 disabled:opacity-25 text-slate-300"
                            >
                              <ChevronDown className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="font-mono-num text-[11px] font-bold text-slate-500 w-5 text-center shrink-0">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white">
                              {item.skillName} · <span className="text-[#f3d99d]">{item.label}</span>
                            </div>
                            <div className="text-[10.5px] text-slate-400 font-mono-num">
                              {item.isResonance ? 'Manual Resonance Proc' : `Lv.${lv}`}
                              {durationSec > 0 && (
                                <span className="ml-1.5 text-sky-300">
                                  · {durationSec.toFixed(2)}s ({Math.round(durationSec * 60)}f)
                                </span>
                              )}
                              {' · '}Share: {share.toFixed(1)}%
                              {resBuildupAdded > 0 && (
                                <span className="ml-2 text-slate-500">
                                  · Gauge +{Math.round(resBuildupAdded)} → {resGaugeAfterPct.toFixed(0)}%
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-slate-400">×</span>
                            <input
                              type="number"
                              min={1}
                              max={99}
                              value={item.count}
                              onChange={(e) =>
                                onUpdateRotationCount(
                                  item.uid,
                                  Math.max(1, Number(e.target.value) || 1)
                                )
                              }
                              className="sp-input w-14 px-2 py-0.5 text-xs font-mono-num text-center"
                            />
                          </div>
                          <div className="text-right font-mono-num text-xs">
                            <span className="text-slate-400 mr-2">{fmtDmg(subNonCrit)}</span>
                            <span className="text-[#f3d99d] mr-2">{fmtDmg(subCrit)}</span>
                            <span className="text-sky-300 font-bold">{fmtDmg(subAvg)}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveRotationItem(item.uid)}
                            className="p-1 rounded bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {subHits && subHits.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-8 text-[10.5px] font-mono-num text-slate-400">
                          <span className="text-slate-500">Per hit:</span>
                          <span>
                            NC <strong className="text-slate-200">{formatSubHitLine(subHits, 'nonCrit')}</strong>
                          </span>
                          <span>
                            Crit <strong className="text-[#f3d99d]">{formatSubHitLine(subHits, 'crit')}</strong>
                          </span>
                          <span className="text-slate-500">({formatSubHitLine(subHits, 'mv')})</span>
                        </div>
                      )}

                      {autoSimulateBuffs && activeBuffs.length > 0 && (
                        <div className="flex flex-wrap gap-1 pl-8">
                          {activeBuffs.map((b) => (
                            <span
                              key={b}
                              className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-300 border border-emerald-500/25"
                            >
                              {b}
                            </span>
                          ))}
                        </div>
                      )}

                      {autoResonanceProc && (
                        <div
                          className="ml-8 px-2.5 py-1.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-[11px]"
                          style={{
                            backgroundColor: `${character.elementColor}18`,
                            borderColor: `${character.elementColor}66`,
                          }}
                        >
                          <div className="flex items-center gap-1.5 font-semibold text-white">
                            <Flame className="w-3.5 h-3.5 shrink-0" style={{ color: character.elementColor }} />
                            <span>
                              Auto-Triggered: {autoResonanceProc.name}
                              {autoResonanceProc.count > 1 ? ` ×${autoResonanceProc.count}` : ''}
                            </span>
                            <span className="text-[10px] font-normal text-slate-300">
                              ({autoResonanceProc.label})
                            </span>
                          </div>
                          <div className="flex items-center gap-2 font-mono-num">
                            <span className="text-slate-200">+{fmtDmg(autoResonanceProc.nonCrit)}</span>
                            <span className="text-[#f3d99d]">+{fmtDmg(autoResonanceProc.crit)}</span>
                            <span className="text-sky-300 font-bold">+{fmtDmg(autoResonanceProc.avg)}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setInspected({
                                  title: `${autoResonanceProc.name} — ${autoResonanceProc.label}`,
                                  subtitle: `Auto-Triggered at Step #${idx + 1} · Uses live step buffs & Resonance CRIT`,
                                  elementKey: character.elementKey,
                                  result: autoResonanceProc.result,
                                })
                              }
                              title="Inspect auto-triggered Resonance formula"
                              className="p-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-200"
                            >
                              <Info className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="w-full h-1.5 rounded-full bg-white/6 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, share)}%`,
                            backgroundColor: character.elementColor,
                          }}
                        />
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB D: AUTO GEAR RANKER & BUILD A VS B COMPARATOR */}
      {viewTab === 'optimizer' && (
        <BuildOptimizerPanel
          character={character}
          build={build}
          onChangeBuild={onChangeBuild}
          motives={motives}
          epiphanies={epiphanies}
          enchants={enchants}
          suits={suits}
          catalysts={catalysts}
          activeTeamBuffs={activeTeamBuffs}
          enemy={enemy}
          enemyState={enemyState}
          meta={meta}
          formula={formula}
          skillLevels={skillLevels}
          rotation={rotation}
          autoSimulateBuffs={autoSimulateBuffs}
          autoTriggerResonance={autoTriggerResonance}
        />
      )}

      {/* FORMULA INSPECTOR MODAL */}
      {inspected && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInspected(null)}
        >
          <div
            className="sp-panel rounded-2xl max-w-lg w-full p-5 space-y-4 border-[#d4af68]/40"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-[#e6c88a]">
                  <Calculator className="w-4 h-4" />
                  <span className="font-display text-sm uppercase tracking-wider">
                    Formula Breakdown
                  </span>
                </div>
                <h4 className="text-base font-bold text-white mt-1">{inspected.title}</h4>
                <p className="text-xs text-slate-400 font-mono-num mt-0.5">{inspected.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspected(null)}
                className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs font-mono-num bg-[#090b10] rounded-xl p-3.5 border border-white/10">
              <div className="flex justify-between">
                <span className="text-slate-400">
                  1. Base Hit ({inspected.result.scalingStatLabel} × MV × MVBoost + Flat)
                </span>
                <span className="text-white font-semibold">
                  {inspected.result.baseHit.toFixed(1)}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 pl-3 pb-1 border-b border-white/8">
                {fmtNum(inspected.result.scalingStatValue)} × {fmtPct(inspected.result.mv)} ×{' '}
                {(1 + inspected.result.mvBonus).toFixed(3)} + {inspected.result.flatAdd.toFixed(1)}
              </div>

              {inspected.result.isHeal ? (
                <div className="flex justify-between pt-1">
                  <span className="text-slate-400">2. Healing Bonus Multiplier</span>
                  <span className="text-emerald-300">
                    ×{inspected.result.dmgBonusMult.toFixed(4)}
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-400">2. DMG Bonus Multiplier</span>
                    <span className="text-fuchsia-300">
                      ×{inspected.result.dmgBonusMult.toFixed(4)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      3. DEF Mult (Eff DEF {inspected.result.effDef.toFixed(0)}, K=
                      {inspected.result.usedDefK})
                    </span>
                    <span className="text-sky-300">×{inspected.result.defMult.toFixed(4)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      4. RES Mult (Eff RES {(inspected.result.effRes * 100).toFixed(1)}%)
                    </span>
                    <span className="text-emerald-300">×{inspected.result.resMult.toFixed(4)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      5. Unstunned DR ({(inspected.result.unstunDr * 100).toFixed(0)}%)
                    </span>
                    <span className="text-amber-300">
                      ×{inspected.result.unstunMult.toFixed(4)}
                    </span>
                  </div>
                  {inspected.result.enemyDmgTakenMult !== 1 && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">
                        5a. Enemy DMG Taken (Trauma / Debuff)
                      </span>
                      <span className="text-rose-300 font-semibold">
                        ×{inspected.result.enemyDmgTakenMult.toFixed(4)}
                      </span>
                    </div>
                  )}
                  {inspected.result.isExecution && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">
                        5b. Auto Exec Vulnerability (BE {Math.round(stats.pursueBreakDef)}
                        {!enemyState.isStunned && inspected.result.autoStunVulnMult > 1.001
                          ? `, ×${Math.floor(inspected.result.autoStunVulnMult * 100)}% Stunned`
                          : ''}
                        )
                      </span>
                      <span className="text-[#f3d99d] font-semibold">
                        ×{inspected.result.vulnMult.toFixed(4)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between pb-1 border-b border-white/8">
                    <span className="text-slate-400">6. Final DMG Multiplier</span>
                    <span className="text-white">×{inspected.result.finalMult.toFixed(4)}</span>
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-400">
                      7. CRIT Stats {inspected.result.isAbn ? '(Resonance)' : '(Normal)'}
                    </span>
                    <span className="text-[#f3d99d]">
                      {(inspected.result.usedCritRate * 100).toFixed(1)}% CR / +
                      {(inspected.result.usedCritDmg * 100).toFixed(1)}% CD
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="bg-[#0b0e15] rounded-xl p-2.5 border border-white/10">
                <div className="text-[10px] uppercase text-slate-400">Non-Crit</div>
                <div className="text-base font-mono-num font-bold text-white mt-0.5">
                  {fmtNum(inspected.result.nonCrit)}
                </div>
              </div>
              <div className="bg-[#0b0e15] rounded-xl p-2.5 border border-[#d4af68]/35">
                <div className="text-[10px] uppercase text-[#e6c88a]">Crit</div>
                <div className="text-base font-mono-num font-bold text-[#f3d99d] mt-0.5">
                  {inspected.result.isHeal ? '—' : fmtNum(inspected.result.crit)}
                </div>
              </div>
              <div className="bg-[#0b0e15] rounded-xl p-2.5 border border-sky-500/35">
                <div className="text-[10px] uppercase text-sky-300">Average</div>
                <div className="text-base font-mono-num font-bold text-sky-300 mt-0.5">
                  {fmtDmg(inspected.result.avg)}
                </div>
              </div>
            </div>

            {inspected.subHits && inspected.subHits.length > 0 && (
              <div className="bg-[#090b10] rounded-xl p-3 border border-white/10 space-y-1.5 text-xs font-mono-num">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Sub-Hit Breakdown (Floating Numbers)
                </div>
                {inspected.subHits.map((sh, idx) => (
                  <div key={`${sh.damageId}-${idx}`} className="flex items-center justify-between gap-2">
                    <span className="text-slate-300">
                      {sh.damageId ? `#${sh.damageId}` : `Hit ${idx + 1}`} ({(sh.mv * 100).toFixed(2)}%
                      {sh.count > 1 ? ` ×${sh.count}` : ''})
                    </span>
                    <span className="text-right">
                      <span className="text-slate-200 mr-2">
                        {fmtDmg(sh.nonCrit)}
                        {sh.count > 1 ? `×${sh.count}` : ''}
                      </span>
                      <span className="text-[#f3d99d] font-semibold">
                        {fmtDmg(sh.crit)}
                        {sh.count > 1 ? `×${sh.count}` : ''}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
