import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calculator,
  CalendarDays,
  Cloud,
  Download,
  Gift,
  Hammer,
  Home,
  Image as ImageIcon,
  Map as MapIcon,
  RotateCcw,
  Spade,
  Sparkles,
} from 'lucide-react';
const VersionCalendarView = lazy(() =>
  import('./components/VersionCalendarView').then((m) => ({ default: m.VersionCalendarView }))
);
const RedeemCodesPanel = lazy(() =>
  import('./components/RedeemCodesPanel').then((m) => ({ default: m.RedeemCodesPanel }))
);
const ScarletGambitView = lazy(() =>
  import('./components/ScarletGambitView').then((m) => ({ default: m.ScarletGambitView }))
);

import rawCharacters from './data/characters.json';
import rawMotives from './data/motives.json';
import rawEpiphanies from './data/epiphanies.json';
import rawEnchants from './data/enchants.json';
import rawSuits from './data/suits.json';
import rawCatalysts from './data/catalysts.json';
import rawEnemies from './data/enemies.json';
import rawTeamBuffs from './data/teamBuffs.json';
import rawMeta from './data/meta.json';
import rawGacha from './data/gacha.json';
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
} from './types';
import {
  collectSquadTeamCatalystBuffs,
  computeCharacterStats,
  getCharacterReactorCost,
  makeDefaultCatalystSlots,
  mergeTeamBuffsWithSquadCatalysts,
} from './engine/damageCalculator';
import type { GachaCatalog } from './engine/pullTracker';
import type { CloudSyncPayload } from './engine/cloudSync';
import { CharacterSelector } from './components/CharacterSelector';
import { TeamBuilderPanel } from './components/TeamBuilderPanel';
import { BuildPanel } from './components/BuildPanel';
import { EnemyPanel } from './components/EnemyPanel';
import { SkillsDamageView, type RotationItem } from './components/SkillsDamageView';
import { ExportImportModal, type CalculatorExportPayload } from './components/ExportImportModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import { BuildCardModal } from './components/BuildCardModal';
import { PullTrackerView } from './components/PullTrackerView';
import { DetectiveBoardHome } from './components/DetectiveBoardHome';
import { SiteFooter } from './components/SiteFooter';
import type { MapFocusTarget } from './components/InteractiveMapView';
import type { WikiCharTab, WikiFocusTarget, WikiSection } from './components/WikiView';
import type { MapJumpTarget } from './engine/ascensionPlanner';

const InteractiveMapView = lazy(() =>
  import('./components/InteractiveMapView').then((m) => ({ default: m.InteractiveMapView }))
);
const AscensionPlannerView = lazy(() =>
  import('./components/AscensionPlannerView').then((m) => ({ default: m.AscensionPlannerView }))
);
const WikiView = lazy(() =>
  import('./components/WikiView').then((m) => ({ default: m.WikiView }))
);

const characters = rawCharacters as unknown as CharacterDef[];
const motives = rawMotives as unknown as MotiveDef[];
const epiphanies = rawEpiphanies as unknown as EpiphanyDef[];
const enchants = rawEnchants as unknown as EnchantDef[];
const suits = rawSuits as unknown as SubSuitDef[];
const catalysts = rawCatalysts as unknown as CatalystDef[];
const enemies = rawEnemies as unknown as EnemyDef[];
const teamBuffs = rawTeamBuffs as unknown as TeamBuffDef[];
const meta = rawMeta as unknown as GameMeta;
const gachaCatalog = rawGacha as unknown as GachaCatalog;

type ToolPage =
  | 'home'
  | 'calculator'
  | 'buildcard'
  | 'planner'
  | 'pulls'
  | 'gambit'
  | 'calendar'
  | 'codes'
  | 'map'
  | 'wiki';

function makeDefaultBuild(char: CharacterDef): BuildConfig {
  const bestMotive =
    motives.find((m) => m.identityId === char.identityId && m.rarity === 5) ??
    motives.find((m) => m.identityId === char.identityId) ??
    null;

  return {
    charLevel: 80,
    charBreak: 6,
    includeTalents: true,
    enabledTalentNodes: (char.talentNodes || []).map((n) => n.nodeId),
    includePassiveSkill: false,
    constellationLevel: 0,
    includeConstellationStats: true,

    motiveId: bestMotive ? bestMotive.id : null,
    motiveLevel: 80,
    motiveBreak: 7,
    motiveRefine: 1,
    includeMotivePassive: false,

    epiphanyId: epiphanies[0]?.id ?? null,
    epiphanyRarity: 5,
    epiphanySubRefine: 0,
    includeEpiphanyPassive: false,
    endingEffects: [
      { enchantId: null, pips: 1 },
      { enchantId: null, pips: 1 },
      { enchantId: null, pips: 1 },
      { enchantId: null, pips: 1 },
    ],

    suitId: null,
    includeSuitPassive: false,
    subEquipment: [
      { suitId: null, rarity: 5, level: 60, refine: 0 },
      { suitId: null, rarity: 5, level: 60, refine: 0 },
      { suitId: null, rarity: 5, level: 60, refine: 0 },
      { suitId: null, rarity: 5, level: 60, refine: 0 },
    ],

    catalysts: makeDefaultCatalystSlots(),

    subFlatAtk: 0,
    subFlatHp: 0,
    subFlatDef: 0,
    subAtkPct: 0,
    subHpPct: 0,
    subDefPct: 0,
    subCritRate: 0,
    subCritDmg: 0,
    subAbnCritRate: 0,
    subAbnCritDmg: 0,
    subElemDmg: 0,
    subAllDmg: 0,
    subSkillDmg: 0,
    subIgnoreDef: 0,
    subNonBreakDmg: 0,
    subFinalDmg: 0,

    buffAtkPct: 0,
    buffCritRate: 0,
    buffCritDmg: 0,
    buffAbnCritRate: 0,
    buffAbnCritDmg: 0,
    buffDmgBonus: 0,
    buffSkillMvBonus: 0,
    buffFinalDmg: 0,

    overrideAtk: '',
    overrideHp: '',
    overrideDef: '',
    overrideCritRate: '',
    overrideCritDmg: '',
    overrideAbnCritRate: '',
    overrideAbnCritDmg: '',
  };
}

