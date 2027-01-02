import React, { useMemo, useState } from 'react';
import { Atom, Award, Layers, RotateCcw, Sparkles, Sword, Sliders } from 'lucide-react';
import type {
  BuildConfig,
  CatalystDef,
  CatalystSlotConfig,
  CharacterDef,
  EnchantDef,
  EpiphanyDef,
  GameMeta,
  MotiveDef,
  SubEquipmentSlotConfig,
  SubSuitDef,
  TeamBuffDef,
} from '../types';
import {
  CATALYST_SLOT_COSTS,
  formatRawStatValue,
  getActiveFourPieceSuitId,
  getCharacterReactorCost,
  getEffectiveCatalystStacks,
  getSubEquipmentPieceStats,
  makeDefaultCatalystSlots,
  REACTOR_POWER_LIMIT,
  STAT_LABELS,
} from '../engine/damageCalculator';
import { IconDropdown, type IconDropdownOption } from './IconDropdown';
import { NumericLevelInput } from './NumericLevelInput';
import { getEnchantPoolBadgeMeta, getPityPoolSummaryTooltip } from './EnchantPoolOddsPanel';

interface Props {
  character: CharacterDef;
  build: BuildConfig;
  meta: GameMeta;
  motives: MotiveDef[];
  epiphanies: EpiphanyDef[];
  enchants: EnchantDef[];
  suits: SubSuitDef[];
  catalysts: CatalystDef[];
  squadReactorCost: number;
  activeSquadCatalystBuffs: TeamBuffDef[];
  onChange: (patch: Partial<BuildConfig>) => void;
  onResetOverrides: () => void;
}

type BuildTab = 'char' | 'gear' | 'stats';

