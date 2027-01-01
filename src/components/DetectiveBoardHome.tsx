import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Calculator,
  CalendarDays,
  Cloud,
  Gift,
  Hammer,
  Image as ImageIcon,
  Map as MapIcon,
  Paperclip,
  Spade,
  Sparkles,
} from 'lucide-react';
import type { BuildConfig, CharacterDef, GameMeta } from '../types';
import { CALENDAR_ENTRIES, type CalendarEntryDef } from '../data/versionCalendar';
import { REDEEM_CODES, type RedeemCodeDef } from '../data/redeemCodes';
import { CHAR_3D_MODELS } from '../data/char3dManifest';

const REDEEMED_CODES_STORAGE_KEY = 'sp_redeemed_codes_v1';

function isCodeExpired(c: RedeemCodeDef, nowMs: number): boolean {
  if (c.manualExpired) return true;
  if (c.expiresAt && nowMs >= Date.parse(c.expiresAt)) return true;
  return false;
}
import { loadFoundPins } from '../engine/mapCoords';
import {
  PLANNER_STORAGE_KEY,
  PULLS_STORAGE_KEY,
  QUEST_STORAGE_KEY,
} from '../engine/cloudSync';
import type { WikiSection } from './WikiView';

export type BoardToolTarget =
  | 'calculator'
  | 'buildcard'
  | 'planner'
  | 'pulls'
  | 'gambit'
  | 'calendar'
  | 'codes'
  | 'map'
  | 'wiki';

interface Props {
  activeCharacter: CharacterDef;
  activeBuild: BuildConfig;
  charactersCount: number;
  motivesCount: number;
  enemiesCount: number;
  savedBuildsCount: number;
  meta: GameMeta;
  onSelectTool: (tool: BoardToolTarget) => void;
  onOpenWikiSection: (section: WikiSection) => void;
  onOpenCloudSync: () => void;
}

type PinId =
  | 'codes'
  | 'pulls'
  | 'calendar'
  | 'buildcard'
  | 'calculator'
  | 'gambit'
  | 'map'
  | 'planner'
  | 'sync'
  | 'wikiL'
  | 'wikiR';

const BOARD_W = 1280;
const BOARD_H = 700;

/** Exact thumbtack anchor coordinates in board percentage space (0..100) */
const PINS: Record<PinId, { x: number; y: number; card: string }> = {
  codes: { x: 11.75, y: 6.4, card: 'codes' },
  pulls: { x: 35.0, y: 6.9, card: 'pulls' },
  calendar: { x: 61.0, y: 6.4, card: 'calendar' },
  buildcard: { x: 86.0, y: 6.4, card: 'buildcard' },
  calculator: { x: 13.75, y: 42.6, card: 'calculator' },
  gambit: { x: 28.6, y: 38.0, card: 'gambit' },
  map: { x: 53.75, y: 36.4, card: 'map' },
  planner: { x: 37.75, y: 69.2, card: 'planner' },
  sync: { x: 60.0, y: 72.8, card: 'sync' },
  wikiL: { x: 74.5, y: 34.0, card: 'wiki' },
  wikiR: { x: 92.5, y: 34.0, card: 'wiki' },
};

/** Antique-gold detective string connections between thumbtacks */
const STRINGS: [PinId, PinId, number][] = [
      ['codes', 'pulls', 50],
      ['sync', 'pulls', 300],
      ['calculator', 'buildcard', 250],
      ['calculator', 'wikiR', 250],
      ['codes', 'calendar', 150],
      ['calculator', 'planner', 100],
      ['planner', 'buildcard', 250],
      ['map', 'wikiL', 50],
      ['gambit', 'map', 25],
      ['planner', 'map', 75],
];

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

function getEntryStatus(entry: CalendarEntryDef, nowMs: number): 'past' | 'live' | 'upcoming' {
  const startMs = Date.parse(entry.start);
  const endMs = Date.parse(entry.end);
  if (nowMs < startMs) return 'upcoming';
  if (entry.isPermanentAfterStart) return 'live';
  if (nowMs >= endMs) return 'past';
  return 'live';
}