const DEFAULT_ENEMY_STATE: EnemyState = {
  enemyId: enemies.find((e) => e.id === 9001)?.id ?? enemies[0]?.id ?? 0,
  level: 80,
  isStunned: false,
  defShredPct: 0,
  resShredPct: 0,
  customDefOverride: '',
  customResOverride: '',
  customUnstunDrOverride: '',
  customHp: 0,
};

const DEFAULT_FORMULA: FormulaConfig = {
  defK: 400,
  defFormulaMode: 'level',
  halveNegativeRes: true,
  parryAssist: false,
  attackAssist: false,
};

const DEFAULT_TEAM: (number | null)[] = [1001, 1502, 1004, 1501];
const STORAGE_KEY = 'sp_damage_calc_v5';

function readSharedPinFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const searchPin = new URLSearchParams(window.location.search).get('pin');
  if (searchPin) return searchPin;
  const h = window.location.hash;
  const qIdx = h.indexOf('?');
  if (qIdx >= 0) {
    return new URLSearchParams(h.slice(qIdx + 1)).get('pin');
  }
  return null;
}

const VALID_WIKI_SECTIONS = new Set<WikiSection>([
  'characters',
  'motives',
  'epiphanies',
  'suits',
  'enemies',
  'quests',
  'story',
  'items',
]);
const VALID_WIKI_CHAR_TABS = new Set<WikiCharTab>([
  'bis',
  'skills',
  'methods',
  'constellations',
  'model3d',
]);

function readSharedWikiFromUrl(): WikiFocusTarget | null {
  if (typeof window === 'undefined') return null;
  let params = new URLSearchParams(window.location.search);
  let rawSec = params.get('wiki');
  if (!rawSec) {
    const h = window.location.hash;
    const qIdx = h.indexOf('?');
    if (qIdx >= 0) {
      params = new URLSearchParams(h.slice(qIdx + 1));
      rawSec = params.get('wiki');
    }
  }
  if (!rawSec) return null;
  const sec = rawSec.toLowerCase() as WikiSection;
  if (!VALID_WIKI_SECTIONS.has(sec)) return null;
  const rawId = params.get('id');
  const parsedId = rawId && /^\d+$/.test(rawId) ? Number(rawId) : undefined;
  const rawTab = params.get('tab')?.toLowerCase() as WikiCharTab | undefined;
  const charTab = rawTab && VALID_WIKI_CHAR_TABS.has(rawTab) ? rawTab : undefined;
  return { section: sec, itemId: parsedId, charTab, nonce: Date.now() };
}

