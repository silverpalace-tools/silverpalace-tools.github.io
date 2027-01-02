import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Dices, Info, Sparkles } from 'lucide-react';
import rawEnchantPools from '../data/enchantPools.json';
import rawEnchants from '../data/enchants.json';
import type { EnchantDef, EnchantPoolsDataset, EpiphanyDef } from '../types';
import { STAT_LABELS, formatRawStatValue } from '../engine/damageCalculator';

export const ENCHANT_POOLS_DATA = rawEnchantPools as unknown as EnchantPoolsDataset;
const ENCHANTS_LIST = rawEnchants as unknown as EnchantDef[];
const ENCHANT_BY_ID = new Map<number, EnchantDef>(ENCHANTS_LIST.map((e) => [e.id, e]));

export interface EnchantPoolBadgeMeta {
  id: number;
  shortName: string;
  name: string;
  badgeClass: string;
  activeTabClass: string;
  barClass: string;
}

export const ENCHANT_POOL_STYLES: Record<number, EnchantPoolBadgeMeta> = {
  101: {
    id: 101,
    shortName: 'Normal',
    name: 'Normal Pool',
    badgeClass: 'bg-slate-500/18 text-slate-200 border-slate-400/35',
    activeTabClass: 'bg-slate-500/25 text-slate-100 border-slate-400/50',
    barClass: 'bg-slate-400/70',
  },
  201: {
    id: 201,
    shortName: 'CRIT DPS',
    name: 'CRIT DPS Pity Pool',
    badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-400/40 hover:bg-amber-500/25',
    activeTabClass: 'bg-amber-500/22 text-amber-200 border-amber-400/55',
    barClass: 'bg-amber-400/80',
  },
  301: {
    id: 301,
    shortName: 'Resonance CRIT',
    name: 'Resonance CRIT Pity Pool',
    badgeClass: 'bg-purple-500/15 text-purple-200 border-purple-400/40 hover:bg-purple-500/25',
    activeTabClass: 'bg-purple-500/22 text-purple-200 border-purple-400/55',
    barClass: 'bg-purple-400/80',
  },
  401: {
    id: 401,
    shortName: 'Break / ATK',
    name: 'Break / ATK Pity Pool',
    badgeClass: 'bg-orange-500/15 text-orange-200 border-orange-400/40 hover:bg-orange-500/25',
    activeTabClass: 'bg-orange-500/22 text-orange-200 border-orange-400/55',
    barClass: 'bg-orange-400/80',
  },
  501: {
    id: 501,
    shortName: 'Support / Sustain',
    name: 'Sustain / Support Pity Pool',
    badgeClass: 'bg-sky-500/15 text-sky-200 border-sky-400/40 hover:bg-sky-500/25',
    activeTabClass: 'bg-sky-500/22 text-sky-200 border-sky-400/55',
    barClass: 'bg-sky-400/80',
  },
};

export function getEnchantPoolBadgeMeta(poolId?: number): EnchantPoolBadgeMeta {
  if (poolId && ENCHANT_POOL_STYLES[poolId]) {
    return ENCHANT_POOL_STYLES[poolId];
  }
  return ENCHANT_POOL_STYLES[201];
}

export function getEnchantLabel(ench: EnchantDef): string {
  if (ench.kind === 'skillLevel') return ench.attr;
  return STAT_LABELS[ench.attr] || ench.attr;
}

function formatEnchantRange(ench: EnchantDef): { onePip: string; maxPip: string; maxPips: number } {
  const maxPips = Math.max(1, Object.keys(ench.factors || {}).length || (ench.kind === 'skillLevel' ? 3 : 5));
  const f1 = ench.factors['0'] ?? 10000;
  const fMax = ench.factors[String(maxPips - 1)] ?? maxPips * 10000;
  const v1 = (ench.baseValue * f1) / 10000;
  const vMax = (ench.baseValue * fMax) / 10000;
  if (ench.kind === 'skillLevel') {
    return {
      onePip: `+${Math.round(v1)} Lv`,
      maxPip: `+${Math.round(vMax)} Lv`,
      maxPips,
    };
  }
  return {
    onePip: formatRawStatValue(ench.attr, v1),
    maxPip: formatRawStatValue(ench.attr, vMax),
    maxPips,
  };
}

export function getPityPoolSummaryTooltip(poolId?: number): string {
  if (!poolId) return '';
  const pool = ENCHANT_POOLS_DATA.pools.find((p) => p.id === poolId);
  if (!pool) return '';
  const effects = pool.entries
    .map((e) => {
      const ench = ENCHANT_BY_ID.get(e.enchantId);
      const name = ench ? getEnchantLabel(ench) : `#${e.enchantId}`;
      return `${name} (${e.poolPct.toFixed(1)}%)`;
    })
    .join(', ');
  return `Pity Pool ${pool.id} (${pool.shortName}) — Triggers after ${ENCHANT_POOLS_DATA.pityThreshold} non-Effective rolls (6th roll). Pool effects: ${effects}`;
}