function readLocalStats() {
  let foundPins = 0;
  let totalPulls = 0;
  let pullAccounts = 0;
  let plannerQueue = 0;
  let completedQuests = 0;
  let claimedCodes = new Set<string>();

  try {
    foundPins = loadFoundPins().size;
  } catch {
    // ignore
  }

  try {
    const raw = JSON.parse(localStorage.getItem(PULLS_STORAGE_KEY) || 'null');
    if (raw?.accounts && typeof raw.accounts === 'object') {
      const accs = Object.values(raw.accounts) as { pools?: Record<string, unknown[]> }[];
      pullAccounts = accs.length;
      for (const acc of accs) {
        if (acc?.pools && typeof acc.pools === 'object') {
          for (const arr of Object.values(acc.pools)) {
            if (Array.isArray(arr)) totalPulls += arr.length;
          }
        }
      }
    }
  } catch {
    // ignore
  }

  try {
    const raw = JSON.parse(localStorage.getItem(PLANNER_STORAGE_KEY) || 'null');
    if (raw) {
      if (Array.isArray(raw.charPlans)) plannerQueue += raw.charPlans.length;
      if (Array.isArray(raw.motivePlans)) plannerQueue += raw.motivePlans.length;
    }
  } catch {
    // ignore
  }

  try {
    const raw = JSON.parse(localStorage.getItem(QUEST_STORAGE_KEY) || '[]');
    if (Array.isArray(raw)) completedQuests = raw.length;
  } catch {
    // ignore
  }

  try {
    const raw = JSON.parse(localStorage.getItem(REDEEMED_CODES_STORAGE_KEY) || '[]');
    if (Array.isArray(raw)) {
      claimedCodes = new Set(raw.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    // ignore
  }

  return { foundPins, totalPulls, pullAccounts, plannerQueue, completedQuests, claimedCodes };
}

/** Metallic Victorian brass thumbtack visual */
const BrassPin: React.FC<{ active?: boolean; className?: string }> = ({
  active,
  className = '',
}) => (
  <span
    aria-hidden="true"
    className={`pointer-events-none block w-4 h-4 rounded-full transition-transform duration-200 ${
      active ? 'scale-115' : ''
    } ${className}`}
    style={{
      background: active
        ? 'radial-gradient(circle at 32% 30%, #fff7df 0%, #f3d99d 42%, #b78d3e 78%, #594016 100%)'
        : 'radial-gradient(circle at 32% 30%, #f5e6c4 0%, #c8a258 45%, #7c5f2b 80%, #3a2b10 100%)',
      boxShadow: active
        ? '0 2px 6px rgba(0,0,0,0.85), 0 0 12px rgba(243,217,157,0.75)'
        : '0 3px 5px rgba(0,0,0,0.8), inset 0 1px 1px rgba(255,250,235,0.45)',
      border: '1px solid rgba(255, 240, 200, 0.45)',
    }}
  />
);

export const DetectiveBoardHome: React.FC<Props> = ({
  activeCharacter,
  activeBuild,
  charactersCount,
  motivesCount,
  enemiesCount,
  savedBuildsCount,
  meta,
  onSelectTool,
  onOpenWikiSection,
  onOpenCloudSync,
}) => {
  const [hoveredCard, setHoveredCard] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const localStats = useMemo(() => readLocalStats(), []);
  const model3dCount = useMemo(() => Object.keys(CHAR_3D_MODELS).length, []);

  const liveCalendarSummary = useMemo(() => {
    const live = CALENDAR_ENTRIES.filter((e) => getEntryStatus(e, nowMs) === 'live');
    const timedLive = live
      .filter((e) => !e.isPermanentAfterStart)
      .sort((a, b) => Date.parse(a.end) - Date.parse(b.end));
    const soonest = timedLive[0] ?? null;
    const soonestLeft = soonest ? formatDurationShort(Date.parse(soonest.end) - nowMs) : null;
    return {
      liveCount: live.length,
      soonestTitle: soonest?.title ?? null,
      soonestLeft,
    };
  }, [nowMs]);

  const codeSummary = useMemo(() => {
    const active = REDEEM_CODES.filter((c) => !isCodeExpired(c, nowMs));
    const unclaimed = active.filter((c) => !localStats.claimedCodes.has(c.code));
    return { activeCount: active.length, unclaimedCount: unclaimed.length };
  }, [nowMs, localStats.claimedCodes]);

  const activeElem = useMemo(
    () => meta.elements.find((e) => e.key === activeCharacter.elementKey),
    [meta.elements, activeCharacter.elementKey]
  );

  const isStringHighlighted = (a: PinId, b: PinId) => {
    if (!hoveredCard) return false;
    return PINS[a].card === hoveredCard || PINS[b].card === hoveredCard;
  };

  const isCardConnectedToHover = (cardId: string) => {
    if (!hoveredCard) return false;
    if (hoveredCard === cardId) return true;
    return STRINGS.some(
      ([a, b]) =>
        (PINS[a].card === hoveredCard && PINS[b].card === cardId) ||
        (PINS[b].card === hoveredCard && PINS[a].card === cardId)
    );
  };

  const cardRingClass = (cardId: string) => {
    if (hoveredCard === cardId) {
      return 'ring-2 ring-[#f3d99d]/85 shadow-[0_22px_45px_rgba(0,0,0,0.75),0_0_28px_rgba(212,175,104,0.28)]';
    }
    if (hoveredCard && isCardConnectedToHover(cardId)) {
      return 'ring-1 ring-[#d4af68]/60 shadow-[0_16px_34px_rgba(0,0,0,0.65),0_0_16px_rgba(212,175,104,0.16)]';
    }
    return 'shadow-[0_14px_30px_rgba(0,0,0,0.62)]';
  };

  return (
    <div className="w-full space-y-2.5 lg:space-y-2">
      {/* Compact Header Banner above the Case Board */}
      <div
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-1.5 px-1 mx-auto w-full"
        style={{
          maxWidth: 'min(100%, calc(max(520px, 100dvh - 228px) * 1.8286))',
        }}
      >
        <div>
          <div className="inline-flex items-center gap-2 text-[10px] font-mono-num uppercase tracking-[0.2em] text-[#e6c88a]/85">
            <span className="w-1.5 h-1.5 rounded-full bg-[#d4af68] shadow-[0_0_8px_rgba(212,175,104,0.9)]" />
            <span>Silvernia Detective Agency &middot; Interactive Case Board</span>
          </div>
          <h1 className="font-display text-lg sm:text-xl font-bold tracking-wide text-slate-100 leading-tight mt-0.5">
            Select a <span className="text-[#f3d99d]">Case File</span> to Investigate
          </h1>
        </div>
        <p className="text-[11px] text-slate-400 max-w-md sm:text-right leading-snug">
          Every pinned clue leads directly to a tool. Hover any file on the board to trace related
          investigations across Silvernia.
        </p>
      </div>

      {/* Ornate Victorian Brass Frame + Dark Obsidian Felt Corkboard */}
      <div
        className="relative isolate mx-auto w-full rounded-2xl p-[7px] sm:p-[9px] shadow-[0_28px_70px_rgba(0,0,0,0.75)]"
        style={{
          maxWidth: 'min(100%, calc(max(520px, 100dvh - 228px) * 1.8286))',
          background:
            'linear-gradient(145deg, #b8924a 0%, #6f5322 22%, #9a7738 48%, #4d3816 74%, #c6a057 100%)',
        }}
      >
        {/* Engraved Brass Corner Rivets */}
        <span
          aria-hidden="true"
          className="hidden sm:block absolute top-1.5 left-1.5 w-2 h-2 rounded-full bg-[#f3d99d]/80 shadow-inner"
        />
        <span
          aria-hidden="true"
          className="hidden sm:block absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#f3d99d]/80 shadow-inner"
        />
        <span
          aria-hidden="true"
          className="hidden sm:block absolute bottom-1.5 left-1.5 w-2 h-2 rounded-full bg-[#f3d99d]/80 shadow-inner"
        />
        <span
          aria-hidden="true"
          className="hidden sm:block absolute bottom-1.5 right-1.5 w-2 h-2 rounded-full bg-[#f3d99d]/80 shadow-inner"
        />

        {/* Top Frame Brass Plaque */}
        <div className="hidden lg:flex absolute -top-[1px] left-1/2 -translate-x-1/2 z-50 items-center gap-2 px-4 py-0.5 rounded-b-lg border-x border-b border-[#f3d99d]/45 bg-gradient-to-b from-[#2b2214] to-[#17120b] shadow-md">
          <span className="w-1 h-1 rounded-full bg-[#e6c88a]/80" />
          <span className="font-display text-[10px] font-bold tracking-[0.22em] text-[#f3d99d] uppercase">
            Silver Palace &middot; Case Board
          </span>
          <span className="w-1 h-1 rounded-full bg-[#e6c88a]/80" />
        </div>

        {/* Inner Dark Obsidian-Felt Board Surface */}
        <div
          className="relative rounded-[10px] overflow-hidden border border-black/80"
          style={{
            backgroundColor: '#0e111a',
            backgroundImage: `
              radial-gradient(ellipse 70% 55% at 50% 42%, rgba(212, 175, 104, 0.09) 0%, rgba(14, 17, 26, 0) 70%),
              radial-gradient(ellipse 100% 100% at 50% 50%, transparent 52%, rgba(4, 6, 10, 0.78) 100%),
              repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.014) 0px, rgba(255, 255, 255, 0.014) 1px, transparent 1px, transparent 6px),
              repeating-linear-gradient(-45deg, rgba(212, 175, 104, 0.016) 0px, rgba(212, 175, 104, 0.016) 1px, transparent 1px, transparent 6px)
            `,
            boxShadow: 'inset 0 0 42px rgba(0, 0, 0, 0.85)',
          }}
        >
          {/* =================================================================
              DESKTOP INTERACTIVE DETECTIVE BOARD (lg+: exact pinned corkboard)
             ================================================================= */}
          <div className="hidden lg:block relative w-full aspect-[1280/700] select-none">
            {/* Antique-Gold Detective String & Pin Layer (always pinned above cards) */}
            <svg
              viewBox={`0 0 ${BOARD_W} ${BOARD_H}`}
              className="pointer-events-none absolute inset-0 w-full h-full z-40"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <filter id="sp-gold-glow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="2.6" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {STRINGS.map(([fromId, toId, sag]) => {
                const a = PINS[fromId];
                const b = PINS[toId];
                const x1 = (a.x / 100) * BOARD_W;
                const y1 = (a.y / 100) * BOARD_H;
                const x2 = (b.x / 100) * BOARD_W;
                const y2 = (b.y / 100) * BOARD_H;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2 + sag;
                const d = `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;
                const active = isStringHighlighted(fromId, toId);
                const dimmed = hoveredCard !== null && !active;

                return (
                  <g key={`${fromId}-${toId}`}>
                    {/* Cast shadow of string on dark felt */}
                    <path
                      d={`M ${x1} ${y1 + 5} Q ${mx} ${my + 6} ${x2} ${y2 + 5}`}
                      fill="none"
                      stroke="rgba(0,0,0,0.68)"
                      strokeWidth={active ? 3.2 : 2.5}
                      strokeLinecap="round"
                      opacity={dimmed ? 0.35 : 0.85}
                    />
                    {/* Main twisted antique-gold twine */}
                    <path
                      d={d}
                      fill="none"
                      stroke={active ? '#f3d99d' : '#c69e52'}
                      strokeWidth={active ? 2.5 : 1.75}
                      strokeLinecap="round"
                      opacity={dimmed ? 0.25 : active ? 1 : 0.78}
                      filter={active ? 'url(#sp-gold-glow)' : undefined}
                      style={{ transition: 'opacity 180ms ease, stroke 180ms ease, stroke-width 180ms ease' }}
                    />
                    {/* Subtle braided thread specular highlight */}
                    <path
                      d={d}
                      fill="none"
                      stroke="#fff3cf"
                      strokeWidth={active ? 0.9 : 0.55}
                      strokeDasharray="4 6"
                      strokeLinecap="round"
                      opacity={dimmed ? 0.12 : active ? 0.9 : 0.38}
                    />
                  </g>
                );
              })}

              {/* Small brass pin-heads anchored on top of string intersections */}
              {(Object.keys(PINS) as PinId[]).map((pid) => {
                const pt = PINS[pid];
                const cx = (pt.x / 100) * BOARD_W;
                const cy = (pt.y / 100) * BOARD_H;
                const active = hoveredCard === pt.card;
                return (
                  <g key={pid}>
                    <circle cx={cx + 1.5} cy={cy + 3} r={7.5} fill="rgba(0,0,0,0.65)" />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={active ? 7.2 : 6.2}
                      fill={active ? '#f3d99d' : '#c8a258'}
                      stroke="#fff2ce"
                      strokeWidth={active ? 1.5 : 1}
                    />
                    <circle cx={cx - 2} cy={cy - 2} r={2} fill="#fffaf0" opacity={0.85} />
                  </g>
                );
              })}
            </svg>

            {/* 1. REDEEM CODES — Top-Left Curled Case Slip */}
            <button
              type="button"
              onClick={() => onSelectTool('codes')}
              onMouseEnter={() => setHoveredCard('codes')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('codes')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '3%',
                top: '5%',
                width: '17.5%',
                height: '24%',
                transformOrigin: '50% 6%',
                transform: hoveredCard === 'codes' ? 'rotate(0deg) scale(1.025)' : 'rotate(-2.2deg)',
                zIndex: hoveredCard === 'codes' ? 30 : 12,
              }}
              className={`group absolute text-left rounded-md p-3 pt-4 transition-all duration-200 cursor-pointer border border-[#e6c88a]/30 bg-gradient-to-br from-[#1b2030] via-[#151926] to-[#10131e] ${cardRingClass(
                'codes'
              )}`}
            >
              {/* Curled bottom-left paper accent */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 left-0 w-5 h-5"
                style={{
                  background:
                    'linear-gradient(45deg, #0e111a 48%, rgba(230,200,138,0.35) 50%, rgba(255,255,255,0.08) 100%)',
                }}
              />
              <div className="flex items-center justify-between gap-1 text-[10px] font-mono-num uppercase tracking-wider text-[#e6c88a]/85">
                <span className="inline-flex items-center gap-1">
                  <Gift className="w-3 h-3" /> Clue #01
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-55 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
              </div>
              <div className="font-display text-sm xl:text-base font-bold text-slate-100 mt-1.5 group-hover:text-[#f3d99d] transition">
                Redeem Codes
              </div>
              <p className="text-[11px] text-slate-400 leading-snug mt-1 line-clamp-2">
                Active gift codes &amp; 1-click official redemption links.
              </p>
              <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono-num font-semibold bg-emerald-500/18 text-emerald-300 border border-emerald-400/35">
                  {codeSummary.activeCount} Live
                </span>
                {codeSummary.unclaimedCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono-num font-semibold bg-amber-400/18 text-amber-200 border border-amber-400/40">
                    {codeSummary.unclaimedCount} Unclaimed
                  </span>
                )}
              </div>
            </button>

            {/* 2. PULL TRACKER — Top-Center-Left Framed Evidence Photo */}
            <button
              type="button"
              onClick={() => onSelectTool('pulls')}
              onMouseEnter={() => setHoveredCard('pulls')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('pulls')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '23.5%',
                top: '5.5%',
                width: '23%',
                height: '26.5%',
                transformOrigin: '50% 6%',
                transform: hoveredCard === 'pulls' ? 'rotate(0deg) scale(1.025)' : 'rotate(0.8deg)',
                zIndex: hoveredCard === 'pulls' ? 30 : 12,
              }}
              className={`group absolute text-left rounded-md p-2 transition-all duration-200 cursor-pointer bg-[#e6dfd1]/10 border-2 border-[#e2d6be]/45 backdrop-blur-xs ${cardRingClass(
                'pulls'
              )}`}
            >
              <div className="relative w-full h-full rounded-[3px] overflow-hidden bg-[#0c0f17] flex flex-col justify-between p-3 pt-4">
                <img
                  src="./assets/gacha/T_GachaUI_TabPortrait_LimitedCharacter_Ashley.png"
                  alt=""
                  className="pointer-events-none absolute right-0 top-0 h-full w-auto max-w-[68%] object-cover object-top opacity-40 group-hover:opacity-60 group-hover:scale-105 transition duration-300"
                  style={{
                    maskImage: 'linear-gradient(to left, black 35%, transparent 100%)',
                    WebkitMaskImage: 'linear-gradient(to left, black 35%, transparent 100%)',
                  }}
                />
                <div className="relative z-10 flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-amber-300/90">
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> Exhibit A
                  </span>
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 transition" />
                </div>
                <div className="relative z-10">
                  <div className="font-display text-base font-bold text-white group-hover:text-[#f3d99d] transition">
                    Pull Tracker
                  </div>
                  <p className="text-[11px] text-slate-300/85 mt-0.5 max-w-[75%] leading-snug">
                    Pity counters, 50/50 luck stats &amp; global banner analytics.
                  </p>
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-400/18 border border-amber-400/40 text-[10.5px] font-mono-num font-semibold text-amber-200">
                    {localStats.totalPulls > 0
                      ? `${localStats.totalPulls.toLocaleString()} Pulls Logged`
                      : 'Import History & Pity'}
                  </div>
                </div>
              </div>
            </button>

            {/* 3. VERSION CALENDAR — Top-Center-Right Antique-Gold Sticky Note */}
            <button
              type="button"
              onClick={() => onSelectTool('calendar')}
              onMouseEnter={() => setHoveredCard('calendar')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('calendar')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '50.5%',
                top: '5%',
                width: '21%',
                height: '25.5%',
                transformOrigin: '50% 6%',
                transform: hoveredCard === 'calendar' ? 'rotate(0deg) scale(1.025)' : 'rotate(-1.5deg)',
                zIndex: hoveredCard === 'calendar' ? 30 : 12,
                background:
                  'linear-gradient(155deg, rgba(212, 175, 104, 0.25) 0%, rgba(138, 105, 44, 0.16) 55%, rgba(28, 22, 13, 0.96) 100%)',
              }}
              className={`group absolute text-left rounded-sm p-3 pt-4 pl-5 transition-all duration-200 cursor-pointer border border-[#d4af68]/50 ${cardRingClass(
                'calendar'
              )}`}
            >
              {/* Perforated notepad edge along the left side (like the yellow sticky in reference) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1.5 top-3 bottom-3 w-2 flex flex-col justify-between items-center opacity-50"
              >
                {Array.from({ length: 7 }).map((_, idx) => (
                  <span
                    key={idx}
                    className="w-1.5 h-1.5 rounded-full bg-[#090b10] border border-[#d4af68]/35"
                  />
                ))}
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-[#f3d99d]">
                <span className="inline-flex items-center gap-1">
                  <CalendarDays className="w-3 h-3" /> Timeline
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-65 group-hover:opacity-100 transition" />
              </div>
              <div className="font-display text-base font-bold text-[#fff3d2] mt-1 group-hover:text-white transition">
                Version Calendar
              </div>
              <p className="text-[11px] text-amber-100/75 leading-snug mt-1 line-clamp-2">
                Banners, events, trials &amp; Reactor Crystal income schedule.
              </p>
              <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono-num font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
                  {liveCalendarSummary.liveCount} Active Now
                </span>
                {liveCalendarSummary.soonestLeft && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono-num text-[#f3d99d] bg-black/35 border border-[#d4af68]/35">
                    Next End: {liveCalendarSummary.soonestLeft}
                  </span>
                )}
              </div>
            </button>

            {/* 4. BUILD CARDS — Top-Right Curled Slip */}
            <button
              type="button"
              onClick={() => onSelectTool('buildcard')}
              onMouseEnter={() => setHoveredCard('buildcard')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('buildcard')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '75.5%',
                top: '5%',
                width: '21%',
                height: '23.5%',
                transformOrigin: '50% 6%',
                transform: hoveredCard === 'buildcard' ? 'rotate(0deg) scale(1.025)' : 'rotate(2deg)',
                zIndex: hoveredCard === 'buildcard' ? 30 : 12,
              }}
              className={`group absolute text-left rounded-md p-3 pt-4 transition-all duration-200 cursor-pointer border border-slate-300/25 bg-gradient-to-br from-[#1d2233] via-[#151927] to-[#10131e] ${cardRingClass(
                'buildcard'
              )}`}
            >
              {/* Curled bottom-right corner */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 w-5 h-5"
                style={{
                  background:
                    'linear-gradient(315deg, #0e111a 48%, rgba(230,200,138,0.35) 50%, rgba(255,255,255,0.08) 100%)',
                }}
              />
              <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-pink-300/90">
                <span className="inline-flex items-center gap-1">
                  <ImageIcon className="w-3 h-3" /> Dossier Card
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 transition" />
              </div>
              <div className="flex items-center gap-2.5 mt-1.5">
                <img
                  src={`./${activeCharacter.headIcon}`}
                  alt=""
                  className="w-9 h-9 rounded-lg object-cover border border-[#d4af68]/45 bg-black/40 shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-display text-sm xl:text-base font-bold text-slate-100 group-hover:text-[#f3d99d] transition truncate">
                    Build Cards
                  </div>
                  <div className="text-[10.5px] text-slate-400 truncate">
                    Export PNG &middot; Non-combat stats
                  </div>
                </div>
              </div>
              <div className="mt-2.5 text-[10.5px] font-mono-num text-[#e6c88a]/90 truncate">
                Active: {activeCharacter.name} Lv.{activeBuild.charLevel}
              </div>
            </button>

            {/* 5. DAMAGE CALCULATOR — Bottom-Left Tall Character Portrait Evidence Print */}
            <button
              type="button"
              onClick={() => onSelectTool('calculator')}
              onMouseEnter={() => setHoveredCard('calculator')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('calculator')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '3.5%',
                top: '41%',
                width: '20.5%',
                height: '51%',
                transformOrigin: '50% 4%',
                transform: hoveredCard === 'calculator' ? 'rotate(0deg) scale(1.02)' : 'rotate(-1.5deg)',
                zIndex: hoveredCard === 'calculator' ? 30 : 12,
              }}
              className={`group absolute text-left rounded-md p-2 transition-all duration-200 cursor-pointer bg-[#e6dfd1]/10 border-2 border-[#e2d6be]/45 ${cardRingClass(
                'calculator'
              )}`}
            >
              <div className="relative w-full h-full rounded-[3px] overflow-hidden bg-gradient-to-b from-[#171c2b] via-[#10141f] to-[#0a0c12] flex flex-col justify-between p-3.5 pt-5">
                <img
                  src={`./${activeCharacter.bustIcon}`}
                  alt={activeCharacter.name}
                  className="pointer-events-none absolute inset-x-0 top-2 w-full h-[76%] object-cover object-top opacity-75 group-hover:opacity-90 group-hover:scale-105 transition duration-300"
                  style={{
                    maskImage: 'linear-gradient(to bottom, black 55%, transparent 100%)',
                    WebkitMaskImage: 'linear-gradient(to bottom, black 55%, transparent 100%)',
                  }}
                />
                <div className="relative z-10 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/65 border border-[#d4af68]/45 text-[10px] font-mono-num uppercase tracking-wider text-[#f3d99d] backdrop-blur-xs">
                    <Calculator className="w-3 h-3" /> Suspect Sim
                  </span>
                  {activeElem && (
                    <img
                      src={`./${activeElem.icon}`}
                      alt={activeElem.name}
                      className="w-5 h-5 drop-shadow"
                    />
                  )}
                </div>

                <div className="relative z-10 pt-4">
                  <div className="text-[10px] font-mono-num uppercase tracking-wider text-[#e6c88a]/90">
                    {activeCharacter.name} &middot; Lv.{activeBuild.charLevel}
                  </div>
                  <div className="font-display text-lg font-bold text-white group-hover:text-[#f3d99d] transition leading-tight mt-0.5">
                    Damage Calculator
                  </div>
                  <p className="text-[11px] text-slate-300/85 leading-snug mt-1">
                    Full stat engine, gear optimizer, squad buffs &amp; rotation DPS.
                  </p>
                  <div className="mt-2.5 flex items-center justify-between text-[10.5px] font-mono-num text-[#f3d99d]">
                    <span>
                      {savedBuildsCount > 0 ? `${savedBuildsCount} Saved Builds` : `${charactersCount} Characters`}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
                  </div>
                </div>
              </div>
            </button>

            {/* 6. SCARLET GAMBIT — Middle-Left Overlapping Gold Sticky Note with Paperclip */}
            <button
              type="button"
              onClick={() => onSelectTool('gambit')}
              onMouseEnter={() => setHoveredCard('gambit')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('gambit')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '25.5%',
                top: '36.5%',
                width: '15.2%',
                height: '24.5%',
                transformOrigin: '20% 6%',
                transform: hoveredCard === 'gambit' ? 'rotate(0deg) scale(1.03)' : 'rotate(2.4deg)',
                zIndex: hoveredCard === 'gambit' ? 32 : 16,
                background:
                  'linear-gradient(160deg, rgba(212, 175, 104, 0.28) 0%, rgba(155, 114, 46, 0.16) 58%, rgba(25, 19, 12, 0.97) 100%)',
              }}
              className={`group absolute text-left rounded-sm p-3 pt-5 transition-all duration-200 cursor-pointer border border-[#d4af68]/55 ${cardRingClass(
                'gambit'
              )}`}
            >
              <Paperclip
                aria-hidden="true"
                className="pointer-events-none absolute -top-2 right-3 w-4 h-4 text-slate-300/75 rotate-12 drop-shadow"
              />
              <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-rose-300">
                <span className="inline-flex items-center gap-1">
                  <Spade className="w-3 h-3" /> Side Case
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#f3d99d] opacity-65 group-hover:opacity-100 transition" />
              </div>
              <div className="font-display text-sm xl:text-base font-bold text-[#fff3d2] mt-1 leading-tight">
                Scarlet Gambit
              </div>
              <p className="text-[10.5px] text-amber-100/75 leading-snug mt-1">
                Hand scorer, Joker combos &amp; optimal play advisor.
              </p>
              <div className="mt-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/40 border border-[#d4af68]/35 text-[9.5px] font-mono-num text-[#f3d99d]">
                Deck &amp; Joker Solver
              </div>
            </button>

            {/* 7. INTERACTIVE MAP — Center Hero Framed Evidence Print */}
            <button
              type="button"
              onClick={() => onSelectTool('map')}
              onMouseEnter={() => setHoveredCard('map')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('map')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '39.5%',
                top: '35%',
                width: '28.5%',
                height: '32%',
                transformOrigin: '50% 5%',
                transform: hoveredCard === 'map' ? 'rotate(0deg) scale(1.02)' : 'rotate(-0.6deg)',
                zIndex: hoveredCard === 'map' ? 32 : 14,
              }}
              className={`group absolute text-left rounded-md p-2 transition-all duration-200 cursor-pointer bg-[#e6dfd1]/12 border-2 border-[#f3d99d]/55 ${cardRingClass(
                'map'
              )}`}
            >
              <div className="relative w-full h-full rounded-[3px] overflow-hidden bg-[#0a0d14] flex flex-col justify-between p-3.5 pt-4 pl-5">
                <img
                  src="./assets/map/overview.webp"
                  alt="Silvernia Map"
                  className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-50 group-hover:opacity-68 group-hover:scale-105 transition duration-500"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090b10] via-[#090b10]/55 to-[#090b10]/30"
                />
                <div className="relative z-10 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-black/70 border border-[#d4af68]/50 text-[10px] font-mono-num uppercase tracking-wider text-[#f3d99d]">
                    <MapIcon className="w-3 h-3" /> Central Evidence
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/45 text-[10px] font-mono-num font-semibold text-sky-200">
                    2D &middot; 3D Fly
                  </span>
                </div>

                <div className="relative z-10">
                  <div className="font-display text-lg xl:text-xl font-bold text-white group-hover:text-[#f3d99d] transition">
                    Interactive Silvernia Map
                  </div>
                  <p className="text-[11px] text-slate-200/85 leading-snug mt-0.5">
                    Surface, Sewers, Building Interiors &amp; Free-Fly 3D City with chest props.
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px] font-mono-num">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-semibold">
                      {localStats.foundPins > 0
                        ? `${localStats.foundPins.toLocaleString()} / 4,568+ Found`
                        : '4,568+ Map Pins'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#f3d99d] font-semibold">
                      Explore <ArrowUpRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            </button>

            {/* 8. ASCENSION PLANNER — Bottom-Center Ruled Detective Notepad */}
            <button
              type="button"
              onClick={() => onSelectTool('planner')}
              onMouseEnter={() => setHoveredCard('planner')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('planner')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '26.5%',
                top: '68%',
                width: '22.5%',
                height: '26.5%',
                transformOrigin: '50% 6%',
                transform: hoveredCard === 'planner' ? 'rotate(0deg) scale(1.025)' : 'rotate(1.1deg)',
                zIndex: hoveredCard === 'planner' ? 30 : 12,
                backgroundColor: '#151925',
                backgroundImage:
                  'repeating-linear-gradient(180deg, transparent 0px, transparent 21px, rgba(148, 163, 184, 0.1) 21px, rgba(148, 163, 184, 0.1) 22px)',
              }}
              className={`group absolute text-left rounded-sm p-3 pt-4 pl-6 transition-all duration-200 cursor-pointer border border-slate-300/25 ${cardRingClass(
                'planner'
              )}`}
            >
              {/* Punched notebook holes along left edge + subtle margin rule */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1.5 top-3 bottom-3 w-2.5 flex flex-col justify-between items-center"
              >
                {Array.from({ length: 6 }).map((_, idx) => (
                  <span
                    key={idx}
                    className="w-2 h-2 rounded-full bg-[#090b10] border border-slate-400/25"
                  />
                ))}
              </div>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-5 top-0 bottom-0 w-[1px] bg-rose-400/25"
              />
              <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-sky-300">
                <span className="inline-flex items-center gap-1">
                  <Hammer className="w-3 h-3" /> Field Notes
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#f3d99d] opacity-60 group-hover:opacity-100 transition" />
              </div>
              <div className="font-display text-base font-bold text-slate-100 mt-1 group-hover:text-[#f3d99d] transition">
                Ascension Planner
              </div>
              <p className="text-[11px] text-slate-300/80 leading-snug mt-1">
                Material totals, resin/stamina cost, synthesis &amp; farming map jumps.
              </p>
              <div className="mt-2.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/35 text-[10.5px] font-mono-num font-semibold text-sky-200">
                {localStats.plannerQueue > 0
                  ? `${localStats.plannerQueue} Plans Queued`
                  : 'Plan Characters & Motives'}
              </div>
            </button>

            {/* 9. CLOUD SYNC / CASE LOG — Bottom-Center-Right Small Gold Sticky */}
            <button
              type="button"
              onClick={onOpenCloudSync}
              onMouseEnter={() => setHoveredCard('sync')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('sync')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '51.5%',
                top: '71.5%',
                width: '17%',
                height: '22%',
                transformOrigin: '50% 6%',
                transform: hoveredCard === 'sync' ? 'rotate(0deg) scale(1.03)' : 'rotate(-1.9deg)',
                zIndex: hoveredCard === 'sync' ? 30 : 13,
                background:
                  'linear-gradient(155deg, rgba(56, 189, 248, 0.16) 0%, rgba(212, 175, 104, 0.14) 55%, rgba(16, 20, 32, 0.96) 100%)',
              }}
              className={`group absolute text-left rounded-sm p-3 pt-4 transition-all duration-200 cursor-pointer border border-sky-400/40 ${cardRingClass(
                'sync'
              )}`}
            >
              <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-sky-300">
                <span className="inline-flex items-center gap-1">
                  <Cloud className="w-3 h-3" /> Encrypted
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 transition" />
              </div>
              <div className="font-display text-sm xl:text-base font-bold text-white mt-1 group-hover:text-sky-200 transition">
                Cloud Sync
              </div>
              <p className="text-[10.5px] text-slate-300/80 leading-snug mt-1">
                Sync builds, pulls, pins &amp; quests across devices.
              </p>
              <div className="mt-2 text-[10px] font-mono-num text-sky-200/90 truncate">
                {localStats.completedQuests > 0
                  ? `${localStats.completedQuests} Quests Tracked`
                  : ''}
              </div>
            </button>

            {/* 10. COMPENDIUM WIKI — Right-Side Tall Double-Pinned Dossier */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => onSelectTool('wiki')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectTool('wiki');
                }
              }}
              onMouseEnter={() => setHoveredCard('wiki')}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard('wiki')}
              onBlur={() => setHoveredCard(null)}
              style={{
                left: '70.5%',
                top: '32.5%',
                width: '26%',
                height: '60%',
                transformOrigin: '50% 3%',
                transform: hoveredCard === 'wiki' ? 'rotate(0deg) scale(1.018)' : 'rotate(0.85deg)',
                zIndex: hoveredCard === 'wiki' ? 30 : 12,
              }}
              className={`group absolute text-left rounded-md p-2 transition-all duration-200 cursor-pointer bg-[#e6dfd1]/10 border-2 border-[#e2d6be]/45 ${cardRingClass(
                'wiki'
              )}`}
            >
              <div className="relative w-full h-full rounded-[3px] overflow-hidden bg-gradient-to-b from-[#171b2a] via-[#111521] to-[#0a0d14] flex flex-col justify-between p-4 pt-6">
                <img
                  src="./assets/events/T_ActivityUI_WantedPoster.png"
                  alt=""
                  className="pointer-events-none absolute right-0 top-0 w-full h-[55%] object-cover object-center opacity-22 group-hover:opacity-32 transition duration-300"
                  style={{
                    maskImage: 'linear-gradient(to bottom, black 35%, transparent 100%)',
                    WebkitMaskImage: 'linear-gradient(to bottom, black 35%, transparent 100%)',
                  }}
                />
                <div className="relative z-10">
                  <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-[#f3d99d]">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-black/60 border border-[#d4af68]/45">
                      <BookOpen className="w-3 h-3" /> Master Archive
                    </span>
                    <ArrowUpRight className="w-4 h-4 opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
                  </div>

                  <div className="font-display text-xl font-bold text-white group-hover:text-[#f3d99d] transition mt-3">
                    Compendium Wiki
                  </div>
                  <p className="text-xs text-slate-300/85 leading-relaxed mt-1">
                    Full Silvernia database: characters, interactive 3D models, Motives, gear sets,
                    enemies, story scripts &amp; items.
                  </p>

                  {/* Live database count chips */}
                  <div className="grid grid-cols-2 gap-1.5 mt-3.5 text-[10.5px] font-mono-num">
                    <div className="rounded bg-black/45 border border-white/10 px-2 py-1.5">
                      <div className="text-[#f3d99d] font-bold">{model3dCount} / {charactersCount}</div>
                      <div className="text-slate-400 text-[9.5px]">3D Char Models</div>
                    </div>
                    <div className="rounded bg-black/45 border border-white/10 px-2 py-1.5">
                      <div className="text-purple-300 font-bold">{motivesCount}</div>
                      <div className="text-slate-400 text-[9.5px]">Motives &amp; Gear</div>
                    </div>
                    <div className="rounded bg-black/45 border border-white/10 px-2 py-1.5">
                      <div className="text-rose-300 font-bold">{enemiesCount}</div>
                      <div className="text-slate-400 text-[9.5px]">Enemy Profiles</div>
                    </div>
                    <div className="rounded bg-black/45 border border-white/10 px-2 py-1.5">
                      <div className="text-emerald-300 font-bold">Full</div>
                      <div className="text-slate-400 text-[9.5px]">Story &amp; Items</div>
                    </div>
                  </div>
                </div>

                {/* Quick Jump Stamped Tabs inside Wiki Dossier */}
                <div className="relative z-10 pt-3 border-t border-white/10">
                  <div className="text-[9.5px] font-mono-num uppercase tracking-wider text-slate-400 mb-1.5">
                    Quick Open Archive
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['characters', 'Characters'],
                        ['story', 'Story Scripts'],
                        ['motives', 'Motives'],
                        ['items', 'Items'],
                        ['enemies', 'Enemies'],
                      ] as [WikiSection, string][]
                    ).map(([sec, label]) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenWikiSection(sec);
                        }}
                        className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#d4af68]/15 hover:bg-[#d4af68]/32 text-[#f3d99d] border border-[#d4af68]/40 transition"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* =================================================================
              MOBILE / TABLET RESPONSIVE PINNED BOARD (< lg)
             ================================================================= */}
          <div className="lg:hidden p-3.5 sm:p-5 space-y-3.5">
            {/* Hero Map Evidence Print */}
            <button
              type="button"
              onClick={() => onSelectTool('map')}
              className="relative w-full text-left rounded-lg p-1.5 bg-[#e6dfd1]/10 border-2 border-[#f3d99d]/50 shadow-xl"
            >
              <BrassPin className="absolute -top-2 left-1/2 -translate-x-1/2 z-20" active />
              <div className="relative rounded overflow-hidden bg-[#0a0d14] p-4 pt-5 min-h-[145px] flex flex-col justify-between">
                <img
                  src="./assets/map/overview.webp"
                  alt="Silvernia Map"
                  className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-45"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090b10] via-[#090b10]/60 to-[#090b10]/25" />
                <div className="relative z-10 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/70 border border-[#d4af68]/45 text-[10px] font-mono-num uppercase text-[#f3d99d]">
                    <MapIcon className="w-3 h-3" /> Central Evidence
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/45 text-[10px] font-mono-num text-sky-200">
                    2D &middot; 3D
                  </span>
                </div>
                <div className="relative z-10 mt-6">
                  <div className="font-display text-lg font-bold text-white">
                    Interactive Silvernia Map
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5">
                    {localStats.foundPins > 0
                      ? `${localStats.foundPins.toLocaleString()} / 4,568+ pins found`
                      : '4,568+ pins across Surface, Sewers & 3D City'}
                  </div>
                </div>
              </div>
            </button>

            {/* Remaining 8 Tools + Cloud Sync in tactile 2-column pinned grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  id: 'calculator' as const,
                  tag: 'Suspect Sim',
                  title: 'Damage Calculator',
                  desc: `${activeCharacter.name} Lv.${activeBuild.charLevel} · Full stats & rotation DPS`,
                  icon: Calculator,
                  tone: 'border-[#d4af68]/45 bg-gradient-to-br from-[#191e2e] to-[#0f131d]',
                },
                {
                  id: 'wiki' as const,
                  tag: 'Master Archive',
                  title: 'Compendium Wiki',
                  desc: `${model3dCount} 3D models, story dialogue, Motives, enemies & items`,
                  icon: BookOpen,
                  tone: 'border-[#e2d6be]/40 bg-gradient-to-br from-[#1a1f30] to-[#0f131d]',
                },
                {
                  id: 'pulls' as const,
                  tag: 'Exhibit A',
                  title: 'Pull Tracker',
                  desc:
                    localStats.totalPulls > 0
                      ? `${localStats.totalPulls.toLocaleString()} pulls logged · Pity & luck stats`
                      : 'Pity counters, 50/50 stats & banner analytics',
                  icon: Sparkles,
                  tone: 'border-amber-400/40 bg-gradient-to-br from-[#1e1b17] to-[#10131d]',
                },
                {
                  id: 'calendar' as const,
                  tag: `${liveCalendarSummary.liveCount} Active Now`,
                  title: 'Version Calendar',
                  desc: liveCalendarSummary.soonestLeft
                    ? `Next banner/event ends in ${liveCalendarSummary.soonestLeft}`
                    : 'Banners, events & Reactor Crystal timeline',
                  icon: CalendarDays,
                  tone: 'border-[#d4af68]/50 bg-gradient-to-br from-[#241d12] to-[#12100c]',
                },
                {
                  id: 'planner' as const,
                  tag: 'Field Notes',
                  title: 'Ascension Planner',
                  desc:
                    localStats.plannerQueue > 0
                      ? `${localStats.plannerQueue} upgrade plans queued`
                      : 'Materials, synthesis & farming routes',
                  icon: Hammer,
                  tone: 'border-sky-400/35 bg-gradient-to-br from-[#141c2b] to-[#0e121c]',
                },
                {
                  id: 'buildcard' as const,
                  tag: 'Dossier Card',
                  title: 'Build Cards',
                  desc: 'Shareable PNG showcase cards with non-combat stats',
                  icon: ImageIcon,
                  tone: 'border-slate-300/25 bg-gradient-to-br from-[#1b2030] to-[#10131e]',
                },
                {
                  id: 'gambit' as const,
                  tag: 'Side Case',
                  title: 'Scarlet Gambit',
                  desc: 'Hand scorer, Joker combos & optimal play advisor',
                  icon: Spade,
                  tone: 'border-[#d4af68]/45 bg-gradient-to-br from-[#221a12] to-[#120f0b]',
                },
                {
                  id: 'codes' as const,
                  tag: `${codeSummary.activeCount} Live`,
                  title: 'Redeem Codes',
                  desc:
                    codeSummary.unclaimedCount > 0
                      ? `${codeSummary.unclaimedCount} unclaimed active gift codes`
                      : 'Active Silver Palace gift codes & links',
                  icon: Gift,
                  tone: 'border-emerald-400/35 bg-gradient-to-br from-[#13201c] to-[#0e131b]',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTool(item.id)}
                    className={`relative text-left rounded-lg p-3.5 pt-4 border shadow-lg transition active:scale-[0.99] ${item.tone}`}
                  >
                    <BrassPin className="absolute -top-2 left-1/2 -translate-x-1/2" />
                    <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-[#e6c88a]">
                      <span className="inline-flex items-center gap-1">
                        <Icon className="w-3 h-3" /> {item.tag}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 opacity-60" />
                    </div>
                    <div className="font-display text-base font-bold text-slate-100 mt-1">
                      {item.title}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5 leading-snug">{item.desc}</p>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onOpenCloudSync}
              className="relative w-full text-left rounded-lg p-3.5 border border-sky-400/35 bg-sky-500/10 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5">
                <Cloud className="w-4 h-4 text-sky-300 shrink-0" />
                <div>
                  <div className="font-display text-sm font-bold text-slate-100">Cloud Sync</div>
                  <div className="text-[11px] text-slate-400">
                    Sync builds, pulls, map pins &amp; quests across devices
                  </div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-sky-300 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