export const BuildPanel: React.FC<Props> = ({
  character,
  build,
  meta,
  motives,
  epiphanies,
  enchants,
  suits,
  catalysts,
  squadReactorCost,
  activeSquadCatalystBuffs,
  onChange,
  onResetOverrides,
}) => {
  const [tab, setTab] = useState<BuildTab>('gear');
  const [matchIdentityOnly, setMatchIdentityOnly] = useState(true);

  const availableCharBreaks = useMemo(() => {
    return meta.charLevelCurve
      .filter((r) => r.level === build.charLevel)
      .map((r) => r.breakLevel);
  }, [meta.charLevelCurve, build.charLevel]);

  const availableMotiveBreaks = useMemo(() => {
    return meta.motiveLevelCurve
      .filter((r) => r.level === build.motiveLevel)
      .map((r) => r.breakLevel);
  }, [meta.motiveLevelCurve, build.motiveLevel]);

  const filteredMotives = useMemo(() => {
    if (!matchIdentityOnly) return motives;
    return motives.filter((m) => m.identityId === character.identityId);
  }, [motives, matchIdentityOnly, character.identityId]);

  const selectedMotive = useMemo(
    () => motives.find((m) => m.id === build.motiveId) ?? null,
    [motives, build.motiveId]
  );
  const selectedMotiveRefine = useMemo(
    () =>
      selectedMotive?.refines.find((r) => r.level === build.motiveRefine) ??
      selectedMotive?.refines[0] ??
      null,
    [selectedMotive, build.motiveRefine]
  );

  const selectedEpiphany = useMemo(
    () => epiphanies.find((e) => e.id === build.epiphanyId) ?? null,
    [epiphanies, build.epiphanyId]
  );

  const subSlots = useMemo<
    [SubEquipmentSlotConfig, SubEquipmentSlotConfig, SubEquipmentSlotConfig, SubEquipmentSlotConfig]
  >(() => {
    if (build.subEquipment && build.subEquipment.length === 4) {
      return build.subEquipment;
    }
    return [
      { suitId: build.suitId ?? null, rarity: 5, level: 60, refine: 0 },
      { suitId: build.suitId ?? null, rarity: 5, level: 60, refine: 0 },
      { suitId: build.suitId ?? null, rarity: 5, level: 60, refine: 0 },
      { suitId: build.suitId ?? null, rarity: 5, level: 60, refine: 0 },
    ];
  }, [build.subEquipment, build.suitId]);

  const activeFourPcSuitId = useMemo(() => getActiveFourPieceSuitId(subSlots), [subSlots]);

  const selectedSuit = useMemo(
    () => suits.find((s) => s.id === activeFourPcSuitId) ?? null,
    [suits, activeFourPcSuitId]
  );

  // Count pieces per suit for live X/4 display
  const suitCounts = useMemo(() => {
    const map: Record<number, number> = {};
    for (const s of subSlots) {
      if (s.suitId !== null) map[s.suitId] = (map[s.suitId] || 0) + 1;
    }
    return map;
  }, [subSlots]);

  const updateSubSlot = (idx: number, patch: Partial<SubEquipmentSlotConfig>) => {
    const next = subSlots.map((s, i) => (i === idx ? { ...s, ...patch } : s)) as [
      SubEquipmentSlotConfig,
      SubEquipmentSlotConfig,
      SubEquipmentSlotConfig,
      SubEquipmentSlotConfig
    ];
    onChange({
      subEquipment: next,
      suitId: getActiveFourPieceSuitId(next),
    });
  };

  const applyAllSubSlots = (patch: Partial<SubEquipmentSlotConfig>) => {
    const next = subSlots.map((s) => ({ ...s, ...patch })) as [
      SubEquipmentSlotConfig,
      SubEquipmentSlotConfig,
      SubEquipmentSlotConfig,
      SubEquipmentSlotConfig
    ];
    onChange({
      subEquipment: next,
      suitId: getActiveFourPieceSuitId(next),
    });
  };

  const motiveOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      filteredMotives.map((m) => ({
        value: m.id,
        label: m.name,
        sublabel: `${m.identityName} · ATK ${m.rawATK}${
          m.subStatType
            ? ` · ${STAT_LABELS[m.subStatType] || m.subStatType} ${formatRawStatValue(
                m.subStatType,
                m.subStatValue
              )}`
            : ''
        }`,
        icon: m.icon,
        badge: `${m.rarity}★`,
        badgeTone: m.rarity >= 5 ? 'gold' : m.rarity === 4 ? 'violet' : 'sky',
        keywords: `${m.identityName} ${m.subStatType}`,
      })),
    [filteredMotives]
  );

  const epiphanyOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      epiphanies.map((ep) => {
        const variant =
          ep.rarities?.[String(build.epiphanyRarity || 5)] ?? ep.rarities?.['5'];
        const ms = variant?.mainStat ?? ep.mainStat;
        const ss = variant?.subStat ?? ep.subStat;
        const subParts: string[] = [];
        if (ms?.attr) {
          subParts.push(`${STAT_LABELS[ms.attr] || ms.attr} ${formatRawStatValue(ms.attr, ms.value)}`);
        }
        if (ss?.attr) {
          subParts.push(`✿ ${STAT_LABELS[ss.attr] || ss.attr} ${formatRawStatValue(ss.attr, ss.baseValue)}`);
        }
        return {
          value: ep.id,
          label: ep.name,
          sublabel: subParts.join(' · '),
          icon: ep.icon,
          badge: `${build.epiphanyRarity || 5}★`,
          badgeTone: (build.epiphanyRarity || 5) >= 5 ? 'gold' : 'violet',
          keywords: `${ms?.attr || ''} ${ss?.attr || ''} ${ep.desc}`,
        };
      }),
    [epiphanies, build.epiphanyRarity]
  );

  const selectedEpiphanyVariant = useMemo(() => {
    if (!selectedEpiphany) return null;
    return (
      selectedEpiphany.rarities?.[String(build.epiphanyRarity || 5)] ??
      selectedEpiphany.rarities?.['5'] ??
      null
    );
  }, [selectedEpiphany, build.epiphanyRarity]);

  const endingEffectSlots = useMemo(() => {
    const arr = build.endingEffects && build.endingEffects.length === 4
      ? build.endingEffects
      : [
          { enchantId: null, pips: 1 },
          { enchantId: null, pips: 1 },
          { enchantId: null, pips: 1 },
          { enchantId: null, pips: 1 },
        ];
    return arr;
  }, [build.endingEffects]);

  const updateEndingSlot = (idx: number, patch: { enchantId?: number | null; pips?: number }) => {
    const next = endingEffectSlots.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    onChange({ endingEffects: next });
  };

  const suitOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      suits.map((s) => ({
        value: s.id,
        label: s.name,
        sublabel: s.desc.slice(0, 72) + (s.desc.length > 72 ? '…' : ''),
        icon: s.icon,
        badge: `${s.pieceCount}pc`,
        badgeTone: 'emerald',
        keywords: s.desc,
      })),
    [suits]
  );

  const pieceOptionsBySlot = useMemo(() => {
    const out: Record<number, IconDropdownOption<number>[]> = { 1: [], 2: [], 3: [], 4: [] };
    for (const slotId of [1, 2, 3, 4] as const) {
      const cfg = subSlots[slotId - 1];
      const rareKey = String(cfg.rarity || 5);
      out[slotId] = suits.map((s) => {
        const piece = s.pieces?.find((p) => p.slot === slotId);
        const subAttr = piece?.subAttr || '';
        const subBase = piece?.subBaseByRarity?.[rareKey] ?? 0;
        const subLabel = subAttr
          ? `✿ ${STAT_LABELS[subAttr] || subAttr} ${formatRawStatValue(subAttr, subBase)}`
          : '';
        return {
          value: s.id,
          label: piece?.name || `${s.name} (Slot ${slotId})`,
          sublabel: `${s.name}${subLabel ? ` · ${subLabel}` : ''}`,
          icon: piece?.icon || s.icon,
          badge: `${cfg.rarity}★`,
          badgeTone:
            cfg.rarity >= 5
              ? 'gold'
              : cfg.rarity === 4
              ? 'violet'
              : cfg.rarity === 3
              ? 'sky'
              : cfg.rarity === 2
              ? 'emerald'
              : 'slate',
          keywords: `${s.name} ${piece?.name || ''} ${subAttr} ${STAT_LABELS[subAttr] || ''}`,
        };
      });
    }
    return out;
  }, [suits, subSlots]);

  const catalystSlots = useMemo<
    [CatalystSlotConfig, CatalystSlotConfig, CatalystSlotConfig]
  >(() => {
    if (build.catalysts && build.catalysts.length === 3) {
      return build.catalysts;
    }
    return makeDefaultCatalystSlots();
  }, [build.catalysts]);

  const charReactorCost = useMemo(
    () => getCharacterReactorCost(catalystSlots),
    [catalystSlots]
  );

  const equippedCatalystIdSet = useMemo(
    () =>
      new Set(
        catalystSlots
          .map((s) => s.catalystId)
          .filter((id): id is number => id !== null)
      ),
    [catalystSlots]
  );

  const updateCatalystSlot = (idx: number, patch: Partial<CatalystSlotConfig>) => {
    const next = catalystSlots.map((s, i) => {
      if (i !== idx) return s;
      const updated = { ...s, ...patch };
      // When switching to a different catalyst, reset mode/stacks cleanly and default active=true
      if ('catalystId' in patch && patch.catalystId !== s.catalystId) {
        return {
          catalystId: patch.catalystId ?? null,
          active: true,
          mode: 'primary' as const,
          stacks: undefined,
        };
      }
      return updated;
    }) as [CatalystSlotConfig, CatalystSlotConfig, CatalystSlotConfig];
    onChange({ catalysts: next });
  };

  const catalystOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      catalysts.map((c) => {
        const badgeTone: IconDropdownOption<number>['badgeTone'] =
          c.scope === 'team'
            ? 'emerald'
            : c.scope === 'enemy'
            ? 'rose'
            : c.elementKey === 'Fire'
            ? 'rose'
            : c.elementKey === 'Thunder'
            ? 'gold'
            : c.elementKey === 'Gravity'
            ? 'violet'
            : c.scope === 'synergy'
            ? 'sky'
            : 'gold';
        return {
          value: c.id,
          label: c.name,
          sublabel: c.summary,
          icon: c.icon,
          badge: c.effectTag,
          badgeTone,
          keywords: `${c.effectTag} ${c.summary} ${c.desc} ${c.scope} ${c.synergyGroup || ''}`,
        };
      }),
    [catalysts]
  );

  const hasOverrides =
    build.overrideAtk !== '' ||
    build.overrideHp !== '' ||
    build.overrideDef !== '' ||
    build.overrideCritRate !== '' ||
    build.overrideCritDmg !== '' ||
    (build.overrideAbnCritRate ?? '') !== '' ||
    (build.overrideAbnCritDmg ?? '') !== '';

  return (
    <section className="sp-panel rounded-2xl p-4 flex flex-col gap-3.5">
      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1 bg-[#0b0e15] p-1 rounded-xl border border-white/8">
        {[
          { id: 'char' as BuildTab, label: 'Character', icon: Award },
          { id: 'gear' as BuildTab, label: 'Motive & Gear', icon: Sword },
          { id: 'stats' as BuildTab, label: 'Rolls & Buffs', icon: Sliders },
        ].map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold transition ${
                active
                  ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: CHARACTER PROGRESSION, TALENTS & CONSTELLATIONS */}
      {tab === 'char' && (
        <div className="space-y-4">
          {/* Character Level & Breakthrough */}
          <div className="bg-[#0c0f17] rounded-xl p-3 border border-white/8 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Character Level</span>
              <span className="font-mono-num font-semibold text-white">
                Lv.{build.charLevel}{' '}
                <span className="text-slate-500">
                  / {build.charBreak >= 6 ? 80 : Math.max(build.charLevel, [20, 30, 40, 50, 60, 70, 80][build.charBreak] ?? 80)}
                </span>
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={80}
              value={build.charLevel}
              onChange={(e) => {
                const lv = Number(e.target.value);
                const brs = meta.charLevelCurve
                  .filter((r) => r.level === lv)
                  .map((r) => r.breakLevel);
                onChange({
                  charLevel: lv,
                  charBreak: brs[0] ?? 0,
                });
              }}
              className="w-full accent-[#d4af68]"
            />
            {availableCharBreaks.length > 1 && (
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-slate-400">Breakthrough Tier</span>
                <div className="flex gap-1">
                  {availableCharBreaks.map((br, idx) => {
                    const cap = [20, 30, 40, 50, 60, 70, 80][br] ?? 80;
                    return (
                      <button
                        key={br}
                        type="button"
                        onClick={() => onChange({ charBreak: br })}
                        title={idx === 0 ? `Lv.${build.charLevel}/${cap} (before breakthrough)` : `Lv.${build.charLevel}/${cap} (after breakthrough)`}
                        className={`px-2 py-0.5 rounded text-xs font-mono-num border ${
                          build.charBreak === br
                            ? 'bg-[#d4af68]/25 text-[#f3d99d] border-[#d4af68]/50'
                            : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10'
                        }`}
                      >
                        B{br} ({build.charLevel}/{cap})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Interactive 5-Column Character Methods Talent Tree */}
          {(() => {
            const nodes = character.talentNodes || [];
            const enabledSet = new Set(
              Array.isArray(build.enabledTalentNodes)
                ? build.enabledTalentNodes
                : build.includeTalents
                ? nodes.map((n) => n.nodeId)
                : []
            );
            const setEnabledList = (ids: number[]) =>
              onChange({
                enabledTalentNodes: ids,
                includeTalents: ids.length > 0,
              });
            const toggleNode = (nodeId: number) => {
              const next = new Set(enabledSet);
              if (next.has(nodeId)) next.delete(nodeId);
              else next.add(nodeId);
              setEnabledList(Array.from(next).sort((a, b) => a - b));
            };
            const activeTotals: Record<string, number> = {};
            for (const n of nodes) {
              if (enabledSet.has(n.nodeId)) {
                activeTotals[n.attr] = (activeTotals[n.attr] || 0) + n.value;
              }
            }
            const branchShort = ['Basic', 'Skill', 'Ult', 'Tact', 'Pass'];
            const shortAttr = (attr: string) => {
              if (attr === 'ATK_Multi') return 'ATK';
              if (attr === 'MAXHP_Multi') return 'HP';
              if (attr === 'DEF_Multi') return 'DEF';
              if (attr === 'ATK_CriticalChance') return 'CR';
              if (attr === 'ATK_CriticalDamage') return 'CD';
              if (attr.includes('Damage_Add_Rate')) return character.elementName.slice(0, 5);
              if (attr === 'Liquid_AbsorbRate') return 'ER';
              return (STAT_LABELS[attr] || attr).slice(0, 4);
            };

            return (
              <div className="bg-[#0c0f17] rounded-xl p-3 border border-white/8 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-100">
                      Character Methods ({enabledSet.size}/{nodes.length})
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      Click individual nodes to match your in-game tree
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        setEnabledList(
                          nodes
                            .filter((n) => n.unlockLevel <= build.charLevel)
                            .map((n) => n.nodeId)
                        )
                      }
                      title={`Select all nodes unlocked at Lv.${build.charLevel}`}
                      className="px-2 py-0.5 rounded bg-sky-500/18 hover:bg-sky-500/30 text-sky-200 border border-sky-400/35 font-medium transition"
                    >
                      Match Lv.{build.charLevel}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEnabledList(nodes.map((n) => n.nodeId))}
                      className="px-1.5 py-0.5 rounded bg-white/6 hover:bg-white/15 text-slate-300 border border-white/10 transition"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setEnabledList([])}
                      className="px-1.5 py-0.5 rounded bg-white/6 hover:bg-white/15 text-slate-400 border border-white/10 transition"
                    >
                      None
                    </button>
                  </div>
                </div>

                {/* 5-Branch Visual Tree */}
                <div className="grid grid-cols-5 gap-1.5 pt-1">
                  {[1, 2, 3, 4, 5].map((branch) => {
                    const sk =
                      branch === 5
                        ? character.skills.find((s) => s.type === 6 || s.type === 5)
                        : character.skills.find((s) => s.type === branch);
                    const t3 = nodes.find((n) => n.branch === branch && n.tier === 3);
                    const t2 = nodes.find((n) => n.branch === branch && n.tier === 2);
                    const t1 = nodes.find((n) => n.branch === branch && n.tier === 1);

                    return (
                      <div key={branch} className="flex flex-col items-center gap-1">
                        {[t3, t2, t1].map((node, slotIdx) => {
                          if (!node) {
                            return <div key={slotIdx} className="h-[42px] w-full" />;
                          }
                          const isOn = enabledSet.has(node.nodeId);
                          return (
                            <button
                              key={node.nodeId}
                              type="button"
                              onClick={() => toggleNode(node.nodeId)}
                              title={`Lv.${node.unlockLevel} · ${STAT_LABELS[node.attr] || node.attr} ${formatRawStatValue(node.attr, node.value)}`}
                              className={`w-full h-[42px] rounded-lg px-1 py-0.5 flex flex-col items-center justify-center border transition text-center ${
                                isOn
                                  ? 'bg-[#d4af68]/20 border-[#e6c88a]/80 text-[#f3d99d] shadow-[0_0_8px_rgba(212,175,104,0.2)]'
                                  : 'bg-white/[0.03] border-white/8 text-slate-500 hover:border-white/20 hover:text-slate-300'
                              }`}
                            >
                              <span className="text-[9.5px] font-semibold leading-tight truncate max-w-full">
                                {shortAttr(node.attr)}
                              </span>
                              <span className="text-[9.5px] font-mono-num leading-tight">
                                {formatRawStatValue(node.attr, node.value)}
                              </span>
                              <span className="text-[8px] opacity-65 leading-none">
                                Lv.{node.unlockLevel}
                              </span>
                            </button>
                          );
                        })}

                        {/* Base Skill Anchor Icon */}
                        <div
                          title={sk ? `${sk.typeLabel}: ${sk.name}` : branchShort[branch - 1]}
                          className="w-8 h-8 mt-0.5 rounded-full bg-[#090b10] border border-white/15 flex items-center justify-center overflow-hidden"
                        >
                          {sk?.icon ? (
                            <img
                              src={`./${sk.icon}`}
                              alt={sk.name}
                              className="w-6 h-6 object-contain"
                            />
                          ) : (
                            <span className="text-[9px] text-slate-400">
                              {branchShort[branch - 1]}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Active Talent Totals */}
                {Object.keys(activeTotals).length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/6">
                    {Object.entries(activeTotals).map(([k, v]) => (
                      <span
                        key={k}
                        className="text-[10.5px] px-2 py-0.5 rounded-md font-mono-num bg-emerald-500/10 text-emerald-300 border border-emerald-500/25"
                      >
                        {STAT_LABELS[k] || k} {formatRawStatValue(k, v)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-[10.5px] text-slate-500 pt-1 border-t border-white/6">
                    No Character Methods stat nodes selected.
                  </div>
                )}
              </div>
            );
          })()}

          {/* Constellations C0-C6 */}
          <div className="bg-[#0c0f17] rounded-xl p-3 border border-white/8 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-100">
                Constellation (C{build.constellationLevel})
              </span>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={build.includeConstellationStats}
                  onChange={(e) => onChange({ includeConstellationStats: e.target.checked })}
                  className="accent-[#d4af68]"
                />
                Apply auto-parsed stats
              </label>
            </div>

            <div className="grid grid-cols-7 gap-1">
              {[0, 1, 2, 3, 4, 5, 6].map((pt) => {
                const active = build.constellationLevel >= pt && pt > 0;
                const exact = build.constellationLevel === pt;
                const iconPath = pt > 0 ? meta.uiIcons.constellationNums[String(pt)] : '';
                return (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => onChange({ constellationLevel: pt })}
                    className={`py-1.5 rounded-lg text-xs font-mono-num flex flex-col items-center justify-center border transition ${
                      exact
                        ? 'bg-[#d4af68]/25 text-[#f3d99d] border-[#e6c88a]'
                        : active
                        ? 'bg-[#d4af68]/10 text-amber-200/80 border-[#d4af68]/30'
                        : 'bg-white/4 text-slate-500 border-white/6 hover:bg-white/8'
                    }`}
                  >
                    {iconPath ? (
                      <img src={`./${iconPath}`} alt={`C${pt}`} className="w-4 h-4 object-contain" />
                    ) : (
                      <span>C0</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {character.constellations.map((c) => {
                const unlocked = build.constellationLevel >= c.point;
                const parsedEntries = Object.entries(c.parsedStats);
                return (
                  <div
                    key={c.id}
                    onClick={() =>
                      onChange({
                        constellationLevel: build.constellationLevel === c.point ? c.point - 1 : c.point,
                      })
                    }
                    className={`p-2 rounded-lg border text-[11px] cursor-pointer transition ${
                      unlocked
                        ? 'bg-[#d4af68]/10 border-[#d4af68]/35 text-slate-200'
                        : 'bg-white/3 border-white/6 text-slate-500 hover:border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-200/90">
                        C{c.point} · {c.name}
                      </span>
                      {parsedEntries.length > 0 && (
                        <span className="text-[10px] font-mono-num text-emerald-300">
                          {parsedEntries
                            .map(([k, v]) => `${STAT_LABELS[k] || k} ${formatRawStatValue(k, v)}`)
                            .join(', ')}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 leading-relaxed opacity-90">{c.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MOTIVE (WEAPON), EPIPHANY (MAIN EQUIP), SUB-EQUIPMENT SUIT */}
      {tab === 'gear' && (
        <div className="space-y-3.5">
          {/* Motive (Weapon) */}
          <div className="bg-[#0c0f17] rounded-xl p-3 border border-white/8 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#e6c88a]">
                <Sword className="w-3.5 h-3.5" />
                <span>Motive (Weapon)</span>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={matchIdentityOnly}
                  onChange={(e) => setMatchIdentityOnly(e.target.checked)}
                  className="accent-[#d4af68]"
                />
                {character.identityName} only
              </label>
            </div>

            <IconDropdown
              options={motiveOptions}
              value={build.motiveId}
              onChange={(val) => onChange({ motiveId: val })}
              allowEmpty
              emptyLabel="— No Motive Equipped —"
              placeholder="Select Motive (Weapon)..."
              searchPlaceholder="Search weapons by name, class, or stat..."
              fallbackIcon={<Sword className="w-4 h-4 text-slate-500" />}
            />

            {selectedMotive && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10.5px] text-slate-400">Lv. (1-80)</span>
                    <NumericLevelInput
                      value={build.motiveLevel}
                      min={1}
                      max={80}
                      ariaLabel="Motive level"
                      onCommit={(lv) => {
                        const brs = meta.motiveLevelCurve
                          .filter((r) => r.level === lv)
                          .map((r) => r.breakLevel);
                        onChange({
                          motiveLevel: lv,
                          motiveBreak: brs[0] ?? 0,
                        });
                      }}
                      className="sp-input px-2 py-1 text-xs font-mono-num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10.5px] text-slate-400">Break</span>
                    <select
                      value={build.motiveBreak}
                      onChange={(e) => onChange({ motiveBreak: Number(e.target.value) })}
                      className="sp-input px-2 py-1 text-xs font-mono-num"
                    >
                      {availableMotiveBreaks.map((b) => (
                        <option key={b} value={b}>
                          B{b}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10.5px] text-slate-400">Refine</span>
                    <select
                      value={build.motiveRefine}
                      onChange={(e) => onChange({ motiveRefine: Number(e.target.value) })}
                      className="sp-input px-2 py-1 text-xs font-mono-num"
                    >
                      {[1, 2, 3, 4, 5].map((r) => (
                        <option key={r} value={r}>
                          R{r}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {selectedMotive.subStatType && (
                  <div className="text-[11px] font-mono-num text-sky-300">
                    Substat: {STAT_LABELS[selectedMotive.subStatType] || selectedMotive.subStatType}{' '}
                    {formatRawStatValue(selectedMotive.subStatType, selectedMotive.subStatValue)}
                  </div>
                )}

                {selectedMotiveRefine && (
                  <div className="p-2 rounded-lg bg-white/4 border border-white/6 text-[11px] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-200">
                        {selectedMotiveRefine.name || `Refine R${build.motiveRefine}`}
                      </span>
                      <label className="flex items-center gap-1 text-[10.5px] text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={build.includeMotivePassive}
                          onChange={(e) => onChange({ includeMotivePassive: e.target.checked })}
                          className="accent-[#d4af68]"
                        />
                        Auto-apply
                      </label>
                    </div>
                    <p className="text-slate-300 leading-relaxed">{selectedMotiveRefine.desc}</p>
                    {Object.keys(selectedMotiveRefine.parsedStats).length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {Object.entries(selectedMotiveRefine.parsedStats).map(([k, v]) => (
                          <span
                            key={k}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 font-mono-num"
                          >
                            {STAT_LABELS[k] || k} {formatRawStatValue(k, v)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Epiphany (Main Equipment) */}
          <div className="bg-[#0c0f17] rounded-xl p-3 border border-white/8 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#e6c88a]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Epiphany (Main Equipment)</span>
              </div>
              {selectedEpiphany && (
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onChange({ epiphanyRarity: r })}
                      className={`px-1.5 py-0.5 rounded text-[10.5px] font-mono-num border transition ${
                        (build.epiphanyRarity || 5) === r
                          ? r === 5
                            ? 'bg-amber-500/25 text-[#f3d99d] border-amber-400/50'
                            : 'bg-violet-500/25 text-violet-200 border-violet-400/50'
                          : 'bg-white/4 text-slate-500 border-transparent hover:text-slate-300'
                      }`}
                    >
                      {r}★
                    </button>
                  ))}
                </div>
              )}
            </div>

            <IconDropdown
              options={epiphanyOptions}
              value={build.epiphanyId}
              onChange={(val) => onChange({ epiphanyId: val })}
              allowEmpty
              emptyLabel="— No Epiphany Equipped —"
              placeholder="Select Epiphany (Main Equipment)..."
              searchPlaceholder="Search Epiphanies by name or stat..."
              fallbackIcon={<Sparkles className="w-4 h-4 text-slate-500" />}
            />

            {selectedEpiphany && selectedEpiphanyVariant && (
              <>
                {/* Fixed Main Stat + Refine-Scaling Flower Substat (matches in-game layout) */}
                <div className="rounded-lg bg-[#090b10] border border-white/8 p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">
                      {STAT_LABELS[selectedEpiphanyVariant.mainStat.attr] ||
                        selectedEpiphanyVariant.mainStat.attr}
                      <span className="ml-1.5 text-[10px] text-slate-500">(Main · Fixed)</span>
                    </span>
                    <span className="font-mono-num font-bold text-[#f3d99d]">
                      {formatRawStatValue(
                        selectedEpiphanyVariant.mainStat.attr,
                        selectedEpiphanyVariant.mainStat.value
                      )}
                    </span>
                  </div>

                  {selectedEpiphanyVariant.subStat?.attr && (() => {
                    const ss = selectedEpiphanyVariant.subStat;
                    const sc =
                      ss.refineScales[String(build.epiphanySubRefine ?? 0)] ?? 10000;
                    const effVal = (ss.baseValue * sc) / 10000;
                    return (
                      <div className="space-y-1.5 pt-1.5 border-t border-white/8">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-200 font-medium">
                            <span className="text-amber-300 mr-1">✿</span>
                            {STAT_LABELS[ss.attr] || ss.attr}
                            <span className="ml-1.5 text-[10px] text-slate-500">
                              (Sub · {(sc / 10000).toFixed(1)}×)
                            </span>
                          </span>
                          <span className="font-mono-num font-bold text-emerald-300">
                            {formatRawStatValue(ss.attr, effVal)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10.5px] text-slate-400">Refinement:</span>
                          <div className="flex gap-1">
                            {[0, 1, 2, 3, 4, 5].map((lv) => (
                              <button
                                key={lv}
                                type="button"
                                onClick={() => onChange({ epiphanySubRefine: lv })}
                                className={`px-2 py-0.5 rounded text-[10.5px] font-mono-num border transition ${
                                  (build.epiphanySubRefine ?? 0) === lv
                                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                                    : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10'
                                }`}
                              >
                                +{lv}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* 4 Ending Effect Slots with 1-5 Pips (exact in-game Ending Effect system) */}
                <div className="rounded-lg bg-[#090b10] border border-white/8 p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#e6c88a]">
                        Ending Effects (4 Slots · 1–5 / 1–3 Pips)
                      </span>
                      {selectedEpiphany.enchantPoolId && (() => {
                        const pm = getEnchantPoolBadgeMeta(selectedEpiphany.enchantPoolId);
                        return (
                          <span
                            title={getPityPoolSummaryTooltip(selectedEpiphany.enchantPoolId)}
                            className={`text-[9.5px] font-semibold px-1.5 py-0.5 rounded border cursor-help ${pm.badgeClass}`}
                          >
                            Pity #{selectedEpiphany.enchantPoolId} · {pm.shortName}
                          </span>
                        );
                      })()}
                    </div>
                    {endingEffectSlots.some((s) => s.enchantId !== null) && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            endingEffects: [
                              { enchantId: null, pips: 1 },
                              { enchantId: null, pips: 1 },
                              { enchantId: null, pips: 1 },
                              { enchantId: null, pips: 1 },
                            ],
                          })
                        }
                        className="text-[10px] text-slate-400 hover:text-slate-200 underline"
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {endingEffectSlots.map((slot, idx) => {
                      const ench = slot.enchantId
                        ? enchants.find((e) => e.id === slot.enchantId) ?? null
                        : null;
                      const maxPips = ench
                        ? Math.max(1, Object.keys(ench.factors || {}).length || 5)
                        : 5;
                      const clampedPips = Math.max(1, Math.min(maxPips, slot.pips || 1));
                      const fac = ench
                        ? ench.factors[String(clampedPips - 1)] ?? clampedPips * 10000
                        : 10000;
                      const computedLabel = ench
                        ? ench.kind === 'skillLevel'
                          ? `+${Math.round((ench.baseValue * fac) / 10000)} Lv`
                          : formatRawStatValue(ench.attr, (ench.baseValue * fac) / 10000)
                        : '';

                      return (
                        <div key={idx} className="flex items-center gap-1.5">
                          <select
                            value={slot.enchantId ?? ''}
                            onChange={(e) => {
                              const nextId = e.target.value ? Number(e.target.value) : null;
                              const nextEnch = nextId
                                ? enchants.find((x) => x.id === nextId) ?? null
                                : null;
                              const nextMax = nextEnch
                                ? Math.max(1, Object.keys(nextEnch.factors || {}).length || 5)
                                : 5;
                              updateEndingSlot(idx, {
                                enchantId: nextId,
                                pips: Math.min(slot.pips || 1, nextMax),
                              });
                            }}
                            className="sp-input flex-1 min-w-0 px-2 py-1 text-[11px]"
                          >
                            <option value="">Slot {idx + 1}: — Empty —</option>
                            {enchants.map((en) => (
                              <option key={en.id} value={en.id}>
                                {en.kind === 'skillLevel'
                                  ? `${en.attr} (+1/pip, max +${Object.keys(en.factors || {}).length || 3})`
                                  : `${STAT_LABELS[en.attr] || en.attr} (${formatRawStatValue(
                                      en.attr,
                                      en.baseValue
                                    )}/pip)`}
                              </option>
                            ))}
                          </select>

                          {/* Diamond Pip Selector (1-3 for Skill Lv, 1-5 for Stats; fixed width so column stays aligned) */}
                          <div className="flex items-center gap-0.5 shrink-0 w-[78px]">
                            {Array.from({ length: maxPips }, (_, i) => i + 1).map((p) => {
                              const lit = slot.enchantId !== null && clampedPips >= p;
                              return (
                                <button
                                  key={p}
                                  type="button"
                                  disabled={!slot.enchantId}
                                  onClick={() => updateEndingSlot(idx, { pips: p })}
                                  title={`${p} / ${maxPips} pips`}
                                  className={`w-3.5 h-3.5 rounded-sm text-[9px] flex items-center justify-center transition ${
                                    !slot.enchantId
                                      ? 'bg-white/4 text-transparent cursor-not-allowed'
                                      : lit
                                      ? 'bg-[#e6c88a] text-[#090b10] shadow-[0_0_6px_rgba(230,200,138,0.5)]'
                                      : 'bg-white/10 hover:bg-white/20 text-transparent'
                                  }`}
                                >
                                  ◆
                                </button>
                              );
                            })}
                          </div>

                          <span className="font-mono-num text-[10.5px] text-emerald-300 w-14 text-right shrink-0">
                            {computedLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {selectedEpiphany.desc && (
                  <div className="p-2 rounded-lg bg-white/4 border border-white/6 text-[11px] space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 font-medium">Epiphany Effect</span>
                      <label className="flex items-center gap-1 text-[10.5px] text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={build.includeEpiphanyPassive}
                          onChange={(e) => onChange({ includeEpiphanyPassive: e.target.checked })}
                          className="accent-[#d4af68]"
                        />
                        Auto-apply
                      </label>
                    </div>
                    <p className="text-slate-300 leading-relaxed">{selectedEpiphany.desc}</p>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Sub-Equipment (4 Individual Slots: Head, Neck, Secondary Weapon, Accessory + 4/4 Set Effect) */}
          <div className="bg-[#0c0f17] rounded-xl p-3 border border-white/8 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#e6c88a]">
                <Layers className="w-3.5 h-3.5" />
                <span>Sub-Equipment (4 Slots)</span>
              </div>
              {selectedSuit && (
                <label className="flex items-center gap-1 text-[10.5px] text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={build.includeSuitPassive}
                    onChange={(e) => onChange({ includeSuitPassive: e.target.checked })}
                    className="accent-[#d4af68]"
                  />
                  Auto-apply 4/4
                </label>
              )}
            </div>

            {/* Quick-Equip Full 4pc Suit */}
            <IconDropdown
              options={suitOptions}
              value={activeFourPcSuitId}
              onChange={(val) => applyAllSubSlots({ suitId: val })}
              allowEmpty
              emptyLabel="— Clear All 4 Slots —"
              placeholder={
                Object.keys(suitCounts).length > 0
                  ? 'Mixed Pieces (Pick to Equip Full 4pc Suit...)'
                  : 'Quick-Equip Full 4pc Suit...'
              }
              searchPlaceholder="Search 4pc suits by name or effect..."
              fallbackIcon={<Layers className="w-4 h-4 text-slate-500" />}
            />

            {/* Quick Batch Controls (Set All Rarity / Lv / Perfection) */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-white/[0.03] border border-white/6 text-[10px]">
              <span className="text-slate-400 font-medium">All 4:</span>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => applyAllSubSlots({ rarity: r })}
                    title={`Set all 4 pieces to ${r}★`}
                    className="px-1.5 py-0.5 rounded font-mono-num bg-white/5 hover:bg-white/15 text-slate-300 border border-white/8 transition"
                  >
                    {r}★
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5">
                {[20, 40, 60, 70, 80].map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => applyAllSubSlots({ level: lv })}
                    title={`Set all 4 pieces to Lv.${lv}`}
                    className="px-1.5 py-0.5 rounded font-mono-num bg-white/5 hover:bg-white/15 text-slate-300 border border-white/8 transition"
                  >
                    {lv}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5">
                {[0, 5].map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => applyAllSubSlots({ refine: rf })}
                    title={`Set all 4 pieces Perfection to +${rf}`}
                    className="px-1.5 py-0.5 rounded font-mono-num bg-sky-500/12 hover:bg-sky-500/25 text-sky-200 border border-sky-400/25 transition"
                  >
                    ✿+{rf}
                  </button>
                ))}
              </div>
            </div>

            {/* 4 Individual Sub-Equipment Slots */}
            <div className="space-y-2">
              {([0, 1, 2, 3] as const).map((idx) => {
                const slotId = (idx + 1) as 1 | 2 | 3 | 4;
                const slotMeta = meta.subEquipmentSlots?.find((m) => m.id === slotId);
                const slotCfg = subSlots[idx];
                const suitObj =
                  slotCfg.suitId !== null
                    ? suits.find((s) => s.id === slotCfg.suitId) ?? null
                    : null;
                const piece = suitObj?.pieces?.find((p) => p.slot === slotId) ?? null;
                const computed = piece ? getSubEquipmentPieceStats(piece, slotCfg, meta) : null;

                const rarityTone =
                  slotCfg.rarity >= 5
                    ? 'border-[#d4af68]/45 bg-[#d4af68]/[0.04]'
                    : slotCfg.rarity === 4
                    ? 'border-violet-400/40 bg-violet-500/[0.04]'
                    : slotCfg.rarity === 3
                    ? 'border-sky-400/35 bg-sky-500/[0.03]'
                    : slotCfg.rarity === 2
                    ? 'border-emerald-400/35 bg-emerald-500/[0.03]'
                    : 'border-white/12 bg-white/[0.02]';

                return (
                  <div
                    key={slotId}
                    className={`rounded-lg p-2 border space-y-1.5 transition ${
                      piece ? rarityTone : 'border-white/6 bg-[#090b10]/60'
                    }`}
                  >
                    {/* Slot Title & Fixed Main Stat Hint */}
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                        {slotMeta?.icon && (
                          <img
                            src={`./${slotMeta.icon}`}
                            alt={slotMeta.name}
                            className="w-3.5 h-3.5 object-contain opacity-85"
                          />
                        )}
                        <span>{slotMeta?.name || `Slot ${slotId}`}</span>
                        <span className="text-[9.5px] font-normal text-slate-500">
                          ({STAT_LABELS[slotMeta?.mainAttr || ''] || 'Flat Stat'})
                        </span>
                      </div>
                      {computed && (
                        <div className="flex items-center gap-2 font-mono-num text-[10.5px]">
                          <span className="text-[#f3d99d]">
                            {STAT_LABELS[computed.mainAttr] || computed.mainAttr}{' '}
                            {formatRawStatValue(computed.mainAttr, computed.mainValue)}
                          </span>
                          <span className="text-sky-300">
                            ✿ {STAT_LABELS[computed.subAttr] || computed.subAttr}{' '}
                            {formatRawStatValue(computed.subAttr, computed.subValue)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Piece Selector Dropdown (with real FModel piece icons) */}
                    <IconDropdown
                      options={pieceOptionsBySlot[slotId] || []}
                      value={slotCfg.suitId}
                      onChange={(val) => updateSubSlot(idx, { suitId: val })}
                      allowEmpty
                      emptyLabel={`— No ${slotMeta?.name || 'Piece'} —`}
                      placeholder={`Select ${slotMeta?.name || 'Piece'}...`}
                      searchPlaceholder={`Search ${slotMeta?.name || 'piece'} by name, suit, or substat...`}
                      fallbackIcon={<Layers className="w-4 h-4 text-slate-500" />}
                    />

                    {/* Per-Piece Rarity, Level (20 increments), and Perfection (+0..+5) */}
                    {piece && (
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                        {/* Rarity 1★-5★ */}
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((r) => {
                            const active = slotCfg.rarity === r;
                            const activeCls =
                              r >= 5
                                ? 'bg-[#d4af68]/30 text-[#f3d99d] border-[#e6c88a]'
                                : r === 4
                                ? 'bg-violet-500/30 text-violet-200 border-violet-400'
                                : r === 3
                                ? 'bg-sky-500/25 text-sky-200 border-sky-400'
                                : r === 2
                                ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400'
                                : 'bg-slate-400/25 text-slate-100 border-slate-300';
                            return (
                              <button
                                key={r}
                                type="button"
                                onClick={() => updateSubSlot(idx, { rarity: r })}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num border transition ${
                                  active
                                    ? activeCls
                                    : 'bg-white/4 text-slate-500 border-white/6 hover:bg-white/10'
                                }`}
                              >
                                {r}★
                              </button>
                            );
                          })}
                        </div>

                        {/* Level 20 / 40 / 60 / 70 / 80 */}
                        <select
                          value={slotCfg.level}
                          onChange={(e) => updateSubSlot(idx, { level: Number(e.target.value) })}
                          title="Piece Level"
                          className="sp-input px-1.5 py-0.5 text-[10px] font-mono-num"
                        >
                          {[20, 40, 60, 70, 80].map((lv) => (
                            <option key={lv} value={lv}>
                              Lv.{lv}
                            </option>
                          ))}
                        </select>

                        {/* Perfection +0..+5 */}
                        <div className="flex items-center gap-0.5">
                          {[0, 1, 2, 3, 4, 5].map((rf) => (
                            <button
                              key={rf}
                              type="button"
                              onClick={() => updateSubSlot(idx, { refine: rf })}
                              title={`Perfection +${rf} (${(1 + rf * 0.2).toFixed(1)}× substat)`}
                              className={`px-1 py-0.5 rounded text-[10px] font-mono-num border transition ${
                                slotCfg.refine === rf
                                  ? 'bg-sky-500/25 text-sky-200 border-sky-400/70'
                                  : 'bg-white/4 text-slate-500 border-white/6 hover:bg-white/10'
                              }`}
                            >
                              +{rf}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Active 4/4 Set Effect Banner (or partial progress) */}
            {selectedSuit ? (
              <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-400/35 text-[11px] space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-300">
                    Set Effect: {selectedSuit.name}
                  </span>
                  <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
                    4/4 Active
                  </span>
                </div>
                <p className="text-slate-200 leading-relaxed">{selectedSuit.desc}</p>
              </div>
            ) : Object.keys(suitCounts).length > 0 ? (
              <div className="p-2 rounded-lg bg-white/4 border border-white/8 text-[10.5px] text-slate-400 space-y-0.5">
                <div className="font-medium text-slate-300">Set Progress (4/4 required):</div>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(suitCounts).map(([sidStr, cnt]) => {
                    const sObj = suits.find((s) => s.id === Number(sidStr));
                    return (
                      <span key={sidStr} className="font-mono-num text-slate-400">
                        {sObj?.name || `Suit #${sidStr}`}: <strong className="text-slate-200">{cnt}/4</strong>
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {/* Reactor Catalysts (3 Slots per Character, Slot Costs 1 / 2 / 4, Squad Power Limit 14) */}
          <div className="bg-[#0c0f17] rounded-xl p-3 border border-white/8 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#e6c88a]">
                <Atom className="w-3.5 h-3.5" />
                <span>Reactor Catalysts (3 Slots)</span>
              </div>
              <div className="flex items-center gap-1.5 text-[10.5px] font-mono-num">
                <span className="px-1.5 py-0.5 rounded bg-white/5 text-slate-300 border border-white/10">
                  Char: {charReactorCost}
                </span>
                <span
                  title="Total Reactor Power Limit across all 4 squad members (Slot costs: 1 / 2 / 4)"
                  className={`px-1.5 py-0.5 rounded border font-semibold ${
                    squadReactorCost > REACTOR_POWER_LIMIT
                      ? 'bg-rose-500/20 text-rose-300 border-rose-400/50'
                      : squadReactorCost > 0
                      ? 'bg-[#d4af68]/18 text-[#f3d99d] border-[#d4af68]/45'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  Squad: {squadReactorCost}/{REACTOR_POWER_LIMIT}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              {([0, 1, 2] as const).map((idx) => {
                const slot = catalystSlots[idx];
                const cat =
                  slot.catalystId !== null
                    ? catalysts.find((c) => c.id === slot.catalystId) ?? null
                    : null;
                const slotCost = CATALYST_SLOT_COSTS[idx];

                // Detect active synergy pair on this character
                const hasSynergyPartner =
                  cat?.synergyWith?.some((partnerId) => equippedCatalystIdSet.has(partnerId)) ??
                  false;
                const enhancedByList = cat
                  ? catalysts.filter(
                      (other) =>
                        other.synergyWith?.includes(cat.id) &&
                        equippedCatalystIdSet.has(other.id)
                    )
                  : [];

                const effectiveStacks =
                  cat?.stackConfig
                    ? getEffectiveCatalystStacks(cat, slot, equippedCatalystIdSet)
                    : 0;

                const scopeLabel =
                  cat?.scope === 'team'
                    ? 'Team-Wide'
                    : cat?.scope === 'enemy'
                    ? 'Enemy Debuff'
                    : cat?.scope === 'synergy'
                    ? 'Synergy'
                    : 'Self';
                const scopeCls =
                  cat?.scope === 'team'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : cat?.scope === 'enemy'
                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    : cat?.scope === 'synergy'
                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                    : 'bg-[#d4af68]/15 text-[#f3d99d] border-[#d4af68]/30';

                return (
                  <div
                    key={idx}
                    className={`rounded-lg p-2 border space-y-1.5 transition ${
                      cat && slot.active
                        ? 'border-[#d4af68]/35 bg-[#d4af68]/[0.03]'
                        : 'border-white/6 bg-[#090b10]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-300">
                          Catalyst {idx + 1}
                        </span>
                        <span className="text-[9.5px] font-mono-num text-slate-500">
                          (Cost {slotCost})
                        </span>
                        {cat && (
                          <span
                            className={`text-[9.5px] px-1.5 py-0.2 rounded border font-medium ${scopeCls}`}
                          >
                            {scopeLabel}
                          </span>
                        )}
                      </div>

                      {cat && cat.scope !== 'synergy' && (
                        <button
                          type="button"
                          onClick={() => updateCatalystSlot(idx, { active: !slot.active })}
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition ${
                            slot.active
                              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                              : 'bg-white/5 text-slate-500 border-white/10 hover:text-slate-300'
                          }`}
                        >
                          {slot.active ? 'Effect ON' : 'Effect OFF'}
                        </button>
                      )}
                    </div>

                    <IconDropdown
                      options={catalystOptions}
                      value={slot.catalystId}
                      onChange={(val) => updateCatalystSlot(idx, { catalystId: val })}
                      allowEmpty
                      emptyLabel="— Empty Reactor Slot —"
                      placeholder={`Select Catalyst ${idx + 1}...`}
                      searchPlaceholder="Search Catalysts by name, tag, or effect..."
                      fallbackIcon={<Atom className="w-4 h-4 text-slate-500" />}
                    />

                    {cat && (
                      <div className="space-y-1.5 pt-0.5">
                        {/* Dual-Mode Selector (Limestone, Hexogen, Concentrated Nitric Acid) */}
                        {cat.modes && cat.modes.length > 0 && (
                          <div className="grid grid-cols-2 gap-1">
                            {cat.modes.map((m) => {
                              const selected = (slot.mode || 'primary') === m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => updateCatalystSlot(idx, { mode: m.id })}
                                  className={`px-2 py-1 rounded text-[10px] font-medium border transition text-center ${
                                    selected
                                      ? 'bg-[#d4af68]/22 text-[#f3d99d] border-[#d4af68]/55'
                                      : 'bg-white/4 text-slate-400 border-white/8 hover:text-slate-200'
                                  }`}
                                >
                                  {m.shortLabel}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Stack Slider (Tiger's Eye, Golden Topaz, Wolframite) */}
                        {cat.stackConfig && (
                          <div className="space-y-1 bg-[#0b0e15] rounded-md px-2 py-1.5 border border-white/6">
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="text-slate-400">
                                {cat.stackConfig.label} Stacks:{' '}
                                <strong className="font-mono-num text-white">
                                  {effectiveStacks}/{cat.stackConfig.max}
                                </strong>
                              </span>
                              <span className="font-mono-num font-semibold text-emerald-300">
                                {formatRawStatValue(
                                  cat.stackConfig.perStackAttr,
                                  effectiveStacks * cat.stackConfig.perStackValue
                                )}{' '}
                                {cat.stackConfig.attackTypes?.includes('ChargeAttack')
                                  ? 'Charged CD'
                                  : STAT_LABELS[cat.stackConfig.perStackAttr] ||
                                    cat.stackConfig.perStackAttr}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={cat.stackConfig.min}
                              max={cat.stackConfig.max}
                              value={effectiveStacks}
                              onChange={(e) =>
                                updateCatalystSlot(idx, { stacks: Number(e.target.value) })
                              }
                              className="w-full accent-[#d4af68]"
                            />
                          </div>
                        )}

                        {/* Synergy Badges */}
                        {cat.scope === 'synergy' && (
                          <div
                            className={`text-[10px] px-2 py-1 rounded border ${
                              hasSynergyPartner
                                ? 'bg-emerald-500/12 text-emerald-300 border-emerald-400/35'
                                : 'bg-amber-500/10 text-amber-200/90 border-amber-400/30'
                            }`}
                          >
                            {hasSynergyPartner
                              ? `✓ Synergy Active: ${cat.synergyNote || cat.summary}`
                              : `Pair with ${
                                  cat.synergyWith
                                    ?.map((pid) => catalysts.find((x) => x.id === pid)?.name)
                                    .filter(Boolean)
                                    .join(' / ') || 'matching Catalyst'
                                } to activate`}
                          </div>
                        )}

                        {enhancedByList.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {enhancedByList.map((enh) => (
                              <span
                                key={enh.id}
                                className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-300 border border-emerald-500/30"
                              >
                                ✓ {enh.name}: {enh.synergyNote}
                              </span>
                            ))}
                          </div>
                        )}

                        <p className="text-[10.5px] text-slate-400 leading-relaxed">
                          {cat.desc}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Active Team-Wide Catalysts inherited from teammates in the Squad */}
            {activeSquadCatalystBuffs.length > 0 && (
              <div className="pt-1.5 border-t border-white/8 space-y-1">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                  Active Squad Reactor Auras
                </div>
                <div className="flex flex-wrap gap-1">
                  {activeSquadCatalystBuffs.map((sb) => (
                    <span
                      key={sb.id}
                      className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-emerald-500/12 text-emerald-300 border border-emerald-500/30"
                    >
                      {sb.icon && (
                        <img
                          src={`./${sb.icon}`}
                          alt=""
                          className="w-3.5 h-3.5 rounded-full object-contain"
                        />
                      )}
                      <span>{sb.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SUB-EQUIPMENT ROLLS, EXTERNAL BUFFS & SHEET OVERRIDES */}
      {tab === 'stats' && (
        <div className="space-y-3.5">
          {/* Sub-Equipment Roll Totals */}
          <div className="bg-[#0c0f17] rounded-xl p-3 border border-white/8 space-y-2">
            <div className="text-xs font-semibold text-[#e6c88a]">
              Extra / Custom Stat Adjustments
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  ['subFlatAtk', 'Flat ATK'],
                  ['subAtkPct', 'ATK %'],
                  ['subCritRate', 'CRIT Rate %'],
                  ['subCritDmg', 'CRIT DMG %'],
                  ['subAbnCritRate', 'Res CRIT Rate %'],
                  ['subAbnCritDmg', 'Res CRIT DMG %'],
                  ['subElemDmg', `${character.elementName} DMG %`],
                  ['subAllDmg', 'All DMG %'],
                  ['subSkillDmg', 'Skill DMG %'],
                  ['subIgnoreDef', 'Ignore DEF %'],
                  ['subNonBreakDmg', 'Break DMG (Unstunned) %'],
                  ['subFinalDmg', 'Final DMG %'],
                  ['subFlatHp', 'Flat HP'],
                  ['subHpPct', 'HP %'],
                  ['subFlatDef', 'Flat DEF'],
                  ['subDefPct', 'DEF %'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="flex flex-col gap-0.5">
                  <span className="text-[10.5px] text-slate-400 truncate">{label}</span>
                  <input
                    type="number"
                    step="0.5"
                    value={build[field] ?? 0}
                    onChange={(e) => onChange({ [field]: Number(e.target.value) || 0 })}
                    className="sp-input px-2 py-1 text-xs font-mono-num"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* External / Team Combat Buffs */}
          <div className="bg-[#0c0f17] rounded-xl p-3 border border-white/8 space-y-2">
            <div className="text-xs font-semibold text-sky-300">
              Team / Conditional Buffs
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  ['buffAtkPct', 'Buff ATK %'],
                  ['buffCritRate', 'Buff CRIT Rate %'],
                  ['buffCritDmg', 'Buff CRIT DMG %'],
                  ['buffAbnCritRate', 'Buff Res CRIT %'],
                  ['buffAbnCritDmg', 'Buff Res CDMG %'],
                  ['buffDmgBonus', 'Buff DMG %'],
                  ['buffSkillMvBonus', 'Skill MV Bonus %'],
                  ['buffFinalDmg', 'Final DMG %'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="flex flex-col gap-0.5">
                  <span className="text-[10.5px] text-slate-400 truncate">{label}</span>
                  <input
                    type="number"
                    step="1"
                    value={build[field] ?? 0}
                    onChange={(e) => onChange({ [field]: Number(e.target.value) || 0 })}
                    className="sp-input px-2 py-1 text-xs font-mono-num"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Direct Sheet Override */}
          <div className="bg-[#0c0f17] rounded-xl p-3 border border-amber-500/25 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-amber-200">
                  Direct In-Game Stat Override
                </div>
                <div className="text-[10.5px] text-slate-400">
                  Leave blank for auto-calc; type numbers from your stat screen to override
                </div>
              </div>
              {hasOverrides && (
                <button
                  type="button"
                  onClick={onResetOverrides}
                  className="flex items-center gap-1 text-[11px] px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-slate-200"
                >
                  <RotateCcw className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  ['overrideAtk', 'Final ATK'],
                  ['overrideHp', 'Final HP'],
                  ['overrideDef', 'Final DEF'],
                  ['overrideCritRate', 'CRIT Rate %'],
                  ['overrideCritDmg', 'CRIT DMG %'],
                  ['overrideAbnCritRate', 'Res CRIT Rate %'],
                  ['overrideAbnCritDmg', 'Res CRIT DMG %'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="flex flex-col gap-0.5">
                  <span className="text-[10.5px] text-slate-400">{label}</span>
                  <input
                    type="number"
                    placeholder="Auto"
                    value={build[field] ?? ''}
                    onChange={(e) => onChange({ [field]: e.target.value })}
                    className="sp-input px-2 py-1 text-xs font-mono-num"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
