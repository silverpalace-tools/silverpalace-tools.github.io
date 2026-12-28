import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Filter,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CharacterDef, GameMeta, MotiveDef } from '../types';
import type { GachaCatalog } from '../engine/pullTracker';
import {
  CALENDAR_ENTRIES,
  CALENDAR_TRACKS,
  CALENDAR_VERSIONS,
  PERMANENT_BANNERS,
  type CalendarEntryDef,
  type CalendarTrackId,
} from '../data/versionCalendar';

interface Props {
  characters: CharacterDef[];
  motives: MotiveDef[];
  gacha: GachaCatalog;
  meta: GameMeta;
  onOpenCharInCalc: (charId: number) => void;
}

type StatusFilter = 'all' | 'past' | 'live' | 'upcoming';
type ZoomLevel = 'compact' | 'normal' | 'detailed';

const DAY_MS = 86_400_000;
const ZOOM_PX_PER_DAY: Record<ZoomLevel, number> = {
  compact: 15,
  normal: 23,
  detailed: 34,
};

function getEntryStatus(startMs: number, endMs: number, nowMs: number): 'past' | 'live' | 'upcoming' {
  if (nowMs >= endMs) return 'past';
  if (nowMs >= startMs) return 'live';
  return 'upcoming';
}

function formatDurationShort(diffMs: number): string {
  const abs = Math.max(0, Math.abs(diffMs));
  const totalHours = Math.floor(abs / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) return `${days}d ${hours}h`;
  const mins = Math.floor((abs % 3_600_000) / 60_000);
  if (hours >= 1) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

function formatDateShort(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { month: '2-digit', day: '2-digit' });
}

