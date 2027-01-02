import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Dices,
  Layers,
  MapPin,
  MessageSquareText,
  Package,
  ScrollText,
  Search,
  Share2,
  Shield,
  Skull,
  Sparkles,
  Sword,
  Users,
  X,
} from 'lucide-react';
import rawQuestsData from '../data/quests.json';
import type {
  CharacterDef,
  ElementDef,
  EnemyDef,
  EpiphanyDef,
  GameMeta,
  MotiveDef,
  SubSuitDef,
} from '../types';
import {
  STAT_LABELS,
  formatRawStatValue,
  getCharLevelScale,
  getEnemyDefAtLevel,
  getEnemyHpAtLevel,
  getMotiveLevelScale,
  getSubEquipmentPieceStats,
} from '../engine/damageCalculator';
import {
  CHARACTER_RECOMMENDATIONS,
  getBestCharsForEpiphany,
  getBestCharsForMotive,
  getBestCharsForSuit,
  type GearBestOnEntry,
} from '../data/wikiRecommendations';
import { IconDropdown, type IconDropdownOption } from './IconDropdown';
import { ITEMS_DATA, WikiItemsSection } from './WikiItemsSection';
import { QuestDialogueReader } from './QuestDialogueReader';
import { CHAR_3D_MODELS } from '../data/char3dManifest';
import {
  ENCHANT_POOLS_DATA,
  EnchantPoolOddsPanel,
  getEnchantPoolBadgeMeta,
  getPityPoolSummaryTooltip,
} from './EnchantPoolOddsPanel';

const CharacterModel3DViewer = lazy(() =>
  import('./CharacterModel3DViewer').then((m) => ({ default: m.CharacterModel3DViewer }))
);

export type WikiSection =
  | 'characters'
  | 'motives'
  | 'epiphanies'
  | 'suits'
  | 'enemies'
  | 'quests'
  | 'story'
  | 'items';
export type WikiCharTab = 'bis' | 'skills' | 'methods' | 'constellations' | 'model3d';

export interface WikiFocusTarget {
  section: WikiSection;
  itemId?: number;
  charTab?: WikiCharTab;
  nonce: number;
}

interface QuestCategoryDef {
  id: string;
  name: string;
  group: 'Story & Quests' | 'World Exploration';
  color: string;
  desc: string;
  count: number;
}

interface QuestItemDef {
  id: number;
  name: string;
  rarity: number;
  icon: string;
}

interface QuestEntryDef {
  id: number;
  source: 'main' | 'poi';
  cat: string;
  name: string;
  subhead: string;
  chapter: string;
  area: string;
  desc: string;
  objectives: string[];
  rewards: { id: number; qty: number }[];
}

interface QuestsDataset {
  summary: {
    totalQuests: number;
    questsWithRewards: number;
    totalReactorCrystals: number;
    totalOunce: number;
    totalExp: number;
  };
  categories: QuestCategoryDef[];
  items: Record<string, QuestItemDef>;
  quests: QuestEntryDef[];
}

const QUESTS_DATA = rawQuestsData as unknown as QuestsDataset;
const QUEST_DONE_STORAGE_KEY = 'sp_wiki_completed_quests_v1';

