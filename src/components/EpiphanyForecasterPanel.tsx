import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Coins,
  Dices,
  Download,
  Flame,
  Info,
  Layers,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import type { BuildConfig, EpiphanyDef } from '../types';
import { formatRawStatValue, STAT_LABELS } from '../engine/damageCalculator';
import {
  DIFFICULTY_TIERS,
  OUNCE_ITEM_ID,
  VITALITY_PER_DAY,
  VITALITY_PER_STANDARD_RUN,
  type FarmingDifficultyTier,
  type MaterialInventory,
} from '../engine/ascensionPlanner';
import {
  computeHilbertSmPerClaim,
  computeResourceSnapshot,
  ENCHANT_POOLS,
  ENCHANTS_CATALOG,
  EPIPHANY_SALVAGE_SM,
  getEnchantMaxPips,
  getPresetsForPityPool,
  HILBERT_HOTEL_WINGS,
  IMPLEMENT_OVERHAUL_YIELDS,
  simulateEpiphanyForecast,
  SURPLUS_MATERIALS_ITEM_ID,
  VITALITY_PER_HILBERT_CLAIM,
  type EpiphanyTargetGoal,
  type ForecastHistogramBucket,
  type ForecastResourceSnapshot,
  type HilbertSalvageYieldConfig,
  type SurplusFarmingSource,
} from '../engine/epiphanyForecaster';
import {
  getEnchantLabel,
  getEnchantPoolBadgeMeta,
  getPityPoolSummaryTooltip,
} from './EnchantPoolOddsPanel';
import { IconDropdown, type IconDropdownOption } from './IconDropdown';

const FORECASTER_STORAGE_KEY = 'sp_epiphany_forecaster_v1';

interface StoredForecasterState {
  epiphanyId: number;
  targets: EpiphanyTargetGoal[];
  initialPity: number;
  farmingSource: SurplusFarmingSource;
  disassembleFiveStars: boolean;
  hilbertSalvage: HilbertSalvageYieldConfig;
  includeOunceFarming: boolean;
}

const DEFAULT_HILBERT_SALVAGE: HilbertSalvageYieldConfig = {
  rare3PerClaim: 0,
  rare4PerClaim: 4,
  rare5PerClaim: 1,
};