function formatDateFull(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const VersionCalendarView: React.FC<Props> = ({
  characters,
  motives,
  gacha,
  meta,
  onOpenCharInCalc,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [zoom, setZoom] = useState<ZoomLevel>('normal');
  const [enabledTracks, setEnabledTracks] = useState<Record<CalendarTrackId, boolean>>({
    repertoire: true,
    monologue: true,
    partner: true,
    event: true,
  });
  const [selectedEntry, setSelectedEntry] = useState<CalendarEntryDef | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, moved: false });

  // Refresh live countdowns every 60s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Fast lookups for official character, motive & banner artwork
  const resolveChar = useMemo(() => {
    const map = new Map<string, CharacterDef>();
    for (const c of characters) {
      map.set(c.name.toLowerCase(), c);
      if (c.code) map.set(c.code.toLowerCase(), c);
    }
    return (entry: CalendarEntryDef): CharacterDef | null => {
      if (entry.charName) {
        const hit = map.get(entry.charName.toLowerCase());
        if (hit) return hit;
      }
      for (const alias of entry.charAliases || []) {
        const hit = map.get(alias.toLowerCase());
        if (hit) return hit;
      }
      return null;
    };
  }, [characters]);

  const resolveMotive = useMemo(() => {
    const map = new Map<string, MotiveDef>();
    for (const m of motives) map.set(m.name.toLowerCase(), m);
    return (entry: CalendarEntryDef): MotiveDef | null => {
      if (!entry.motiveName) return null;
      return map.get(entry.motiveName.toLowerCase()) ?? null;
    };
  }, [motives]);

  const gachaBannerById = useMemo(
    () => new Map(gacha.banners.map((b) => [b.id, b])),
    [gacha.banners]
  );

  const elemByKey = useMemo(
    () => new Map(meta.elements.map((e) => [e.key, e])),
    [meta.elements]
  );

  const pxPerDay = ZOOM_PX_PER_DAY[zoom];

  // Compute full scrollable timeline bounds (past + future + breathing room)
  const { timelineStartMs, timelineEndMs, totalWidthPx } = useMemo(() => {
    let minMs = Infinity;
    let maxMs = -Infinity;
    for (const v of CALENDAR_VERSIONS) {
      minMs = Math.min(minMs, Date.parse(v.start));
      maxMs = Math.max(maxMs, Date.parse(v.end));
    }
    for (const e of CALENDAR_ENTRIES) {
      minMs = Math.min(minMs, Date.parse(e.start));
      maxMs = Math.max(maxMs, Date.parse(e.end));
    }
    if (!Number.isFinite(minMs)) {
      minMs = nowMs - 14 * DAY_MS;
      maxMs = nowMs + 45 * DAY_MS;
    }
    // Pad 10 days before earliest entry and 14 days after latest entry
    const start = minMs - 10 * DAY_MS;
    const end = maxMs + 14 * DAY_MS;
    const totalDays = Math.max(30, (end - start) / DAY_MS);
    return {
      timelineStartMs: start,
      timelineEndMs: end,
      totalWidthPx: Math.round(totalDays * pxPerDay),
    };
  }, [pxPerDay, nowMs]);

  const msToX = (ms: number) => ((ms - timelineStartMs) / DAY_MS) * pxPerDay;
  const todayX = msToX(nowMs);
  const isTodayInRange = nowMs >= timelineStartMs && nowMs <= timelineEndMs;

  // Weekly / key milestone date ticks along the ruler
  const { monthHeaders, milestoneTicks, weeklyTicks } = useMemo(() => {
    const months: { key: string; label: string; x: number; w: number }[] = [];
    const cursor = new Date(timelineStartMs);
    cursor.setUTCDate(1);
    cursor.setUTCHours(0, 0, 0, 0);

    while (cursor.getTime() < timelineEndMs) {
      const mStart = Math.max(timelineStartMs, cursor.getTime());
      const next = new Date(cursor.getTime());
      next.setUTCMonth(next.getUTCMonth() + 1);
      const mEnd = Math.min(timelineEndMs, next.getTime());
      const x = msToX(mStart);
      const w = msToX(mEnd) - x;
      if (w > 28) {
        months.push({
          key: `${cursor.getUTCFullYear()}-${cursor.getUTCMonth()}`,
          label: cursor.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
          x,
          w,
        });
      }
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }

    // Collect distinct banner phase transition dates for prominent pink/blue ruler markers (like 12/14, 01/04, 01/25)
    const milestoneSet = new Set<number>();
    for (const v of CALENDAR_VERSIONS) milestoneSet.add(Date.parse(v.start));
    for (const e of CALENDAR_ENTRIES) {
      if (e.track === 'repertoire') {
        milestoneSet.add(Date.parse(e.start));
      }
    }
    const milestones = Array.from(milestoneSet)
      .sort((a, b) => a - b)
      .map((ms) => ({ ms, x: msToX(ms), label: formatDateShort(ms) }));

    // Subtle 7-day gridlines across the entire timeline
    const weeks: { ms: number; x: number; label: string }[] = [];
    const firstTick = Math.ceil(timelineStartMs / DAY_MS) * DAY_MS;
    for (let t = firstTick; t <= timelineEndMs; t += 7 * DAY_MS) {
      weeks.push({ ms: t, x: msToX(t), label: formatDateShort(t) });
    }

    return { monthHeaders: months, milestoneTicks: milestones, weeklyTicks: weeks };
  }, [timelineStartMs, timelineEndMs, pxPerDay]);

  // Filter entries by status & visible tracks
  const filteredEntries = useMemo(() => {
    return CALENDAR_ENTRIES.filter((e) => {
      if (!enabledTracks[e.track]) return false;
      if (statusFilter === 'all') return true;
      return getEntryStatus(Date.parse(e.start), Date.parse(e.end), nowMs) === statusFilter;
    });
  }, [enabledTracks, statusFilter, nowMs]);

  const visibleTracks = useMemo(() => {
    return CALENDAR_TRACKS.filter((t) => {
      if (!enabledTracks[t.id]) return false;
      // Hide empty Event track until events are added, unless explicitly kept
      if (t.id === 'event' && !CALENDAR_ENTRIES.some((e) => e.track === 'event')) return false;
      return true;
    });
  }, [enabledTracks]);

  const statusCounts = useMemo(() => {
    let past = 0;
    let live = 0;
    let upcoming = 0;
    for (const e of CALENDAR_ENTRIES) {
      const st = getEntryStatus(Date.parse(e.start), Date.parse(e.end), nowMs);
      if (st === 'past') past++;
      else if (st === 'live') live++;
      else upcoming++;
    }
    return { past, live, upcoming };
  }, [nowMs]);

  // Scroll helpers
  const scrollToMs = (targetMs: number, alignFraction = 0.32) => {
    const el = scrollRef.current;
    if (!el) return;
    const x = msToX(targetMs);
    el.scrollTo({
      left: Math.max(0, x - el.clientWidth * alignFraction),
      behavior: 'smooth',
    });
  };

  // Auto-focus TODAY on initial load
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const targetX = isTodayInRange ? todayX : msToX(Date.parse(CALENDAR_VERSIONS[0].start));
    el.scrollLeft = Math.max(0, targetX - el.clientWidth * 0.32);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-center gently when zoom changes
  const handleChangeZoom = (nextZoom: ZoomLevel) => {
    const el = scrollRef.current;
    if (!el) {
      setZoom(nextZoom);
      return;
    }
    const centerRatio = (el.scrollLeft + el.clientWidth * 0.5) / Math.max(1, totalWidthPx);
    setZoom(nextZoom);
    window.requestAnimationFrame(() => {
      const nextEl = scrollRef.current;
      if (!nextEl) return;
      const nextTotalW = ((timelineEndMs - timelineStartMs) / DAY_MS) * ZOOM_PX_PER_DAY[nextZoom];
      nextEl.scrollLeft = Math.max(0, centerRatio * nextTotalW - nextEl.clientWidth * 0.5);
    });
  };

  // Click-and-drag horizontal pan handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = scrollRef.current;
    if (!el) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const el = scrollRef.current;
    if (!el) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 5) dragRef.current.moved = true;
    if (dragRef.current.moved) {
      el.scrollLeft = dragRef.current.startScrollLeft - dx;
    }
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const stepScroll = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.55), behavior: 'smooth' });
  };

  const getEntryIcon = (entry: CalendarEntryDef): string => {
    if (entry.customIcon) return `./${entry.customIcon}`;
    if (entry.track === 'monologue') {
      const mv = resolveMotive(entry);
      if (mv?.icon) return `./${mv.icon}`;
    }
    const ch = resolveChar(entry);
    if (ch?.headIcon) return `./${ch.headIcon}`;
    if (entry.poolId) {
      const b = gachaBannerById.get(entry.poolId);
      if (b?.portrait) return `./${b.portrait}`;
    }
    return '';
  };

  const selectedChar = selectedEntry ? resolveChar(selectedEntry) : null;
  const selectedStatus = selectedEntry
    ? getEntryStatus(Date.parse(selectedEntry.start), Date.parse(selectedEntry.end), nowMs)
    : null;

  return (
    <div className="space-y-4">
      {/* HEADER & CONTROLS */}
      <section className="sp-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#d4af68]/16 border border-[#d4af68]/45 flex items-center justify-center shrink-0">
              <CalendarDays className="w-5 h-5 text-[#f3d99d]" />
            </div>
            <div>
              <h1 className="font-display text-base sm:text-lg font-bold tracking-wide text-[#f3d99d]">
                VERSION CALENDAR &amp; BANNER TIMELINE
              </h1>
              <p className="text-xs text-slate-400">
                Scroll or drag left for past versions and right for upcoming banners &amp; debuts.
                Times shown in your local timezone.
              </p>
            </div>
          </div>

          {/* Right Controls: Jump to Today, Scroll Arrows, Zoom */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollToMs(nowMs, 0.35)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/18 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/45 transition"
            >
              <Compass className="w-3.5 h-3.5" />
              Jump to Today
            </button>

            <div className="flex items-center bg-[#0a0d14] rounded-lg border border-white/10 p-0.5">
              <button
                type="button"
                onClick={() => stepScroll(-1)}
                title="Scroll to earlier dates (Past)"
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => stepScroll(1)}
                title="Scroll to later dates (Future)"
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-0.5 bg-[#0a0d14] rounded-lg border border-white/10 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() =>
                  handleChangeZoom(zoom === 'detailed' ? 'normal' : 'compact')
                }
                disabled={zoom === 'compact'}
                title="Zoom out"
                className="p-1.5 rounded-md text-slate-300 hover:text-white disabled:opacity-35"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              {(['compact', 'normal', 'detailed'] as ZoomLevel[]).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => handleChangeZoom(z)}
                  className={`px-2 py-1 rounded-md font-medium capitalize transition ${
                    zoom === z
                      ? 'bg-[#d4af68]/22 text-[#f3d99d]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {z}
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  handleChangeZoom(zoom === 'compact' ? 'normal' : 'detailed')
                }
                disabled={zoom === 'detailed'}
                title="Zoom in"
                className="p-1.5 rounded-md text-slate-300 hover:text-white disabled:opacity-35"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Filter Row: Status Pills + Quick-Jump Version Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/8">
          <div className="flex flex-wrap items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-400 mr-0.5" />
            {(
              [
                { id: 'all', label: `All (${CALENDAR_ENTRIES.length})` },
                { id: 'live', label: `Live Now (${statusCounts.live})` },
                { id: 'upcoming', label: `Upcoming (${statusCounts.upcoming})` },
                { id: 'past', label: `Past (${statusCounts.past})` },
              ] as { id: StatusFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  statusFilter === f.id
                    ? f.id === 'live'
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                      : f.id === 'upcoming'
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                      : 'bg-[#d4af68]/22 text-[#f3d99d] border-[#d4af68]/50'
                    : 'bg-white/[0.04] text-slate-400 border-white/8 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Quick Jump to Version */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500 font-medium">Jump to Version:</span>
            {CALENDAR_VERSIONS.map((v) => {
              const vSt = getEntryStatus(Date.parse(v.start), Date.parse(v.end), nowMs);
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => scrollToMs(Date.parse(v.start), 0.14)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/12 border border-white/10 text-slate-200 transition"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: v.accent }}
                  />
                  <span className="font-mono-num text-[#f3d99d] font-bold">v{v.version}</span>
                  <span className="hidden sm:inline text-slate-300">{v.name}</span>
                  {vSt === 'live' && (
                    <span className="text-[9.5px] uppercase font-bold px-1 rounded bg-emerald-500/20 text-emerald-300">
                      Now
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Track Visibility Toggles */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-500 font-medium mr-1">Tracks:</span>
          {CALENDAR_TRACKS.filter(
            (t) => t.id !== 'event' || CALENDAR_ENTRIES.some((e) => e.track === 'event')
          ).map((t) => {
            const on = enabledTracks[t.id];
            return (
              <button
                key={t.id}
                type="button"
                onClick={() =>
                  setEnabledTracks((prev) => ({ ...prev, [t.id]: !prev[t.id] }))
                }
                className={`px-2.5 py-0.5 rounded-md border font-medium transition ${
                  on
                    ? 'bg-white/10 text-slate-100 border-white/20'
                    : 'bg-white/[0.02] text-slate-500 border-white/6 hover:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* SIDE-SCROLLABLE TIMELINE GANTT BOARD */}
      <section className="sp-panel rounded-2xl overflow-hidden border-[#d4af68]/25">
        <div className="flex w-full">
          {/* STICKY LEFT TRACK LABEL COLUMN */}
          <div className="w-[128px] sm:w-[196px] shrink-0 bg-[#0b0e16] border-r border-white/12 z-20 select-none">
            {/* Top-left header matching Month + Ruler + Version Header height */}
            <div className="h-[96px] px-3 flex flex-col justify-end pb-2.5 border-b border-white/10 bg-[#090b11]">
              <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[#e6c88a]">
                Schedule Track
              </span>
              <span className="text-[10px] text-slate-500 mt-0.5">
                Drag timeline ← / →
              </span>
            </div>

            {visibleTracks.map((tr) => (
              <div
                key={tr.id}
                className="h-[88px] px-3 flex flex-col justify-center border-b border-white/8 last:border-b-0"
              >
                <div className="text-xs font-semibold text-slate-100 leading-snug">
                  <span className="sm:hidden">{tr.shortLabel}</span>
                  <span className="hidden sm:inline">{tr.label}</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 hidden sm:block">
                  {tr.sublabel}
                </div>
              </div>
            ))}
          </div>

          {/* HORIZONTALLY SCROLLABLE TIMELINE VIEWPORT */}
          <div
            ref={scrollRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="flex-1 overflow-x-auto cursor-grab active:cursor-grabbing select-none relative"
          >
            <div className="relative" style={{ width: `${totalWidthPx}px` }}>
              {/* TOP RULER AREA (96px total: Month bar 24px + Milestone Dates 32px + Version Bands 40px) */}
              <div className="h-[96px] border-b border-white/10 bg-[#090b11] relative">
                {/* 1. Month labels */}
                <div className="h-[24px] relative border-b border-white/6">
                  {monthHeaders.map((m) => (
                    <div
                      key={m.key}
                      style={{ left: `${m.x}px`, width: `${m.w}px` }}
                      className="absolute top-0 bottom-0 px-2 flex items-center border-l border-white/8 text-[10px] font-mono-num uppercase tracking-wider text-slate-400"
                    >
                      {m.label}
                    </div>
                  ))}
                </div>

                {/* 2. Date Milestone Tags (e.g. ▼ 12/14, ▼ 01/04, ▼ 01/25) */}
                <div className="h-[32px] relative border-b border-white/6">
                  {weeklyTicks.map((wk) => (
                    <div
                      key={wk.ms}
                      style={{ left: `${wk.x}px` }}
                      className="absolute top-0 bottom-0 border-l border-white/[0.05] text-[9.5px] font-mono-num text-slate-600 pl-1 pt-1 pointer-events-none"
                    >
                      {zoom === 'detailed' ? wk.label : ''}
                    </div>
                  ))}
                  {milestoneTicks.map((mk) => (
                    <div
                      key={mk.ms}
                      style={{ left: `${mk.x}px` }}
                      className="absolute top-1 -translate-x-1/2 z-10"
                    >
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[10.5px] font-mono-num font-bold bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/50 shadow-sm whitespace-nowrap">
                        ▾ {mk.label}
                      </span>
                    </div>
                  ))}
                </div>

                {/* 3. Version Name Banners (Burned to Cinders / Of Bygone Dreams and First Snow) */}
                <div className="h-[40px] relative">
                  {CALENDAR_VERSIONS.map((v) => {
                    const vx = msToX(Date.parse(v.start));
                    const vw = Math.max(80, msToX(Date.parse(v.end)) - vx);
                    const vSt = getEntryStatus(Date.parse(v.start), Date.parse(v.end), nowMs);
                    return (
                      <div
                        key={v.id}
                        style={{
                          left: `${vx + 2}px`,
                          width: `${vw - 4}px`,
                          borderColor: `${v.accent}66`,
                          background: `linear-gradient(90deg, ${v.accent}24 0%, ${v.accent}10 100%)`,
                        }}
                        className={`absolute top-1.5 bottom-1.5 rounded-lg border px-2.5 flex items-center justify-between gap-2 overflow-hidden ${
                          vSt === 'past' ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Sparkles
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: v.accent }}
                          />
                          <span className="text-xs font-display font-bold text-white truncate">
                            v{v.version} · {v.name}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono-num text-slate-300 shrink-0">
                          {formatDateShort(Date.parse(v.start))}–{formatDateShort(Date.parse(v.end))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* VERTICAL BACKGROUND GRIDLINES (Weekly + Milestones) */}
              <div className="absolute top-[96px] bottom-0 left-0 right-0 pointer-events-none">
                {weeklyTicks.map((wk) => (
                  <div
                    key={wk.ms}
                    style={{ left: `${wk.x}px` }}
                    className="absolute top-0 bottom-0 border-l border-white/[0.04]"
                  />
                ))}
                {milestoneTicks.map((mk) => (
                  <div
                    key={mk.ms}
                    style={{ left: `${mk.x}px` }}
                    className="absolute top-0 bottom-0 border-l border-dashed border-[#d4af68]/25"
                  />
                ))}
              </div>

              {/* PAST SHADING OVERLAY (left of Today line) */}
              {isTodayInRange && (
                <div
                  style={{ width: `${Math.max(0, todayX)}px` }}
                  className="absolute top-[96px] bottom-0 left-0 bg-black/22 pointer-events-none z-[1]"
                />
              )}

              {/* TRACK ROWS WITH BANNER / EVENT BARS */}
              {visibleTracks.map((tr) => {
                const trackItems = filteredEntries.filter((e) => e.track === tr.id);
                return (
                  <div
                    key={tr.id}
                    className="h-[88px] relative border-b border-white/8 last:border-b-0"
                  >
                    {trackItems.map((entry) => {
                      const sMs = Date.parse(entry.start);
                      const eMs = Date.parse(entry.end);
                      const left = msToX(sMs);
                      const width = Math.max(90, msToX(eMs) - left);
                      const status = getEntryStatus(sMs, eMs, nowMs);
                      const iconSrc = getEntryIcon(entry);
                      const elObj = entry.elementKey ? elemByKey.get(entry.elementKey) : null;
                      const isSelected = selectedEntry?.id === entry.id;

                      const timeBadge =
                        status === 'live'
                          ? `LIVE · ${formatDurationShort(eMs - nowMs)} left`
                          : status === 'upcoming'
                          ? `In ${formatDurationShort(sMs - nowMs)}`
                          : 'Ended';

                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => {
                            if (dragRef.current.moved) return;
                            setSelectedEntry(isSelected ? null : entry);
                          }}
                          style={{
                            left: `${left + 3}px`,
                            width: `${width - 6}px`,
                            borderColor: isSelected
                              ? '#f3d99d'
                              : status === 'live'
                              ? `${entry.accent}cc`
                              : `${entry.accent}66`,
                            background: `linear-gradient(100deg, ${entry.accent}36 0%, rgba(16,20,31,0.92) 70%)`,
                          }}
                          className={`group absolute top-2.5 bottom-2.5 rounded-xl border px-2.5 flex items-center gap-2.5 text-left transition z-10 overflow-hidden shadow-md hover:brightness-115 ${
                            status === 'past' ? 'opacity-55 hover:opacity-90' : ''
                          } ${isSelected ? 'ring-2 ring-[#f3d99d]/60' : ''}`}
                        >
                          {/* Portrait / Icon */}
                          <div
                            className="w-11 h-11 rounded-xl overflow-hidden bg-[#0a0d14] border shrink-0 flex items-center justify-center relative"
                            style={{ borderColor: `${entry.accent}99` }}
                          >
                            {iconSrc ? (
                              <img
                                src={iconSrc}
                                alt={entry.title}
                                className="w-full h-full object-cover object-top"
                                draggable={false}
                              />
                            ) : (
                              <span
                                className="font-display text-sm font-bold"
                                style={{ color: entry.accent }}
                              >
                                {(entry.charName || entry.title).slice(0, 2).toUpperCase()}
                              </span>
                            )}
                            {elObj?.icon && (
                              <img
                                src={`./${elObj.icon}`}
                                alt={elObj.name}
                                className="w-4 h-4 absolute bottom-0.5 right-0.5 drop-shadow"
                                draggable={false}
                              />
                            )}
                          </div>

                          {/* Title + Subtitle + Countdown */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs sm:text-[13px] font-bold text-white truncate">
                                {entry.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-[10.5px]">
                              <span
                                className={`font-mono-num font-semibold px-1.5 py-0.2 rounded shrink-0 ${
                                  status === 'live'
                                    ? 'bg-emerald-500/22 text-emerald-200 border border-emerald-400/40'
                                    : status === 'upcoming'
                                    ? 'bg-sky-500/18 text-sky-200 border border-sky-400/35'
                                    : 'bg-white/8 text-slate-400'
                                }`}
                              >
                                {timeBadge}
                              </span>
                              {entry.subtitle && (
                                <span className="text-slate-300/85 truncate hidden sm:inline">
                                  {entry.subtitle}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}

              {/* GLOWING LIVE "TODAY" VERTICAL NEEDLE */}
              {isTodayInRange && (
                <div
                  style={{ left: `${todayX}px` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.9)] pointer-events-none z-20"
                >
                  <div className="sticky top-1 -translate-x-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500 text-[#052e16] font-mono-num text-[10px] font-bold shadow-lg whitespace-nowrap">
                    ● TODAY {formatDateShort(nowMs)}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* CLICKED BANNER / EVENT DETAIL INSPECTOR */}
      {selectedEntry && selectedStatus && (
        <section
          className="sp-panel rounded-2xl p-4 sm:p-5 space-y-3 border"
          style={{ borderColor: `${selectedEntry.accent}77` }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="w-14 h-14 rounded-2xl overflow-hidden bg-[#0a0d14] border-2 shrink-0 flex items-center justify-center"
                style={{ borderColor: selectedEntry.accent }}
              >
                {getEntryIcon(selectedEntry) ? (
                  <img
                    src={getEntryIcon(selectedEntry)}
                    alt={selectedEntry.title}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <span
                    className="font-display text-lg font-bold"
                    style={{ color: selectedEntry.accent }}
                  >
                    {(selectedEntry.charName || selectedEntry.title).slice(0, 2).toUpperCase()}
                  </span>
                )}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${
                      selectedStatus === 'live'
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                        : selectedStatus === 'upcoming'
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/45'
                        : 'bg-white/8 text-slate-400 border-white/15'
                    }`}
                  >
                    {selectedStatus === 'live'
                      ? `Active Now · Ends in ${formatDurationShort(
                          Date.parse(selectedEntry.end) - nowMs
                        )}`
                      : selectedStatus === 'upcoming'
                      ? `Upcoming · Starts in ${formatDurationShort(
                          Date.parse(selectedEntry.start) - nowMs
                        )}`
                      : `Ended ${formatDurationShort(
                          nowMs - Date.parse(selectedEntry.end)
                        )} ago`}
                  </span>
                  {selectedEntry.tags?.map((tg) => (
                    <span
                      key={tg}
                      className="text-[10px] font-mono-num px-2 py-0.5 rounded bg-white/6 text-slate-300 border border-white/10"
                    >
                      {tg}
                    </span>
                  ))}
                </div>
                <h2 className="font-display text-lg font-bold text-white mt-1">
                  {selectedEntry.title}
                </h2>
                {selectedEntry.subtitle && (
                  <p className="text-xs text-[#f3d99d]">{selectedEntry.subtitle}</p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSelectedEntry(null)}
              className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-300 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-[#0a0d14] rounded-xl p-3 border border-white/8 font-mono-num">
            <div className="flex items-center gap-2 text-slate-300">
              <Clock className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span className="text-slate-400">Starts:</span>
              <strong className="text-white">{formatDateFull(Date.parse(selectedEntry.start))}</strong>
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <Clock className="w-3.5 h-3.5 text-rose-300 shrink-0" />
              <span className="text-slate-400">Ends:</span>
              <strong className="text-white">{formatDateFull(Date.parse(selectedEntry.end))}</strong>
            </div>
          </div>

          {selectedEntry.notes && (
            <p className="text-xs text-slate-300 leading-relaxed">{selectedEntry.notes}</p>
          )}

          {selectedEntry.rewards && selectedEntry.rewards.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-400 font-medium">Rewards:</span>
              {selectedEntry.rewards.map((rw) => (
                <span
                  key={rw}
                  className="px-2 py-0.5 rounded-md bg-amber-400/15 text-amber-200 border border-amber-400/35 text-[11px]"
                >
                  {rw}
                </span>
              ))}
            </div>
          )}

          {selectedChar && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenCharInCalc(selectedChar.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#d4af68]/22 hover:bg-[#d4af68]/35 text-[#f3d99d] border border-[#d4af68]/50 transition"
              >
                <span>Open {selectedChar.name} in Damage Calculator</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* PERMANENT BANNERS FOOTER (Matches official Version Calendar bottom rows) */}
      <section className="sp-panel rounded-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-[#e6c88a]">
            Permanent Revelations
          </h3>
          <span className="text-[11px] text-slate-400">Always Available</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {PERMANENT_BANNERS.map((pb) => {
            const gDef = gachaBannerById.get(pb.poolId);
            return (
              <div
                key={pb.id}
                className="rounded-xl bg-[#0a0d14]/90 border border-white/10 p-3 flex items-center gap-3"
              >
                {gDef?.portrait && (
                  <img
                    src={`./${gDef.portrait}`}
                    alt={pb.title}
                    className="w-11 h-11 rounded-xl object-cover object-top bg-[#111520] border border-white/15 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div
                    className="text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: pb.accent }}
                  >
                    {pb.trackLabel}
                  </div>
                  <div className="text-sm font-bold text-white truncate">{pb.title}</div>
                  <div className="text-[10.5px] text-slate-400 leading-snug mt-0.5">
                    {pb.subtitle}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};