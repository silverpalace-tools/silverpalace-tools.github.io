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
  PERMANENT_EVENTS,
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
const LANE_H = 70;
const LANE_PAD_Y = 8;

const ZOOM_PX_PER_DAY: Record<ZoomLevel, number> = {
  compact: 15,
  normal: 23,
  detailed: 34,
};

function getEntryStatus(
  entry: CalendarEntryDef,
  nowMs: number
): 'past' | 'live' | 'upcoming' {
  const startMs = Date.parse(entry.start);
  const endMs = Date.parse(entry.end);
  if (nowMs < startMs) return 'upcoming';
  if (entry.isPermanentAfterStart) return 'live';
  if (nowMs >= endMs) return 'past';
  return 'live';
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

const REWARD_ICON_RULES: { match: RegExp; icon: string; rarity?: 5 | 4 | 3 }[] = [
  { match: /reactor crystal|\brc\b/i, icon: 'assets/items/icon_item_770002.webp', rarity: 5 },
  { match: /judgement shot/i, icon: 'assets/items/t_itemlarge_currency_21100002.webp', rarity: 5 },
  { match: /simulation shot|revelation shot|\bshots?\b/i, icon: 'assets/items/T_ItemLarge_Currency_21100001.webp', rarity: 5 },
  { match: /crystal bookmark/i, icon: 'assets/materials/12250001.webp', rarity: 5 },
  { match: /gold bookmark|\bbookmarks?\b/i, icon: 'assets/materials/12240001.webp', rarity: 4 },
  { match: /vol\.\s*iv|volume iv/i, icon: 'assets/materials/11201004.webp', rarity: 5 },
  { match: /vol\.\s*iii|volume iii|exp volumes?/i, icon: 'assets/materials/11201003.webp', rarity: 4 },
  { match: /threads of the narrative/i, icon: 'assets/items/t_itemlarge_general_14300002.webp', rarity: 4 },
  { match: /\bounce\b/i, icon: 'assets/materials/1.webp', rarity: 3 },
];

function resolveRewardVisual(label: string): { icon?: string; pillClass: string } {
  const hit = REWARD_ICON_RULES.find((r) => r.match.test(label));
  if (!hit) {
    return { pillClass: 'bg-amber-400/12 text-amber-200 border-amber-400/35' };
  }
  const pillClass =
    hit.rarity === 5
      ? 'bg-[#d4af68]/15 text-[#f3d99d] border-[#d4af68]/40'
      : hit.rarity === 4
      ? 'bg-purple-500/15 text-purple-200 border-purple-400/40'
      : 'bg-sky-500/15 text-sky-200 border-sky-400/40';
  return { icon: hit.icon, pillClass };
}

/** Packs overlapping items in a single track into non-overlapping horizontal lanes */
function packEntriesIntoLanes(entries: CalendarEntryDef[]): {
  laneCount: number;
  placed: { entry: CalendarEntryDef; lane: number }[];
} {
  const sorted = [...entries].sort(
    (a, b) => Date.parse(a.start) - Date.parse(b.start) || Date.parse(b.end) - Date.parse(a.end)
  );
  const laneEndMs: number[] = [];
  const placed: { entry: CalendarEntryDef; lane: number }[] = [];

  for (const entry of sorted) {
    const s = Date.parse(entry.start);
    const e = Date.parse(entry.end);
    let assigned = -1;
    for (let i = 0; i < laneEndMs.length; i++) {
      if (laneEndMs[i] <= s) {
        assigned = i;
        laneEndMs[i] = e;
        break;
      }
    }
    if (assigned === -1) {
      assigned = laneEndMs.length;
      laneEndMs.push(e);
    }
    placed.push({ entry, lane: assigned });
  }

  return { laneCount: Math.max(1, laneEndMs.length), placed };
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
    story: true,
    gameplay: true,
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

  const charById = useMemo(
    () => new Map(characters.map((c) => [c.id, c])),
    [characters]
  );

  const motiveById = useMemo(
    () => new Map(motives.map((m) => [m.id, m])),
    [motives]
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
    const start = minMs - 8 * DAY_MS;
    const end = maxMs + 10 * DAY_MS;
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

  // Month headers, phase milestone markers, and weekly gridlines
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

    const milestoneSet = new Set<number>();
    for (const v of CALENDAR_VERSIONS) milestoneSet.add(Date.parse(v.start));
    for (const e of CALENDAR_ENTRIES) {
      if (e.track === 'repertoire') milestoneSet.add(Date.parse(e.start));
    }
    const milestones = Array.from(milestoneSet)
      .sort((a, b) => a - b)
      .map((ms) => ({ ms, x: msToX(ms), label: formatDateShort(ms) }));

    const weeks: { ms: number; x: number; label: string }[] = [];
    const firstTick = Math.ceil(timelineStartMs / DAY_MS) * DAY_MS;
    for (let t = firstTick; t <= timelineEndMs; t += 7 * DAY_MS) {
      weeks.push({ ms: t, x: msToX(t), label: formatDateShort(t) });
    }

    return { monthHeaders: months, milestoneTicks: milestones, weeklyTicks: weeks };
  }, [timelineStartMs, timelineEndMs, pxPerDay]);

  // Filter entries & pack each visible track into non-overlapping lanes
  const packedTracks = useMemo(() => {
    return CALENDAR_TRACKS.filter((t) => enabledTracks[t.id]).map((tr) => {
      const items = CALENDAR_ENTRIES.filter((e) => {
        if (e.track !== tr.id) return false;
        if (statusFilter === 'all') return true;
        return getEntryStatus(e, nowMs) === statusFilter;
      });
      const { laneCount, placed } = packEntriesIntoLanes(items);
      const heightPx = laneCount * LANE_H + LANE_PAD_Y * 2;
      return { track: tr, laneCount, heightPx, placed };
    });
  }, [enabledTracks, statusFilter, nowMs]);

  const statusCounts = useMemo(() => {
    let past = 0;
    let live = 0;
    let upcoming = 0;
    for (const e of CALENDAR_ENTRIES) {
      const st = getEntryStatus(e, nowMs);
      if (st === 'past') past++;
      else if (st === 'live') live++;
      else upcoming++;
    }
    return { past, live, upcoming };
  }, [nowMs]);

  const scrollToMs = (targetMs: number, alignFraction = 0.32) => {
    const el = scrollRef.current;
    if (!el) return;
    const x = msToX(targetMs);
    el.scrollTo({
      left: Math.max(0, x - el.clientWidth * alignFraction),
      behavior: 'smooth',
    });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const targetX = isTodayInRange ? todayX : msToX(Date.parse(CALENDAR_VERSIONS[0].start));
    el.scrollLeft = Math.max(0, targetX - el.clientWidth * 0.32);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    if (entry.hideIcon) return '';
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
  const selectedStatus = selectedEntry ? getEntryStatus(selectedEntry, nowMs) : null;
  const selectedIcon = selectedEntry ? getEntryIcon(selectedEntry) : '';
  const selectedBannerDef =
    selectedEntry?.poolId ? gachaBannerById.get(selectedEntry.poolId) ?? null : null;
  const selectedSrChars = useMemo(
    () =>
      (selectedBannerDef?.srCharIds ?? [])
        .map((id) => charById.get(id))
        .filter((c): c is CharacterDef => Boolean(c)),
    [selectedBannerDef, charById]
  );
  const selectedSrMotives = useMemo(
    () =>
      (selectedBannerDef?.srMotiveIds ?? [])
        .map((id) => motiveById.get(id))
        .filter((m): m is MotiveDef => Boolean(m)),
    [selectedBannerDef, motiveById]
  );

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
                VERSION CALENDAR &amp; EVENT TIMELINE
              </h1>
              <p className="text-xs text-slate-400">
                Scroll or drag left for past versions and right for upcoming banners, stories &amp;
                events.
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
                onClick={() => handleChangeZoom(zoom === 'detailed' ? 'normal' : 'compact')}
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
                onClick={() => handleChangeZoom(zoom === 'compact' ? 'normal' : 'detailed')}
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

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500 font-medium">Jump to Version:</span>
            {CALENDAR_VERSIONS.map((v) => {
              const vStart = Date.parse(v.start);
              const vEnd = Date.parse(v.end);
              const isLive = nowMs >= vStart && nowMs < vEnd;
              const vEntries = CALENDAR_ENTRIES.filter((e) => e.versionId === v.id);
              const vCrystals = vEntries.reduce((acc, e) => acc + (e.reactorCrystals ?? 0), 0);
              const vPulls = vEntries.reduce((acc, e) => acc + (e.pulls ?? 0), 0);
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => scrollToMs(vStart, 0.14)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/12 border border-white/10 text-slate-200 transition"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: v.accent }}
                  />
                  <span className="font-mono-num text-[#f3d99d] font-bold">v{v.version}</span>
                  <span className="hidden sm:inline text-slate-300">{v.name}</span>
                  {(vCrystals > 0 || vPulls > 0) && (
                    <span className="inline-flex items-center gap-1 font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-200 border border-amber-400/35">
                      {vCrystals > 0 && (
                        <span className="inline-flex items-center gap-0.5">
                          <img
                            src="./assets/items/icon_item_770002.webp"
                            alt="Reactor Crystal"
                            className="w-3.5 h-3.5 object-contain"
                          />
                          {vCrystals.toLocaleString()}
                        </span>
                      )}
                      {vCrystals > 0 && vPulls > 0 && <span className="opacity-60">+</span>}
                      {vPulls > 0 && (
                        <span className="inline-flex items-center gap-0.5">
                          <img
                            src="./assets/items/t_itemlarge_currency_21100002.webp"
                            alt="Judgement Shot"
                            className="w-3.5 h-3.5 object-contain"
                          />
                          {vPulls}
                        </span>
                      )}
                    </span>
                  )}
                  {isLive && (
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
          {CALENDAR_TRACKS.map((t) => {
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

      {/* SIDE-SCROLLABLE MULTI-LANE TIMELINE GANTT BOARD */}
      <section className="sp-panel rounded-2xl overflow-hidden border-[#d4af68]/25">
        <div className="flex w-full">
          {/* STICKY LEFT TRACK LABEL COLUMN */}
          <div className="w-[116px] sm:w-[190px] shrink-0 bg-[#0b0e16] border-r border-white/12 z-20 select-none">
            <div className="h-[96px] px-3 flex flex-col justify-end pb-2.5 border-b border-white/10 bg-[#090b11]">
              <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[#e6c88a]">
                Schedule Track
              </span>
              <span className="text-[10px] text-slate-500 mt-0.5">Drag timeline ← / →</span>
            </div>

            {packedTracks.map(({ track, heightPx }) => (
              <div
                key={track.id}
                style={{ height: `${heightPx}px` }}
                className="px-3 flex flex-col justify-center border-b border-white/8 last:border-b-0"
              >
                <div className="text-xs font-semibold text-slate-100 leading-snug">
                  <span className="sm:hidden">{track.shortLabel}</span>
                  <span className="hidden sm:inline">{track.label}</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 hidden sm:block">
                  {track.sublabel}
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
              {/* TOP RULER AREA (96px) */}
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

                {/* 2. Date Milestone Tags (12/14, 01/04, 01/25) */}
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

                {/* 3. Version Name Banners */}
                <div className="h-[40px] relative">
                  {CALENDAR_VERSIONS.map((v) => {
                    const vx = msToX(Date.parse(v.start));
                    const vw = Math.max(80, msToX(Date.parse(v.end)) - vx);
                    const isPast = nowMs >= Date.parse(v.end);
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
                          isPast ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {!v.hideIcon &&
                            (v.customIcon ? (
                              <img
                                src={`./${v.customIcon}`}
                                alt={v.name}
                                className="w-5 h-5 rounded object-cover shrink-0 border border-white/15"
                                draggable={false}
                              />
                            ) : (
                              <Sparkles
                                className="w-3.5 h-3.5 shrink-0"
                                style={{ color: v.accent }}
                              />
                            ))}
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

              {/* VERTICAL BACKGROUND GRIDLINES */}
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

              {/* PAST SHADING OVERLAY */}
              {isTodayInRange && (
                <div
                  style={{ width: `${Math.max(0, todayX)}px` }}
                  className="absolute top-[96px] bottom-0 left-0 bg-black/22 pointer-events-none z-[1]"
                />
              )}

              {/* MULTI-LANE TRACK ROWS */}
              {packedTracks.map(({ track, heightPx, placed }) => (
                <div
                  key={track.id}
                  style={{ height: `${heightPx}px` }}
                  className="relative border-b border-white/8 last:border-b-0"
                >
                  {placed.map(({ entry, lane }) => {
                    const sMs = Date.parse(entry.start);
                    const eMs = Date.parse(entry.end);
                    const left = msToX(sMs);
                    const width = Math.max(84, msToX(eMs) - left);
                    const top = LANE_PAD_Y + lane * LANE_H + 3;
                    const barHeight = LANE_H - 6;
                    const status = getEntryStatus(entry, nowMs);
                    const iconSrc = getEntryIcon(entry);
                    const elObj = entry.elementKey ? elemByKey.get(entry.elementKey) : null;
                    const isSelected = selectedEntry?.id === entry.id;

                    const timeBadge =
                      status === 'live'
                        ? entry.isPermanentAfterStart
                          ? 'Permanent'
                          : `${formatDurationShort(eMs - nowMs)} left`
                        : status === 'upcoming'
                        ? `${formatDateShort(sMs)} · in ${formatDurationShort(sMs - nowMs)}`
                        : 'Ended';

                    const compactBar = width < 145;
                    const gBanner = entry.poolId ? gachaBannerById.get(entry.poolId) ?? null : null;
                    const barSrChars =
                      width >= 260 && gBanner?.srCharIds?.length
                        ? gBanner.srCharIds
                            .map((id) => charById.get(id))
                            .filter((c): c is CharacterDef => Boolean(c))
                        : [];
                    const barSrMotives =
                      width >= 260 && gBanner?.srMotiveIds?.length
                        ? gBanner.srMotiveIds
                            .map((id) => motiveById.get(id))
                            .filter((m): m is MotiveDef => Boolean(m))
                        : [];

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
                          top: `${top}px`,
                          height: `${barHeight}px`,
                          borderColor: isSelected
                            ? '#f3d99d'
                            : status === 'live'
                            ? `${entry.accent}cc`
                            : `${entry.accent}66`,
                          background: `linear-gradient(100deg, ${entry.accent}36 0%, rgba(16,20,31,0.92) 72%)`,
                        }}
                        className={`group absolute rounded-xl border px-2.5 flex items-center gap-2 text-left transition z-10 overflow-hidden shadow-md hover:brightness-115 ${
                          status === 'past' ? 'opacity-55 hover:opacity-90' : ''
                        } ${isSelected ? 'ring-2 ring-[#f3d99d]/60' : ''}`}
                      >
                        {/* Only render icon when an actual image exists and hideIcon is not set */}
                        {!compactBar && iconSrc && (
                          <div
                            className="w-10 h-10 rounded-lg overflow-hidden bg-[#0a0d14] border shrink-0 flex items-center justify-center relative"
                            style={{ borderColor: `${entry.accent}99` }}
                          >
                            <img
                              src={iconSrc}
                              alt={entry.title}
                              className="w-full h-full object-cover object-top"
                              draggable={false}
                            />
                            {elObj?.icon && (
                              <img
                                src={`./${elObj.icon}`}
                                alt={elObj.name}
                                className="w-3.5 h-3.5 absolute bottom-0.5 right-0.5 drop-shadow"
                                draggable={false}
                              />
                            )}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white truncate leading-tight">
                            {entry.title}
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 text-[10px]">
                            <span
                              className={`font-mono-num font-semibold px-1.5 py-0.2 rounded shrink-0 ${
                                status === 'live'
                                  ? entry.isPermanentAfterStart
                                    ? 'bg-purple-500/22 text-purple-200 border border-purple-400/40'
                                    : 'bg-emerald-500/22 text-emerald-200 border border-emerald-400/40'
                                  : status === 'upcoming'
                                  ? 'bg-sky-500/18 text-sky-200 border border-sky-400/35'
                                  : 'bg-white/8 text-slate-400'
                              }`}
                            >
                              {timeBadge}
                            </span>
                            {(entry.reactorCrystals || entry.pulls) && (
                              <span className="inline-flex items-center gap-1 font-mono-num font-semibold px-1.5 py-0.2 rounded shrink-0 bg-amber-400/18 text-amber-200 border border-amber-400/40">
                                {entry.reactorCrystals && (
                                  <span className="inline-flex items-center gap-0.5">
                                    <img
                                      src="./assets/items/icon_item_770002.webp"
                                      alt="Reactor Crystal"
                                      className="w-3 h-3 object-contain"
                                    />
                                    {entry.reactorCrystals}
                                  </span>
                                )}
                                {entry.reactorCrystals && entry.pulls && <span className="opacity-60">+</span>}
                                {entry.pulls && (
                                  <span className="inline-flex items-center gap-0.5">
                                    <img
                                      src="./assets/items/t_itemlarge_currency_21100002.webp"
                                      alt="Judgement Shot"
                                      className="w-3 h-3 object-contain"
                                    />
                                    {entry.pulls}
                                  </span>
                                )}
                              </span>
                            )}
                            {!compactBar && entry.subtitle && (
                              <span className="text-slate-300/85 truncate hidden sm:inline">
                                {entry.subtitle}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Compact 4★ Rate-Up Avatars on Banner Bars */}
                        {(barSrChars.length > 0 || barSrMotives.length > 0) && (
                          <div
                            className="hidden sm:flex items-center gap-1 shrink-0 pl-1.5 border-l border-white/10"
                            title={
                              barSrChars.length > 0
                                ? `4★ Rate-Up: ${barSrChars.map((c) => c.name).join(', ')}`
                                : `4★ Rate-Up: ${barSrMotives.map((m) => m.name).join(', ')}`
                            }
                          >
                            <span className="text-[9.5px] font-mono-num font-bold text-purple-300 mr-0.5">
                              4★
                            </span>
                            {barSrChars.map((c) => (
                              <img
                                key={c.id}
                                src={`./${c.headIcon}`}
                                alt={c.name}
                                title={`4★ Rate-Up: ${c.name}`}
                                className="w-7 h-7 rounded-full object-cover object-top bg-[#0a0d14] border border-purple-400/60 shadow-sm shrink-0"
                                draggable={false}
                              />
                            ))}
                            {barSrMotives.map((m) => (
                              <img
                                key={m.id}
                                src={`./${m.icon}`}
                                alt={m.name}
                                title={`4★ Rate-Up: ${m.name}`}
                                className="w-7 h-7 rounded-lg object-contain bg-[#0a0d14] border border-purple-400/60 p-0.5 shadow-sm shrink-0"
                                draggable={false}
                              />
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}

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
              {selectedIcon && (
                <div
                  className="w-14 h-14 rounded-2xl overflow-hidden bg-[#0a0d14] border-2 shrink-0 flex items-center justify-center"
                  style={{ borderColor: selectedEntry.accent }}
                >
                  <img
                    src={selectedIcon}
                    alt={selectedEntry.title}
                    className="w-full h-full object-cover object-top"
                  />
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${
                      selectedStatus === 'live'
                        ? selectedEntry.isPermanentAfterStart
                          ? 'bg-purple-500/20 text-purple-200 border-purple-400/45'
                          : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                        : selectedStatus === 'upcoming'
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/45'
                        : 'bg-white/8 text-slate-400 border-white/15'
                    }`}
                  >
                    {selectedStatus === 'live'
                      ? selectedEntry.isPermanentAfterStart
                        ? 'Available Now · Permanent'
                        : `Active Now · Ends in ${formatDurationShort(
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
              <span className="text-slate-400">
                {selectedEntry.isPermanentAfterStart ? 'Unlocks:' : 'Starts:'}
              </span>
              <strong className="text-white">
                {formatDateFull(Date.parse(selectedEntry.start))}
              </strong>
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <Clock className="w-3.5 h-3.5 text-rose-300 shrink-0" />
              <span className="text-slate-400">Ends:</span>
              <strong className="text-white">
                {selectedEntry.isPermanentAfterStart
                  ? 'Permanent (No End Date)'
                  : formatDateFull(Date.parse(selectedEntry.end))}
              </strong>
            </div>
          </div>

          {selectedEntry.notes && (
            <p className="text-xs text-slate-300 leading-relaxed">{selectedEntry.notes}</p>
          )}

          {/* Featured 4★ Rate-Up Characters / Motives from c_gachatable */}
          {(selectedSrChars.length > 0 || selectedSrMotives.length > 0) && (
            <div className="rounded-xl bg-purple-500/[0.07] border border-purple-400/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-purple-200">
                  Featured 4★ Rate-Up {selectedSrChars.length > 0 ? 'Characters' : 'Motives'}
                </span>
                <span className="text-[10px] font-mono-num text-purple-300/80">
                  Verified from gacha pool #{selectedEntry.poolId}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedSrChars.map((c) => {
                  const cel = elemByKey.get(c.elementKey);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onOpenCharInCalc(c.id)}
                      title={`Open ${c.name} in Damage Calculator`}
                      className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl bg-[#0b0e16] hover:bg-purple-500/20 border border-purple-400/40 text-xs text-slate-100 transition"
                    >
                      <img
                        src={`./${c.headIcon}`}
                        alt={c.name}
                        className="w-7 h-7 rounded-lg object-cover object-top border border-purple-400/50 shrink-0"
                      />
                      <div className="text-left leading-tight">
                        <div className="font-semibold text-slate-100 flex items-center gap-1">
                          <span>{c.name}</span>
                          <span className="text-[10px] font-mono-num text-purple-300">4★</span>
                        </div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-1">
                          {cel?.icon && (
                            <img src={`./${cel.icon}`} alt="" className="w-3 h-3 object-contain" />
                          )}
                          <span>{c.identityName}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
                {selectedSrMotives.map((m) => (
                  <div
                    key={m.id}
                    className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl bg-[#0b0e16] border border-purple-400/40 text-xs text-slate-100"
                  >
                    <img
                      src={`./${m.icon}`}
                      alt={m.name}
                      className="w-7 h-7 rounded-lg object-contain bg-[#090b10] border border-purple-400/50 p-0.5 shrink-0"
                    />
                    <div className="text-left leading-tight">
                      <div className="font-semibold text-slate-100 flex items-center gap-1">
                        <span>{m.name}</span>
                        <span className="text-[10px] font-mono-num text-purple-300">4★</span>
                      </div>
                      <div className="text-[10px] text-slate-400">{m.identityName}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedEntry.rewards && selectedEntry.rewards.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-400 font-medium">Rewards:</span>
              {selectedEntry.rewards.map((rw) => {
                const vis = resolveRewardVisual(rw);
                return (
                  <span
                    key={rw}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[11px] font-medium ${vis.pillClass}`}
                  >
                    {vis.icon && (
                      <img
                        src={`./${vis.icon}`}
                        alt=""
                        className="w-4 h-4 object-contain shrink-0"
                      />
                    )}
                    <span>{rw}</span>
                  </span>
                );
              })}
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

      {/* PERMANENT REVELATIONS & PERMANENT EVENTS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="sp-panel rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-[#e6c88a]">
              Permanent Revelations
            </h3>
            <span className="text-[11px] text-slate-400">Always Available</span>
          </div>

          <div className="space-y-2">
            {PERMANENT_BANNERS.map((pb) => {
              const gDef = gachaBannerById.get(pb.poolId);
              return (
                <div
                  key={pb.id}
                  className="rounded-xl bg-[#0a0d14]/90 border border-white/10 p-3 flex items-center gap-3"
                >
                  {!pb.hideIcon && gDef?.portrait && (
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

        <section className="sp-panel rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-[#e6c88a]">
              Permanent Events
            </h3>
            <span className="text-[11px] text-slate-400">Starter &amp; Progression</span>
          </div>

          <div className="space-y-2">
            {PERMANENT_EVENTS.map((pe) => (
              <div
                key={pe.id}
                className="rounded-xl bg-[#0a0d14]/90 border border-white/10 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold text-white">{pe.title}</div>
                  <span
                    className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border"
                    style={{
                      color: pe.accent,
                      borderColor: `${pe.accent}55`,
                      backgroundColor: `${pe.accent}18`,
                    }}
                  >
                    Permanent
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">{pe.subtitle}</div>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {pe.rewards.map((rw) => {
                    const vis = resolveRewardVisual(rw);
                    return (
                      <span
                        key={rw}
                        className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md border font-medium ${vis.pillClass}`}
                      >
                        {vis.icon && (
                          <img
                            src={`./${vis.icon}`}
                            alt=""
                            className="w-3.5 h-3.5 object-contain shrink-0"
                          />
                        )}
                        <span>{rw}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};