function loadCompletedQuests(): Set<number> {
  try {
    const raw = localStorage.getItem(QUEST_DONE_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return new Set(arr.filter((x) => typeof x === 'number'));
  } catch {
    // ignore
  }
  return new Set();
}

interface Props {
  characters: CharacterDef[];
  motives: MotiveDef[];
  epiphanies: EpiphanyDef[];
  suits: SubSuitDef[];
  enemies: EnemyDef[];
  meta: GameMeta;
  focusTarget?: WikiFocusTarget | null;
  onJumpToMap?: (target: { category: string; pinId?: string }) => void;
  onOpenCharInCalc: (charId: number) => void;
  onApplyBisLoadoutInCalc: (
    charId: number,
    motiveId: number,
    epiphanyId: number,
    suitId: number
  ) => void;
  onEquipMotiveInCalc: (motiveId: number) => void;
  onEquipEpiphanyInCalc: (epiphanyId: number) => void;
  onEquipSuitInCalc: (suitId: number) => void;
  onOpenEnemyInCalc: (enemyId: number, level: number) => void;
}

const BRANCH_NAMES: Record<number, string> = {
  1: 'Basic Attack',
  2: 'Skill',
  3: 'Ultimate',
  4: 'Tactical Assault',
  5: 'Passive / Core',
};

const ELEMENT_TEXT_COLORS: Record<string, string> = {
  Ignis: '#fb923c',
  Glacies: '#38bdf8',
  Fulmen: '#facc15',
  Gravitas: '#c084fc',
  Radiatio: '#4ade80',
  Alba: '#e2e8f0',
  Ferrugo: '#f87171',
};

/** Unified rarity badge classes per DESIGN.md (5★ gold, 4★ purple, 3★ sky, 2★ emerald, 1★ slate) */
function rarityBadgeClass(rarity: number): string {
  switch (rarity) {
    case 5:
      return 'bg-amber-400/20 text-amber-300 border border-amber-400/40';
    case 4:
      return 'bg-purple-500/22 text-purple-200 border border-purple-400/45';
    case 3:
      return 'bg-sky-500/20 text-sky-200 border border-sky-400/40';
    case 2:
      return 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40';
    default:
      return 'bg-slate-500/20 text-slate-300 border border-slate-400/35';
  }
}

function rarityFilterButtonClass(rarity: number | null, active: boolean): string {
  if (!active) {
    return 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10 hover:text-slate-200';
  }
  if (rarity === null) {
    return 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50';
  }
  return rarityBadgeClass(rarity);
}

const INLINE_HIGHLIGHT_RE =
  /(\+?\d+(?:\.\d+)?%|\b\d+(?:\.\d+)?s\b|\b\d+(?:\.\d+)?\s*(?:stacks?|times|strikes?|points?|Energy)\b|\b(?:Ignis|Glacies|Fulmen|Gravitas|Radiatio|Alba|Ferrugo)(?:\s+DMG)?\b|\b(?:CRIT Rate|CRIT DMG|Resonance CRIT Multiplier|Resonance CRIT|Ultimate Charge Efficiency|Break Exploit|Break DMG|Max HP|ATK|DEF)\b)/g;

function renderHighlightedLine(text: string): React.ReactNode {
  const parts = text.split(INLINE_HIGHLIGHT_RE);
  return parts.map((part, i) => {
    if (!part) return null;
    // Element keyword
    const elemWord = part.split(' ')[0];
    if (ELEMENT_TEXT_COLORS[elemWord]) {
      return (
        <span key={i} className="font-semibold" style={{ color: ELEMENT_TEXT_COLORS[elemWord] }}>
          {part}
        </span>
      );
    }
    // Percentage or numeric duration/stacks
    if (/^\+?\d/.test(part)) {
      return (
        <span key={i} className="font-mono font-semibold text-amber-200">
          {part}
        </span>
      );
    }
    // Combat stat keyword
    if (
      /^(?:CRIT Rate|CRIT DMG|Resonance CRIT Multiplier|Resonance CRIT|Ultimate Charge Efficiency|Break Exploit|Break DMG|Max HP|ATK|DEF)$/.test(
        part
      )
    ) {
      return (
        <span key={i} className="font-semibold text-sky-200">
          {part}
        </span>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function isSkillSubHeading(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 42) return false;
  if (/[.!?,;:]$/.test(trimmed)) return false;
  if (/^\d/.test(trimmed)) return false;
  // Common multi-word or single-word section titles in Silver Palace skill texts
  if (
    /^(?:Basic Attack|Charged Attack|Parry Counter|Dodge Counter|Pursuit|Air Attack|Plunge|Tap|Hold|Tap Skill|Hold Skill|Passive|Enhanced|Special|Counter|Execute|Follow-up|Note)/i.test(
      trimmed
    )
  ) {
    return true;
  }
  const words = trimmed.split(/\s+/);
  return words.length <= 4 && words.every((w) => /^[A-Z][A-Za-z'-]*$/.test(w));
}

function isFlavorLine(line: string, idx: number, total: number): boolean {
  if (idx !== total - 1 || total < 2) return false;
  const trimmed = line.trim();
  // Flavor text usually doesn't contain numbers, %, DMG, Skill, Ultimate, or Attack mechanics
  return (
    trimmed.length >= 16 &&
    !/\d|%|DMG|ATK|DEF|HP|Skill|Ultimate|Basic Attack|Charged Attack|Tactical Assault|Ammunition|Stamina/i.test(
      trimmed
    )
  );
}

const FormattedSkillDesc: React.FC<{ text: string }> = ({ text }) => {
  const lines = useMemo(
    () =>
      (text || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    [text]
  );

  if (lines.length === 0) return null;

  return (
    <div className="space-y-1.5 text-[12.5px] leading-relaxed text-slate-300">
      {lines.map((line, idx) => {
        if (isSkillSubHeading(line)) {
          return (
            <div
              key={idx}
              className={`text-[11px] font-bold uppercase tracking-wider text-[#f3d99d] flex items-center gap-2 ${
                idx > 0 ? 'pt-2.5 mt-1 border-t border-white/8' : 'pt-0.5'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#d4af68] shrink-0" />
              <span>{line}</span>
            </div>
          );
        }
        if (isFlavorLine(line, idx, lines.length)) {
          return (
            <p
              key={idx}
              className="mt-2 pt-2 border-t border-white/8 text-[11.5px] italic text-slate-400/90 pl-2.5 border-l-2 border-l-[#d4af68]/35"
            >
              “{line}”
            </p>
          );
        }
        return (
          <p key={idx} className="text-slate-200/90">
            {renderHighlightedLine(line)}
          </p>
        );
      })}
    </div>
  );
};

const FormattedGameText: React.FC<{ text: string; className?: string }> = ({
  text,
  className = 'text-xs text-slate-200/90 leading-relaxed',
}) => {
  if (!text) return null;
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    <div className={`space-y-1 ${className}`}>
      {lines.map((l, idx) => (
        <p key={idx}>{renderHighlightedLine(l)}</p>
      ))}
    </div>
  );
};

function statLabel(key: string): string {
  return STAT_LABELS[key] || key;
}

function fmtPct(v: number): string {
  const n = Math.round(v * 1000) / 10;
  return `${n}%`;
}

/**
 * Skill method scales in characters.json are decimal multipliers (e.g. 0.1992 = 19.92%, 2.70 = 270%).
 */
function fmtSkillMv(scaleDecimal: number, flatAdd = 0, sourceAttr = 'Causer_ATK'): string {
  const pct = scaleDecimal * 100;
  const pctStr =
    pct === 0
      ? ''
      : Math.abs(pct - Math.round(pct)) < 0.005
      ? `${Math.round(pct)}%`
      : `${pct.toFixed(2).replace(/0$/, '')}%`;

  const statTag =
    sourceAttr === 'Causer_MAXHP'
      ? ' HP'
      : sourceAttr === 'Causer_DEF'
      ? ' DEF'
      : '';

  if (pctStr && flatAdd > 0) {
    return `${pctStr}${statTag} + ${Math.round(flatAdd)}`;
  }
  if (pctStr) return `${pctStr}${statTag}`;
  if (flatAdd > 0) return `${Math.round(flatAdd)}`;
  return '—';
}

export const WikiView: React.FC<Props> = ({
  characters,
  motives,
  epiphanies,
  suits,
  enemies,
  meta,
  focusTarget,
  onJumpToMap,
  onOpenCharInCalc,
  onApplyBisLoadoutInCalc,
  onEquipMotiveInCalc,
  onEquipEpiphanyInCalc,
  onEquipSuitInCalc,
  onOpenEnemyInCalc,
}) => {
  const [section, setSection] = useState<WikiSection>('characters');
  const [query, setQuery] = useState('');
  const [copiedShareKey, setCopiedShareKey] = useState<string | null>(null);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);

  // Characters state
  const [charElemFilter, setCharElemFilter] = useState<number | null>(null);
  const [charRarityFilter, setCharRarityFilter] = useState<number | null>(null);
  const [charIdentityFilter, setCharIdentityFilter] = useState<number | null>(null);
  const [selectedCharId, setSelectedCharId] = useState<number | null>(null);
  const [charInspectLv, setCharInspectLv] = useState<number>(80);
  const [charSkillLv, setCharSkillLv] = useState<number>(10);
  const [charDetailTab, setCharDetailTab] = useState<WikiCharTab>('bis');

  // Motives state
  const [motiveRarity, setMotiveRarity] = useState<number | null>(null);
  const [motiveIdentity, setMotiveIdentity] = useState<number | null>(null);
  const [motiveLv, setMotiveLv] = useState<number>(80);
  const [motiveRefine, setMotiveRefine] = useState<number>(1);

  // Epiphanies state (default to +0 Base so values match in-game base tooltips & community guides)
  const [epiphanyMainFilter, setEpiphanyMainFilter] = useState<string>('ALL');
  const [epiphanyPoolFilter, setEpiphanyPoolFilter] = useState<number | 'ALL'>('ALL');
  const [epiphanyRarity, setEpiphanyRarity] = useState<number>(5);
  const [epiphanyRefine, setEpiphanyRefine] = useState<number>(0);
  const [enchantPoolPanelOpen, setEnchantPoolPanelOpen] = useState<boolean>(false);
  const [selectedEnchantPoolId, setSelectedEnchantPoolId] = useState<number>(201);

  // Suits state
  const [suitRarity, setSuitRarity] = useState<number>(5);
  const [suitLevel, setSuitLevel] = useState<number>(60);
  const [suitRefine, setSuitRefine] = useState<number>(5);

  // Enemies state
  const [enemyTier, setEnemyTier] = useState<string>('ALL');
  const [enemyLv, setEnemyLv] = useState<number>(80);

  // Quests state
  const [questGroup, setQuestGroup] = useState<'ALL' | 'Story & Quests' | 'World Exploration'>('ALL');
  const [questCat, setQuestCat] = useState<string>('ALL');
  const [questRewardsOnly, setQuestRewardsOnly] = useState<boolean>(false);
  const [questHideDone, setQuestHideDone] = useState<boolean>(false);
  const [completedQuests, setCompletedQuests] = useState<Set<number>>(() => loadCompletedQuests());
  const [expandedQuestId, setExpandedQuestId] = useState<number | null>(null);
  const [questVisibleLimit, setQuestVisibleLimit] = useState<number>(60);

  // Items state
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);

  // Story & Dialogue Reader state
  const [selectedStoryQuestId, setSelectedStoryQuestId] = useState<number | null>(null);

  useEffect(() => {
    if (charDetailTab === 'model3d' && selectedCharId != null && !CHAR_3D_MODELS[selectedCharId]) {
      setCharDetailTab('bis');
    }
  }, [selectedCharId, charDetailTab]);

  useEffect(() => {
    try {
      localStorage.setItem(QUEST_DONE_STORAGE_KEY, JSON.stringify(Array.from(completedQuests)));
    } catch {
      // ignore
    }
  }, [completedQuests]);

  const toggleQuestDone = (qid: number) => {
    setCompletedQuests((prev) => {
      const next = new Set(prev);
      if (next.has(qid)) next.delete(qid);
      else next.add(qid);
      return next;
    });
  };

  // Build and copy a direct shareable URL (uses static /s/wiki/... oEmbed path in production)
  const copyWikiShareLink = (
    targetSection: WikiSection,
    itemId?: number,
    charTab?: WikiCharTab,
    feedbackKey?: string
  ) => {
    if (typeof window === 'undefined') return;
    const isLocalDev =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    let shareUrl: string;
    if (isLocalDev) {
      const url = new URL(window.location.href);
      url.searchParams.delete('pin');
      url.searchParams.set('wiki', targetSection);
      if (itemId != null) url.searchParams.set('id', String(itemId));
      else url.searchParams.delete('id');
      if (targetSection === 'characters' && itemId != null && charTab && charTab !== 'bis') {
        url.searchParams.set('tab', charTab);
      } else {
        url.searchParams.delete('tab');
      }
      url.hash = '#wiki';
      shareUrl = url.toString();
    } else {
      const parts = ['s', 'wiki', targetSection];
      if (itemId != null) {
        parts.push(String(itemId));
        if (targetSection === 'characters' && charTab && charTab !== 'bis') {
          parts.push(charTab);
        }
      }
      shareUrl = `${window.location.origin}/${parts.join('/')}/`;
    }
    navigator.clipboard?.writeText(shareUrl).catch(() => undefined);
    const key = feedbackKey ?? `${targetSection}:${itemId ?? 'page'}`;
    setCopiedShareKey(key);
    window.setTimeout(() => {
      setCopiedShareKey((cur) => (cur === key ? null : cur));
    }, 2000);
  };

  // Apply external shared URL focusTarget (?wiki=<section>&id=<id>&tab=<tab>#wiki)
  useEffect(() => {
    if (!focusTarget) return;
    const { section: targetSec, itemId, charTab } = focusTarget;
    setSection(targetSec);
    setQuery('');

    if (targetSec === 'characters') {
      setCharElemFilter(null);
      setCharRarityFilter(null);
      setCharIdentityFilter(null);
      setSelectedCharId(null);
      setSelectedItemId(null);
      if (itemId != null && characters.some((c) => c.id === itemId)) {
        setSelectedCharId(itemId);
        setCharDetailTab(charTab ?? 'bis');
      } else {
        setSelectedCharId(null);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSelectedCharId(null);
    if (targetSec === 'story') {
      setSelectedItemId(null);
      setSelectedStoryQuestId(itemId ?? null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSelectedStoryQuestId(null);
    if (targetSec === 'items') {
      if (itemId != null && ITEMS_DATA.items.some((it) => it.id === itemId)) {
        setSelectedItemId(itemId);
      } else {
        setSelectedItemId(null);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSelectedItemId(null);
    if (itemId == null) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Reset section-specific filters so the shared entry is always visible
    if (targetSec === 'motives') {
      setMotiveRarity(null);
      setMotiveIdentity(null);
    } else if (targetSec === 'epiphanies') {
      setEpiphanyMainFilter('ALL');
    } else if (targetSec === 'enemies') {
      setEnemyTier('ALL');
    } else if (targetSec === 'quests') {
      setQuestGroup('ALL');
      setQuestCat('ALL');
      setQuestRewardsOnly(false);
      setQuestHideDone(false);
      setExpandedQuestId(itemId);
      const qIdx = QUESTS_DATA.quests.findIndex((qu) => qu.id === itemId);
      if (qIdx >= 0) {
        setQuestVisibleLimit((prev) => Math.max(prev, qIdx + 12));
      }
    }

    const hlKey = `${targetSec}:${itemId}`;
    setHighlightedKey(hlKey);
    const scrollTimer = window.setTimeout(() => {
      const el = document.getElementById(`wiki-item-${targetSec}-${itemId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    const clearTimer = window.setTimeout(() => {
      setHighlightedKey((cur) => (cur === hlKey ? null : cur));
    }, 4500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusTarget, characters]);

  const q = query.trim().toLowerCase();

  // Fast lookups
  const charById = useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters]);
  const motiveById = useMemo(() => new Map(motives.map((m) => [m.id, m])), [motives]);
  const epiphanyById = useMemo(() => new Map(epiphanies.map((e) => [e.id, e])), [epiphanies]);
  const suitById = useMemo(() => new Map(suits.map((s) => [s.id, s])), [suits]);
  const elemByKey = useMemo(() => {
    const m = new Map<string, ElementDef>();
    for (const el of meta.elements) m.set(el.key, el);
    return m;
  }, [meta.elements]);
  const identityById = useMemo(
    () => new Map(meta.identities.map((id) => [id.id, id])),
    [meta.identities]
  );
  const roleDropdownOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      meta.identities.map((id) => ({
        value: id.id,
        label: id.name,
        icon: id.whiteIcon || id.icon,
      })),
    [meta.identities]
  );

  const jumpToCharacter = (cid: number, tab: 'bis' | 'skills' = 'bis') => {
    setSection('characters');
    setSelectedCharId(cid);
    setCharDetailTab(tab);
    setQuery('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderBestOnChips = (entries: GearBestOnEntry[]) => {
    if (entries.length === 0) return null;
    return (
      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/8">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-0.5">
          Best On:
        </span>
        {entries.map(({ charId, tier }) => {
          const ch = charById.get(charId);
          if (!ch) return null;
          return (
            <button
              key={`${charId}_${tier}`}
              type="button"
              onClick={() => jumpToCharacter(charId, 'bis')}
              title={`View ${ch.name}'s BiS Loadout`}
              className={`inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full text-[11px] font-medium border transition ${
                tier === 'BiS'
                  ? 'bg-[#d4af68]/18 border-[#d4af68]/50 text-[#f3d99d] hover:bg-[#d4af68]/30'
                  : 'bg-white/[0.04] border-white/12 text-slate-300 hover:bg-white/10'
              }`}
            >
              <img
                src={ch.headIcon}
                alt={ch.name}
                className="w-4 h-4 rounded-full object-cover shrink-0"
                loading="lazy"
              />
              <span>{ch.name}</span>
              <span
                className={`text-[9px] font-bold uppercase ${
                  tier === 'BiS' ? 'text-amber-300' : 'text-slate-400'
                }`}
              >
                {tier}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  // ---- Filtered Characters ----
  const filteredChars = useMemo(() => {
    return characters.filter((c) => {
      if (charElemFilter !== null && c.elementId !== charElemFilter) return false;
      if (charRarityFilter !== null && c.rarity !== charRarityFilter) return false;
      if (charIdentityFilter !== null && c.identityId !== charIdentityFilter) return false;
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.title.toLowerCase().includes(q) &&
        !c.elementName.toLowerCase().includes(q) &&
        !c.identityName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [characters, charElemFilter, charRarityFilter, charIdentityFilter, q]);

  const selectedChar = useMemo(
    () => (selectedCharId !== null ? charById.get(selectedCharId) ?? null : null),
    [charById, selectedCharId]
  );

  // ---- Filtered Motives ----
  const filteredMotives = useMemo(() => {
    return motives
      .filter((m) => {
        if (motiveRarity !== null && m.rarity !== motiveRarity) return false;
        if (motiveIdentity !== null && m.identityId !== motiveIdentity) return false;
        if (q) {
          const rDesc = m.refines[0]?.desc?.toLowerCase() || '';
          const rName = m.refines[0]?.name?.toLowerCase() || '';
          const sub = statLabel(m.subStatType).toLowerCase();
          const bestChars = getBestCharsForMotive(m.id)
            .map((e) => charById.get(e.charId)?.name.toLowerCase() || '')
            .join(' ');
          if (
            !m.name.toLowerCase().includes(q) &&
            !m.identityName.toLowerCase().includes(q) &&
            !sub.includes(q) &&
            !rName.includes(q) &&
            !rDesc.includes(q) &&
            !bestChars.includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.rarity - a.rarity || b.rawATK - a.rawATK);
  }, [motives, motiveRarity, motiveIdentity, q, charById]);

  // ---- Filtered Epiphanies ----
  const epiphanyMainAttrs = useMemo(() => {
    const s = new Set<string>();
    for (const e of epiphanies) {
      if (e.mainStat?.attr) s.add(e.mainStat.attr);
    }
    return Array.from(s);
  }, [epiphanies]);

  const filteredEpiphanies = useMemo(() => {
    return epiphanies.filter((e) => {
      if (epiphanyMainFilter !== 'ALL' && e.mainStat?.attr !== epiphanyMainFilter) return false;
      if (epiphanyPoolFilter !== 'ALL' && e.enchantPoolId !== epiphanyPoolFilter) return false;
      if (q) {
        const mLabel = statLabel(e.mainStat?.attr || '').toLowerCase();
        const sLabel = statLabel(e.subStat?.attr || '').toLowerCase();
        const poolMeta = getEnchantPoolBadgeMeta(e.enchantPoolId);
        const poolText = `${e.enchantPoolId ?? ''} ${poolMeta.name} ${poolMeta.shortName}`.toLowerCase();
        const bestChars = getBestCharsForEpiphany(e.id)
          .map((x) => charById.get(x.charId)?.name.toLowerCase() || '')
          .join(' ');
        if (
          !e.name.toLowerCase().includes(q) &&
          !e.desc.toLowerCase().includes(q) &&
          !mLabel.includes(q) &&
          !sLabel.includes(q) &&
          !poolText.includes(q) &&
          !bestChars.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [epiphanies, epiphanyMainFilter, epiphanyPoolFilter, q, charById]);

  const openEnchantPoolPanel = (poolId: number) => {
    setSelectedEnchantPoolId(poolId);
    setEnchantPoolPanelOpen(true);
    window.setTimeout(() => {
      const el = document.getElementById('wiki-enchant-pool-odds');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const jumpToEpiphanyCard = (epId: number) => {
    setEpiphanyMainFilter('ALL');
    setEpiphanyPoolFilter('ALL');
    setQuery('');
    const hlKey = `epiphanies:${epId}`;
    setHighlightedKey(hlKey);
    window.setTimeout(() => {
      const el = document.getElementById(`wiki-item-epiphanies-${epId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
    window.setTimeout(() => {
      setHighlightedKey((cur) => (cur === hlKey ? null : cur));
    }, 3500);
  };

  // ---- Filtered Suits ----
  const filteredSuits = useMemo(() => {
    return suits.filter((s) => {
      if (!q) return true;
      const pieceMatch = s.pieces.some(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          statLabel(p.subAttr).toLowerCase().includes(q)
      );
      const bestChars = getBestCharsForSuit(s.id)
        .map((x) => charById.get(x.charId)?.name.toLowerCase() || '')
        .join(' ');
      return (
        s.name.toLowerCase().includes(q) ||
        s.desc.toLowerCase().includes(q) ||
        pieceMatch ||
        bestChars.includes(q)
      );
    });
  }, [suits, q, charById]);

  // ---- Filtered Enemies ----
  const filteredEnemies = useMemo(() => {
    const tierOrder: Record<string, number> = { Boss: 0, Elite: 1, Normal: 2, Dummy: 3 };
    return enemies
      .filter((e) => {
        if (enemyTier !== 'ALL' && e.tier !== enemyTier) return false;
        if (
          q &&
          !e.name.toLowerCase().includes(q) &&
          !e.armorDesc.toLowerCase().includes(q) &&
          !e.tier.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          (tierOrder[a.tier] ?? 9) - (tierOrder[b.tier] ?? 9) || a.name.localeCompare(b.name)
      );
  }, [enemies, enemyTier, q]);

  const switchSection = (next: WikiSection) => {
    setSection(next);
    setQuery('');
    if (next !== 'characters') setSelectedCharId(null);
    if (next !== 'items') setSelectedItemId(null);
    if (next !== 'story') setSelectedStoryQuestId(null);
    if (next === 'quests') setQuestVisibleLimit(60);
  };

  // ---- Filtered Quests ----
  const questCatById = useMemo(
    () => new Map(QUESTS_DATA.categories.map((c) => [c.id, c])),
    []
  );

  const visibleQuestCats = useMemo(
    () =>
      questGroup === 'ALL'
        ? QUESTS_DATA.categories
        : QUESTS_DATA.categories.filter((c) => c.group === questGroup),
    [questGroup]
  );

  const filteredQuests = useMemo(() => {
    return QUESTS_DATA.quests.filter((qu) => {
      const cObj = questCatById.get(qu.cat);
      if (questGroup !== 'ALL' && cObj?.group !== questGroup) return false;
      if (questCat !== 'ALL' && qu.cat !== questCat) return false;
      if (questRewardsOnly && qu.rewards.length === 0) return false;
      if (questHideDone && completedQuests.has(qu.id)) return false;
      if (q) {
        const rewardNames = qu.rewards
          .map((rw) => QUESTS_DATA.items[String(rw.id)]?.name.toLowerCase() || '')
          .join(' ');
        const objText = qu.objectives.join(' ').toLowerCase();
        if (
          !qu.name.toLowerCase().includes(q) &&
          !qu.subhead.toLowerCase().includes(q) &&
          !qu.area.toLowerCase().includes(q) &&
          !qu.desc.toLowerCase().includes(q) &&
          !rewardNames.includes(q) &&
          !objText.includes(q) &&
          !(cObj && cObj.name.toLowerCase().includes(q))
        ) {
          return false;
        }
      }
      return true;
    });
  }, [questGroup, questCat, questRewardsOnly, questHideDone, completedQuests, q, questCatById]);

  const questTotals = useMemo(() => {
    let rc = 0;
    let ounce = 0;
    let exp = 0;
    let done = 0;
    for (let i = 0; i < filteredQuests.length; i++) {
      const qu = filteredQuests[i];
      if (completedQuests.has(qu.id)) done++;
      for (let j = 0; j < qu.rewards.length; j++) {
        const rw = qu.rewards[j];
        if (rw.id === 770002) rc += rw.qty;
        else if (rw.id === 1) ounce += rw.qty;
        else if (rw.id === 770004) exp += rw.qty;
      }
    }
    return { rc, ounce, exp, done };
  }, [filteredQuests, completedQuests]);

  const lv80CharScale = useMemo(() => getCharLevelScale(meta, 80, 6), [meta]);
  const motiveScale = useMemo(() => getMotiveLevelScale(meta, motiveLv), [meta, motiveLv]);

  return (
    <div className="space-y-4">
      {/* Header Banner + Section Tabs */}
      <section className="sp-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#d4af68]/15 border border-[#d4af68]/40 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5 text-[#f3d99d]" />
            </div>
            <div>
              <h1 className="font-display text-base sm:text-lg font-bold tracking-wide text-[#f3d99d]">
                SILVER PALACE COMPENDIUM
              </h1>
              <p className="text-xs text-slate-400">
                Game-verified Characters, BiS Loadouts, Motives, Epiphanies, Sub-Equipment Suits, Enemies, Quests, Story Dialogue &amp; Items
              </p>
            </div>
          </div>

          {/* Search Bar + Share Current Page */}
          <div className="flex items-center gap-2 w-full md:w-auto">
            {section !== 'story' && (
              <div className="relative flex-1 md:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Search ${section}, stats, or character names...`}
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-white/[0.05] border border-white/10 focus:border-[#d4af68]/60 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() =>
                copyWikiShareLink(
                  section,
                  section === 'characters' && selectedCharId != null
                    ? selectedCharId
                    : section === 'items' && selectedItemId != null
                    ? selectedItemId
                    : section === 'story' && selectedStoryQuestId != null
                    ? selectedStoryQuestId
                    : undefined,
                  section === 'characters' && selectedCharId != null ? charDetailTab : undefined,
                  'header'
                )
              }
              title="Copy shareable link to this Wiki page"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition shrink-0 ${
                copiedShareKey === 'header'
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                  : 'bg-white/[0.05] hover:bg-sky-500/15 text-slate-200 hover:text-sky-200 border-white/12 hover:border-sky-400/45'
              }`}
            >
              {copiedShareKey === 'header' ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : (
                <Share2 className="w-3.5 h-3.5 text-sky-300" />
              )}
              <span>{copiedShareKey === 'header' ? 'Link Copied!' : 'Share'}</span>
            </button>
          </div>
        </div>

        {/* 6 Wiki Category Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'characters', label: 'Characters', count: characters.length, icon: Users },
              { id: 'motives', label: 'Motives', count: motives.length, icon: Sword },
              { id: 'epiphanies', label: 'Epiphanies', count: epiphanies.length, icon: Sparkles },
              { id: 'suits', label: 'Sub-Equipment', count: suits.length, icon: Layers },
              { id: 'enemies', label: 'Enemies & Bosses', count: enemies.length, icon: Skull },
              {
                id: 'quests',
                label: 'Quests & Rewards',
                count: QUESTS_DATA.summary.totalQuests,
                icon: ScrollText,
              },
              {
                id: 'story',
                label: 'Story & Dialogue',
                count: 180,
                icon: MessageSquareText,
              },
              {
                id: 'items',
                label: 'Items',
                count: ITEMS_DATA.summary.totalItems,
                icon: Package,
              },
            ] as {
              id: WikiSection;
              label: string;
              count: number;
              icon: React.ComponentType<{ className?: string }>;
            }[]
          ).map(({ id, label, count, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => switchSection(id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                section === id
                  ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50 shadow-sm'
                  : 'bg-white/[0.04] text-slate-400 border-white/10 hover:bg-white/10 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-md bg-black/30 text-slate-300">
                {count}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* ======================== 1. CHARACTERS ======================== */}
      {section === 'characters' && !selectedChar && (
        <section className="space-y-3">
          {/* Filters */}
          <div className="sp-panel rounded-2xl p-3.5 flex flex-wrap items-center gap-2 justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCharElemFilter(null)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                  charElemFilter === null
                    ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                    : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10'
                }`}
              >
                All Elements
              </button>
              {meta.elements.map((el) => (
                <button
                  key={el.id}
                  type="button"
                  onClick={() => setCharElemFilter(charElemFilter === el.id ? null : el.id)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border transition ${
                    charElemFilter === el.id
                      ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                      : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10 hover:text-slate-200'
                  }`}
                >
                  <img src={el.icon} alt="" className="w-4 h-4 object-contain" />
                  <span className="hidden sm:inline">{el.name}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[null, 5, 4].map((r) => (
                <button
                  key={String(r)}
                  type="button"
                  onClick={() => setCharRarityFilter(r)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${rarityFilterButtonClass(
                    r,
                    charRarityFilter === r
                  )}`}
                >
                  {r === null ? 'All ★' : `${r}★`}
                </button>
              ))}

              <div className="w-40">
                <IconDropdown
                  options={roleDropdownOptions}
                  value={charIdentityFilter}
                  onChange={setCharIdentityFilter}
                  placeholder="All Roles"
                  allowEmpty
                  emptyLabel="All Roles"
                  searchPlaceholder="Filter roles..."
                />
              </div>
            </div>
          </div>

          {/* Character Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredChars.map((c) => {
              const hp80 = Math.floor((c.baseStats.MAXHP * lv80CharScale.hp) / 10000);
              const atk80 = Math.floor((c.baseStats.ATK * lv80CharScale.atk) / 10000);
              const def80 = Math.floor((c.baseStats.DEF * lv80CharScale.def) / 10000);
              const rec = CHARACTER_RECOMMENDATIONS[c.id];
              const bisMot = rec ? motiveById.get(rec.bisMotiveId) : null;
              const bisEp = rec ? epiphanyById.get(rec.bisEpiphanyId) : null;

              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCharId(c.id);
                    setCharDetailTab('bis');
                  }}
                  className="sp-panel rounded-2xl p-3.5 text-left hover:border-[#d4af68]/50 transition group flex flex-col gap-3"
                >
                  <div className="flex items-center gap-3">
                    <div className="relative w-16 h-16 rounded-xl overflow-hidden border border-white/15 bg-[#0c1018] shrink-0">
                      <img
                        src={c.headIcon}
                        alt={c.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                        loading="lazy"
                      />
                      <img
                        src={c.elementIcon}
                        alt={c.elementName}
                        className="w-5 h-5 absolute top-1 left-1 drop-shadow"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm text-slate-100 truncate group-hover:text-[#f3d99d] transition">
                          {c.name}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${rarityBadgeClass(
                            c.rarity
                          )}`}
                        >
                          {c.rarity}★
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">
                        {rec?.roleTag || c.title || c.code}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/5 border border-white/10"
                          style={{ color: ELEMENT_TEXT_COLORS[c.elementName] || c.elementColor }}
                        >
                          <img src={c.elementIcon} alt="" className="w-3.5 h-3.5 object-contain" />
                          <span>{c.elementName}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] text-slate-200 px-1.5 py-0.5 rounded bg-white/5 border border-white/10">
                          {identityById.get(c.identityId) && (
                            <img
                              src={
                                identityById.get(c.identityId)!.whiteIcon ||
                                identityById.get(c.identityId)!.icon
                              }
                              alt=""
                              className="w-3.5 h-3.5 object-contain opacity-90"
                            />
                          )}
                          <span>{c.identityName}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quick BiS Preview Strip */}
                  {(bisMot || bisEp) && (
                    <div className="flex items-center gap-2 rounded-xl bg-black/25 border border-white/8 px-2.5 py-1.5 text-[10px]">
                      {bisMot && (
                        <div className="flex items-center gap-1.5 min-w-0 flex-1" title={`BiS Motive: ${bisMot.name}`}>
                          <img src={bisMot.icon} alt="" className="w-5 h-5 object-contain shrink-0" loading="lazy" />
                          <span className="text-slate-300 truncate">{bisMot.name.replace(/^The\s+|\s+Mystery$/g, '')}</span>
                        </div>
                      )}
                      {bisMot && bisEp && <span className="text-slate-600">·</span>}
                      {bisEp && (
                        <div className="flex items-center gap-1.5 min-w-0 flex-1" title={`BiS Epiphany: ${bisEp.name}`}>
                          <img src={bisEp.icon} alt="" className="w-5 h-5 object-contain shrink-0" loading="lazy" />
                          <span className="text-[#f3d99d] truncate">{bisEp.name}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Lv.80 Base Stats Strip */}
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="rounded-lg bg-black/25 border border-white/5 py-1.5 px-1">
                      <div className="text-[9px] uppercase text-slate-500">Lv.80 HP</div>
                      <div className="text-xs font-mono font-semibold text-emerald-300">
                        {hp80.toLocaleString()}
                      </div>
                    </div>
                    <div className="rounded-lg bg-black/25 border border-white/5 py-1.5 px-1">
                      <div className="text-[9px] uppercase text-slate-500">Lv.80 ATK</div>
                      <div className="text-xs font-mono font-semibold text-amber-200">
                        {atk80.toLocaleString()}
                      </div>
                    </div>
                    <div className="rounded-lg bg-black/25 border border-white/5 py-1.5 px-1">
                      <div className="text-[9px] uppercase text-slate-500">Lv.80 DEF</div>
                      <div className="text-xs font-mono font-semibold text-sky-300">
                        {def80.toLocaleString()}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* ======================== CHARACTER DETAIL INSPECTOR ======================== */}
      {section === 'characters' && selectedChar && (() => {
        const scale = getCharLevelScale(meta, charInspectLv);
        const hp = Math.floor((selectedChar.baseStats.MAXHP * scale.hp) / 10000);
        const atk = Math.floor((selectedChar.baseStats.ATK * scale.atk) / 10000);
        const def = Math.floor((selectedChar.baseStats.DEF * scale.def) / 10000);
        const critRate = (selectedChar.baseStats.ATK_CriticalChance || 500) / 100;
        const critDmg = (selectedChar.baseStats.ATK_CriticalDamage || 5000) / 100;
        const abnCritRate = (selectedChar.baseStats.ATK_Abn_CriticalChance || 500) / 100;
        const abnCritDmg = (selectedChar.baseStats.ATK_Abn_CriticalDamage || 5000) / 100;
        const breakExploit = selectedChar.baseStats.ATK_Pursue_BreakDEF || 0;
        const nonBreakDmg = (selectedChar.baseStats.ATK_NonBreakDamage || 0) / 100;
        const rec = CHARACTER_RECOMMENDATIONS[selectedChar.id];
        const bisMotive = rec ? motiveById.get(rec.bisMotiveId) : null;
        const bisEpiphany = rec ? epiphanyById.get(rec.bisEpiphanyId) : null;
        const bisSuit = rec ? suitById.get(rec.bisSuitId) : null;

        // Group talent nodes by branch
        const branches = new Map<number, typeof selectedChar.talentNodes>();
        for (const n of selectedChar.talentNodes || []) {
          const arr = branches.get(n.branch) || [];
          arr.push(n);
          branches.set(n.branch, arr);
        }

        return (
          <section className="space-y-4">
            {/* Top Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSelectedCharId(null)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Characters
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    copyWikiShareLink(
                      'characters',
                      selectedChar.id,
                      charDetailTab,
                      `char-detail:${selectedChar.id}`
                    )
                  }
                  title={`Copy shareable link to ${selectedChar.name}'s page`}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                    copiedShareKey === `char-detail:${selectedChar.id}`
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                      : 'bg-white/[0.05] hover:bg-sky-500/15 text-slate-200 hover:text-sky-200 border-white/12 hover:border-sky-400/45'
                  }`}
                >
                  {copiedShareKey === `char-detail:${selectedChar.id}` ? (
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5 text-sky-300" />
                  )}
                  <span>
                    {copiedShareKey === `char-detail:${selectedChar.id}` ? 'Link Copied!' : 'Share'}
                  </span>
                </button>
                {rec && (
                  <button
                    type="button"
                    onClick={() =>
                      onApplyBisLoadoutInCalc(
                        selectedChar.id,
                        rec.bisMotiveId,
                        rec.bisEpiphanyId,
                        rec.bisSuitId
                      )
                    }
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/32 text-emerald-200 border border-emerald-400/45 transition"
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>Load Full BiS in Calculator</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenCharInCalc(selectedChar.id)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#d4af68]/22 hover:bg-[#d4af68]/35 text-[#f3d99d] border border-[#d4af68]/50 transition"
                >
                  <span>Open in Calculator</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Hero Profile Card */}
            <div className="sp-panel rounded-2xl p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col items-center gap-4">
                <div className="relative w-36 h-36 sm:w-44 sm:h-44 rounded-2xl overflow-hidden border border-[#d4af68]/40 bg-[#0b0f18] shrink-0">
                  <img
                    src={selectedChar.bustIcon || selectedChar.headIcon}
                    alt={selectedChar.name}
                    className="w-full h-full object-cover"
                  />
                  <img
                    src={selectedChar.elementIcon}
                    alt={selectedChar.elementName}
                    className="w-7 h-7 absolute top-2 left-2 drop-shadow-lg"
                  />
                </div>
                <div className="text-center sm:text-left lg:text-center space-y-1.5">
                  <div className="flex items-center justify-center sm:justify-start lg:justify-center gap-2">
                    <h2 className="font-display text-xl font-bold text-white">
                      {selectedChar.name}
                    </h2>
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded ${rarityBadgeClass(
                        selectedChar.rarity
                      )}`}
                    >
                      {selectedChar.rarity}★
                    </span>
                  </div>
                  {(rec?.roleTag || selectedChar.title) && (
                    <p className="text-xs text-[#e6c88a] font-medium">
                      {rec?.roleTag || selectedChar.title}
                    </p>
                  )}
                  <div className="flex items-center justify-center sm:justify-start lg:justify-center gap-2 pt-1 flex-wrap">
                    <span
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-white/5 border border-white/10"
                      style={{
                        color:
                          ELEMENT_TEXT_COLORS[selectedChar.elementName] ||
                          selectedChar.elementColor,
                      }}
                    >
                      <img
                        src={selectedChar.elementIcon}
                        alt=""
                        className="w-4 h-4 object-contain"
                      />
                      <span>{selectedChar.elementName}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-200 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
                      {identityById.get(selectedChar.identityId) && (
                        <img
                          src={
                            identityById.get(selectedChar.identityId)!.whiteIcon ||
                            identityById.get(selectedChar.identityId)!.icon
                          }
                          alt=""
                          className="w-4 h-4 object-contain opacity-90"
                        />
                      )}
                      <span>{selectedChar.identityName}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Base Stats + Level Slider */}
              <div className="lg:col-span-8 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#e6c88a]">
                    Base Stats at Level {charInspectLv}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[1, 20, 40, 60, 70, 80].map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => setCharInspectLv(lv)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border transition ${
                          charInspectLv === lv
                            ? 'bg-[#d4af68]/25 text-[#f3d99d] border-[#d4af68]/50'
                            : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
                        }`}
                      >
                        Lv.{lv}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="range"
                  min={1}
                  max={80}
                  value={charInspectLv}
                  onChange={(e) => setCharInspectLv(Number(e.target.value))}
                  className="w-full accent-[#d4af68]"
                />

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                    <div className="text-[10px] uppercase text-slate-400">Base HP</div>
                    <div className="text-lg font-mono font-bold text-emerald-300 mt-0.5">
                      {hp.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                    <div className="text-[10px] uppercase text-slate-400">Base ATK</div>
                    <div className="text-lg font-mono font-bold text-amber-200 mt-0.5">
                      {atk.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                    <div className="text-[10px] uppercase text-slate-400">Base DEF</div>
                    <div className="text-lg font-mono font-bold text-sky-300 mt-0.5">
                      {def.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                    <div className="text-[10px] uppercase text-slate-400">CR / CDMG</div>
                    <div className="text-sm font-mono font-bold text-slate-100 mt-1">
                      {critRate.toFixed(1)}% / {critDmg.toFixed(0)}%
                    </div>
                    <div className="text-[10px] font-mono text-violet-300 mt-0.5">
                      Res {abnCritRate.toFixed(1)}% / {abnCritDmg.toFixed(0)}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-black/25 border border-white/8 p-2.5">
                    <div className="text-[10px] uppercase text-slate-500">Break Exploit</div>
                    <div className="text-sm font-mono font-semibold text-purple-300 mt-0.5">
                      {breakExploit}
                    </div>
                  </div>
                  <div className="rounded-xl bg-black/25 border border-white/8 p-2.5">
                    <div className="text-[10px] uppercase text-slate-500">Unstunned Break DMG</div>
                    <div className="text-sm font-mono font-semibold text-slate-200 mt-0.5">
                      +{nonBreakDmg.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-black/25 border border-white/8 p-2.5">
                    <div className="text-[10px] uppercase text-slate-500">Method Nodes</div>
                    <div className="text-sm font-mono font-semibold text-[#f3d99d] mt-0.5">
                      {selectedChar.talentNodeCount} nodes
                    </div>
                  </div>
                  <div className="rounded-xl bg-black/25 border border-white/8 p-2.5">
                    <div className="text-[10px] uppercase text-slate-500">Skills / Kits</div>
                    <div className="text-sm font-mono font-semibold text-slate-200 mt-0.5">
                      {selectedChar.skills.length} skills
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Sub-tabs: BiS Loadout | Skills | Methods | Constellations */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'bis', label: 'BiS Loadout & Gear' },
                    { id: 'skills', label: `Skills & Multipliers (${selectedChar.skills.length})` },
                    { id: 'methods', label: `Character Methods (${selectedChar.talentNodeCount})` },
                    { id: 'constellations', label: `Constellations (${selectedChar.constellations.length})` },
                    ...(CHAR_3D_MODELS[selectedChar.id]
                      ? [{ id: 'model3d' as const, label: '3D Model (Beta)' }]
                      : []),
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCharDetailTab(t.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      charDetailTab === t.id
                        ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                        : 'bg-white/5 text-slate-400 border-white/10 hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {charDetailTab === 'skills' && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400">Skill Level:</span>
                  {[1, 6, 10, 15].map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setCharSkillLv(lv)}
                      className={`px-2 py-0.5 rounded-md font-mono font-semibold border transition ${
                        charSkillLv === lv
                          ? 'bg-[#d4af68]/25 text-[#f3d99d] border-[#d4af68]/50'
                          : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
                      }`}
                    >
                      Lv.{lv}
                    </button>
                  ))}
                  <input
                    type="range"
                    min={1}
                    max={15}
                    value={charSkillLv}
                    onChange={(e) => setCharSkillLv(Number(e.target.value))}
                    className="w-24 accent-[#d4af68]"
                  />
                  <span className="font-mono text-[#f3d99d] w-10">Lv.{charSkillLv}</span>
                </div>
              )}
            </div>

            {/* BiS Loadout Tab */}
            {charDetailTab === 'bis' && rec && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {/* BiS Motive */}
                <div className="sp-panel rounded-2xl p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                      <Sword className="w-3.5 h-3.5" /> BiS Motive (Weapon)
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 border border-amber-400/40">
                      Best-in-Slot
                    </span>
                  </div>
                  {bisMotive && (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="w-14 h-14 rounded-xl bg-[#0c1018] border border-[#d4af68]/35 flex items-center justify-center shrink-0">
                          <img src={bisMotive.icon} alt={bisMotive.name} className="w-12 h-12 object-contain" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-white leading-snug">
                            {bisMotive.name}
                          </h3>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded ${rarityBadgeClass(
                                bisMotive.rarity
                              )}`}
                            >
                              {identityById.get(bisMotive.identityId) && (
                                <img
                                  src={
                                    identityById.get(bisMotive.identityId)!.whiteIcon ||
                                    identityById.get(bisMotive.identityId)!.icon
                                  }
                                  alt=""
                                  className="w-3 h-3 object-contain"
                                />
                              )}
                              <span>
                                {bisMotive.rarity}★ {bisMotive.identityName}
                              </span>
                            </span>
                            {bisMotive.subStatType && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/5 text-[#f3d99d]">
                                {statLabel(bisMotive.subStatType)}{' '}
                                {formatRawStatValue(bisMotive.subStatType, bisMotive.subStatValue)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/25 border border-white/8 p-2.5 flex-1">
                        <FormattedGameText text={rec.motiveNote} />
                      </div>
                      {rec.altMotiveIds.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                            Strong Alternatives
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {rec.altMotiveIds.map((id) => {
                              const am = motiveById.get(id);
                              if (!am) return null;
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() => onEquipMotiveInCalc(id)}
                                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-[11px] text-slate-200 transition"
                                >
                                  <img src={am.icon} alt="" className="w-4 h-4 object-contain" />
                                  <span>{am.name}</span>
                                  <span
                                    className={`text-[10px] font-bold px-1 rounded ${rarityBadgeClass(
                                      am.rarity
                                    )}`}
                                  >
                                    {am.rarity}★
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onEquipMotiveInCalc(bisMotive.id)}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-semibold bg-[#d4af68]/18 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/40 transition"
                      >
                        <span>Equip Motive in Calculator</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>

                {/* BiS Epiphany */}
                <div className="sp-panel rounded-2xl p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> BiS Epiphany (Book)
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-400/20 text-purple-200 border border-purple-400/40">
                      Official + Meta
                    </span>
                  </div>
                  {bisEpiphany && (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="w-14 h-14 rounded-xl bg-[#0c1018] border border-purple-400/35 flex items-center justify-center shrink-0">
                          <img src={bisEpiphany.icon} alt={bisEpiphany.name} className="w-12 h-12 object-contain" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-white leading-snug">
                            {bisEpiphany.name}
                          </h3>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            {bisEpiphany.mainStat?.attr && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200">
                                {statLabel(bisEpiphany.mainStat.attr)}{' '}
                                {formatRawStatValue(
                                  bisEpiphany.mainStat.attr,
                                  bisEpiphany.mainStat.value
                                )}
                              </span>
                            )}
                            {bisEpiphany.subStat?.attr && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-200">
                                {statLabel(bisEpiphany.subStat.attr)}{' '}
                                {formatRawStatValue(
                                  bisEpiphany.subStat.attr,
                                  bisEpiphany.subStat.baseValue
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/25 border border-white/8 p-2.5 flex-1">
                        <FormattedGameText text={rec.epiphanyNote} />
                      </div>
                      {rec.altEpiphanyIds.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                            Alternative Epiphanies
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {rec.altEpiphanyIds.map((id) => {
                              const ae = epiphanyById.get(id);
                              if (!ae) return null;
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() => onEquipEpiphanyInCalc(id)}
                                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-[11px] text-slate-200 transition"
                                >
                                  <img src={ae.icon} alt="" className="w-4 h-4 object-contain" />
                                  <span>{ae.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onEquipEpiphanyInCalc(bisEpiphany.id)}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-semibold bg-[#d4af68]/18 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/40 transition"
                      >
                        <span>Equip Epiphany in Calculator</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>

                {/* BiS 4pc Sub-Equipment Suit */}
                <div className="sp-panel rounded-2xl p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" /> BiS 4pc Sub-Equipment
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-400/20 text-sky-200 border border-sky-400/40">
                      4-Piece Set
                    </span>
                  </div>
                  {bisSuit && (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="w-14 h-14 rounded-xl bg-[#0c1018] border border-sky-400/35 flex items-center justify-center shrink-0">
                          <img src={bisSuit.icon} alt={bisSuit.name} className="w-12 h-12 object-contain" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-white leading-snug">
                            {bisSuit.name}
                          </h3>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            4-Piece Set Bonus
                          </p>
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/25 border border-white/8 p-2.5 flex-1">
                        <FormattedGameText text={rec.suitNote} />
                      </div>
                      {rec.altSuitIds.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                            Alternative Sets
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {rec.altSuitIds.map((id) => {
                              const as = suitById.get(id);
                              if (!as) return null;
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() => onEquipSuitInCalc(id)}
                                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-[11px] text-slate-200 transition"
                                >
                                  <img src={as.icon} alt="" className="w-4 h-4 object-contain" />
                                  <span>{as.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onEquipSuitInCalc(bisSuit.id)}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-semibold bg-[#d4af68]/18 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/40 transition"
                      >
                        <span>Equip 4pc Suit in Calculator</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Skills List */}
            {charDetailTab === 'skills' && (
              <div className="space-y-3">
                {selectedChar.skills.map((sk) => (
                  <div key={sk.id} className="sp-panel rounded-2xl p-4 sm:p-5 space-y-4">
                    <div className="flex items-start gap-3.5">
                      {sk.icon && (
                        <img
                          src={sk.icon}
                          alt=""
                          className="w-12 h-12 rounded-xl bg-black/40 border border-[#d4af68]/30 p-1 object-contain shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#d4af68]/18 text-[#f3d99d] border border-[#d4af68]/35">
                            {sk.typeLabel}
                          </span>
                          <h3 className="text-base font-bold text-white">{sk.name}</h3>
                        </div>
                        <FormattedSkillDesc text={sk.desc || sk.brief} />
                      </div>
                    </div>

                    {sk.methods && sk.methods.length > 0 && (
                      <div className="overflow-x-auto rounded-xl border border-white/10 bg-black/30">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-white/10 bg-white/[0.03] text-[10px] uppercase tracking-wider text-slate-400">
                              <th className="px-3.5 py-2.5">Attack / Method</th>
                              <th className="px-3 py-2.5">Element</th>
                              <th className="px-3 py-2.5 text-right">Hits</th>
                              <th className="px-3 py-2.5 text-right">Lv.1 MV</th>
                              <th className="px-3 py-2.5 text-right text-[#f3d99d]">
                                Lv.{charSkillLv} MV
                              </th>
                              <th className="px-3 py-2.5 text-right">Break</th>
                              <th className="px-3.5 py-2.5 text-right">Resonance</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/5">
                            {sk.methods.map((m) => {
                              const lvIdx = Math.min(
                                Math.max(0, charSkillLv - 1),
                                Math.max(0, (m.scales?.length || 1) - 1)
                              );
                              const lv1Scale = m.scales?.[0] ?? 0;
                              const lv1Add = m.adds?.[0] ?? 0;
                              const curScale = m.scales?.[lvIdx] ?? lv1Scale;
                              const curAdd = m.adds?.[lvIdx] ?? lv1Add;
                              const resIdx = Math.min(
                                Math.max(0, charSkillLv - 1),
                                Math.max(0, (m.resBuildup?.length || 1) - 1)
                              );
                              const curRes = m.resBuildup?.[resIdx] ?? 0;
                              const elObj = elemByKey.get(m.element);

                              return (
                                <tr key={m.id} className="hover:bg-white/[0.03] transition">
                                  <td className="px-3.5 py-2.5 font-medium text-slate-100">
                                    {m.name}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span
                                      className="inline-flex items-center gap-1.5 font-medium"
                                      style={{ color: elObj?.color || '#cbd5e1' }}
                                    >
                                      {elObj?.icon && (
                                        <img
                                          src={elObj.icon}
                                          alt=""
                                          className="w-3.5 h-3.5 object-contain"
                                        />
                                      )}
                                      <span>{elObj?.name || m.element}</span>
                                    </span>
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                                    {m.hitCount > 1 ? `${m.hitCount}×` : '1×'}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                                    {lv1Scale > 0 || lv1Add > 0
                                      ? fmtSkillMv(lv1Scale, lv1Add, m.sourceAttr)
                                      : m.formulaLv1 || '—'}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono font-bold text-[#f3d99d]">
                                    {curScale > 0 || curAdd > 0
                                      ? fmtSkillMv(curScale, curAdd, m.sourceAttr)
                                      : '—'}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono text-purple-300">
                                    {m.stunHit > 0 ? Math.round(m.stunHit * 10) / 10 : '—'}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono text-sky-300">
                                    {curRes > 0 ? Math.round(curRes) : '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Character Methods (Talent Nodes) */}
            {charDetailTab === 'methods' && (
              <div className="sp-panel rounded-2xl p-4 space-y-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#e6c88a] mb-2">
                    Total Passive Stats from All {selectedChar.talentNodeCount} Nodes
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(selectedChar.talentTotals).map(([attr, val]) => (
                      <div
                        key={attr}
                        className="px-3 py-1.5 rounded-xl bg-black/30 border border-[#d4af68]/30 text-xs"
                      >
                        <span className="text-slate-300">{statLabel(attr)} </span>
                        <span className="font-mono font-bold text-[#f3d99d]">
                          {formatRawStatValue(attr, val)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {Array.from(branches.entries())
                    .sort((a, b) => a[0] - b[0])
                    .map(([branch, nodes]) => (
                      <div
                        key={branch}
                        className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-2"
                      >
                        <div className="text-xs font-bold text-slate-200">
                          {BRANCH_NAMES[branch] || `Branch ${branch}`}
                        </div>
                        <div className="space-y-1.5">
                          {nodes
                            .sort((a, b) => a.tier - b.tier)
                            .map((n) => (
                              <div
                                key={n.nodeId}
                                className="flex items-center justify-between text-xs bg-white/[0.03] rounded-lg px-2.5 py-1.5 border border-white/5"
                              >
                                <span className="text-slate-300">
                                  Tier {n.tier}{' '}
                                  <span className="text-slate-500">(Lv.{n.unlockLevel})</span>
                                </span>
                                <span className="font-mono font-semibold text-emerald-300">
                                  {statLabel(n.attr)} {formatRawStatValue(n.attr, n.value)}
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Constellations C1..C6 */}
            {charDetailTab === 'constellations' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {selectedChar.constellations.map((con) => (
                  <div key={con.id} className="sp-panel rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-lg bg-[#d4af68]/20 border border-[#d4af68]/45 text-xs font-mono font-bold text-[#f3d99d] flex items-center justify-center shrink-0">
                        C{con.point}
                      </span>
                      <h3 className="text-sm font-bold text-white">{con.name}</h3>
                    </div>
                    <FormattedGameText text={con.desc} />
                    {Object.keys(con.parsedStats || {}).length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {Object.entries(con.parsedStats).map(([attr, val]) => (
                          <span
                            key={attr}
                            className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-400/30"
                          >
                            {statLabel(attr)} {formatRawStatValue(attr, val)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* 3D Model Viewer (Beta) */}
            {charDetailTab === 'model3d' && CHAR_3D_MODELS[selectedChar.id] && (
              <Suspense
                fallback={
                  <div className="sp-panel rounded-2xl p-12 text-center text-xs text-slate-400">
                    Loading 3D Model Viewer...
                  </div>
                }
              >
                <CharacterModel3DViewer
                  charId={selectedChar.id}
                  charName={selectedChar.name}
                  elementColor={selectedChar.elementColor}
                />
              </Suspense>
            )}
          </section>
        );
      })()}

      {/* ======================== 2. MOTIVES (WEAPONS) ======================== */}
      {section === 'motives' && (
        <section className="space-y-3">
          <div className="sp-panel rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[null, 5, 4, 3].map((r) => (
                <button
                  key={String(r)}
                  type="button"
                  onClick={() => setMotiveRarity(r)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${rarityFilterButtonClass(
                    r,
                    motiveRarity === r
                  )}`}
                >
                  {r === null ? 'All ★' : `${r}★`}
                </button>
              ))}
              <div className="w-40">
                <IconDropdown
                  options={roleDropdownOptions}
                  value={motiveIdentity}
                  onChange={setMotiveIdentity}
                  placeholder="All Roles"
                  allowEmpty
                  emptyLabel="All Roles"
                  searchPlaceholder="Filter roles..."
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">Level:</span>
                {[1, 40, 60, 80].map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setMotiveLv(lv)}
                    className={`px-2 py-0.5 rounded-md font-mono font-semibold border transition ${
                      motiveLv === lv
                        ? 'bg-[#d4af68]/25 text-[#f3d99d] border-[#d4af68]/50'
                        : 'bg-white/5 text-slate-400 border-white/10'
                    }`}
                  >
                    Lv.{lv}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <span className="text-slate-400">Refine:</span>
                {[1, 2, 3, 4, 5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setMotiveRefine(r)}
                    className={`px-2 py-0.5 rounded-md font-mono font-semibold border transition ${
                      motiveRefine === r
                        ? 'bg-purple-500/25 text-purple-200 border-purple-400/50'
                        : 'bg-white/5 text-slate-400 border-white/10'
                    }`}
                  >
                    R{r}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredMotives.map((m) => {
              const mAtk = Math.floor((m.rawATK * motiveScale.atk) / 10000);
              const mHp = Math.floor((m.rawHP * motiveScale.hp) / 10000);
              const refObj =
                m.refines.find((r) => r.level === motiveRefine) ??
                m.refines[m.refines.length - 1] ??
                null;
              // Motive passive sub-stat scales linearly by +25% per refinement rank (R1=1.0 -> R5=2.0)
              const refSubScale = 1 + 0.25 * ((refObj?.level ?? 1) - 1);
              const scaledSubVal = m.subStatValue * refSubScale;
              const bestOn = getBestCharsForMotive(m.id);

              const isHighlighted = highlightedKey === `motives:${m.id}`;
              const shareKey = `motives:${m.id}`;
              return (
                <div
                  key={m.id}
                  id={`wiki-item-motives-${m.id}`}
                  className={`sp-panel rounded-2xl p-4 flex flex-col gap-3 transition ${
                    isHighlighted ? 'ring-2 ring-[#f3d99d] border-[#d4af68]/70 shadow-lg shadow-[#d4af68]/15' : ''
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-14 h-14 rounded-xl bg-[#0c1018] border border-white/15 flex items-center justify-center shrink-0 overflow-hidden">
                      <img
                        src={m.icon}
                        alt={m.name}
                        className="w-12 h-12 object-contain"
                        loading="lazy"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-100 leading-snug">{m.name}</h3>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${rarityBadgeClass(
                            m.rarity
                          )}`}
                        >
                          {m.rarity}★
                        </span>
                      </div>
                      <div className="inline-flex items-center gap-1 text-[11px] text-slate-300 mt-0.5">
                        {identityById.get(m.identityId) && (
                          <img
                            src={
                              identityById.get(m.identityId)!.whiteIcon ||
                              identityById.get(m.identityId)!.icon
                            }
                            alt=""
                            className="w-3.5 h-3.5 object-contain opacity-85"
                          />
                        )}
                        <span>{m.identityName}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-black/30 border border-white/10 text-amber-200">
                          ATK +{mAtk.toLocaleString()}
                        </span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-black/30 border border-white/10 text-emerald-300">
                          HP +{mHp.toLocaleString()}
                        </span>
                        {m.subStatType && (
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#d4af68]/12 border border-[#d4af68]/30 text-[#f3d99d]">
                            {statLabel(m.subStatType)}{' '}
                            {formatRawStatValue(m.subStatType, scaledSubVal)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {refObj && (
                    <div className="flex-1 rounded-xl bg-black/25 border border-white/8 p-3 space-y-1">
                      <div className="text-[11px] font-bold text-[#e6c88a]">
                        {refObj.name} (R{refObj.level})
                      </div>
                      <FormattedGameText
                        text={refObj.desc}
                        className="text-[11.5px] text-slate-200/90 leading-relaxed"
                      />
                    </div>
                  )}

                  {renderBestOnChips(bestOn)}

                  <div className="flex justify-end items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyWikiShareLink('motives', m.id, undefined, shareKey)}
                      title={`Copy direct link to ${m.name}`}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        copiedShareKey === shareKey
                          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                          : 'bg-white/5 hover:bg-sky-500/15 text-slate-300 hover:text-sky-200 border-white/10 hover:border-sky-400/40'
                      }`}
                    >
                      {copiedShareKey === shareKey ? (
                        <Check className="w-3 h-3 text-emerald-300" />
                      ) : (
                        <Share2 className="w-3 h-3 text-sky-300" />
                      )}
                      <span>{copiedShareKey === shareKey ? 'Copied!' : 'Share'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEquipMotiveInCalc(m.id)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/5 hover:bg-[#d4af68]/20 text-slate-300 hover:text-[#f3d99d] border border-white/10 hover:border-[#d4af68]/40 transition"
                    >
                      <span>Equip in Calculator</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ======================== 3. EPIPHANIES ======================== */}
      {section === 'epiphanies' && (
        <section className="space-y-3">
          <div className="sp-panel rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-400">Main Stat:</span>
                <select
                  value={epiphanyMainFilter}
                  onChange={(e) => setEpiphanyMainFilter(e.target.value)}
                  className="px-2.5 py-1 rounded-lg text-xs bg-[#121826] border border-white/10 text-slate-200 outline-none"
                >
                  <option value="ALL">All Main Stats</option>
                  {epiphanyMainAttrs.map((a) => (
                    <option key={a} value={a}>
                      {statLabel(a)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-400">Pity Pool:</span>
                <select
                  value={epiphanyPoolFilter === 'ALL' ? 'ALL' : String(epiphanyPoolFilter)}
                  onChange={(e) =>
                    setEpiphanyPoolFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                  }
                  className="px-2.5 py-1 rounded-lg text-xs bg-[#121826] border border-white/10 text-slate-200 outline-none"
                >
                  <option value="ALL">All Pity Pools</option>
                  {ENCHANT_POOLS_DATA.pools
                    .filter((p) => p.poolType === 2)
                    .map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        Pool {p.id} · {p.shortName} ({p.epiphanyIds.length})
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1">
                <span className="text-slate-400">Rarity:</span>
                {[1, 2, 3, 4, 5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setEpiphanyRarity(r)}
                    className={`px-2 py-0.5 rounded-md font-mono font-semibold border transition ${rarityFilterButtonClass(
                      r,
                      epiphanyRarity === r
                    )}`}
                  >
                    {r}★
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <span className="text-slate-400">Flower Refine:</span>
                {[0, 1, 2, 3, 4, 5].map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => setEpiphanyRefine(rf)}
                    className={`px-2 py-0.5 rounded-md font-mono font-semibold border transition ${
                      epiphanyRefine === rf
                        ? 'bg-purple-500/25 text-purple-200 border-purple-400/50'
                        : 'bg-white/5 text-slate-400 border-white/10'
                    }`}
                  >
                    +{rf}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <EnchantPoolOddsPanel
            epiphanies={epiphanies}
            selectedPoolId={selectedEnchantPoolId}
            onSelectPoolId={setSelectedEnchantPoolId}
            expanded={enchantPoolPanelOpen}
            onToggleExpanded={() => setEnchantPoolPanelOpen((v) => !v)}
            onSelectEpiphany={jumpToEpiphanyCard}
            onFilterByPool={(pid) => setEpiphanyPoolFilter(pid)}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredEpiphanies.map((ep) => {
              const variant = ep.rarities?.[String(epiphanyRarity)];
              const mainStat = variant?.mainStat ?? ep.mainStat;
              const subStat = variant?.subStat ?? ep.subStat;
              const refScale = subStat?.refineScales?.[String(epiphanyRefine)] ?? 10000;
              const subVal = ((subStat?.baseValue || 0) * refScale) / 10000;
              const bestOn = getBestCharsForEpiphany(ep.id);
              const poolMeta = ep.enchantPoolId ? getEnchantPoolBadgeMeta(ep.enchantPoolId) : null;

              const isHighlighted = highlightedKey === `epiphanies:${ep.id}`;
              const shareKey = `epiphanies:${ep.id}`;
              return (
                <div
                  key={ep.id}
                  id={`wiki-item-epiphanies-${ep.id}`}
                  className={`sp-panel rounded-2xl p-4 flex flex-col gap-3 transition ${
                    isHighlighted ? 'ring-2 ring-[#f3d99d] border-[#d4af68]/70 shadow-lg shadow-[#d4af68]/15' : ''
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-14 h-14 rounded-xl bg-[#0c1018] border border-white/15 flex items-center justify-center shrink-0 overflow-hidden">
                      <img
                        src={ep.icon}
                        alt={ep.name}
                        className="w-12 h-12 object-contain"
                        loading="lazy"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-slate-100">{ep.name}</h3>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {mainStat?.attr && (
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-200">
                            Main: {statLabel(mainStat.attr)}{' '}
                            {formatRawStatValue(mainStat.attr, mainStat.value)}
                          </span>
                        )}
                        {subStat?.attr && (
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-purple-500/15 border border-purple-400/35 text-purple-200">
                            Sub (+{epiphanyRefine}): {statLabel(subStat.attr)}{' '}
                            {formatRawStatValue(subStat.attr, subVal)}
                          </span>
                        )}
                        {poolMeta && ep.enchantPoolId && (
                          <button
                            type="button"
                            onClick={() => openEnchantPoolPanel(ep.enchantPoolId!)}
                            title={getPityPoolSummaryTooltip(ep.enchantPoolId)}
                            className={`inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-0.5 rounded border transition ${poolMeta.badgeClass}`}
                          >
                            <Dices className="w-3 h-3 opacity-85" />
                            <span>
                              Pity Pool {ep.enchantPoolId} · {poolMeta.shortName}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {ep.desc && (
                    <div className="flex-1 rounded-xl bg-black/25 border border-white/8 p-3">
                      <FormattedGameText text={ep.desc} />
                    </div>
                  )}

                  {renderBestOnChips(bestOn)}

                  <div className="flex justify-end items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyWikiShareLink('epiphanies', ep.id, undefined, shareKey)}
                      title={`Copy direct link to ${ep.name}`}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        copiedShareKey === shareKey
                          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                          : 'bg-white/5 hover:bg-sky-500/15 text-slate-300 hover:text-sky-200 border-white/10 hover:border-sky-400/40'
                      }`}
                    >
                      {copiedShareKey === shareKey ? (
                        <Check className="w-3 h-3 text-emerald-300" />
                      ) : (
                        <Share2 className="w-3 h-3 text-sky-300" />
                      )}
                      <span>{copiedShareKey === shareKey ? 'Copied!' : 'Share'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEquipEpiphanyInCalc(ep.id)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/5 hover:bg-[#d4af68]/20 text-slate-300 hover:text-[#f3d99d] border border-white/10 hover:border-[#d4af68]/40 transition"
                    >
                      <span>Equip in Calculator</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ======================== 4. SUB-EQUIPMENT SUITS ======================== */}
      {section === 'suits' && (
        <section className="space-y-3">
          <div className="sp-panel rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-slate-400">
              Preview all 4 pieces (Slot 1 HP · Slot 2 ATK · Slot 3 HP · Slot 4 DEF) + fixed substats:
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1">
                <span className="text-slate-400">Rarity:</span>
                {[1, 2, 3, 4, 5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setSuitRarity(r)}
                    className={`px-2 py-0.5 rounded-md font-mono font-semibold border transition ${rarityFilterButtonClass(
                      r,
                      suitRarity === r
                    )}`}
                  >
                    {r}★
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <span className="text-slate-400">Level:</span>
                {[20, 40, 60, 70, 80].map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setSuitLevel(lv)}
                    className={`px-2 py-0.5 rounded-md font-mono font-semibold border transition ${
                      suitLevel === lv
                        ? 'bg-[#d4af68]/25 text-[#f3d99d] border-[#d4af68]/50'
                        : 'bg-white/5 text-slate-400 border-white/10'
                    }`}
                  >
                    {lv}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <span className="text-slate-400">Refine:</span>
                {[0, 1, 2, 3, 4, 5].map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => setSuitRefine(rf)}
                    className={`px-2 py-0.5 rounded-md font-mono font-semibold border transition ${
                      suitRefine === rf
                        ? 'bg-purple-500/25 text-purple-200 border-purple-400/50'
                        : 'bg-white/5 text-slate-400 border-white/10'
                    }`}
                  >
                    +{rf}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {filteredSuits.map((suit) => {
              const bestOn = getBestCharsForSuit(suit.id);
              const isHighlighted = highlightedKey === `suits:${suit.id}`;
              const shareKey = `suits:${suit.id}`;
              return (
                <div
                  key={suit.id}
                  id={`wiki-item-suits-${suit.id}`}
                  className={`sp-panel rounded-2xl p-4 space-y-3 transition ${
                    isHighlighted ? 'ring-2 ring-[#f3d99d] border-[#d4af68]/70 shadow-lg shadow-[#d4af68]/15' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-xl bg-[#0c1018] border border-white/15 flex items-center justify-center shrink-0">
                        <img
                          src={suit.icon}
                          alt={suit.name}
                          className="w-10 h-10 object-contain"
                          loading="lazy"
                        />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <h3 className="text-sm font-bold text-[#f3d99d]">{suit.name}</h3>
                        <FormattedGameText text={suit.desc} />
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyWikiShareLink('suits', suit.id, undefined, shareKey)}
                        title={`Copy direct link to ${suit.name}`}
                        className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${
                          copiedShareKey === shareKey
                            ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                            : 'bg-white/5 hover:bg-sky-500/15 text-slate-300 hover:text-sky-200 border-white/10 hover:border-sky-400/40'
                        }`}
                      >
                        {copiedShareKey === shareKey ? (
                          <Check className="w-3 h-3 text-emerald-300" />
                        ) : (
                          <Share2 className="w-3 h-3 text-sky-300" />
                        )}
                        <span className="hidden sm:inline">
                          {copiedShareKey === shareKey ? 'Copied!' : 'Share'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onEquipSuitInCalc(suit.id)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/5 hover:bg-[#d4af68]/20 text-slate-300 hover:text-[#f3d99d] border border-white/10 hover:border-[#d4af68]/40 transition shrink-0"
                      >
                        <span>Equip 4pc</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {suit.pieces.map((pc) => {
                      const stats = getSubEquipmentPieceStats(
                        pc,
                        { suitId: suit.id, rarity: suitRarity, level: suitLevel, refine: suitRefine },
                        meta
                      );
                      return (
                        <div
                          key={pc.slot}
                          className="rounded-xl bg-black/25 border border-white/8 p-2.5 flex items-center gap-2.5"
                        >
                          <img
                            src={pc.icon}
                            alt=""
                            className="w-9 h-9 rounded-lg bg-black/40 p-1 object-contain shrink-0"
                            loading="lazy"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-semibold text-slate-200 truncate">
                              Slot {pc.slot} · {pc.name}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {statLabel(stats.mainAttr)} +{stats.mainValue.toLocaleString()}
                            </div>
                            <div className="text-[10px] font-mono text-purple-300">
                              {statLabel(stats.subAttr)}{' '}
                              {formatRawStatValue(stats.subAttr, stats.subValue)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {renderBestOnChips(bestOn)}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ======================== 5. ENEMIES & BOSSES ======================== */}
      {section === 'enemies' && (
        <section className="space-y-3">
          <div className="sp-panel rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {['ALL', 'Boss', 'Elite', 'Normal', 'Dummy'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setEnemyTier(t)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                    enemyTier === t
                      ? 'bg-rose-500/20 text-rose-200 border-rose-400/50'
                      : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10'
                  }`}
                >
                  {t === 'ALL' ? `All (${enemies.length})` : t}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs">
              <Shield className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-slate-400">Enemy Level:</span>
              {[40, 60, 80, 100].map((lv) => (
                <button
                  key={lv}
                  type="button"
                  onClick={() => setEnemyLv(lv)}
                  className={`px-2 py-0.5 rounded-md font-mono font-semibold border transition ${
                    enemyLv === lv
                      ? 'bg-[#d4af68]/25 text-[#f3d99d] border-[#d4af68]/50'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  Lv.{lv}
                </button>
              ))}
            </div>
          </div>

          <div className="sp-panel rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-white/10 bg-black/30 text-[10px] uppercase tracking-wider text-slate-400">
                    <th className="px-3.5 py-2.5">Enemy</th>
                    <th className="px-2.5 py-2.5">Tier</th>
                    <th className="px-2.5 py-2.5 text-right">HP @ Lv.{enemyLv}</th>
                    <th className="px-2.5 py-2.5 text-right">DEF @ Lv.{enemyLv}</th>
                    <th className="px-2.5 py-2.5 text-right">Unstun DR</th>
                    {meta.elements.map((el) => (
                      <th
                        key={el.key}
                        className="px-2 py-2.5 text-center"
                        title={`${el.name} Resistance`}
                      >
                        <img
                          src={el.icon}
                          alt={el.name}
                          className="w-4 h-4 mx-auto object-contain"
                        />
                      </th>
                    ))}
                    <th className="px-3 py-2.5 text-right">Calc</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredEnemies.map((en) => {
                    const defVal = Math.round(getEnemyDefAtLevel(meta, en, enemyLv));
                    const hpVal = getEnemyHpAtLevel(meta, en, enemyLv);
                    const isHighlighted = highlightedKey === `enemies:${en.id}`;
                    const shareKey = `enemies:${en.id}`;
                    return (
                      <tr
                        key={en.id}
                        id={`wiki-item-enemies-${en.id}`}
                        className={`transition ${
                          isHighlighted
                            ? 'bg-[#d4af68]/18 ring-1 ring-inset ring-[#f3d99d]/70'
                            : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-2.5 min-w-[180px]">
                            {en.icon && (
                              <img
                                src={en.icon}
                                alt=""
                                className="w-8 h-8 rounded-lg bg-black/40 border border-white/10 object-cover shrink-0"
                                loading="lazy"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-100 truncate">{en.name}</div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {en.armorDesc || `Armor #${en.armorId}`}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5">
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                              en.tier === 'Boss'
                                ? 'bg-rose-500/20 text-rose-300 border-rose-400/35'
                                : en.tier === 'Elite'
                                ? 'bg-amber-500/20 text-amber-200 border-amber-400/35'
                                : en.tier === 'Dummy'
                                ? 'bg-sky-500/20 text-sky-300 border-sky-400/35'
                                : 'bg-white/5 text-slate-300 border-white/10'
                            }`}
                          >
                            {en.tier}
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono text-emerald-300 whitespace-nowrap">
                          {hpVal.toLocaleString()}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono text-sky-300 whitespace-nowrap">
                          {defVal.toLocaleString()}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono whitespace-nowrap">
                          {en.unstunDr > 0 ? (
                            <span className="text-amber-300">{fmtPct(en.unstunDr)}</span>
                          ) : (
                            <span className="text-slate-500">0%</span>
                          )}
                        </td>
                        {meta.elements.map((el) => {
                          const r = en.resistances[el.key] ?? 0;
                          const pct = Math.round(r * 100);
                          return (
                            <td
                              key={el.key}
                              className={`px-2 py-2.5 text-center font-mono text-[11px] ${
                                pct < 0
                                  ? 'text-emerald-400 font-bold'
                                  : pct >= 30
                                  ? 'text-rose-400 font-bold'
                                  : pct > 0
                                  ? 'text-amber-300'
                                  : 'text-slate-500'
                              }`}
                            >
                              {pct > 0 ? `+${pct}%` : `${pct}%`}
                            </td>
                          );
                        })}
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => copyWikiShareLink('enemies', en.id, undefined, shareKey)}
                              title={`Copy direct link to ${en.name}`}
                              className={`inline-flex items-center justify-center p-1.5 rounded-lg border transition ${
                                copiedShareKey === shareKey
                                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                                  : 'bg-white/5 hover:bg-sky-500/15 text-slate-300 hover:text-sky-200 border-white/10 hover:border-sky-400/40'
                              }`}
                            >
                              {copiedShareKey === shareKey ? (
                                <Check className="w-3 h-3 text-emerald-300" />
                              ) : (
                                <Share2 className="w-3 h-3 text-sky-300" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenEnemyInCalc(en.id, enemyLv)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-white/5 hover:bg-[#d4af68]/20 text-slate-300 hover:text-[#f3d99d] border border-white/10 hover:border-[#d4af68]/40 transition whitespace-nowrap"
                            >
                              <span>Test</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* ======================== 6. QUESTS & REWARDS ======================== */}
      {section === 'quests' && (
        <section className="space-y-3">
          {/* Reward Totals Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="sp-panel rounded-2xl p-3.5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#d4af68]/15 border border-[#d4af68]/35 flex items-center justify-center shrink-0">
                <ScrollText className="w-5 h-5 text-[#f3d99d]" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Quests Matched
                </div>
                <div className="text-base font-mono font-bold text-white">
                  {filteredQuests.length.toLocaleString()}
                  <span className="text-xs font-normal text-emerald-400 ml-1.5">
                    ({questTotals.done} done)
                  </span>
                </div>
              </div>
            </div>

            <div className="sp-panel rounded-2xl p-3.5 flex items-center gap-3">
              <img
                src="./assets/map/icons/icon_reactor_crystal.webp"
                alt="Reactor Crystals"
                className="w-9 h-9 object-contain shrink-0 drop-shadow"
              />
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Reactor Crystals
                </div>
                <div className="text-base font-mono font-bold text-amber-300">
                  {questTotals.rc.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="sp-panel rounded-2xl p-3.5 flex items-center gap-3">
              <img
                src="./assets/map/icons/icon_ounce.webp"
                alt="Ounce"
                className="w-9 h-9 object-contain shrink-0 drop-shadow"
              />
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Ounce</div>
                <div className="text-base font-mono font-bold text-slate-100">
                  {questTotals.ounce.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="sp-panel rounded-2xl p-3.5 flex items-center gap-3">
              <img
                src="./assets/items/icon_item_770004.webp"
                alt="EXP"
                className="w-9 h-9 object-contain shrink-0 drop-shadow"
              />
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Total EXP</div>
                <div className="text-base font-mono font-bold text-emerald-300">
                  {questTotals.exp.toLocaleString()}
                </div>
              </div>
            </div>
          </div>

          {/* Group + Category + Reward Filters */}
          <div className="sp-panel rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'ALL', label: `All (${QUESTS_DATA.summary.totalQuests})` },
                    { id: 'Story & Quests', label: 'Story & Side Quests' },
                    { id: 'World Exploration', label: 'World Exploration' },
                  ] as const
                ).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setQuestGroup(g.id);
                      setQuestCat('ALL');
                      setQuestVisibleLimit(60);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold border transition ${
                      questGroup === g.id
                        ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                        : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10 hover:text-slate-200'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setQuestRewardsOnly((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                    questRewardsOnly
                      ? 'bg-amber-400/20 text-amber-200 border-amber-400/45'
                      : 'bg-white/5 text-slate-400 border-white/10 hover:text-slate-200'
                  }`}
                >
                  Rewards Only
                </button>
                <button
                  type="button"
                  onClick={() => setQuestHideDone((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                    questHideDone
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                      : 'bg-white/5 text-slate-400 border-white/10 hover:text-slate-200'
                  }`}
                >
                  Hide Completed
                </button>
              </div>
            </div>

            {/* Category Pills */}
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/8">
              <button
                type="button"
                onClick={() => {
                  setQuestCat('ALL');
                  setQuestVisibleLimit(60);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                  questCat === 'ALL'
                    ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                    : 'bg-white/[0.04] text-slate-400 border-white/10 hover:text-slate-200'
                }`}
              >
                All Categories
              </button>
              {visibleQuestCats.map((cat) => {
                const active = questCat === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setQuestCat(active ? 'ALL' : cat.id);
                      setQuestVisibleLimit(60);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                      active
                        ? 'bg-white/12 text-white border-white/30'
                        : 'bg-white/[0.03] text-slate-400 border-white/8 hover:bg-white/8 hover:text-slate-200'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span>{cat.name}</span>
                    <span className="font-mono text-[10px] text-slate-500">{cat.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quest Cards Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {filteredQuests.slice(0, questVisibleLimit).map((qu) => {
              const cObj = questCatById.get(qu.cat);
              const isDone = completedQuests.has(qu.id);
              const isExpanded = expandedQuestId === qu.id;
              const isHighlighted = highlightedKey === `quests:${qu.id}`;
              const shareKey = `quests:${qu.id}`;
              return (
                <div
                  key={`${qu.source}_${qu.id}`}
                  id={`wiki-item-quests-${qu.id}`}
                  className={`sp-panel rounded-2xl p-4 flex flex-col gap-3 transition ${
                    isHighlighted
                      ? 'ring-2 ring-[#f3d99d] border-[#d4af68]/70 shadow-lg shadow-[#d4af68]/15'
                      : isDone
                      ? 'opacity-65 border-emerald-400/25'
                      : ''
                  }`}
                >
                  {/* Top Row: Category + Title + Area + Done toggle */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border"
                          style={{
                            color: cObj?.color || '#f3d99d',
                            borderColor: `${cObj?.color || '#d4af68'}55`,
                            backgroundColor: `${cObj?.color || '#d4af68'}18`,
                          }}
                        >
                          {cObj?.name || qu.cat}
                        </span>
                        {qu.subhead && qu.subhead !== qu.name && qu.subhead !== qu.area && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white/5 text-slate-300 border border-white/10">
                            {qu.subhead}
                          </span>
                        )}
                        {qu.area && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                            <MapPin className="w-3 h-3 text-[#d4af68]/80 shrink-0" />
                            <span>{qu.area}</span>
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-white leading-snug">{qu.name}</h3>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyWikiShareLink('quests', qu.id, undefined, shareKey)}
                        title={`Copy direct link to ${qu.name}`}
                        className={`inline-flex items-center justify-center p-1.5 rounded-lg border transition ${
                          copiedShareKey === shareKey
                            ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                            : 'bg-white/[0.04] hover:bg-sky-500/15 text-slate-400 hover:text-sky-200 border-white/10 hover:border-sky-400/40'
                        }`}
                      >
                        {copiedShareKey === shareKey ? (
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                        ) : (
                          <Share2 className="w-3.5 h-3.5 text-sky-300" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleQuestDone(qu.id)}
                        title={isDone ? 'Mark quest incomplete' : 'Mark quest completed'}
                        className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${
                          isDone
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45'
                            : 'bg-white/[0.04] text-slate-400 border-white/10 hover:text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{isDone ? 'Done' : 'Mark'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Description */}
                  {qu.desc && (
                    <div className="rounded-xl bg-black/25 border border-white/8 p-2.5">
                      <FormattedGameText
                        text={qu.desc}
                        className="text-[11.5px] text-slate-300 leading-relaxed"
                      />
                    </div>
                  )}

                  {/* Collapsible Objectives */}
                  {qu.objectives.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setExpandedQuestId(isExpanded ? null : qu.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-[#f3d99d] transition"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isExpanded ? 'Hide' : 'Show'} Objectives ({qu.objectives.length})
                        </span>
                      </button>
                      {isExpanded && (
                        <ul className="mt-1.5 space-y-1 pl-3 border-l-2 border-[#d4af68]/30 text-[11px] text-slate-300">
                          {qu.objectives.map((ob, i) => (
                            <li key={i} className="leading-snug">
                              {ob}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* Rewards Section */}
                  <div className="mt-auto pt-2 border-t border-white/8">
                    {qu.rewards.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {qu.rewards.map((rw, rIdx) => {
                          const item = QUESTS_DATA.items[String(rw.id)];
                          const rarity = item?.rarity ?? 1;
                          const hasItemPage = ITEMS_DATA.items.some((it) => it.id === rw.id);
                          return (
                            <button
                              key={`${rw.id}_${rIdx}`}
                              type="button"
                              disabled={!hasItemPage}
                              onClick={() => {
                                if (!hasItemPage) return;
                                setSection('items');
                                setSelectedItemId(rw.id);
                                setQuery('');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-lg text-[11px] transition ${
                                hasItemPage ? 'hover:brightness-115 cursor-pointer' : 'cursor-default'
                              } ${rarityBadgeClass(rarity)}`}
                              title={`${item?.name || `Item #${rw.id}`} ×${rw.qty.toLocaleString()}${
                                hasItemPage ? ' — Click to view Item Wiki' : ''
                              }`}
                            >
                              {item?.icon && (
                                <img
                                  src={`./${item.icon}`}
                                  alt=""
                                  className="w-5 h-5 object-contain shrink-0 drop-shadow"
                                  loading="lazy"
                                />
                              )}
                              <span className="font-medium truncate max-w-[175px]">
                                {item?.name || `Item #${rw.id}`}
                              </span>
                              <span className="font-mono font-bold text-white">
                                ×{rw.qty.toLocaleString()}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-500 italic">
                        Story progression / no direct item reward listed
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination Footer */}
          {filteredQuests.length > questVisibleLimit && (
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuestVisibleLimit((n) => n + 60)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#d4af68]/20 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/45 transition"
              >
                Load More ({filteredQuests.length - questVisibleLimit} remaining)
              </button>
              <button
                type="button"
                onClick={() => setQuestVisibleLimit(filteredQuests.length)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition"
              >
                Show All {filteredQuests.length}
              </button>
            </div>
          )}
        </section>
      )}

      {/* ======================== 7. STORY & DIALOGUE READER ======================== */}
      {section === 'story' && (
        <QuestDialogueReader
          characters={characters}
          initialQuestId={selectedStoryQuestId}
          onSelectQuestId={setSelectedStoryQuestId}
          onShareQuest={(questId) =>
            copyWikiShareLink('story', questId, undefined, `story:${questId}`)
          }
        />
      )}

      {/* ======================== 8. ITEMS DATABASE ======================== */}
      {section === 'items' && (
        <WikiItemsSection
          query={query}
          selectedItemId={selectedItemId}
          onSelectItem={setSelectedItemId}
          characters={characters}
          copiedShareKey={copiedShareKey}
          onCopyShareLink={(itemId, feedbackKey) =>
            copyWikiShareLink('items', itemId, undefined, feedbackKey)
          }
          onJumpToWikiEntry={(targetSec, id) => {
            setQuery('');
            setSelectedItemId(null);
            if (targetSec === 'characters') {
              jumpToCharacter(id, 'bis');
              return;
            }
            setSection(targetSec);
            if (targetSec === 'motives') {
              setMotiveRarity(null);
              setMotiveIdentity(null);
            } else if (targetSec === 'epiphanies') {
              setEpiphanyMainFilter('ALL');
            } else if (targetSec === 'quests') {
              setQuestGroup('ALL');
              setQuestCat('ALL');
              setQuestRewardsOnly(false);
              setQuestHideDone(false);
              setExpandedQuestId(id);
              const qIdx = QUESTS_DATA.quests.findIndex((qu) => qu.id === id);
              if (qIdx >= 0) setQuestVisibleLimit((prev) => Math.max(prev, qIdx + 12));
            }
            const hlKey = `${targetSec}:${id}`;
            setHighlightedKey(hlKey);
            window.setTimeout(() => {
              document
                .getElementById(`wiki-item-${targetSec}-${id}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 90);
            window.setTimeout(() => {
              setHighlightedKey((cur) => (cur === hlKey ? null : cur));
            }, 4500);
          }}
          onJumpToMap={onJumpToMap}
          renderFormattedText={(text, cls) => <FormattedGameText text={text} className={cls} />}
        />
      )}
    </div>
  );
};
