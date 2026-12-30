import React, { useId, useMemo, useRef, useState } from 'react';
import type { DailyPullBucket, PullAnalyticsDataset } from '../engine/pullTracker';

/**
 * Converts a browser clientX/clientY into exact SVG viewBox X coordinates,
 * properly accounting for `preserveAspectRatio="xMidYMid meet"` letterboxing
 * on wide monitors and mobile viewports.
 */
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

/**
 * Maps an SVG viewBox X coordinate back into container-relative CSS pixels
 * so the floating tooltip tracks the exact hovered bar/point with zero offset.
 */
function svgXToContainerPos(
  svg: SVGSVGElement | null,
  svgX: number,
  vbW: number,
  vbH: number
): { px: number; width: number } | null {
  if (!svg) return null;
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const ctm = svg.getScreenCTM();
  if (ctm) {
    const pt = svg.createSVGPoint();
    pt.x = svgX;
    pt.y = vbH / 2;
    return { px: pt.matrixTransform(ctm).x - rect.left, width: rect.width };
  }
  const scale = Math.min(rect.width / vbW, rect.height / vbH);
  const offsetX = (rect.width - vbW * scale) / 2;
  return { px: offsetX + svgX * scale, width: rect.width };
}

type TimeRange = 'all' | '90d' | '30d' | '7d';

interface PullAnalyticsChartsProps {
  data: PullAnalyticsDataset;
  /** Optional subtitle / context label (e.g., "Personal" vs "Global") */
  emptyDailyHint?: string;
  emptyPity4Hint?: string;
  /** Optional slot rendered at the top-left (e.g. banner filter pills for Own Pulls) */
  headerSlot?: React.ReactNode;
}

/* -------------------------------------------------------------------------- */
/* FRITSCH-CARLSON MONOTONE CUBIC SPLINE (NEVER OVERSHOOTS BELOW BASELINE)    */
/* -------------------------------------------------------------------------- */
interface Pt {
  x: number;
  y: number;
}