function loadForecasterState(defaultEpiphanyId: number, defaultPoolId: number): StoredForecasterState {
  try {
    const raw = localStorage.getItem(FORECASTER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredForecasterState>;
      if (typeof parsed.epiphanyId === 'number' && Array.isArray(parsed.targets)) {
        return {
          epiphanyId: parsed.epiphanyId,
          targets: parsed.targets,
          initialPity: typeof parsed.initialPity === 'number' ? parsed.initialPity : 0,
          farmingSource: parsed.farmingSource === 'hilbert' ? 'hilbert' : 'implement',
          disassembleFiveStars: parsed.disassembleFiveStars ?? true,
          hilbertSalvage: parsed.hilbertSalvage
            ? {
                rare3PerClaim: Number(parsed.hilbertSalvage.rare3PerClaim) || 0,
                rare4PerClaim: Number(parsed.hilbertSalvage.rare4PerClaim) || 0,
                rare5PerClaim: Number(parsed.hilbertSalvage.rare5PerClaim) || 0,
              }
            : { ...DEFAULT_HILBERT_SALVAGE },
          includeOunceFarming: parsed.includeOunceFarming ?? true,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const presets = getPresetsForPityPool(defaultPoolId);
  return {
    epiphanyId: defaultEpiphanyId,
    targets: presets[0]?.targets ?? [{ enchantId: 7, currentPips: 0, targetPips: 3 }],
    initialPity: 0,
    farmingSource: 'implement',
    disassembleFiveStars: true,
    hilbertSalvage: { ...DEFAULT_HILBERT_SALVAGE },
    includeOunceFarming: true,
  };
}

function formatDays(days: number): string {
  if (days <= 0) return '0 d';
  if (days < 1) return `${(days * 24).toFixed(1)} h`;
  if (days < 10) return `${days.toFixed(1)} d`;
  return `${Math.round(days).toLocaleString()} d`;
}

function formatOunceShort(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 10_000) return `${Math.round(val / 1_000)}k`;
  return val.toLocaleString();
}

function formatEnchantValueAtPips(enchantId: number, pips: number): string {
  const ench = ENCHANTS_CATALOG.find((e) => e.id === enchantId);
  if (!ench || pips <= 0) return '—';
  const fac = ench.factors[String(pips - 1)] ?? pips * 10000;
  const raw = (ench.baseValue * fac) / 10000;
  if (ench.kind === 'skillLevel') return `+${Math.round(raw)} Lv`;
  return formatRawStatValue(ench.attr, raw);
}

interface CurvePt {
  x: number;
  y: number;
}

/** Fritsch-Carlson Monotone Cubic Spline (matching PullAnalyticsCharts 4★ Pity smooth curve) */
function buildMonotoneLinePath(points: CurvePt[]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dxi = points[i + 1].x - points[i].x;
    const dyi = points[i + 1].y - points[i].y;
    dx.push(dxi);
    dy.push(dyi);
    slope.push(dxi !== 0 ? dyi / dxi : 0);
  }

  const m: number[] = new Array(n).fill(0);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slope[i]) < 1e-9) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / slope[i];
      const b = m[i + 1] / slope[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        m[i] = t * a * slope[i];
        m[i + 1] = t * b * slope[i];
      }
    }
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const step = dx[i] / 3;
    const cp1x = points[i].x + step;
    const cp1y = points[i].y + m[i] * step;
    const cp2x = points[i + 1].x - step;
    const cp2y = points[i + 1].y - m[i + 1] * step;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`;
  }
  return d;
}

function clientToSvgX(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  vbW: number,
  vbH: number
): number {
  const ctm = svg.getScreenCTM();
  if (ctm) {
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    return pt.matrixTransform(ctm.inverse()).x;
  }
  const rect = svg.getBoundingClientRect();
  const scale = Math.min(rect.width / vbW, rect.height / vbH);
  const offsetX = (rect.width - vbW * scale) / 2;
  return (clientX - rect.left - offsetX) / Math.max(1e-6, scale);
}

const RollDistributionChart: React.FC<{
  buckets: ForecastHistogramBucket[];
  medianRolls: number;
  trials: number;
  getDaysForRolls: (rolls: number) => number;
}> = ({ buckets, medianRolls, trials, getDaysForRolls }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 680;
  const H = 185;
  const padL = 14;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const n = buckets.length;
  const stepW = n > 0 ? plotW / n : plotW;
  const barW = Math.max(10, Math.min(34, stepW * 0.58));
  const maxPct = Math.max(...buckets.map((b) => b.pct), 1);

  const curvePts: CurvePt[] = useMemo(
    () =>
      buckets.map((b, i) => {
        const cx = padL + (i + 0.5) * stepW;
        const h = b.pct > 0 ? Math.max(4, (b.pct / maxPct) * plotH) : 0;
        return { x: cx, y: baseY - h };
      }),
    [buckets, stepW, maxPct, plotH, baseY]
  );

  const smoothLinePath = useMemo(() => buildMonotoneLinePath(curvePts), [curvePts]);

  const activeBucket = hoverIdx !== null ? buckets[hoverIdx] ?? null : null;
  const activeX = hoverIdx !== null ? padL + (hoverIdx + 0.5) * stepW : 0;

  return (
    <div className="rounded-xl bg-[#0b0e16] border border-white/8 p-3.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-200">
          Roll Distribution Across {trials.toLocaleString()} Simulations
        </span>
        <span className="text-[10.5px] text-slate-400">
          Gold bar = Median ({medianRolls.toLocaleString()} rolls) · Hover for details
        </span>
      </div>

      <div className="relative select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-[170px] sm:h-[185px] overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const relX = clientToSvgX(e.currentTarget, e.clientX, e.clientY, W, H);
            const idx = Math.floor((relX - padL) / stepW);
            if (idx >= 0 && idx < n) setHoverIdx(idx);
            else setHoverIdx(null);
          }}
        >
          {/* Subtle Horizontal Gridlines */}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const y = padT + f * plotH;
            return (
              <line
                key={f}
                x1={padL}
                x2={W - padR}
                y1={y}
                y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeWidth={1}
              />
            );
          })}

          {/* Hover Column Highlight */}
          {hoverIdx !== null && (
            <rect
              x={padL + hoverIdx * stepW}
              y={padT}
              width={stepW}
              height={plotH}
              fill="rgba(255,255,255,0.05)"
              rx={4}
            />
          )}

          {/* Rounded Bars */}
          {buckets.map((b, i) => {
            const cx = padL + (i + 0.5) * stepW;
            const h = b.pct > 0 ? Math.max(4, (b.pct / maxPct) * plotH) : 0;
            const isMedian = medianRolls >= b.minRolls && medianRolls <= b.maxRolls;
            const isHov = hoverIdx === i;
            if (h <= 0) return null;
            const fill = isMedian
              ? isHov
                ? '#f3d99d'
                : '#e6c88a'
              : isHov
              ? '#7dd3fc'
              : '#38bdf8';
            return (
              <rect
                key={i}
                x={cx - barW / 2}
                y={baseY - h}
                width={barW}
                height={h}
                rx={6}
                ry={6}
                fill={fill}
                opacity={hoverIdx !== null && !isHov ? 0.55 : isMedian ? 0.95 : 0.72}
                className="transition-opacity duration-100"
              />
            );
          })}

          {/* Smooth Monotone Spline Overlay (matching 4★ Pity chart) */}
          {curvePts.length >= 2 && (
            <path
              d={smoothLinePath}
              fill="none"
              stroke="#e0f2fe"
              strokeWidth={2}
              strokeOpacity={0.9}
              strokeLinecap="round"
            />
          )}

          {/* Hovered Point Marker on Smooth Curve */}
          {hoverIdx !== null && curvePts[hoverIdx] && (
            <circle
              cx={curvePts[hoverIdx].x}
              cy={curvePts[hoverIdx].y}
              r={4.2}
              fill="#f3d99d"
              stroke="#0b0e16"
              strokeWidth={1.6}
            />
          )}

          {/* X-axis Roll Labels (every 2nd bucket + last so never crowded) */}
          {buckets.map((b, i) => {
            const showLabel = i === 0 || i === n - 1 || i % 2 === 0;
            if (!showLabel) return null;
            const cx = padL + (i + 0.5) * stepW;
            const mid = Math.round((b.minRolls + b.maxRolls) / 2);
            return (
              <text
                key={i}
                x={cx}
                y={H - 7}
                textAnchor="middle"
                fill={hoverIdx === i ? '#f8fafc' : '#94a3b8'}
                fontSize={10.5}
                fontWeight={hoverIdx === i ? 700 : 500}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {mid}
              </text>
            );
          })}
        </svg>

        {/* Floating Tooltip */}
        {activeBucket && hoverIdx !== null && (
          <div
            className="pointer-events-none absolute top-2 z-20 rounded-xl bg-[#090c13]/95 backdrop-blur-md border border-sky-400/40 px-3 py-2 shadow-2xl text-xs font-mono min-w-[168px]"
            style={
              activeX > W * 0.6
                ? { right: `min(calc(${((W - activeX) / W) * 100}% + 10px), calc(100% - 178px))` }
                : { left: `min(calc(${(activeX / W) * 100}% + 10px), calc(100% - 178px))` }
            }
          >
            <div className="font-semibold text-white mb-1">
              {activeBucket.minRolls}–{activeBucket.maxRolls} rolls
            </div>
            <div className="flex justify-between gap-3 text-sky-300">
              <span>Chance</span>
              <span className="font-bold">{activeBucket.pct.toFixed(1)}%</span>
            </div>
            <div className="flex justify-between gap-3 text-amber-200">
              <span>Finish by ≤{activeBucket.maxRolls}</span>
              <span className="font-bold">{activeBucket.cumulativePct.toFixed(1)}%</span>
            </div>
            <div className="flex justify-between gap-3 text-slate-300 mt-0.5 pt-0.5 border-t border-white/10">
              <span>Est. Time</span>
              <span>
                ~{formatDays(getDaysForRolls(Math.round((activeBucket.minRolls + activeBucket.maxRolls) / 2)))}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface Props {
  epiphanies: EpiphanyDef[];
  activeBuild?: BuildConfig;
  difficultyTier: FarmingDifficultyTier;
  onChangeDifficultyTier: (tier: FarmingDifficultyTier) => void;
  inventory: MaterialInventory;
  onChangeInventoryItem: (itemId: number, value: number) => void;
}

type ScenarioKey = 'p25' | 'p50' | 'mean' | 'p75' | 'p90';

const SCENARIO_TABS: { key: ScenarioKey; label: string; short: string; desc: string }[] = [
  { key: 'p25', label: 'Lucky (25%)', short: '25%', desc: 'Top 25% fastest outcomes' },
  { key: 'p50', label: 'Median (50%)', short: '50%', desc: 'Half of players finish by this point' },
  { key: 'mean', label: 'Average', short: 'Avg', desc: 'Mathematical expected mean' },
  { key: 'p75', label: 'Unlucky (75%)', short: '75%', desc: '75% confidence budget' },
  { key: 'p90', label: 'Safe Budget (90%)', short: '90%', desc: '9 out of 10 players finish within this budget' },
];

export const EpiphanyForecasterPanel: React.FC<Props> = ({
  epiphanies,
  activeBuild,
  difficultyTier,
  onChangeDifficultyTier,
  inventory,
  onChangeInventoryItem,
}) => {
  const defaultEp = useMemo(() => {
    if (activeBuild?.epiphanyId) {
      const found = epiphanies.find((e) => e.id === activeBuild.epiphanyId);
      if (found) return found;
    }
    return epiphanies.find((e) => e.enchantPoolId === 201) ?? epiphanies[0];
  }, [epiphanies, activeBuild?.epiphanyId]);

  const initial = useMemo(
    () => loadForecasterState(defaultEp?.id ?? 17, defaultEp?.enchantPoolId ?? 201),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [epiphanyId, setEpiphanyId] = useState<number>(initial.epiphanyId);
  const [targets, setTargets] = useState<EpiphanyTargetGoal[]>(initial.targets);
  const [initialPity, setInitialPity] = useState<number>(initial.initialPity);
  const [farmingSource, setFarmingSource] = useState<SurplusFarmingSource>(initial.farmingSource);
  const [disassembleFiveStars, setDisassembleFiveStars] = useState<boolean>(
    initial.disassembleFiveStars
  );
  const [hilbertSalvage, setHilbertSalvage] = useState<HilbertSalvageYieldConfig>(
    initial.hilbertSalvage
  );
  const [includeOunceFarming, setIncludeOunceFarming] = useState<boolean>(
    initial.includeOunceFarming
  );
  const [activeScenario, setActiveScenario] = useState<ScenarioKey>('p50');

  useEffect(() => {
    try {
      const payload: StoredForecasterState = {
        epiphanyId,
        targets,
        initialPity,
        farmingSource,
        disassembleFiveStars,
        hilbertSalvage,
        includeOunceFarming,
      };
      localStorage.setItem(FORECASTER_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [
    epiphanyId,
    targets,
    initialPity,
    farmingSource,
    disassembleFiveStars,
    hilbertSalvage,
    includeOunceFarming,
  ]);

  const selectedEpiphany = useMemo(
    () => epiphanies.find((e) => e.id === epiphanyId) ?? epiphanies[0],
    [epiphanies, epiphanyId]
  );

  const pityPoolId = selectedEpiphany?.enchantPoolId ?? 201;
  const poolMeta = getEnchantPoolBadgeMeta(pityPoolId);
  const pityPoolDef = useMemo(
    () => ENCHANT_POOLS.pools.find((p) => p.id === pityPoolId),
    [pityPoolId]
  );
  const pityEnchantSet = useMemo(
    () => new Set<number>((pityPoolDef?.entries ?? []).map((e) => e.enchantId)),
    [pityPoolDef]
  );

  const ownedSM = inventory[SURPLUS_MATERIALS_ITEM_ID] ?? 0;
  const ownedOunce = inventory[OUNCE_ITEM_ID] ?? 0;

  const forecast = useMemo(
    () =>
      simulateEpiphanyForecast({
        pityPoolId,
        targets,
        initialPity,
        ownedSurplusMaterials: ownedSM,
        ownedOunce,
        difficultyTier,
        farmingSource,
        disassembleFiveStars,
        hilbertSalvage,
        includeOunceFarming,
        trials: 6000,
      }),
    [
      pityPoolId,
      targets,
      initialPity,
      ownedSM,
      ownedOunce,
      difficultyTier,
      farmingSource,
      disassembleFiveStars,
      hilbertSalvage,
      includeOunceFarming,
    ]
  );

  const selectedWing = selectedEpiphany ? HILBERT_HOTEL_WINGS[selectedEpiphany.id] : undefined;
  const hilbertSmPerClaim = computeHilbertSmPerClaim(hilbertSalvage);
  const smSourceLabel =
    farmingSource === 'hilbert' ? "Hilbert's Hotel" : 'Implement Overhaul';
  const smUnitLabel = farmingSource === 'hilbert' ? 'claims' : 'runs';

  const epiphanyOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      epiphanies.map((ep) => {
        const pm = getEnchantPoolBadgeMeta(ep.enchantPoolId);
        return {
          value: ep.id,
          label: ep.name,
          sublabel: `Pool ${ep.enchantPoolId ?? 201} · ${pm.shortName} · ${STAT_LABELS[ep.mainStat.attr] || ep.mainStat.attr}`,
          icon: ep.icon,
        };
      }),
    [epiphanies]
  );

  const handleSelectEpiphany = (newId: number | null) => {
    if (newId === null) return;
    setEpiphanyId(newId);
  };

  const handleImportFromCalculator = (mode: 'asCurrent' | 'asTargets') => {
    if (!activeBuild?.epiphanyId) return;
    setEpiphanyId(activeBuild.epiphanyId);
    const calcSlots = (activeBuild.endingEffects ?? []).filter(
      (s): s is { enchantId: number; pips: number } => s.enchantId !== null
    );
    if (calcSlots.length === 0) return;

    const dedup = new Map<number, number>();
    for (const s of calcSlots) {
      dedup.set(s.enchantId, Math.max(dedup.get(s.enchantId) ?? 0, s.pips));
    }

    if (mode === 'asTargets') {
      setTargets(
        Array.from(dedup.entries())
          .slice(0, 4)
          .map(([enchantId, pips]) => ({
            enchantId,
            currentPips: 0,
            targetPips: Math.min(getEnchantMaxPips(enchantId), Math.max(1, pips)),
          }))
      );
    } else {
      setTargets(
        Array.from(dedup.entries())
          .slice(0, 4)
          .map(([enchantId, pips]) => {
            const maxP = getEnchantMaxPips(enchantId);
            return {
              enchantId,
              currentPips: Math.min(maxP, Math.max(0, pips)),
              targetPips: maxP,
            };
          })
      );
    }
  };

  const updateTarget = (index: number, patch: Partial<EpiphanyTargetGoal>) => {
    setTargets((prev) =>
      prev.map((t, i) => {
        if (i !== index) return t;
        const nextId = patch.enchantId ?? t.enchantId;
        const maxP = getEnchantMaxPips(nextId);
        const nextCur = Math.max(0, Math.min(maxP, patch.currentPips ?? t.currentPips));
        const nextTgt = Math.max(1, Math.min(maxP, patch.targetPips ?? t.targetPips));
        return {
          enchantId: nextId,
          currentPips: nextCur,
          targetPips: Math.max(nextTgt, nextCur === 0 ? 1 : nextCur),
        };
      })
    );
  };

  const addTargetSlot = () => {
    if (targets.length >= 4) return;
    const used = new Set(targets.map((t) => t.enchantId));
    // Prefer an unused effect from the Epiphany's curated Pity Pool
    const pityFirst = (pityPoolDef?.entries ?? []).find((e) => !used.has(e.enchantId))?.enchantId;
    const fallback = ENCHANTS_CATALOG.find((e) => !used.has(e.id))?.id;
    const pick = pityFirst ?? fallback;
    if (pick == null) return;
    const maxP = getEnchantMaxPips(pick);
    setTargets((prev) => [
      ...prev,
      { enchantId: pick, currentPips: 0, targetPips: Math.min(3, maxP) },
    ]);
  };

  const removeTargetSlot = (index: number) => {
    setTargets((prev) => prev.filter((_, i) => i !== index));
  };

  const activeSnap: ForecastResourceSnapshot = forecast[activeScenario];
  const offPoolTargets = forecast.targetBreakdown.filter(
    (b) => b.remainingPips > 0 && !b.inPityPool
  );
  const tierYield = IMPLEMENT_OVERHAUL_YIELDS[difficultyTier];

  return (
    <div className="space-y-4">
      {/* MAIN 2-COLUMN LAYOUT */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: CONFIGURATION (5 cols) */}
        <div className="xl:col-span-5 space-y-3.5">
          {/* 1. Target Epiphany Card */}
          <div className="sp-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Dices className="w-4 h-4 text-[#f3d99d]" />
                <h3 className="text-sm font-bold text-[#f3d99d] tracking-wide">
                  1. Target Epiphany &amp; Pity Pool
                </h3>
              </div>
              {activeBuild?.epiphanyId && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleImportFromCalculator('asTargets')}
                    title="Load Calculator Epiphany & its Ending Effects as your Target Goal"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-semibold bg-[#d4af68]/15 hover:bg-[#d4af68]/25 text-[#f3d99d] border border-[#d4af68]/40 transition"
                  >
                    <Download className="w-3 h-3" />
                    <span>Load Build as Goal</span>
                  </button>
                </div>
              )}
            </div>

            <IconDropdown
              options={epiphanyOptions}
              value={selectedEpiphany?.id ?? null}
              onChange={handleSelectEpiphany}
              placeholder="Select an Epiphany..."
              searchPlaceholder="Search Epiphany or Pity Pool (e.g. Cinderella, 201, CRIT)..."
              fallbackIcon={<Layers className="w-4 h-4 text-slate-500" />}
            />

            {selectedEpiphany && (
              <div className="rounded-xl bg-[#0b0e16] border border-white/8 p-3 flex items-start gap-3">
                <div className="w-12 h-12 rounded-xl bg-[#090b10] border border-white/12 flex items-center justify-center shrink-0 overflow-hidden">
                  <img
                    src={selectedEpiphany.icon}
                    alt={selectedEpiphany.name}
                    className="w-10 h-10 object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-100">{selectedEpiphany.name}</span>
                    <span
                      title={getPityPoolSummaryTooltip(pityPoolId)}
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded border cursor-help ${poolMeta.badgeClass}`}
                    >
                      Pity Pool {pityPoolId} · {poolMeta.shortName}
                    </span>
                    {selectedWing && (
                      <span
                        title={`Farmable in Hilbert's Hotel Wing ${selectedWing.wingId}: ${selectedWing.name} (${VITALITY_PER_HILBERT_CLAIM} Vitality/claim)`}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded border bg-emerald-500/12 text-emerald-200 border-emerald-400/35"
                      >
                        Hilbert&apos;s Hotel · {selectedWing.name}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {pityPoolDef?.description}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* 2. Target Ending Effects (up to 4 slots) */}
          <div className="sp-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#f3d99d] tracking-wide">
                  2. Desired Ending Effects ({targets.length}/4 Slots)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Set current pips (0 if unowned) and target pips. Duplicates auto-upgrade +1 pip.
                </p>
              </div>
              {targets.length < 4 && (
                <button
                  type="button"
                  onClick={addTargetSlot}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#d4af68]/18 hover:bg-[#d4af68]/28 text-[#f3d99d] border border-[#d4af68]/45 transition shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Slot</span>
                </button>
              )}
            </div>

            {targets.length === 0 ? (
              <div className="rounded-xl bg-[#0b0e16] border border-dashed border-white/15 p-5 text-center text-xs text-slate-400">
                Add at least 1 target Ending Effect slot to run a forecast.
              </div>
            ) : (
              <div className="space-y-2">
                {targets.map((t, idx) => {
                  const maxPips = getEnchantMaxPips(t.enchantId);
                  const inPity = pityEnchantSet.has(t.enchantId);
                  const usedOther = new Set(
                    targets.filter((_, i) => i !== idx).map((x) => x.enchantId)
                  );
                  const remPips = Math.max(0, t.targetPips - t.currentPips);

                  return (
                    <div
                      key={`${idx}_${t.enchantId}`}
                      className="rounded-xl bg-[#0b0e16] border border-white/8 p-2.5 space-y-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <select
                          value={t.enchantId}
                          onChange={(e) =>
                            updateTarget(idx, { enchantId: Number(e.target.value) })
                          }
                          className="sp-input flex-1 min-w-0 px-2 py-1 text-xs"
                        >
                          {ENCHANTS_CATALOG.map((en) => {
                            const isBoosted = pityEnchantSet.has(en.id);
                            const disabled = usedOther.has(en.id);
                            return (
                              <option key={en.id} value={en.id} disabled={disabled}>
                                {isBoosted ? '★ ' : ''}
                                {getEnchantLabel(en)}
                                {isBoosted ? ' (Pity Pool)' : ''}
                              </option>
                            );
                          })}
                        </select>
                        {inPity ? (
                          <span
                            className={`text-[9.5px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${poolMeta.badgeClass}`}
                          >
                            Pity
                          </span>
                        ) : (
                          <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-white/5 text-slate-400 border border-white/10 shrink-0">
                            Normal
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => removeTargetSlot(idx)}
                          title="Remove target slot"
                          className="p-1 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-500/15 transition shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-1.5 text-slate-400">
                            <span>Have:</span>
                            <select
                              value={t.currentPips}
                              onChange={(e) =>
                                updateTarget(idx, { currentPips: Number(e.target.value) })
                              }
                              className="bg-[#121826] border border-white/12 rounded px-1.5 py-0.5 text-slate-200 font-mono text-[11px] outline-none"
                            >
                              {Array.from({ length: maxPips + 1 }, (_, n) => (
                                <option key={n} value={n}>
                                  {n === 0 ? '0 (None)' : `${n} pip${n > 1 ? 's' : ''}`}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="flex items-center gap-1.5 text-slate-400">
                            <span>Goal:</span>
                            <div className="flex items-center gap-0.5">
                              {Array.from({ length: maxPips }, (_, i) => i + 1).map((p) => {
                                const lit = t.targetPips >= p;
                                const owned = t.currentPips >= p;
                                return (
                                  <button
                                    key={p}
                                    type="button"
                                    onClick={() => updateTarget(idx, { targetPips: p })}
                                    title={`Target ${p}/${maxPips} pips (${formatEnchantValueAtPips(
                                      t.enchantId,
                                      p
                                    )})`}
                                    className={`w-4 h-4 rounded-sm text-[9px] flex items-center justify-center transition ${
                                      owned
                                        ? 'bg-emerald-400/80 text-[#090b10]'
                                        : lit
                                        ? 'bg-[#e6c88a] text-[#090b10] shadow-[0_0_5px_rgba(230,200,138,0.45)]'
                                        : 'bg-white/10 hover:bg-white/20 text-transparent'
                                    }`}
                                  >
                                    ◆
                                  </button>
                                );
                              })}
                            </div>
                          </label>
                        </div>

                        <div className="font-mono text-[11px] text-right">
                          <span className="text-emerald-300 font-semibold">
                            {formatEnchantValueAtPips(t.enchantId, t.targetPips)}
                          </span>
                          <span className="text-slate-500 ml-1.5">
                            ({remPips > 0 ? `+${remPips} needed` : 'Done'})
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Current Stock & Farming Source */}
          <div className="sp-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#f3d99d] tracking-wide">
                3. Pity, Inventory &amp; Farming Source
              </h3>
              <button
                type="button"
                onClick={() => {
                  setInitialPity(0);
                  onChangeInventoryItem(SURPLUS_MATERIALS_ITEM_ID, 0);
                }}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset pity/SM</span>
              </button>
            </div>

            {/* Current Pity Counter */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300">
                Current Pity Counter{' '}
                <span className="text-slate-500">(5 = next roll is Pity Pool)</span>
              </span>
              <div className="flex items-center gap-1">
                {[0, 1, 2, 3, 4, 5].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setInitialPity(p)}
                    className={`w-7 h-7 rounded-md font-mono font-semibold border transition ${
                      initialPity === p
                        ? p === 5
                          ? 'bg-amber-400/25 text-amber-200 border-amber-400/55'
                          : 'bg-[#d4af68]/22 text-[#f3d99d] border-[#d4af68]/50'
                        : 'bg-white/5 text-slate-400 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* Owned Surplus Materials & Owned Ounce (synced with Planner Inventory) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="rounded-xl bg-[#0b0e16] border border-white/8 p-2.5 space-y-1 block">
                <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                  <span>Owned Surplus Materials</span>
                  <span className="font-mono text-slate-500">10 / roll</span>
                </div>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={ownedSM}
                  onChange={(e) =>
                    onChangeInventoryItem(SURPLUS_MATERIALS_ITEM_ID, Number(e.target.value) || 0)
                  }
                  className="sp-input w-full px-2 py-1 font-mono text-xs text-slate-100"
                />
              </label>

              <label className="rounded-xl bg-[#0b0e16] border border-white/8 p-2.5 space-y-1 block">
                <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                  <span>Owned Ounce (Synced)</span>
                  <span className="font-mono text-slate-500">10k / roll</span>
                </div>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={ownedOunce}
                  onChange={(e) =>
                    onChangeInventoryItem(OUNCE_ITEM_ID, Number(e.target.value) || 0)
                  }
                  className="sp-input w-full px-2 py-1 font-mono text-xs text-slate-100"
                />
              </label>
            </div>

            {/* Surplus Materials Farming Source Switcher */}
            <div className="space-y-2 pt-1 border-t border-white/8">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-medium">Surplus Materials Source</span>
                <span className="font-mono text-[11px] text-emerald-300">
                  ~{forecast.smPerRun.toFixed(1)} SM / {forecast.smRunVitalityCost} Vit
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setFarmingSource('hilbert')}
                  className={`px-2.5 py-2 rounded-xl text-left border transition ${
                    farmingSource === 'hilbert'
                      ? 'bg-[#d4af68]/18 text-[#f3d99d] border-[#d4af68]/50'
                      : 'bg-white/[0.03] text-slate-400 border-white/10 hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="text-xs font-semibold">Hilbert&apos;s Hotel</div>
                  <div className="text-[10px] opacity-80 font-mono">
                    60 Vit · Salvage Epiphanies
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setFarmingSource('implement')}
                  className={`px-2.5 py-2 rounded-xl text-left border transition ${
                    farmingSource === 'implement'
                      ? 'bg-[#d4af68]/18 text-[#f3d99d] border-[#d4af68]/50'
                      : 'bg-white/[0.03] text-slate-400 border-white/10 hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="text-xs font-semibold">Implement Overhaul</div>
                  <div className="text-[10px] opacity-80 font-mono">
                    30 Vit · Salvage Gear Drops
                  </div>
                </button>
              </div>
            </div>

            {farmingSource === 'hilbert' ? (
              <div className="rounded-xl bg-[#0b0e16] border border-white/8 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                  <span className="text-slate-300 font-medium">
                    Avg Salvaged Epiphanies per 60-Vit Claim
                  </span>
                  <span className="font-mono text-emerald-300 font-semibold">
                    = {hilbertSmPerClaim.toFixed(1)} SM ({(hilbertSmPerClaim / 2).toFixed(1)}/30 Vit)
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1 block">
                    <div className="text-[10px] text-sky-300 font-semibold">
                      3★ Exquisite ({EPIPHANY_SALVAGE_SM[3]} SM)
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      step={0.5}
                      value={hilbertSalvage.rare3PerClaim}
                      onChange={(e) =>
                        setHilbertSalvage((prev) => ({
                          ...prev,
                          rare3PerClaim: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="sp-input w-full px-2 py-1 font-mono text-xs text-slate-100"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <div className="text-[10px] text-purple-300 font-semibold">
                      4★ Epic ({EPIPHANY_SALVAGE_SM[4]} SM)
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      step={0.5}
                      value={hilbertSalvage.rare4PerClaim}
                      onChange={(e) =>
                        setHilbertSalvage((prev) => ({
                          ...prev,
                          rare4PerClaim: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="sp-input w-full px-2 py-1 font-mono text-xs text-slate-100"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <div className="text-[10px] text-amber-300 font-semibold">
                      5★ Masterwork ({EPIPHANY_SALVAGE_SM[5]} SM)
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      step={0.5}
                      value={hilbertSalvage.rare5PerClaim}
                      onChange={(e) =>
                        setHilbertSalvage((prev) => ({
                          ...prev,
                          rare5PerClaim: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="sp-input w-full px-2 py-1 font-mono text-xs text-slate-100"
                    />
                  </label>
                </div>
                <div className="text-[10.5px] text-slate-400">
                  Exact Epiphany salvage values: 1★={EPIPHANY_SALVAGE_SM[1]} · 2★=
                  {EPIPHANY_SALVAGE_SM[2]} · 3★={EPIPHANY_SALVAGE_SM[3]} · 4★=
                  {EPIPHANY_SALVAGE_SM[4]} · 5★={EPIPHANY_SALVAGE_SM[5]} SM. Adjust counts above to
                  match your Hilbert&apos;s Hotel tier drops.
                </div>
              </div>
            ) : (
              <>
                {/* Implement Overhaul Difficulty Tier */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">Implement Overhaul Difficulty</span>
                    <span className="font-mono text-[11px] text-emerald-300">
                      ~{forecast.smPerRun.toFixed(2)} SM / 30 Vit
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {DIFFICULTY_TIERS.map((t) => (
                      <button
                        key={t.tier}
                        type="button"
                        onClick={() => onChangeDifficultyTier(t.tier)}
                        className={`py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                          difficultyTier === t.tier
                            ? 'bg-[#d4af68]/22 text-[#f3d99d] border-[#d4af68]/50'
                            : 'bg-white/[0.04] text-slate-400 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {t.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-start justify-between gap-2 cursor-pointer text-xs">
                  <div>
                    <div className="text-slate-200 font-medium">
                      Disassemble 5★ gear drops into Surplus Materials
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      {disassembleFiveStars
                        ? `All drops disassembled: ~${tierYield.smPerRunAll.toFixed(2)} SM / run`
                        : `Keep 5★ pieces (1★–4★ only): ~${tierYield.smPerRunKeepFiveStar.toFixed(2)} SM / run`}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={disassembleFiveStars}
                    onChange={(e) => setDisassembleFiveStars(e.target.checked)}
                    className="mt-1 accent-[#d4af68]"
                  />
                </label>
              </>
            )}

            {/* Ounce Farming Toggle */}
            <div className="pt-1 border-t border-white/8 text-xs">
              <label className="flex items-start justify-between gap-2 cursor-pointer">
                <div>
                  <div className="text-slate-200 font-medium">
                    Include Ounce farming Vitality (Funds Gathering)
                  </div>
                  <div className="text-[10.5px] text-slate-400">
                    Adds 30-Vitality Funds Gathering runs ({forecast.ouncePerRun.toLocaleString()}{' '}
                    Ounce/run) for missing Ounce
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={includeOunceFarming}
                  onChange={(e) => setIncludeOunceFarming(e.target.checked)}
                  className="mt-1 accent-[#d4af68]"
                />
              </label>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: FORECAST RESULTS (7 cols) */}
        <div className="xl:col-span-7 space-y-3.5">
          {/* Scenario Selector & Headline KPIs */}
          <div className="sp-panel rounded-2xl p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[#f3d99d] tracking-wide">
                  Predicted Time &amp; Resources
                </h3>
                <p className="text-[11px] text-slate-400">
                  Simulated over {forecast.trials > 0 ? forecast.trials.toLocaleString() : '0'}{' '}
                  exact pity-tracked runs · {VITALITY_PER_DAY} Vitality/day natural regen
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 bg-[#0b0e16] p-1 rounded-xl border border-white/10">
                {SCENARIO_TABS.map((sc) => (
                  <button
                    key={sc.key}
                    type="button"
                    onClick={() => setActiveScenario(sc.key)}
                    title={sc.desc}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition ${
                      activeScenario === sc.key
                        ? 'bg-[#d4af68]/25 text-[#f3d99d] border border-[#d4af68]/45'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>

            {forecast.totalRemainingPips === 0 ? (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-6 text-center space-y-1">
                <div className="text-sm font-bold text-emerald-300">
                  Goal Already Completed!
                </div>
                <p className="text-xs text-slate-300">
                  Increase a Target Pip level or add another Ending Effect slot on the left to
                  forecast the grind.
                </p>
              </div>
            ) : (
              <>
                {/* 4 KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="rounded-xl bg-gradient-to-b from-[#d4af68]/15 to-[#0b0e16] border border-[#d4af68]/40 p-3">
                    <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-[#e6c88a] font-semibold">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Est. Time</span>
                    </div>
                    <div className="font-mono text-2xl font-bold text-[#f3d99d] mt-1">
                      {formatDays(activeSnap.estimatedDays)}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                      {activeSnap.totalVitality.toLocaleString()} Vitality
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0b0e16] border border-white/10 p-3">
                    <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-slate-400 font-semibold">
                      <Dices className="w-3.5 h-3.5 text-sky-300" />
                      <span>Ending Rolls</span>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-100 mt-1">
                      {activeSnap.rolls.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                      Avg {forecast.mean.rolls.toLocaleString()} · 90%{' '}
                      {forecast.p90.rolls.toLocaleString()}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0b0e16] border border-white/10 p-3">
                    <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-slate-400 font-semibold">
                      <Sparkles className="w-3.5 h-3.5 text-purple-300" />
                      <span>Surplus Mat.</span>
                    </div>
                    <div className="font-mono text-2xl font-bold text-purple-200 mt-1">
                      {activeSnap.surplusMaterialsMissing.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                      Total {activeSnap.surplusMaterialsTotal.toLocaleString()} ·{' '}
                      {activeSnap.smRuns} {smUnitLabel}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0b0e16] border border-white/10 p-3">
                    <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-slate-400 font-semibold">
                      <Coins className="w-3.5 h-3.5 text-amber-300" />
                      <span>Ounce</span>
                    </div>
                    <div className="font-mono text-2xl font-bold text-amber-200 mt-1">
                      {formatOunceShort(activeSnap.ounceMissing)}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                      Total {formatOunceShort(activeSnap.ounceTotal)}
                      {includeOunceFarming ? ` · ${activeSnap.ounceRuns} runs` : ' (excl. Vit)'}
                    </div>
                  </div>
                </div>

                {/* Vitality Split Bar */}
                {activeSnap.totalVitality > 0 && (
                  <div className="rounded-xl bg-[#0b0e16] border border-white/8 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                        <Zap className="w-3.5 h-3.5 text-amber-300" />
                        <span>
                          Vitality Split ({activeSnap.totalVitality.toLocaleString()} Vitality)
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {activeSnap.smRuns} {smSourceLabel} ({forecast.smRunVitalityCost} Vit)
                        {includeOunceFarming && activeSnap.ounceRuns > 0
                          ? ` + ${activeSnap.ounceRuns} Funds Gathering (${VITALITY_PER_STANDARD_RUN} Vit)`
                          : ''}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/8 overflow-hidden flex">
                      {activeSnap.smVitality > 0 && (
                        <div
                          className="h-full bg-purple-400/80"
                          style={{
                            width: `${(activeSnap.smVitality / activeSnap.totalVitality) * 100}%`,
                          }}
                          title={`${smSourceLabel}: ${activeSnap.smRuns} ${smUnitLabel} (${activeSnap.smVitality.toLocaleString()} Vitality)`}
                        />
                      )}
                      {includeOunceFarming && activeSnap.ounceVitality > 0 && (
                        <div
                          className="h-full bg-amber-400/80"
                          style={{
                            width: `${(activeSnap.ounceVitality / activeSnap.totalVitality) * 100}%`,
                          }}
                          title={`Funds Gathering: ${activeSnap.ounceRuns} runs (${activeSnap.ounceVitality.toLocaleString()} Vitality)`}
                        />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-purple-400/80 inline-block" />
                        {smSourceLabel}: {activeSnap.smRuns} {smUnitLabel} (
                        {formatDays(activeSnap.smVitality / VITALITY_PER_DAY)})
                      </span>
                      {includeOunceFarming && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm bg-amber-400/80 inline-block" />
                          Funds Gathering: {activeSnap.ounceRuns} runs (
                          {formatDays(activeSnap.ounceVitality / VITALITY_PER_DAY)})
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Percentile Comparison Table */}
                <div className="overflow-x-auto rounded-xl border border-white/8 bg-[#0b0e16]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400 bg-white/[0.02]">
                        <th className="py-2 px-3">Luck Tier</th>
                        <th className="py-2 px-2.5 text-right">Rolls</th>
                        <th className="py-2 px-2.5 text-right">Surplus Mat.</th>
                        <th className="py-2 px-2.5 text-right">Ounce</th>
                        <th className="py-2 px-2.5 text-right">Vitality</th>
                        <th className="py-2 px-3 text-right">Est. Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 font-mono">
                      {(
                        [
                          ['p10', 'Very Lucky (10%)', forecast.p10, 'text-emerald-300'],
                          ['p25', 'Lucky (25%)', forecast.p25, 'text-sky-300'],
                          ['p50', 'Median (50%)', forecast.p50, 'text-[#f3d99d]'],
                          ['mean', 'Average (Mean)', forecast.mean, 'text-slate-100'],
                          ['p75', 'Unlucky (75%)', forecast.p75, 'text-orange-300'],
                          ['p90', 'Safe Budget (90%)', forecast.p90, 'text-rose-300'],
                        ] as [string, string, ForecastResourceSnapshot, string][]
                      ).map(([k, label, snap, tone]) => (
                        <tr
                          key={k}
                          onClick={() => {
                            if (k !== 'p10') setActiveScenario(k as ScenarioKey);
                          }}
                          className={`transition ${
                            k !== 'p10' ? 'cursor-pointer hover:bg-white/[0.04]' : ''
                          } ${activeScenario === k ? 'bg-[#d4af68]/[0.09]' : ''}`}
                        >
                          <td className={`py-2 px-3 font-sans font-semibold ${tone}`}>{label}</td>
                          <td className="py-2 px-2.5 text-right text-slate-100">
                            {snap.rolls.toLocaleString()}
                          </td>
                          <td className="py-2 px-2.5 text-right text-purple-200">
                            {snap.surplusMaterialsTotal.toLocaleString()}
                          </td>
                          <td className="py-2 px-2.5 text-right text-amber-200">
                            {formatOunceShort(snap.ounceTotal)}
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-300">
                            {snap.totalVitality.toLocaleString()}
                          </td>
                          <td className={`py-2 px-3 text-right font-bold ${tone}`}>
                            {formatDays(snap.estimatedDays)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Probability Distribution Smooth Spline + Bars Chart */}
                {forecast.histogram.length > 0 && (
                  <RollDistributionChart
                    buckets={forecast.histogram}
                    medianRolls={forecast.p50.rolls}
                    trials={forecast.trials}
                    getDaysForRolls={(rolls) =>
                      computeResourceSnapshot(
                        rolls,
                        ownedSM,
                        ownedOunce,
                        forecast.smPerRun,
                        forecast.smRunVitalityCost,
                        forecast.ouncePerRun,
                        includeOunceFarming
                      ).estimatedDays
                    }
                  />
                )}
              </>
            )}
          </div>

          {/* Per-Target Rate & Bottleneck Breakdown */}
          {forecast.targetBreakdown.length > 0 && (
            <div className="sp-panel rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#f3d99d] tracking-wide">
                  Per-Stat Odds &amp; Bottleneck Breakdown
                </h3>
                <span className="text-[11px] text-slate-400">
                  Simultaneous multi-stat goals finish when your slowest bottleneck stat completes
                </span>
              </div>

              {offPoolTargets.length > 0 && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-2.5 flex items-start gap-2 text-[11.5px] text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                  <div>
                    <span className="font-semibold">Off-Pool Target Detected: </span>
                    {offPoolTargets
                      .map((b) => {
                        const en = ENCHANTS_CATALOG.find((x) => x.id === b.enchantId);
                        return en ? getEnchantLabel(en) : `#${b.enchantId}`;
                      })
                      .join(', ')}{' '}
                    {offPoolTargets.length === 1 ? 'is' : 'are'} not in{' '}
                    <span className="font-semibold">
                      Pool {pityPoolId} ({poolMeta.shortName})
                    </span>
                    , so Roll-6 pity never rolls {offPoolTargets.length === 1 ? 'it' : 'them'} —
                    progress relies solely on Normal Pool 101.
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-white/8 bg-[#0b0e16]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400 bg-white/[0.02]">
                      <th className="py-2 px-3">Target Effect</th>
                      <th className="py-2 px-2.5 text-center">Pips</th>
                      <th className="py-2 px-2.5 text-center">Pool</th>
                      <th className="py-2 px-2.5 text-right">Blended %</th>
                      <th className="py-2 px-3 text-right">Solo Avg Rolls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {forecast.targetBreakdown.map((b) => {
                      const en = ENCHANTS_CATALOG.find((x) => x.id === b.enchantId);
                      if (!en) return null;
                      return (
                        <tr key={b.enchantId} className="hover:bg-white/[0.02]">
                          <td className="py-2 px-3 font-medium text-slate-100">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{getEnchantLabel(en)}</span>
                              {b.isBottleneck && b.remainingPips > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-200 border border-rose-400/40">
                                  <Flame className="w-2.5 h-2.5" />
                                  Bottleneck
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 text-center font-mono text-[11px] text-slate-300">
                            {b.currentPips} → {b.targetPips}/{b.maxPips}
                          </td>
                          <td className="py-2 px-2.5 text-center">
                            {b.inPityPool ? (
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${poolMeta.badgeClass}`}
                              >
                                Pool {pityPoolId}
                              </span>
                            ) : (
                              <span className="text-[10px] font-mono text-slate-500">
                                Normal only
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono text-emerald-300 font-semibold">
                            {b.blendedPct.toFixed(2)}%
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-slate-200">
                            {b.remainingPips > 0 ? `${Math.round(b.soloExpectedRolls)} rolls` : 'Done'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] text-slate-400 flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                <span>
                  Farming time assumes natural Vitality regen ({VITALITY_PER_DAY}/day) and{' '}
                  {smSourceLabel} salvage (~{forecast.smPerRun.toFixed(1)} Surplus Materials per{' '}
                  {forecast.smRunVitalityCost}-Vitality {farmingSource === 'hilbert' ? 'claim' : 'run'}).
                  Events, battle pass, and free gear drops reduce real-world farming time further.
                </span>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