interface Props {
  epiphanies: EpiphanyDef[];
  selectedPoolId: number;
  onSelectPoolId: (poolId: number) => void;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectEpiphany?: (epiphanyId: number) => void;
  onFilterByPool?: (poolId: number) => void;
}

export const EnchantPoolOddsPanel: React.FC<Props> = ({
  epiphanies,
  selectedPoolId,
  onSelectPoolId,
  expanded,
  onToggleExpanded,
  onSelectEpiphany,
  onFilterByPool,
}) => {
  const [pityViewMode, setPityViewMode] = useState<'blended' | 'pityOnly'>('blended');

  const epiphanyById = useMemo(
    () => new Map<number, EpiphanyDef>(epiphanies.map((e) => [e.id, e])),
    [epiphanies]
  );

  const activePool = useMemo(
    () =>
      ENCHANT_POOLS_DATA.pools.find((p) => p.id === selectedPoolId) ?? ENCHANT_POOLS_DATA.pools[0],
    [selectedPoolId]
  );

  const activeStyle = getEnchantPoolBadgeMeta(activePool.id);
  const isNormalPool = activePool.poolType === 1;

  const maxBarPct = useMemo(() => {
    if (isNormalPool || pityViewMode === 'pityOnly') {
      return Math.max(...activePool.entries.map((e) => e.poolPct), 1);
    }
    return Math.max(...activePool.blendedRates.map((b) => b.blendedPct), 1);
  }, [activePool, isNormalPool, pityViewMode]);

  const poolEpiphanies = useMemo(
    () =>
      activePool.epiphanyIds
        .map((id) => epiphanyById.get(id))
        .filter((e): e is EpiphanyDef => Boolean(e)),
    [activePool, epiphanyById]
  );

  return (
    <div id="wiki-enchant-pool-odds" className="sp-panel rounded-2xl overflow-hidden border border-[#d4af68]/25">
      {/* Collapsible Header */}
      <button
        type="button"
        onClick={onToggleExpanded}
        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-[#d4af68]/[0.08] via-transparent to-transparent hover:bg-[#d4af68]/[0.11] transition text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#d4af68]/15 border border-[#d4af68]/35 flex items-center justify-center shrink-0">
            <Dices className="w-4 h-4 text-[#f3d99d]" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#f3d99d] tracking-wide">
                Ending Effect Pool Odds &amp; Pity Rates
              </h3>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/6 border border-white/10 text-slate-300">
                5 Pools · 22 Effects
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Exact datamined weights, {ENCHANT_POOLS_DATA.pityThreshold}-fail pity system (6th roll curated pool), and long-term blended odds per roll
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/10 text-slate-300">
            {ENCHANT_POOLS_DATA.costItemCount}× {ENCHANT_POOLS_DATA.costItemName} +{' '}
            {ENCHANT_POOLS_DATA.costMoneyCount.toLocaleString()} {ENCHANT_POOLS_DATA.costMoneyName}
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#e6c88a]">
            <span>{expanded ? 'Hide Rates' : 'Show Rates'}</span>
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="p-4 pt-3 border-t border-white/8 space-y-3.5 bg-[#090b10]/55">
          {/* Mechanics Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 text-[11px]">
            <div className="rounded-xl bg-[#0c1018] border border-white/8 p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Roll Cost &amp; Refund
              </div>
              <div className="font-mono text-slate-100 font-semibold mt-0.5">
                {ENCHANT_POOLS_DATA.costItemCount}× {ENCHANT_POOLS_DATA.costItemName}
              </div>
              <div className="text-slate-400 mt-0.5">
                + {ENCHANT_POOLS_DATA.costMoneyCount.toLocaleString()}{' '}
                {ENCHANT_POOLS_DATA.costMoneyName} ·{' '}
                <span className="text-emerald-300 font-mono">
                  {ENCHANT_POOLS_DATA.recycleRatePct}%
                </span>{' '}
                recycle refund
              </div>
            </div>

            <div className="rounded-xl bg-[#0c1018] border border-white/8 p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Pity Counter (Per Epiphany)
              </div>
              <div className="font-mono text-amber-200 font-semibold mt-0.5">
                {ENCHANT_POOLS_DATA.pityThreshold} Fails → Roll 6 Pity Pool
              </div>
              <div className="text-slate-400 mt-0.5">
                In Normal Pool, only{' '}
                <span className="text-amber-200 font-medium">All Skills Lv</span> (
                {ENCHANT_POOLS_DATA.normalEffectivePct.toFixed(2)}%) resets pity early
              </div>
            </div>

            <div className="rounded-xl bg-[#0c1018] border border-white/8 p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Long-Term Roll Mix
              </div>
              <div className="font-mono text-sky-200 font-semibold mt-0.5">
                {ENCHANT_POOLS_DATA.normalSharePct.toFixed(2)}% Normal ·{' '}
                {ENCHANT_POOLS_DATA.pitySharePct.toFixed(2)}% Pity
              </div>
              <div className="text-slate-400 mt-0.5">
                {ENCHANT_POOLS_DATA.pityReachChancePct.toFixed(2)}% of cycles hit roll 6 (avg{' '}
                {ENCHANT_POOLS_DATA.avgCycleRolls.toFixed(2)} rolls/cycle)
              </div>
            </div>

            <div className="rounded-xl bg-[#0c1018] border border-white/8 p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Slots &amp; Duplicate Upgrades
              </div>
              <div className="font-mono text-emerald-300 font-semibold mt-0.5">
                {ENCHANT_POOLS_DATA.maxSlots} Slots · 5 Pips (Stats) / 3 Pips (Lv)
              </div>
              <div className="text-slate-400 mt-0.5">
                Rolling a duplicate effect auto-upgrades that slot by +1 pip
              </div>
            </div>
          </div>

          {/* Pool Selector Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {ENCHANT_POOLS_DATA.pools.map((pool) => {
                const st = getEnchantPoolBadgeMeta(pool.id);
                const isSelected = pool.id === activePool.id;
                return (
                  <button
                    key={pool.id}
                    type="button"
                    onClick={() => onSelectPoolId(pool.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition flex items-center gap-1.5 ${
                      isSelected
                        ? st.activeTabClass
                        : 'bg-white/[0.04] text-slate-400 border-white/10 hover:bg-white/[0.08] hover:text-slate-200'
                    }`}
                  >
                    <span className="font-mono text-[11px] opacity-85">#{pool.id}</span>
                    <span>{pool.shortName}</span>
                    <span className="text-[10px] font-mono opacity-75">
                      ({pool.poolType === 1 ? `${pool.entries.length} eff` : `${pool.epiphanyIds.length} ep`})
                    </span>
                  </button>
                );
              })}
            </div>

            {!isNormalPool && (
              <div className="flex items-center gap-1 bg-[#0c1018] p-0.5 rounded-lg border border-white/10 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPityViewMode('blended')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition ${
                    pityViewMode === 'blended'
                      ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  Blended Odds (All 22)
                </button>
                <button
                  type="button"
                  onClick={() => setPityViewMode('pityOnly')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition ${
                    pityViewMode === 'pityOnly'
                      ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  Pity Pool Only ({activePool.entries.length})
                </button>
              </div>
            )}
          </div>

          {/* Pool Description & Linked Epiphanies */}
          <div className="rounded-xl bg-[#0c1018] border border-white/8 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`px-2 py-0.5 rounded-md font-mono font-bold border ${activeStyle.badgeClass}`}
                >
                  Pool {activePool.id}
                </span>
                <span className="font-semibold text-slate-100">{activePool.name}</span>
                <span className="text-slate-500">·</span>
                <span className="font-mono text-[11px] text-slate-400">
                  Total Weight: {activePool.totalWeight.toLocaleString()}
                </span>
              </div>
              {!isNormalPool && onFilterByPool && (
                <button
                  type="button"
                  onClick={() => onFilterByPool(activePool.id)}
                  className="text-[11px] font-semibold text-[#e6c88a] hover:text-[#f3d99d] underline underline-offset-2"
                >
                  Filter Epiphany list to Pool {activePool.id} →
                </button>
              )}
            </div>
            <p className="text-[11.5px] text-slate-400 flex items-start gap-1.5">
              <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
              <span>{activePool.description}</span>
            </p>

            {poolEpiphanies.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/8">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-0.5">
                  Epiphanies ({poolEpiphanies.length}):
                </span>
                {poolEpiphanies.map((ep) => (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => onSelectEpiphany?.(ep.id)}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full text-[11px] bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-200 transition"
                  >
                    {ep.icon && (
                      <img
                        src={ep.icon}
                        alt={ep.name}
                        className="w-4 h-4 rounded-full object-contain shrink-0"
                        loading="lazy"
                      />
                    )}
                    <span>{ep.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Odds Table */}
          <div className="overflow-x-auto rounded-xl border border-white/8 bg-[#0c1018]">
            {isNormalPool || pityViewMode === 'pityOnly' ? (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400 bg-white/[0.02]">
                    <th className="py-2 px-3">Ending Effect</th>
                    <th className="py-2 px-2.5 text-right">1-Pip → Max</th>
                    <th className="py-2 px-2.5 text-right">Weight</th>
                    <th className="py-2 px-3 text-right w-44">Exact Roll %</th>
                    <th className="py-2 px-2.5 text-center">Pity Reset</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {activePool.entries.map((entry) => {
                    const ench = ENCHANT_BY_ID.get(entry.enchantId);
                    if (!ench) return null;
                    const range = formatEnchantRange(ench);
                    const barPct = Math.min(100, (entry.poolPct / maxBarPct) * 100);
                    return (
                      <tr
                        key={entry.enchantId}
                        className={`hover:bg-white/[0.03] transition ${
                          entry.effective && isNormalPool ? 'bg-amber-500/[0.06]' : ''
                        }`}
                      >
                        <td className="py-2 px-3 font-medium text-slate-100">
                          <div className="flex items-center gap-1.5">
                            <span>{getEnchantLabel(ench)}</span>
                            {ench.kind === 'skillLevel' && (
                              <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-purple-500/18 text-purple-200 border border-purple-400/35">
                                Skill Lv
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono text-[11px] text-emerald-300 whitespace-nowrap">
                          {range.onePip}{' '}
                          <span className="text-slate-500">→</span> {range.maxPip}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono text-[11px] text-slate-400 whitespace-nowrap">
                          {entry.weight.toLocaleString()}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            <div className="w-20 h-1.5 rounded-full bg-white/8 overflow-hidden hidden sm:block">
                              <div
                                className={`h-full rounded-full ${activeStyle.barClass}`}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <span className="font-mono font-semibold text-slate-100 w-16 text-right">
                              {entry.poolPct.toFixed(2)}%
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-center whitespace-nowrap">
                          {entry.effective ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/40">
                              <Sparkles className="w-2.5 h-2.5" />
                              Resets
                            </span>
                          ) : (
                            <span className="text-[10px] font-mono text-slate-500">+1 pity</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400 bg-white/[0.02]">
                    <th className="py-2 px-3">Ending Effect</th>
                    <th className="py-2 px-2.5 text-right">1-Pip → Max</th>
                    <th className="py-2 px-2.5 text-right">Normal (1–5)</th>
                    <th className="py-2 px-2.5 text-right">Pity (Roll 6)</th>
                    <th className="py-2 px-3 text-right w-44">Blended % / Roll</th>
                    <th className="py-2 px-2.5 text-right">Avg Rolls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {activePool.blendedRates.map((row) => {
                    const ench = ENCHANT_BY_ID.get(row.enchantId);
                    if (!ench) return null;
                    const range = formatEnchantRange(ench);
                    const barPct = Math.min(100, (row.blendedPct / maxBarPct) * 100);
                    return (
                      <tr
                        key={row.enchantId}
                        className={`hover:bg-white/[0.03] transition ${
                          row.inPityPool ? 'bg-white/[0.015]' : ''
                        }`}
                      >
                        <td className="py-2 px-3 font-medium text-slate-100">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{getEnchantLabel(ench)}</span>
                            {row.inPityPool && (
                              <span
                                className={`text-[9.5px] font-semibold px-1.5 py-0.2 rounded border ${activeStyle.badgeClass}`}
                              >
                                Pity Pool
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono text-[11px] text-emerald-300 whitespace-nowrap">
                          {range.onePip}{' '}
                          <span className="text-slate-500">→</span> {range.maxPip}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono text-[11px] text-slate-400 whitespace-nowrap">
                          {row.normalPct.toFixed(2)}%
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono text-[11px] whitespace-nowrap">
                          {row.inPityPool ? (
                            <span className="text-amber-200 font-semibold">
                              {row.pityPct.toFixed(2)}%
                            </span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            <div className="w-20 h-1.5 rounded-full bg-white/8 overflow-hidden hidden sm:block">
                              <div
                                className={`h-full rounded-full ${
                                  row.inPityPool ? activeStyle.barClass : 'bg-slate-500/65'
                                }`}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <span
                              className={`font-mono font-semibold w-14 text-right ${
                                row.inPityPool ? 'text-[#f3d99d]' : 'text-slate-300'
                              }`}
                            >
                              {row.blendedPct.toFixed(2)}%
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono text-[11px] text-slate-400 whitespace-nowrap">
                          {row.avgRolls.toFixed(1)}×
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