function buildMonotoneLinePath(points: Pt[]): string {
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
    if (slope[i - 1] * slope[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (slope[i - 1] + slope[i]) / 2;
    }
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

function buildStackedBandPath(upper: Pt[], lower: Pt[]): string {
  if (upper.length === 0 || lower.length === 0) return '';
  const topPath = buildMonotoneLinePath(upper);
  const revLower = [...lower].reverse();
  const bottomPath = buildMonotoneLinePath(revLower).replace(/^M /, 'L ');
  return `${topPath} ${bottomPath} Z`;
}

function formatShortDate(isoDay: string): string {
  // YYYY-MM-DD -> MM/DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
    return `${isoDay.slice(5, 7)}/${isoDay.slice(8, 10)}`;
  }
  return isoDay;
}

function parseIsoDayUtc(isoDay: string): number {
  const [y, m, d] = isoDay.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function toIsoDayUtc(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function fillDailySeries(timeline: DailyPullBucket[], range: TimeRange): DailyPullBucket[] {
  const valid = timeline.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.day));
  if (valid.length === 0) return [];

  const lastMs = parseIsoDayUtc(valid[valid.length - 1].day);
  const dayMs = 24 * 60 * 60 * 1000;
  let filtered = valid;
  if (range !== 'all') {
    const daysBack = range === '7d' ? 6 : range === '30d' ? 29 : 89;
    const cutoff = lastMs - daysBack * dayMs;
    filtered = valid.filter((d) => parseIsoDayUtc(d.day) >= cutoff);
    if (filtered.length === 0) filtered = [valid[valid.length - 1]];
  }

  const firstMs = parseIsoDayUtc(filtered[0].day);
  const spanDays = Math.round((lastMs - firstMs) / dayMs);

  // Fill calendar gaps with 0s when span is reasonable so curves flow naturally
  let series: DailyPullBucket[];
  if (spanDays >= 1 && spanDays <= 120) {
    const byDay = new Map<string, DailyPullBucket>();
    for (const d of filtered) byDay.set(d.day, d);
    series = [];
    for (let t = firstMs; t <= lastMs; t += dayMs) {
      const iso = toIsoDayUtc(t);
      series.push(byDay.get(iso) ?? { day: iso, total: 0, ssr: 0, sr: 0, three: 0 });
    }
  } else {
    series = filtered;
  }

  // If there's only 1 day recorded, pad 1 zero-day on each side so the smooth area renders cleanly
  if (series.length === 1) {
    const onlyMs = parseIsoDayUtc(series[0].day);
    return [
      { day: toIsoDayUtc(onlyMs - dayMs), total: 0, ssr: 0, sr: 0, three: 0 },
      series[0],
      { day: toIsoDayUtc(onlyMs + dayMs), total: 0, ssr: 0, sr: 0, three: 0 },
    ];
  }

  return series;
}

type Pity5BucketKey = 'charLimited' | 'charStandard' | 'motive' | 'all';

function sumCounts(rec?: Record<number, number>): number {
  if (!rec) return 0;
  let total = 0;
  for (const v of Object.values(rec)) total += Number(v) || 0;
  return total;
}

/* -------------------------------------------------------------------------- */
/* MAIN EXPORTED ANALYTICS PANEL (4 WUWATRACKER-INSPIRED CHARTS)              */
/* -------------------------------------------------------------------------- */
export const PullAnalyticsCharts: React.FC<PullAnalyticsChartsProps> = ({
  data,
  emptyDailyHint,
  emptyPity4Hint,
  headerSlot,
}) => {
  const limitedCount = useMemo(() => sumCounts(data.pity5CharLimited), [data.pity5CharLimited]);
  const stdCharCount = useMemo(() => sumCounts(data.pity5CharStandard), [data.pity5CharStandard]);
  const motiveCount = useMemo(() => sumCounts(data.pity5Motive), [data.pity5Motive]);
  const combinedCount = useMemo(() => sumCounts(data.pity5Exact), [data.pity5Exact]);
  const splitSum = limitedCount + stdCharCount + motiveCount;
  const hasSplitFields =
    !data.scopedBannerLabel &&
    (data.pity5CharLimited !== undefined ||
      data.pity5CharStandard !== undefined ||
      data.pity5Motive !== undefined);
  const hasLegacyUnsplit = hasSplitFields && combinedCount > splitSum;

  const defaultBucket: Pity5BucketKey = useMemo(() => {
    if (!hasSplitFields) return 'all';
    if (splitSum === 0 && combinedCount > 0) return 'all';
    if (limitedCount > 0) return 'charLimited';
    if (motiveCount > 0) return 'motive';
    if (stdCharCount > 0) return 'charStandard';
    return 'charLimited';
  }, [hasSplitFields, splitSum, combinedCount, limitedCount, motiveCount, stdCharCount]);

  const [pity5Tab, setPity5Tab] = useState<Pity5BucketKey>(defaultBucket);

  // Keep selected tab valid when switching accounts / global refreshes
  const effectiveTab: Pity5BucketKey = useMemo(() => {
    if (!hasSplitFields) return 'all';
    if (pity5Tab === 'all' && !hasLegacyUnsplit) return defaultBucket;
    return pity5Tab;
  }, [hasSplitFields, pity5Tab, hasLegacyUnsplit, defaultBucket]);

  const activePity5 = useMemo(() => {
    if (!hasSplitFields || effectiveTab === 'all') {
      return {
        counts: data.pity5Exact,
        maxPity: data.maxPity5,
        total: combinedCount,
        subtitleSuffix: data.scopedBannerLabel
          ? `${data.scopedBannerLabel} · 1–${data.maxPity5}`
          : `All Banners · 1–${data.maxPity5}`,
      };
    }
    if (effectiveTab === 'charLimited') {
      return {
        counts: data.pity5CharLimited || {},
        maxPity: 100,
        total: limitedCount,
        subtitleSuffix: 'Limited Character · 1–100',
      };
    }
    if (effectiveTab === 'charStandard') {
      return {
        counts: data.pity5CharStandard || {},
        maxPity: 80,
        total: stdCharCount,
        subtitleSuffix: 'Standard Character · 1–80',
      };
    }
    return {
      counts: data.pity5Motive || {},
      maxPity: 80,
      total: motiveCount,
      subtitleSuffix: 'Motive Banners · 1–80',
    };
  }, [
    hasSplitFields,
    effectiveTab,
    data,
    combinedCount,
    limitedCount,
    stdCharCount,
    motiveCount,
  ]);

  const pity5Tabs: { key: Pity5BucketKey; label: string; count: number }[] = useMemo(() => {
    if (!hasSplitFields) return [];
    const list: { key: Pity5BucketKey; label: string; count: number }[] = [
      { key: 'charLimited', label: 'Limited Char', count: limitedCount },
      { key: 'charStandard', label: 'Std Char', count: stdCharCount },
      { key: 'motive', label: 'Motive', count: motiveCount },
    ];
    if (hasLegacyUnsplit) {
      list.push({ key: 'all', label: 'All', count: combinedCount });
    }
    return list;
  }, [hasSplitFields, hasLegacyUnsplit, limitedCount, stdCharCount, motiveCount, combinedCount]);

  return (
    <div className="space-y-4">
      {headerSlot}

      {/* Top Row: Pulls per Day (8 cols) + Pulls per Rarity Donut (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8">
          <PullsPerDayCard timeline={data.dailyTimeline} emptyHint={emptyDailyHint} />
        </div>
        <div className="lg:col-span-4">
          <PullsPerRarityCard
            totalPulls={data.totalPulls}
            total5Stars={data.total5Stars}
            total4Stars={data.total4Stars}
            total3Stars={data.total3Stars}
          />
        </div>
      </div>

      {/* Bottom Row: 5★ Pulls per Pity + 4★ Pulls per Pity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <PityDistributionCard
          rarity={5}
          maxPity={activePity5.maxPity}
          counts={activePity5.counts}
          totalDrops={activePity5.total}
          subtitleSuffix={activePity5.subtitleSuffix}
          emptyHint={
            hasLegacyUnsplit && splitSum === 0
              ? "Click 'Submit My Pulls' to include Character vs Motive pity breakdown in Global Stats."
              : `No 5★ drops recorded for ${activePity5.subtitleSuffix.split(' · ')[0]} yet.`
          }
          switcherSlot={
            pity5Tabs.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1 bg-[#0a0d14] p-0.5 rounded-lg border border-white/10 text-[11px]">
                {pity5Tabs.map((t) => {
                  const active = effectiveTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setPity5Tab(t.key)}
                      className={`px-2 py-0.5 rounded-md font-medium transition whitespace-nowrap ${
                        active
                          ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      {t.label}{' '}
                      <span className="font-mono-num opacity-75">({t.count})</span>
                    </button>
                  );
                })}
              </div>
            ) : undefined
          }
        />
        <PityDistributionCard
          rarity={4}
          maxPity={10}
          counts={data.pity4Exact}
          totalDrops={data.total4Stars}
          emptyHint={emptyPity4Hint}
        />
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 1. PULLS PER DAY (SMOOTH STACKED AREA CHART)                               */
/* -------------------------------------------------------------------------- */
const PullsPerDayCard: React.FC<{
  timeline: DailyPullBucket[];
  emptyHint?: string;
}> = ({ timeline, emptyHint }) => {
  const uid = useId().replace(/:/g, '');
  const [range, setRange] = useState<TimeRange>('all');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const series = useMemo(() => fillDailySeries(timeline, range), [timeline, range]);

  const W = 720;
  const H = 225;
  const padL = 12;
  const padR = 12;
  const padT = 16;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const maxTotal = useMemo(
    () => Math.max(1, ...series.map((d) => d.total)),
    [series]
  );

  const { ptsBase, pts3, pts4, pts5, xTicks } = useMemo(() => {
    const n = series.length;
    if (n === 0) {
      return { ptsBase: [], pts3: [], pts4: [], pts5: [], xTicks: [] as { idx: number; x: number; label: string }[] };
    }
    const toX = (i: number) => (n === 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW);
    const toY = (v: number) => baseY - (v / maxTotal) * plotH;

    const pBase: Pt[] = [];
    const p3: Pt[] = [];
    const p4: Pt[] = [];
    const p5: Pt[] = [];

    for (let i = 0; i < n; i++) {
      const d = series[i];
      const x = toX(i);
      const three = Math.max(0, d.three ?? d.total - d.ssr - d.sr);
      const c3 = three;
      const c4 = c3 + d.sr;
      const c5 = c4 + d.ssr;
      pBase.push({ x, y: baseY });
      p3.push({ x, y: toY(c3) });
      p4.push({ x, y: toY(c4) });
      p5.push({ x, y: toY(c5) });
    }

    // Choose 4–6 nicely spaced date ticks
    const tickCount = Math.min(n, 6);
    const ticks: { idx: number; x: number; label: string }[] = [];
    const seen = new Set<number>();
    for (let t = 0; t < tickCount; t++) {
      const idx = tickCount === 1 ? 0 : Math.round((t / (tickCount - 1)) * (n - 1));
      if (!seen.has(idx)) {
        seen.add(idx);
        ticks.push({ idx, x: toX(idx), label: formatShortDate(series[idx].day) });
      }
    }

    return { ptsBase: pBase, pts3: p3, pts4: p4, pts5: p5, xTicks: ticks };
  }, [series, maxTotal, plotW, plotH, baseY]);

  const activeDay = hoverIdx !== null ? series[hoverIdx] : null;
  const activeX = hoverIdx !== null && pts5[hoverIdx] ? pts5[hoverIdx].x : 0;
  const activeTooltipPos =
    hoverIdx !== null ? svgXToContainerPos(svgRef.current, activeX, W, H) : null;

  return (
    <section className="sp-panel rounded-2xl p-4 sm:p-5 h-full flex flex-col justify-between gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-base sm:text-lg font-bold text-white leading-tight">
            Pulls per Day
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Showing pulls per day and rarity distribution
          </p>
        </div>
        <select
          value={range}
          onChange={(e) => {
            setRange(e.target.value as TimeRange);
            setHoverIdx(null);
          }}
          aria-label="Time range"
          className="sp-input px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
        >
          <option value="all">All time</option>
          <option value="90d">Last 90 days</option>
          <option value="30d">Last 30 days</option>
          <option value="7d">Last 7 days</option>
        </select>
      </div>

      {series.length === 0 ? (
        <div className="flex-1 min-h-[190px] rounded-xl bg-[#0a0d14]/70 border border-white/6 flex items-center justify-center p-6 text-center text-xs text-slate-400">
          {emptyHint || 'No daily pull history recorded yet.'}
        </div>
      ) : (
        <div className="relative select-none">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-[210px] sm:h-[225px] overflow-visible"
            onMouseLeave={() => setHoverIdx(null)}
            onMouseMove={(e) => {
              const relX = clientToSvgX(e.currentTarget, e.clientX, e.clientY, W, H);
              const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
              const idx = Math.round(frac * (series.length - 1));
              setHoverIdx(idx);
            }}
          >
            <defs>
              <linearGradient id={`grad3-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.48" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.04" />
              </linearGradient>
              <linearGradient id={`grad4-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#c084fc" stopOpacity="0.58" />
                <stop offset="100%" stopColor="#c084fc" stopOpacity="0.12" />
              </linearGradient>
              <linearGradient id={`grad5-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#facc15" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#facc15" stopOpacity="0.16" />
              </linearGradient>
            </defs>

            {/* Horizontal subtle gridlines */}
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

            {/* Stacked area bands */}
            <path d={buildStackedBandPath(pts3, ptsBase)} fill={`url(#grad3-${uid})`} />
            <path d={buildStackedBandPath(pts4, pts3)} fill={`url(#grad4-${uid})`} />
            <path d={buildStackedBandPath(pts5, pts4)} fill={`url(#grad5-${uid})`} />

            {/* Crisp top boundary strokes */}
            <path
              d={buildMonotoneLinePath(pts3)}
              fill="none"
              stroke="#38bdf8"
              strokeWidth={1.6}
              strokeOpacity={0.95}
            />
            <path
              d={buildMonotoneLinePath(pts4)}
              fill="none"
              stroke="#c084fc"
              strokeWidth={1.6}
              strokeOpacity={0.95}
            />
            <path
              d={buildMonotoneLinePath(pts5)}
              fill="none"
              stroke="#facc15"
              strokeWidth={1.8}
              strokeOpacity={0.95}
            />

            {/* X-axis date ticks */}
            {xTicks.map((tk) => (
              <text
                key={tk.idx}
                x={tk.x}
                y={H - 8}
                textAnchor={
                  tk.idx === 0
                    ? 'start'
                    : tk.idx === series.length - 1
                    ? 'end'
                    : 'middle'
                }
                fill="#94a3b8"
                fontSize={11}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {tk.label}
              </text>
            ))}

            {/* Interactive Hover Crosshair & Dots */}
            {hoverIdx !== null && pts5[hoverIdx] && (
              <g>
                <line
                  x1={activeX}
                  x2={activeX}
                  y1={padT}
                  y2={baseY}
                  stroke="rgba(243,217,157,0.45)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <circle cx={activeX} cy={pts3[hoverIdx].y} r={3.5} fill="#38bdf8" stroke="#0a0d14" strokeWidth={1.5} />
                <circle cx={activeX} cy={pts4[hoverIdx].y} r={3.5} fill="#c084fc" stroke="#0a0d14" strokeWidth={1.5} />
                <circle cx={activeX} cy={pts5[hoverIdx].y} r={4} fill="#facc15" stroke="#0a0d14" strokeWidth={1.5} />
              </g>
            )}
          </svg>

          {/* Floating Tooltip */}
          {activeDay && hoverIdx !== null && (
            <div
              className="pointer-events-none absolute top-2 z-20 rounded-xl bg-[#090c13]/95 backdrop-blur-md border border-[#d4af68]/40 px-3 py-2 shadow-2xl text-xs font-mono-num min-w-[148px]"
              style={
                activeTooltipPos
                  ? activeTooltipPos.px > activeTooltipPos.width * 0.65
                    ? {
                        right: `${Math.max(8, Math.min(activeTooltipPos.width - 160, activeTooltipPos.width - activeTooltipPos.px + 12))}px`,
                      }
                    : {
                        left: `${Math.max(8, Math.min(activeTooltipPos.width - 160, activeTooltipPos.px + 12))}px`,
                      }
                  : {
                      left: activeX > W * 0.65 ? undefined : `min(calc(${(activeX / W) * 100}% + 12px), calc(100% - 160px))`,
                      right: activeX > W * 0.65 ? `min(calc(${((W - activeX) / W) * 100}% + 12px), calc(100% - 160px))` : undefined,
                    }
              }
            >
              <div className="font-semibold text-white mb-1">{activeDay.day}</div>
              <div className="flex justify-between gap-3 text-slate-300">
                <span>Total</span>
                <span className="font-bold text-white">{activeDay.total.toLocaleString()}</span>
              </div>
              <div className="flex justify-between gap-3 text-amber-300">
                <span>5★</span>
                <span>{activeDay.ssr.toLocaleString()}</span>
              </div>
              <div className="flex justify-between gap-3 text-purple-300">
                <span>4★</span>
                <span>{activeDay.sr.toLocaleString()}</span>
              </div>
              <div className="flex justify-between gap-3 text-sky-300">
                <span>3★</span>
                <span>
                  {Math.max(0, activeDay.three ?? activeDay.total - activeDay.ssr - activeDay.sr).toLocaleString()}
                </span>
              </div>
            </div>
          )}

          {/* Legend */}
          <div className="flex items-center justify-center gap-4 text-[11px] font-medium text-slate-300 mt-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-sky-400" />
              3✦
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-purple-400" />
              4✦
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-yellow-400" />
              5✦
            </span>
          </div>
        </div>
      )}
    </section>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. PULLS PER RARITY (THICK SVG DONUT RING)                                 */
/* -------------------------------------------------------------------------- */
const PullsPerRarityCard: React.FC<{
  totalPulls: number;
  total5Stars: number;
  total4Stars: number;
  total3Stars: number;
}> = ({ totalPulls, total5Stars, total4Stars, total3Stars }) => {
  const [hovered, setHovered] = useState<3 | 4 | 5 | null>(null);

  const R = 74;
  const strokeW = 24;
  const C = 2 * Math.PI * R;

  const segments = useMemo(() => {
    const sum = Math.max(1, total5Stars + total4Stars + total3Stars);
    const items: {
      rarity: 5 | 4 | 3;
      label: string;
      count: number;
      pct: number;
      color: string;
      textCls: string;
    }[] = [
      {
        rarity: 5,
        label: '5★',
        count: total5Stars,
        pct: totalPulls > 0 ? (total5Stars / sum) * 100 : 0,
        color: '#facc15',
        textCls: 'text-amber-300',
      },
      {
        rarity: 4,
        label: '4★',
        count: total4Stars,
        pct: totalPulls > 0 ? (total4Stars / sum) * 100 : 0,
        color: '#c084fc',
        textCls: 'text-purple-300',
      },
      {
        rarity: 3,
        label: '3★',
        count: total3Stars,
        pct: totalPulls > 0 ? (total3Stars / sum) * 100 : 0,
        color: '#38bdf8',
        textCls: 'text-sky-300',
      },
    ];

    // Ensure tiny non-zero slices (like 1.8% 5★) remain clearly visible on the ring
    const minVisualFrac = 0.014;
    const rawFracs = items.map((it) => (it.count > 0 ? it.count / sum : 0));
    const adjusted = rawFracs.map((f) => (f > 0 ? Math.max(f, minVisualFrac) : 0));
    const adjTotal = adjusted.reduce((a, b) => a + b, 0) || 1;
    const normFracs = adjusted.map((f) => f / adjTotal);

    let offsetAcc = 0;
    return items.map((it, idx) => {
      const len = normFracs[idx] * C;
      const seg = {
        ...it,
        dashLen: len,
        dashOffset: -offsetAcc,
      };
      offsetAcc += len;
      return seg;
    });
  }, [totalPulls, total5Stars, total4Stars, total3Stars, C]);

  const activeSeg = hovered !== null ? segments.find((s) => s.rarity === hovered) ?? null : null;

  return (
    <section className="sp-panel rounded-2xl p-4 sm:p-5 h-full flex flex-col items-center justify-between gap-3">
      <div className="text-center">
        <h3 className="font-display text-base sm:text-lg font-bold text-white leading-tight">
          Pulls per Rarity
        </h3>
        <p className="text-xs text-slate-400 mt-0.5">Showing rarity distribution</p>
      </div>

      {/* Donut SVG */}
      <div className="relative w-[186px] h-[186px] flex items-center justify-center my-0.5">
        <svg viewBox="0 0 200 200" className="w-full h-full">
          {/* Track ring */}
          <circle
            cx={100}
            cy={100}
            r={R}
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth={strokeW}
          />
          {totalPulls > 0 && (
            <g transform="rotate(0 100 100)">
              {segments.map((seg) => {
                if (seg.count <= 0) return null;
                const isActive = hovered === seg.rarity;
                return (
                  <circle
                    key={seg.rarity}
                    cx={100}
                    cy={100}
                    r={R}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={isActive ? strokeW + 4 : strokeW}
                    strokeDasharray={`${seg.dashLen} ${C}`}
                    strokeDashoffset={seg.dashOffset}
                    className="transition-all duration-150 cursor-pointer"
                    opacity={hovered !== null && !isActive ? 0.45 : 1}
                    onMouseEnter={() => setHovered(seg.rarity)}
                    onMouseLeave={() => setHovered(null)}
                  />
                );
              })}
            </g>
          )}
        </svg>

        {/* Center Readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
          {activeSeg ? (
            <>
              <div className={`text-xl font-mono-num font-bold leading-none ${activeSeg.textCls}`}>
                {activeSeg.count.toLocaleString()}
              </div>
              <div className="text-[11px] font-mono-num text-slate-300 mt-1">
                {activeSeg.label} · {activeSeg.pct.toFixed(2)}%
              </div>
            </>
          ) : (
            <>
              <div className="text-2xl font-mono-num font-bold text-white leading-none tracking-tight">
                {totalPulls.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Total Pulls</div>
            </>
          )}
        </div>
      </div>

      {/* Compact Rarity Breakdown Footer */}
      <div className="grid grid-cols-3 gap-1.5 w-full text-center font-mono-num text-[11px]">
        {segments.map((seg) => (
          <button
            key={seg.rarity}
            type="button"
            onMouseEnter={() => setHovered(seg.rarity)}
            onMouseLeave={() => setHovered(null)}
            className={`rounded-lg px-1.5 py-1.5 border transition ${
              hovered === seg.rarity
                ? 'bg-white/10 border-white/25'
                : 'bg-[#0a0d14]/80 border-white/8'
            }`}
          >
            <div className={`font-bold ${seg.textCls}`}>{seg.label}</div>
            <div className="text-slate-200 font-semibold">{seg.pct.toFixed(1)}%</div>
            <div className="text-[10px] text-slate-500">{seg.count.toLocaleString()}</div>
          </button>
        ))}
      </div>
    </section>
  );
};

/* -------------------------------------------------------------------------- */
/* 3 & 4. EXACT PITY BAR CHART + SMOOTH RATE CURVE (5★ AND 4★)                */
/* -------------------------------------------------------------------------- */
const PityDistributionCard: React.FC<{
  rarity: 5 | 4;
  maxPity: number;
  counts: Record<number, number>;
  totalDrops: number;
  subtitleSuffix?: string;
  switcherSlot?: React.ReactNode;
  emptyHint?: string;
}> = ({ rarity, maxPity, counts, totalDrops, subtitleSuffix, switcherSlot, emptyHint }) => {
  const [hoverPity, setHoverPity] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const isFive = rarity === 5;
  const barColor = isFive ? '#facc15' : '#c084fc';
  const barHoverColor = isFive ? '#fef08a' : '#e9d5ff';
  const lineColor = isFive ? '#fef08a' : '#e9d5ff';

  const W = 620;
  const H = 220;
  const padL = 10;
  const padR = 10;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const bars = useMemo(() => {
    const arr: {
      pity: number;
      count: number;
      sharePct: number;
      cumPct: number;
      condRatePct: number;
    }[] = [];

    const total = Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0);
    // Compute remaining drops at or above pity p for empirical conditional rate P(drop at p | reached p)
    const suffix: number[] = new Array(maxPity + 2).fill(0);
    for (let p = maxPity; p >= 1; p--) {
      suffix[p] = suffix[p + 1] + (counts[p] || 0);
    }

    let cum = 0;
    for (let p = 1; p <= maxPity; p++) {
      const c = counts[p] || 0;
      cum += c;
      const sharePct = total > 0 ? (c / total) * 100 : 0;
      const cumPct = total > 0 ? (cum / total) * 100 : 0;
      const condRatePct = suffix[p] > 0 ? (c / suffix[p]) * 100 : 0;
      arr.push({ pity: p, count: c, sharePct, cumPct, condRatePct });
    }
    return { arr, total };
  }, [counts, maxPity]);

  const maxCount = useMemo(
    () => Math.max(1, ...bars.arr.map((b) => b.count)),
    [bars]
  );

  // Use empirical conditional drop rate when we have enough drops (matches WuWaTracker's soft-pity curve!),
  // and fall back to smooth cumulative % on sparse personal accounts (< 18 drops on 5★) so the curve stays clean.
  const useConditionalRate = !isFive || bars.total >= 18;

  const { curvePts, maxCurveVal, xLabels } = useMemo(() => {
    const n = bars.arr.length;
    const step = plotW / n;
    const rawVals = bars.arr.map((b) => (useConditionalRate ? b.condRatePct : b.cumPct));

    // Light 3-point smoothing on interior bins for 5★ conditional rate to reduce single-bin noise
    const smoothed = rawVals.map((v, i) => {
      if (!isFive || !useConditionalRate || i === 0 || i === n - 1) return v;
      // Don't smooth away bins beyond the highest observed pity
      if (bars.arr[i].count === 0 && bars.arr[i].cumPct >= 99.99) return 0;
      return rawVals[i - 1] * 0.2 + v * 0.6 + rawVals[i + 1] * 0.2;
    });

    // Trim trailing zeros beyond highest observed pity so the curve terminates cleanly at the last drop
    let lastActiveIdx = -1;
    for (let i = n - 1; i >= 0; i--) {
      if (bars.arr[i].count > 0) {
        lastActiveIdx = i;
        break;
      }
    }

    const activeSlice = lastActiveIdx >= 0 ? smoothed.slice(0, lastActiveIdx + 1) : [];
    const maxV = Math.max(1, ...activeSlice);

    const pts: Pt[] = activeSlice.map((val, idx) => ({
      x: padL + (idx + 0.5) * step,
      y: baseY - (val / maxV) * plotH,
    }));

    // X-axis tick labels
    const labels: { pity: number; x: number }[] = [];
    if (!isFive) {
      for (let p = 1; p <= maxPity; p++) {
        labels.push({ pity: p, x: padL + (p - 0.5) * step });
      }
    } else {
      const interval = maxPity > 80 ? 5 : 4;
      for (let p = 1; p <= maxPity; p++) {
        if (p === 1 || p === maxPity || p % interval === 0) {
          // Avoid overlapping the final tick with maxPity - 1
          if (p !== maxPity && maxPity - p < 3) continue;
          labels.push({ pity: p, x: padL + (p - 0.5) * step });
        }
      }
    }

    return { curvePts: pts, maxCurveVal: maxV, xLabels: labels };
  }, [bars, isFive, maxPity, plotW, plotH, baseY, useConditionalRate]);

  const stepW = plotW / maxPity;
  const barW = isFive ? Math.max(2.5, stepW * 0.66) : Math.min(40, stepW * 0.62);
  const barRx = isFive ? Math.min(2.5, barW / 2) : 6;
  const activeBar = hoverPity !== null ? bars.arr[hoverPity - 1] : null;
  const activeX = hoverPity !== null ? padL + (hoverPity - 0.5) * stepW : 0;
  const activeTooltipPos =
    hoverPity !== null ? svgXToContainerPos(svgRef.current, activeX, W, H) : null;

  return (
    <section className="sp-panel rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-base sm:text-lg font-bold text-white leading-tight flex items-center gap-1.5">
            <span>{rarity}</span>
            <span className={isFive ? 'text-amber-300' : 'text-purple-300'}>✦</span>
            <span>Pulls per Pity</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Showing total pulls per pity number
            {subtitleSuffix
              ? ` (${subtitleSuffix})`
              : isFive
              ? ` (1–${maxPity})`
              : ' (1–10)'}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          {switcherSlot}
          <span className="text-[11px] font-mono-num text-slate-400">
            {bars.total.toLocaleString()} {rarity}★
            {bars.total === 0 && totalDrops > 0 ? ` (${totalDrops.toLocaleString()} total)` : ''}
          </span>
        </div>
      </div>

      {bars.total === 0 ? (
        <div className="min-h-[190px] rounded-xl bg-[#0a0d14]/70 border border-white/6 flex items-center justify-center p-6 text-center text-xs text-slate-400">
          {emptyHint || `No ${rarity}★ pity data recorded yet.`}
        </div>
      ) : (
        <div className="relative select-none">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-[205px] sm:h-[220px] overflow-visible"
            onMouseLeave={() => setHoverPity(null)}
            onMouseMove={(e) => {
              const relX = clientToSvgX(e.currentTarget, e.clientX, e.clientY, W, H);
              const idx = Math.floor((relX - padL) / stepW);
              if (idx >= 0 && idx < maxPity) setHoverPity(idx + 1);
              else setHoverPity(null);
            }}
          >
            {/* Horizontal gridlines */}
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

            {/* Hover column highlight */}
            {hoverPity !== null && (
              <rect
                x={padL + (hoverPity - 1) * stepW}
                y={padT}
                width={stepW}
                height={plotH}
                fill="rgba(255,255,255,0.05)"
                rx={3}
              />
            )}

            {/* Exact Pity Bars */}
            {bars.arr.map((b) => {
              const cx = padL + (b.pity - 0.5) * stepW;
              const h = b.count > 0 ? Math.max(4, (b.count / maxCount) * plotH) : 0;
              const isHov = hoverPity === b.pity;
              if (h <= 0) return null;
              return (
                <rect
                  key={b.pity}
                  x={cx - barW / 2}
                  y={baseY - h}
                  width={barW}
                  height={h}
                  rx={barRx}
                  ry={barRx}
                  fill={isHov ? barHoverColor : barColor}
                  opacity={hoverPity !== null && !isHov ? 0.78 : 0.96}
                  className="transition-opacity duration-100"
                />
              );
            })}

            {/* Smooth Rate / Cumulative Curve Overlay */}
            {curvePts.length >= 2 && (
              <path
                d={buildMonotoneLinePath(curvePts)}
                fill="none"
                stroke={lineColor}
                strokeWidth={1.85}
                strokeOpacity={0.88}
                strokeLinecap="round"
              />
            )}

            {/* Hovered point marker on curve */}
            {hoverPity !== null && curvePts[hoverPity - 1] && (
              <circle
                cx={curvePts[hoverPity - 1].x}
                cy={curvePts[hoverPity - 1].y}
                r={4}
                fill={lineColor}
                stroke="#0a0d14"
                strokeWidth={1.5}
              />
            )}

            {/* X-axis labels */}
            {xLabels.map((lb) => (
              <text
                key={lb.pity}
                x={lb.x}
                y={H - 8}
                textAnchor="middle"
                fill={hoverPity === lb.pity ? '#f8fafc' : '#94a3b8'}
                fontSize={isFive ? 10 : 11.5}
                fontWeight={hoverPity === lb.pity ? 700 : 500}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {lb.pity}
              </text>
            ))}
          </svg>

          {/* Floating Tooltip */}
          {activeBar && hoverPity !== null && (
            <div
              className={`pointer-events-none absolute top-2 z-20 rounded-xl bg-[#090c13]/95 backdrop-blur-md border px-3 py-2 shadow-2xl text-xs font-mono-num min-w-[152px] ${
                isFive ? 'border-amber-400/45' : 'border-purple-400/45'
              }`}
              style={
                activeTooltipPos
                  ? activeTooltipPos.px > activeTooltipPos.width * 0.62
                    ? {
                        right: `${Math.max(8, Math.min(activeTooltipPos.width - 166, activeTooltipPos.width - activeTooltipPos.px + 10))}px`,
                      }
                    : {
                        left: `${Math.max(8, Math.min(activeTooltipPos.width - 166, activeTooltipPos.px + 10))}px`,
                      }
                  : {
                      left: activeX > W * 0.62 ? undefined : `min(calc(${(activeX / W) * 100}% + 10px), calc(100% - 166px))`,
                      right: activeX > W * 0.62 ? `min(calc(${((W - activeX) / W) * 100}% + 10px), calc(100% - 166px))` : undefined,
                    }
              }
            >
              <div className="font-semibold text-white mb-1">
                Pity {activeBar.pity}
              </div>
              <div className={`flex justify-between gap-3 ${isFive ? 'text-amber-300' : 'text-purple-300'}`}>
                <span>{rarity}★ Pulls</span>
                <span className="font-bold">{activeBar.count.toLocaleString()}</span>
              </div>
              <div className="flex justify-between gap-3 text-slate-300">
                <span>Share</span>
                <span>{activeBar.sharePct.toFixed(1)}%</span>
              </div>
              <div className="flex justify-between gap-3 text-slate-400">
                <span>{useConditionalRate ? 'Drop Rate' : 'Cumulative'}</span>
                <span className="text-slate-200">
                  {(useConditionalRate ? activeBar.condRatePct : activeBar.cumPct).toFixed(1)}%
                </span>
              </div>
              {maxCurveVal > 0 && !useConditionalRate && (
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Line: cumulative % of {rarity}★
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