export default function App() {
  const [activeTool, setActiveTool] = useState<ToolPage>(() => {
    if (typeof window !== 'undefined') {
      if (readSharedPinFromUrl()) return 'map';
      if (readSharedWikiFromUrl()) return 'wiki';
      const h = window.location.hash.toLowerCase();
      if (h.includes('calc')) return 'calculator';
      if (h.includes('card')) return 'buildcard';
      if (h.includes('plan') || h.includes('ascen')) return 'planner';
      if (h.includes('pull')) return 'pulls';
      if (h.includes('gambit') || h.includes('balatro')) return 'gambit';
      if (h.includes('calendar')) return 'calendar';
      if (h.includes('code')) return 'codes';
      if (h.includes('map')) return 'map';
      if (h.includes('wiki') || h.includes('compendium')) return 'wiki';
    }
    return 'home';
  });

  const [mapFocusTarget, setMapFocusTarget] = useState<MapFocusTarget | null>(() => {
    const sharedPin = readSharedPinFromUrl();
    if (!sharedPin) return null;
    return { pinId: sharedPin, keepFilters: true, nonce: Date.now() };
  });

  const [wikiFocusTarget, setWikiFocusTarget] = useState<WikiFocusTarget | null>(() =>
    readSharedWikiFromUrl()
  );

  useEffect(() => {
    const onHash = () => {
      const sharedPin = readSharedPinFromUrl();
      if (sharedPin) {
        setMapFocusTarget({ pinId: sharedPin, keepFilters: true, nonce: Date.now() });
        setActiveTool('map');
        return;
      }
      const sharedWiki = readSharedWikiFromUrl();
      if (sharedWiki) {
        setWikiFocusTarget(sharedWiki);
        setActiveTool('wiki');
        return;
      }
      const h = window.location.hash.toLowerCase();
      if (!h || h === '#' || h.includes('home')) setActiveTool('home');
      else if (h.includes('card')) setActiveTool('buildcard');
      else if (h.includes('plan') || h.includes('ascen')) setActiveTool('planner');
      else if (h.includes('pull')) setActiveTool('pulls');
      else if (h.includes('gambit') || h.includes('balatro')) setActiveTool('gambit');
      else if (h.includes('calendar')) setActiveTool('calendar');
      else if (h.includes('code')) setActiveTool('codes');
      else if (h.includes('map')) setActiveTool('map');
      else if (h.includes('wiki') || h.includes('compendium')) setActiveTool('wiki');
      else if (h.includes('calc')) setActiveTool('calculator');
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const switchTool = (page: ToolPage) => {
    setActiveTool(page);
    if (typeof window !== 'undefined') {
      const hash =
        page === 'home'
          ? ''
          : page === 'buildcard'
          ? '#buildcard'
          : page === 'planner'
          ? '#planner'
          : page === 'pulls'
          ? '#pulls'
          : page === 'gambit'
          ? '#gambit'
          : page === 'calendar'
          ? '#calendar'
          : page === 'codes'
          ? '#codes'
          : page === 'map'
          ? '#map'
          : page === 'wiki'
          ? '#wiki'
          : '#calculator';
      const url = new URL(window.location.href);
      if (page !== 'map') {
        url.searchParams.delete('pin');
      }
      if (page !== 'wiki') {
        url.searchParams.delete('wiki');
        url.searchParams.delete('id');
        url.searchParams.delete('tab');
      }
      url.hash = hash;
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const handleJumpToMap = (target: MapJumpTarget) => {
    setMapFocusTarget({ ...target, nonce: Date.now() });
    switchTool('map');
  };

  const [selectedCharId, setSelectedCharId] = useState<number>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (saved.selectedCharId && characters.some((c) => c.id === saved.selectedCharId)) {
        return saved.selectedCharId;
      }
    } catch {
      // ignore
    }
    return characters[0]?.id ?? 1001;
  });

  const [teamIds, setTeamIds] = useState<(number | null)[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (Array.isArray(saved.teamIds) && saved.teamIds.length === 4) {
        return saved.teamIds;
      }
    } catch {
      // ignore
    }
    return DEFAULT_TEAM;
  });

  const [activeTeamBuffIds, setActiveTeamBuffIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (Array.isArray(saved.activeTeamBuffIds)) {
        return saved.activeTeamBuffIds;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const character = useMemo(
    () => characters.find((c) => c.id === selectedCharId) ?? characters[0],
    [selectedCharId]
  );

  const [buildsByChar, setBuildsByChar] = useState<Record<number, BuildConfig>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (saved.buildsByChar && typeof saved.buildsByChar === 'object') {
        return saved.buildsByChar;
      }
    } catch {
      // ignore
    }
    return {};
  });

  const [skillLevelsByChar, setSkillLevelsByChar] = useState<
    Record<number, Record<number, number>>
  >(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (saved.skillLevelsByChar && typeof saved.skillLevelsByChar === 'object') {
        return saved.skillLevelsByChar;
      }
    } catch {
      // ignore
    }
    return {};
  });

  const [rotationsByChar, setRotationsByChar] = useState<Record<number, RotationItem[]>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (saved.rotationsByChar && typeof saved.rotationsByChar === 'object') {
        return saved.rotationsByChar;
      }
    } catch {
      // ignore
    }
    return {};
  });

  const [enemyState, setEnemyState] = useState<EnemyState>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (saved.enemyState) return { ...DEFAULT_ENEMY_STATE, ...saved.enemyState };
    } catch {
      // ignore
    }
    return DEFAULT_ENEMY_STATE;
  });

  const [formula, setFormula] = useState<FormulaConfig>(DEFAULT_FORMULA);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showCloudSyncModal, setShowCloudSyncModal] = useState(false);
  const [syncRevision, setSyncRevision] = useState(0);

  const handleImportSnapshot = (snap: Partial<CalculatorExportPayload>) => {
    const cid =
      snap.character?.id && characters.some((c) => c.id === snap.character!.id)
        ? snap.character.id
        : character.id;
    const targetChar = characters.find((c) => c.id === cid) ?? character;
    setSelectedCharId(cid);
    if (snap.build) {
      setBuildsByChar((prev) => ({
        ...prev,
        [cid]: { ...makeDefaultBuild(targetChar), ...snap.build },
      }));
    }
    if (snap.skillLevels) {
      setSkillLevelsByChar((prev) => ({ ...prev, [cid]: snap.skillLevels! }));
    }
    if (Array.isArray(snap.rotation)) {
      setRotationsByChar((prev) => ({ ...prev, [cid]: snap.rotation! }));
    }
    if (snap.enemyState) {
      setEnemyState((prev) => ({ ...prev, ...snap.enemyState }));
    }
    if (snap.formula) {
      setFormula((prev) => ({ ...prev, ...snap.formula }));
    }
    if (Array.isArray(snap.teamIds) && snap.teamIds.length === 4) {
      setTeamIds(snap.teamIds);
    }
    if (Array.isArray(snap.activeTeamBuffIds)) {
      setActiveTeamBuffIds(snap.activeTeamBuffIds);
    }
  };

  const handleApplyCloudPayload = (payload: CloudSyncPayload) => {
    const calc = payload.calculator;
    if (calc) {
      if (
        typeof calc.selectedCharId === 'number' &&
        characters.some((c) => c.id === calc.selectedCharId)
      ) {
        setSelectedCharId(calc.selectedCharId);
      }
      if (calc.buildsByChar && typeof calc.buildsByChar === 'object') {
        setBuildsByChar(calc.buildsByChar as Record<number, BuildConfig>);
      }
      if (calc.skillLevelsByChar && typeof calc.skillLevelsByChar === 'object') {
        setSkillLevelsByChar(calc.skillLevelsByChar);
      }
      if (calc.rotationsByChar && typeof calc.rotationsByChar === 'object') {
        setRotationsByChar(calc.rotationsByChar as Record<number, RotationItem[]>);
      }
      if (calc.enemyState && typeof calc.enemyState === 'object') {
        setEnemyState((prev) => ({ ...prev, ...(calc.enemyState as Partial<EnemyState>) }));
      }
      if (Array.isArray(calc.teamIds) && calc.teamIds.length === 4) {
        setTeamIds(calc.teamIds);
      }
      if (Array.isArray(calc.activeTeamBuffIds)) {
        setActiveTeamBuffIds(calc.activeTeamBuffIds);
      }
    }
    // Remount Planner, Map & Wiki views so they immediately pick up the freshly downloaded data
    setSyncRevision((r) => r + 1);
  };

  const currentBuild = useMemo(
    () => buildsByChar[character.id] ?? makeDefaultBuild(character),
    [buildsByChar, character]
  );

  const currentSkillLevels = useMemo(
    () => skillLevelsByChar[character.id] ?? {},
    [skillLevelsByChar, character.id]
  );

  const currentRotation = useMemo(
    () => rotationsByChar[character.id] ?? [],
    [rotationsByChar, character.id]
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          selectedCharId,
          buildsByChar,
          skillLevelsByChar,
          rotationsByChar,
          enemyState,
          teamIds,
          activeTeamBuffIds,
        })
      );
    } catch {
      // ignore storage quota
    }
  }, [
    selectedCharId,
    buildsByChar,
    skillLevelsByChar,
    rotationsByChar,
    enemyState,
    teamIds,
    activeTeamBuffIds,
  ]);

  const getBuildForChar = (c: CharacterDef) => buildsByChar[c.id] ?? makeDefaultBuild(c);

  const handleSelectFromRoster = (cid: number) => {
    setSelectedCharId(cid);
    // If not already in team, put in Slot 1 so team damage updates live
    if (!teamIds.includes(cid)) {
      setTeamIds((prev) => [cid, prev[1], prev[2], prev[3]]);
    }
  };

  const handleSetTeamSlot = (slotIdx: number, cid: number | null) => {
    setTeamIds((prev) => {
      const next = [...prev];
      if (cid !== null) {
        // Swap if already in another slot
        const existingIdx = next.indexOf(cid);
        if (existingIdx !== -1 && existingIdx !== slotIdx) {
          next[existingIdx] = next[slotIdx];
        }
      }
      next[slotIdx] = cid;
      return next;
    });
    if (cid !== null) {
      setSelectedCharId(cid);
    }
  };

  const handleToggleTeamBuff = (buffId: string) => {
    setActiveTeamBuffIds((prev) =>
      prev.includes(buffId) ? prev.filter((id) => id !== buffId) : [...prev, buffId]
    );
  };

  const activeTeamBuffObjs = useMemo(
    () => teamBuffs.filter((b) => activeTeamBuffIds.includes(b.id)),
    [activeTeamBuffIds]
  );

  // Squad Reactor power cost & automatic team-wide Catalyst buffs (Asphaltnium, Heavy Black Lead, Wolframite, etc.)
  const squadBuilds = useMemo(
    () =>
      teamIds
        .filter((id): id is number => id !== null)
        .map((id) => {
          const c = characters.find((x) => x.id === id);
          return c ? buildsByChar[c.id] ?? makeDefaultBuild(c) : null;
        })
        .filter((b): b is BuildConfig => b !== null),
    [teamIds, buildsByChar]
  );

  const squadReactorCost = useMemo(
    () => squadBuilds.reduce((sum, b) => sum + getCharacterReactorCost(b.catalysts), 0),
    [squadBuilds]
  );

  const squadCatalystBuffs = useMemo(
    () => collectSquadTeamCatalystBuffs(squadBuilds, catalysts),
    [squadBuilds]
  );

  const effectiveTeamBuffObjs = useMemo(
    () => mergeTeamBuffsWithSquadCatalysts(activeTeamBuffObjs, squadCatalystBuffs),
    [activeTeamBuffObjs, squadCatalystBuffs]
  );

  // Enemy state including active team DEF/RES shred debuffs
  const effectiveEnemyState = useMemo<EnemyState>(() => {
    let extraDef = 0;
    let extraRes = 0;
    for (const b of effectiveTeamBuffObjs) {
      extraDef += b.effects.defShred || 0;
      extraRes += b.effects.resShred || 0;
    }
    return {
      ...enemyState,
      defShredPct: enemyState.defShredPct + extraDef,
      resShredPct: enemyState.resShredPct + extraRes,
    };
  }, [enemyState, effectiveTeamBuffObjs]);

  const updateBuild = (patch: Partial<BuildConfig>) => {
    setBuildsByChar((prev) => ({
      ...prev,
      [character.id]: {
        ...(prev[character.id] ?? makeDefaultBuild(character)),
        ...patch,
      },
    }));
  };

  const resetCurrentBuild = () => {
    setBuildsByChar((prev) => ({
      ...prev,
      [character.id]: makeDefaultBuild(character),
    }));
  };

  const selectedMotive = useMemo(
    () => motives.find((m) => m.id === currentBuild.motiveId) ?? null,
    [currentBuild.motiveId]
  );
  const selectedEpiphany = useMemo(
    () => epiphanies.find((e) => e.id === currentBuild.epiphanyId) ?? null,
    [currentBuild.epiphanyId]
  );
  const selectedEnemy = useMemo(
    () => enemies.find((e) => e.id === enemyState.enemyId) ?? enemies[0],
    [enemyState.enemyId]
  );

  const computedStats = useMemo(
    () =>
      computeCharacterStats(
        character,
        currentBuild,
        meta,
        selectedMotive,
        selectedEpiphany,
        enchants,
        suits,
        effectiveTeamBuffObjs,
        catalysts
      ),
    [
      character,
      currentBuild,
      selectedMotive,
      selectedEpiphany,
      effectiveTeamBuffObjs,
    ]
  );

  const handleSkillLevel = (skillId: number, lv: number) => {
    setSkillLevelsByChar((prev) => ({
      ...prev,
      [character.id]: {
        ...(prev[character.id] ?? {}),
        [skillId]: lv,
      },
    }));
  };

  const handleSetAllSkillLevels = (lv: number) => {
    const next: Record<number, number> = {};
    for (const s of character.skills) next[s.id] = lv;
    setSkillLevelsByChar((prev) => ({ ...prev, [character.id]: next }));
  };

  const handleAddRotationBatch = (items: Omit<RotationItem, 'uid' | 'count'>[]) => {
    setRotationsByChar((prev) => {
      const list = [...(prev[character.id] ?? [])];
      const now = Date.now();
      items.forEach((item, idx) => {
        // Only merge with the immediately preceding step so chronological buff/stack order is preserved!
        const last = list[list.length - 1];
        if (
          last &&
          last.skillId === item.skillId &&
          last.itemId === item.itemId &&
          last.isRawHit === item.isRawHit &&
          !!last.isResonance === !!item.isResonance
        ) {
          list[list.length - 1] = {
            ...last,
            count: last.count + 1,
          };
        } else {
          list.push({
            ...item,
            uid: `${item.skillId}-${item.itemId}-${now}-${idx}`,
            count: 1,
          });
        }
      });
      return { ...prev, [character.id]: list };
    });
  };

  const handleMoveRotationItem = (fromIdx: number, toIdx: number) => {
    setRotationsByChar((prev) => {
      const list = [...(prev[character.id] ?? [])];
      if (toIdx < 0 || toIdx >= list.length || fromIdx === toIdx) return prev;
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      return { ...prev, [character.id]: list };
    });
  };

  const handleAddRotation = (item: Omit<RotationItem, 'uid' | 'count'>) => {
    handleAddRotationBatch([item]);
  };

  return (
    <div className="min-h-screen flex flex-col overflow-x-hidden">
      {/* Top Navbar (2-row on phones/tablets/split-screen, single-row on xl+ desktop) */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#090b10]/90 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 py-2.5 xl:py-0 xl:h-14 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2 xl:gap-3">
          {/* Row 1 below xl: Brand left + Actions right; inline on xl+ via xl:contents */}
          <div className="flex items-center justify-between gap-2 xl:contents">
            <button
              type="button"
              onClick={() => switchTool('home')}
              title="Return to Detective Case Board"
              className="flex items-center gap-2.5 shrink-0 xl:order-1 text-left group cursor-pointer"
            >
              <img
                src="./assets/ui/Silver_palace.png"
                alt="Silver Palace"
                className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg object-cover shadow-md border transition shrink-0 ${
                  activeTool === 'home'
                    ? 'border-[#f3d99d]/75 ring-1 ring-[#d4af68]/45'
                    : 'border-[#e6c88a]/40 group-hover:border-[#f3d99d]/75'
                }`}
              />
              <div className="font-display text-sm sm:text-base font-bold tracking-wider text-white whitespace-nowrap group-hover:text-[#f3d99d] transition">
                SILVER PALACE <span className="text-[#e6c88a]">TOOLS</span>
              </div>
            </button>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 xl:order-3 xl:ml-auto">
              <button
                type="button"
                onClick={() => setShowCloudSyncModal(true)}
                title="Sync Builds, Ascension Planner, Pulls, Map Pins & Wiki Quests across devices"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/18 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 transition whitespace-nowrap"
              >
                <Cloud className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Cloud Sync</span>
              </button>

              {activeTool === 'calculator' && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowExportModal(true)}
                    title="Export or Import Builds, Attacks & Rotations"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#d4af68]/18 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/40 transition whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Export / Import</span>
                  </button>
                  <button
                    type="button"
                    onClick={resetCurrentBuild}
                    title="Reset current character build to defaults"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/12 text-slate-300 border border-white/10 transition whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Reset Build</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Row 2 below xl (full-width bar); centered inline tabs on xl+ — hidden on Detective Board home */}
          {activeTool !== 'home' && (
          <nav className="grid grid-cols-5 lg:grid-cols-10 xl:flex xl:items-center gap-1 bg-white/[0.04] p-1 rounded-xl border border-white/10 w-full xl:w-auto xl:order-2">
            <button
              type="button"
              onClick={() => switchTool('home')}
              title="Detective Case Board (Home)"
              className="flex items-center justify-center gap-1 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition text-slate-400 hover:text-slate-200 border border-transparent"
            >
              <Home className="w-3.5 h-3.5 shrink-0" />
              <span className="xl:hidden">Board</span>
            </button>
            <button
              type="button"
              onClick={() => switchTool('calculator')}
              className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition ${
                activeTool === 'calculator'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Calculator className="w-3.5 h-3.5 shrink-0" />
              <span className="2xl:hidden">Calc</span>
              <span className="hidden 2xl:inline">Calculator</span>
            </button>
            <button
              type="button"
              onClick={() => switchTool('buildcard')}
              className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition ${
                activeTool === 'buildcard'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="2xl:hidden">Card</span>
              <span className="hidden 2xl:inline">Build Card</span>
            </button>
            <button
              type="button"
              onClick={() => switchTool('planner')}
              className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition ${
                activeTool === 'planner'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Hammer className="w-3.5 h-3.5 shrink-0" />
              <span>Planner</span>
            </button>
            <button
              type="button"
              onClick={() => switchTool('pulls')}
              className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition ${
                activeTool === 'pulls'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="2xl:hidden">Pulls</span>
              <span className="hidden 2xl:inline">Pull Tracker</span>
            </button>
            <button
              type="button"
              onClick={() => switchTool('gambit')}
              className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition ${
                activeTool === 'gambit'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Spade className="w-3.5 h-3.5 shrink-0" />
              <span className="2xl:hidden">Gambit</span>
              <span className="hidden 2xl:inline">Scarlet Gambit</span>
            </button>
            <button
              type="button"
              onClick={() => switchTool('calendar')}
              className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition ${
                activeTool === 'calendar'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5 shrink-0" />
              <span className="lg:hidden">Cal</span>
              <span className="hidden lg:inline">Calendar</span>
            </button>
            <button
              type="button"
              onClick={() => switchTool('codes')}
              className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition ${
                activeTool === 'codes'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Gift className="w-3.5 h-3.5 shrink-0" />
              <span>Codes</span>
            </button>
            <button
              type="button"
              onClick={() => switchTool('map')}
              className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition ${
                activeTool === 'map'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="2xl:hidden">Map</span>
              <span className="hidden 2xl:inline">Interactive Map</span>
            </button>
            <button
              type="button"
              onClick={() => switchTool('wiki')}
              className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1.5 xl:py-1 rounded-lg text-[10.5px] sm:text-xs font-semibold whitespace-nowrap transition ${
                activeTool === 'wiki'
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Wiki</span>
            </button>
          </nav>
          )}
        </div>
      </header>

      {/* Main Content */}
      {activeTool === 'map' ? (
        <main className="flex-1 w-full overflow-hidden">
          <Suspense
            fallback={
              <div className="flex items-center justify-center h-[calc(100vh-80px)] text-sm text-slate-400">
                Loading Silvernia Interactive Map...
              </div>
            }
          >
            <InteractiveMapView
              key={syncRevision}
              focusTarget={mapFocusTarget}
              onClearFocusTarget={() => setMapFocusTarget(null)}
            />
          </Suspense>
        </main>
      ) : (
        <main
          className={`flex-1 max-w-[1600px] w-full mx-auto px-3 sm:px-6 ${
            activeTool === 'home'
              ? 'py-2 sm:py-3 flex flex-col justify-center'
              : 'py-3 sm:py-4 space-y-4'
          }`}
        >
          {activeTool === 'home' ? (
            <DetectiveBoardHome
              key={syncRevision}
              activeCharacter={character}
              activeBuild={currentBuild}
              charactersCount={characters.length}
              motivesCount={motives.length}
              enemiesCount={enemies.length}
              savedBuildsCount={Object.keys(buildsByChar).length}
              meta={meta}
              onSelectTool={(tool) => switchTool(tool)}
              onOpenWikiSection={(section) => {
                setWikiFocusTarget({ section, nonce: Date.now() });
                switchTool('wiki');
              }}
              onOpenCloudSync={() => setShowCloudSyncModal(true)}
            />
          ) : activeTool === 'buildcard' ? (
            <BuildCardModal
              inline
              character={character}
              characters={characters}
              onSelectCharacter={handleSelectFromRoster}
              build={currentBuild}
              onChangeBuild={updateBuild}
              stats={computedStats}
              meta={meta}
              motive={selectedMotive}
              motives={motives}
              epiphany={selectedEpiphany}
              epiphanies={epiphanies}
              enchants={enchants}
              suits={suits}
              catalysts={catalysts}
              activeTeamBuffs={effectiveTeamBuffObjs}
              skillLevels={currentSkillLevels}
              onChangeSkillLevel={handleSkillLevel}
            />
          ) : activeTool === 'planner' ? (
            <Suspense
              fallback={
                <div className="flex items-center justify-center py-20 text-sm text-slate-400">
                  Loading Ascension &amp; Material Farming Planner...
                </div>
              }
            >
              <AscensionPlannerView
                key={syncRevision}
                characters={characters}
                motives={motives}
                epiphanies={epiphanies}
                activeCharacter={character}
                activeBuild={currentBuild}
                onJumpToMap={handleJumpToMap}
              />
            </Suspense>
          ) : activeTool === 'pulls' ? (
            <PullTrackerView
              key={syncRevision}
              gacha={gachaCatalog}
              characters={characters}
              motives={motives}
            />
          ) : activeTool === 'gambit' ? (
            <Suspense
              fallback={
                <div className="flex items-center justify-center py-20 text-sm text-slate-400">
                  Loading Scarlet Gambit Advisor...
                </div>
              }
            >
              <ScarletGambitView />
            </Suspense>
          ) : activeTool === 'calendar' ? (
            <Suspense
              fallback={
                <div className="flex items-center justify-center py-20 text-sm text-slate-400">
                  Loading Version Calendar...
                </div>
              }
            >
              <VersionCalendarView
                characters={characters}
                motives={motives}
                gacha={gachaCatalog}
                meta={meta}
                onOpenCharInCalc={(cid) => {
                  handleSelectFromRoster(cid);
                  switchTool('calculator');
                }}
              />
            </Suspense>
          ) : activeTool === 'codes' ? (
            <Suspense
              fallback={
                <div className="flex items-center justify-center py-20 text-sm text-slate-400">
                  Loading Redeem Codes...
                </div>
              }
            >
              <RedeemCodesPanel />
            </Suspense>
          ) : activeTool === 'wiki' ? (
            <Suspense
              fallback={
                <div className="flex items-center justify-center py-20 text-sm text-slate-400">
                  Loading Silver Palace Compendium...
                </div>
              }
            >
              <WikiView
                key={syncRevision}
                characters={characters}
                motives={motives}
                epiphanies={epiphanies}
                suits={suits}
                enemies={enemies}
                meta={meta}
                focusTarget={wikiFocusTarget}
                onJumpToMap={handleJumpToMap}
                onOpenCharInCalc={(cid) => {
                  handleSelectFromRoster(cid);
                  switchTool('calculator');
                }}
                onApplyBisLoadoutInCalc={(cid, mid, eid, sid) => {
                  const targetChar = characters.find((c) => c.id === cid) ?? character;
                  handleSelectFromRoster(targetChar.id);
                  setBuildsByChar((prev) => {
                    const base = prev[targetChar.id] ?? makeDefaultBuild(targetChar);
                    return {
                      ...prev,
                      [targetChar.id]: {
                        ...base,
                        motiveId: mid,
                        epiphanyId: eid,
                        suitId: sid,
                        subEquipment: [
                          { ...base.subEquipment[0], suitId: sid },
                          { ...base.subEquipment[1], suitId: sid },
                          { ...base.subEquipment[2], suitId: sid },
                          { ...base.subEquipment[3], suitId: sid },
                        ],
                      },
                    };
                  });
                  switchTool('calculator');
                }}
                onEquipMotiveInCalc={(mid) => {
                  const mot = motives.find((m) => m.id === mid);
                  // If motive belongs to a different role, switch to a matching character if available
                  let targetChar = character;
                  if (mot && mot.identityId !== character.identityId) {
                    const match = characters.find((c) => c.identityId === mot.identityId);
                    if (match) {
                      targetChar = match;
                      handleSelectFromRoster(match.id);
                    }
                  }
                  setBuildsByChar((prev) => ({
                    ...prev,
                    [targetChar.id]: {
                      ...(prev[targetChar.id] ?? makeDefaultBuild(targetChar)),
                      motiveId: mid,
                    },
                  }));
                  switchTool('calculator');
                }}
                onEquipEpiphanyInCalc={(eid) => {
                  setBuildsByChar((prev) => ({
                    ...prev,
                    [character.id]: {
                      ...(prev[character.id] ?? makeDefaultBuild(character)),
                      epiphanyId: eid,
                    },
                  }));
                  switchTool('calculator');
                }}
                onEquipSuitInCalc={(sid) => {
                  setBuildsByChar((prev) => {
                    const base = prev[character.id] ?? makeDefaultBuild(character);
                    return {
                      ...prev,
                      [character.id]: {
                        ...base,
                        suitId: sid,
                        subEquipment: [
                          { ...base.subEquipment[0], suitId: sid },
                          { ...base.subEquipment[1], suitId: sid },
                          { ...base.subEquipment[2], suitId: sid },
                          { ...base.subEquipment[3], suitId: sid },
                        ],
                      },
                    };
                  });
                  switchTool('calculator');
                }}
                onOpenEnemyInCalc={(enemyId, lv) => {
                  setEnemyState((prev) => ({ ...prev, enemyId, level: lv }));
                  switchTool('calculator');
                }}
              />
            </Suspense>
          ) : (
            <>
              <CharacterSelector
                characters={characters}
                elements={meta.elements}
                selectedId={character.id}
                onSelect={handleSelectFromRoster}
              />

              <TeamBuilderPanel
                characters={characters}
                motives={motives}
                epiphanies={epiphanies}
                enchants={enchants}
                suits={suits}
                catalysts={catalysts}
                teamBuffs={teamBuffs}
                meta={meta}
                enemy={selectedEnemy}
                enemyState={enemyState}
                formula={formula}
                teamIds={teamIds}
                activeCharId={character.id}
                buildsByChar={buildsByChar}
                getBuildForChar={getBuildForChar}
                skillLevelsByChar={skillLevelsByChar}
                rotationsByChar={rotationsByChar}
                activeTeamBuffIds={activeTeamBuffIds}
                onSetTeamSlot={handleSetTeamSlot}
                onSelectActiveChar={setSelectedCharId}
                onToggleTeamBuff={handleToggleTeamBuff}
                onSetActiveTeamBuffs={setActiveTeamBuffIds}
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Left Column: Build & Target Enemy */}
                <div className="lg:col-span-4 xl:col-span-4 space-y-4">
                  <BuildPanel
                    character={character}
                    build={currentBuild}
                    meta={meta}
                    motives={motives}
                    epiphanies={epiphanies}
                    enchants={enchants}
                    suits={suits}
                    catalysts={catalysts}
                    squadReactorCost={squadReactorCost}
                    activeSquadCatalystBuffs={squadCatalystBuffs}
                    onChange={updateBuild}
                    onResetOverrides={() =>
                      updateBuild({
                        overrideAtk: '',
                        overrideHp: '',
                        overrideDef: '',
                        overrideCritRate: '',
                        overrideCritDmg: '',
                        overrideAbnCritRate: '',
                        overrideAbnCritDmg: '',
                      })
                    }
                  />

                  <EnemyPanel
                    enemies={enemies}
                    elements={meta.elements}
                    meta={meta}
                    enemyState={enemyState}
                    formula={formula}
                    pursueBreakDef={computedStats.pursueBreakDef}
                    onChangeEnemy={(patch) => setEnemyState((prev) => ({ ...prev, ...patch }))}
                    onChangeFormula={(patch) => setFormula((prev) => ({ ...prev, ...patch }))}
                  />
                </div>

                {/* Right Column: Hero Sheet, Skills, Engine Hits & Rotation */}
                <div className="lg:col-span-8 xl:col-span-8">
                  <SkillsDamageView
                    character={character}
                    build={currentBuild}
                    onChangeBuild={updateBuild}
                    selectedMotive={selectedMotive}
                    selectedEpiphany={selectedEpiphany}
                    motives={motives}
                    epiphanies={epiphanies}
                    enchants={enchants}
                    suits={suits}
                    catalysts={catalysts}
                    activeTeamBuffs={effectiveTeamBuffObjs}
                    stats={computedStats}
                    enemy={selectedEnemy}
                    enemyState={effectiveEnemyState}
                    meta={meta}
                    formula={formula}
                    skillLevels={currentSkillLevels}
                    onChangeSkillLevel={handleSkillLevel}
                    onSetAllSkillLevels={handleSetAllSkillLevels}
                    rotation={currentRotation}
                    onAddToRotation={handleAddRotation}
                    onAddBatchToRotation={handleAddRotationBatch}
                    onMoveRotationItem={handleMoveRotationItem}
                    onUpdateRotationCount={(uid, count) =>
                      setRotationsByChar((prev) => ({
                        ...prev,
                        [character.id]: (prev[character.id] ?? []).map((x) =>
                          x.uid === uid ? { ...x, count } : x
                        ),
                      }))
                    }
                    onRemoveRotationItem={(uid) =>
                      setRotationsByChar((prev) => ({
                        ...prev,
                        [character.id]: (prev[character.id] ?? []).filter((x) => x.uid !== uid),
                      }))
                    }
                    onClearRotation={() =>
                      setRotationsByChar((prev) => ({ ...prev, [character.id]: [] }))
                    }
                  />
                </div>
              </div>
            </>
          )}
        </main>
      )}

      {activeTool !== 'map' && <SiteFooter />}

      {showExportModal && activeTool === 'calculator' && (
        <ExportImportModal
          character={character}
          build={currentBuild}
          stats={computedStats}
          motive={selectedMotive}
          epiphany={selectedEpiphany}
          enchants={enchants}
          suits={suits}
          catalysts={catalysts}
          enemy={selectedEnemy}
          enemyState={enemyState}
          effectiveEnemyState={effectiveEnemyState}
          formula={formula}
          meta={meta}
          skillLevels={currentSkillLevels}
          rotation={currentRotation}
          teamIds={teamIds}
          activeTeamBuffIds={activeTeamBuffIds}
          activeTeamBuffObjs={effectiveTeamBuffObjs}
          onImport={handleImportSnapshot}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showCloudSyncModal && (
        <CloudSyncModal
          calculatorState={{
            selectedCharId,
            buildsByChar,
            skillLevelsByChar,
            rotationsByChar,
            enemyState,
            teamIds,
            activeTeamBuffIds,
          }}
          onApplyCloudPayload={handleApplyCloudPayload}
          onClose={() => setShowCloudSyncModal(false)}
        />
      )}
    </div>
  );
}