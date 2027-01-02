import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Compass,
  Dices,
  Download,
  ExternalLink,
  Filter,
  Hammer,
  Info,
  MapPin,
  Minus,
  Package,
  Plus,
  RotateCcw,
  Sparkles,
  Swords,
  Trash2,
  Zap,
} from 'lucide-react';
import rawAscension from '../data/ascensionData.json';
import type { BuildConfig, CharacterDef, EpiphanyDef, MotiveDef } from '../types';
import { EpiphanyForecasterPanel } from './EpiphanyForecasterPanel';
import {
  calculateAscensionPlan,
  calculateVitalityEstimate,
  clampBreakForLevel,
  DIFFICULTY_TIERS,
  getValidBreakRange,
  makeDefaultCharacterPlan,
  makeDefaultMotivePlan,
  OUNCE_ITEM_ID,
  VITALITY_PER_DAY,
  type AscensionDataset,
  type CharacterPlanEntry,
  type ComputedMaterialNeed,
  type FarmingDifficultyTier,
  type MapJumpTarget,
  type MaterialGroup,
  type MaterialInventory,
  type MotivePlanEntry,
} from '../engine/ascensionPlanner';
import { PlannerMethodsTree } from './CharacterMethodsTree';
import { NumericLevelInput } from './NumericLevelInput';

const ASCENSION_DATA = rawAscension as unknown as AscensionDataset;
const STORAGE_KEY = 'sp_ascension_planner_v1';

const GROUP_META: { id: MaterialGroup; title: string; subtitle: string }[] = [
  { id: 'boss', title: 'Elemental Boss Drops', subtitle: 'Potential Exploration domains' },
  { id: 'specialty', title: 'Open-World Specialties', subtitle: 'Gathered across Silvernia' },
  { id: 'method', title: 'Method Mastery Materials', subtitle: 'Skills, Stat Nodes & Motive Breaks (3→1 craftable)' },
  { id: 'enemy', title: 'Enemy Drops', subtitle: 'Open-world enemy factions (3→1 craftable)' },
  { id: 'weekly', title: 'Weekly Boss & Crown', subtitle: 'Case Review bosses & rare upgrades' },
  { id: 'key', title: 'Motive Max-Break Keys', subtitle: 'Final Level 80 Motive Breakthrough' },
];

// DESIGN.md Section 3: Dark-mode-readable element UI colors (replaces dark raw game hexes)
const DESIGN_ELEMENT_COLORS: Record<string, string> = {
  Fire: '#fb923c',
  Ice: '#38bdf8',
  Thunder: '#facc15',
  Gravity: '#c084fc',
  Radiation: '#4ade80',
  Silver: '#e2e8f0',
  BlackIron: '#f87171',
};

function getDesignElementColor(elementKey: string, fallback: string): string {
  return DESIGN_ELEMENT_COLORS[elementKey] ?? fallback;
}

function formatExpBadge(expVal: number): string {
  if (expVal >= 1000) {
    const k = expVal / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(expVal);
}

function rarityFrameClass(rarity: number): string {
  if (rarity >= 5) return 'border-[#e6c88a]/75 bg-gradient-to-b from-[#d4af68]/20 to-[#0b0e16]';
  if (rarity === 4) return 'border-violet-400/65 bg-gradient-to-b from-violet-500/20 to-[#0b0e16]';
  if (rarity === 3) return 'border-sky-400/60 bg-gradient-to-b from-sky-500/18 to-[#0b0e16]';
  if (rarity === 2) return 'border-emerald-400/50 bg-gradient-to-b from-emerald-500/16 to-[#0b0e16]';
  return 'border-slate-500/45 bg-[#0b0e16]';
}

function rarityTextClass(rarity: number): string {
  if (rarity >= 5) return 'text-[#f3d99d]';
  if (rarity === 4) return 'text-violet-300';
  if (rarity === 3) return 'text-sky-300';
  if (rarity === 2) return 'text-emerald-300';
  return 'text-slate-200';
}

interface StoredPlannerState {
  charPlans: CharacterPlanEntry[];
  motivePlans: MotivePlanEntry[];
  inventory: MaterialInventory;
  useCrafting: boolean;
  difficultyTier?: FarmingDifficultyTier;
}

function loadPlannerState(): StoredPlannerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredPlannerState>;
      return {
        charPlans: Array.isArray(parsed.charPlans) ? parsed.charPlans : [],
        motivePlans: Array.isArray(parsed.motivePlans) ? parsed.motivePlans : [],
        inventory: parsed.inventory && typeof parsed.inventory === 'object' ? parsed.inventory : {},
        useCrafting: parsed.useCrafting ?? true,
        difficultyTier: parsed.difficultyTier ?? 5,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { charPlans: [], motivePlans: [], inventory: {}, useCrafting: true, difficultyTier: 5 };
}

interface AscensionPlannerViewProps {
  characters: CharacterDef[];
  motives: MotiveDef[];
  epiphanies: EpiphanyDef[];
  activeCharacter?: CharacterDef;
  activeBuild?: BuildConfig;
  onJumpToMap: (target: MapJumpTarget) => void;
}

export const AscensionPlannerView: React.FC<AscensionPlannerViewProps> = ({
  characters,
  motives,
  epiphanies,
  activeCharacter,
  activeBuild,
  onJumpToMap,
}) => {
  const initial = useMemo(() => loadPlannerState(), []);
  const [plannerTab, setPlannerTab] = useState<'ascension' | 'epiphany'>('ascension');
  const [charPlans, setCharPlans] = useState<CharacterPlanEntry[]>(initial.charPlans);
  const [motivePlans, setMotivePlans] = useState<MotivePlanEntry[]>(initial.motivePlans);
  const [inventory, setInventory] = useState<MaterialInventory>(initial.inventory);
  const [useCrafting, setUseCrafting] = useState<boolean>(initial.useCrafting);
  const [difficultyTier, setDifficultyTier] = useState<FarmingDifficultyTier>(
    initial.difficultyTier ?? 5
  );
  const [missingOnly, setMissingOnly] = useState<boolean>(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [addCharId, setAddCharId] = useState<number>(() => activeCharacter?.id ?? characters[0]?.id ?? 1501);
  const [addMotiveId, setAddMotiveId] = useState<number>(() => motives[0]?.id ?? 12053001);
  const [addMenuOpen, setAddMenuOpen] = useState<'char' | 'motive' | null>(null);
  const [addSearch, setAddSearch] = useState('');

  useEffect(() => {
    try {
      const payload: StoredPlannerState = {
        charPlans,
        motivePlans,
        inventory,
        useCrafting,
        difficultyTier,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota errors
    }
  }, [charPlans, motivePlans, inventory, useCrafting, difficultyTier]);

  const charById = useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters]);
  const motiveById = useMemo(() => new Map(motives.map((m) => [m.id, m])), [motives]);

  const summary = useMemo(
    () => calculateAscensionPlan(ASCENSION_DATA, charPlans, motivePlans, inventory, useCrafting),
    [charPlans, motivePlans, inventory, useCrafting]
  );

  const vitalityEstimate = useMemo(
    () => calculateVitalityEstimate(summary, difficultyTier),
    [summary, difficultyTier]
  );

  const setItemHave = (itemId: number, value: number) => {
    const clean = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
    setInventory((prev) => ({ ...prev, [itemId]: clean }));
  };

  const adjustItemHave = (itemId: number, delta: number) => {
    setInventory((prev) => ({
      ...prev,
      [itemId]: Math.max(0, Math.floor((prev[itemId] ?? 0) + delta)),
    }));
  };

  const handleAddCharacter = (cid: number) => {
    const def = ASCENSION_DATA.characters[String(cid)];
    if (!def) return;
    const entry = makeDefaultCharacterPlan(cid, def);
    setCharPlans((prev) => [entry, ...prev]);
    setExpandedIds((prev) => ({ ...prev, [entry.id]: true }));
    setAddMenuOpen(null);
    setAddSearch('');
  };

  const handleAddMotive = (mid: number) => {
    if (!ASCENSION_DATA.motives[String(mid)]) return;
    const entry = makeDefaultMotivePlan(mid);
    setMotivePlans((prev) => [entry, ...prev]);
    setExpandedIds((prev) => ({ ...prev, [entry.id]: true }));
    setAddMenuOpen(null);
    setAddSearch('');
  };

  const handleImportFromCalculator = () => {
    if (!activeCharacter || !activeBuild) return;
    const def = ASCENSION_DATA.characters[String(activeCharacter.id)];
    if (def) {
      const curLv = Math.max(1, Math.min(80, activeBuild.charLevel));
      const curBrk = clampBreakForLevel(curLv, activeBuild.charBreak, ASCENSION_DATA.charLevelCaps);
      const enabledNodes = new Set(activeBuild.enabledTalentNodes || []);
      const attrNodes: Record<number, { cur: boolean; target: boolean }> = {};
      for (const n of def.attrNodes) {
        const owned = enabledNodes.has(n.nodeId);
        attrNodes[n.nodeId] = { cur: owned, target: true };
      }
      const entry = makeDefaultCharacterPlan(activeCharacter.id, def, {
        curLevel: curLv,
        curBreak: curBrk,
        targetLevel: 80,
        targetBreak: 6,
        attrNodes,
      });
      setCharPlans((prev) => [entry, ...prev]);
      setExpandedIds((prev) => ({ ...prev, [entry.id]: true }));
    }

    if (activeBuild.motiveId && ASCENSION_DATA.motives[String(activeBuild.motiveId)]) {
      const mLv = Math.max(1, Math.min(80, activeBuild.motiveLevel));
      const mBrk = clampBreakForLevel(mLv, activeBuild.motiveBreak, ASCENSION_DATA.motiveLevelCaps);
      const mEntry = makeDefaultMotivePlan(activeBuild.motiveId, {
        curLevel: mLv,
        curBreak: mBrk,
        targetLevel: 80,
        targetBreak: Math.max(mBrk, 6),
      });
      setMotivePlans((prev) => [mEntry, ...prev]);
    }
  };

  const updateCharPlan = (id: string, updater: (p: CharacterPlanEntry) => CharacterPlanEntry) => {
    setCharPlans((prev) => prev.map((p) => (p.id === id ? updater(p) : p)));
  };

  const updateMotivePlan = (id: string, updater: (p: MotivePlanEntry) => MotivePlanEntry) => {
    setMotivePlans((prev) => prev.map((p) => (p.id === id ? updater(p) : p)));
  };

  const groupedMaterials = useMemo(() => {
    const filtered = missingOnly
      ? summary.materials.filter((m) => m.missing > 0)
      : summary.materials;
    return GROUP_META.map((g) => ({
      ...g,
      items: filtered.filter((m) => m.item.group === g.id),
    })).filter((g) => g.items.length > 0);
  }, [summary.materials, missingOnly]);

  const filteredCharsForAdd = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return characters
      .filter((c) => ASCENSION_DATA.characters[String(c.id)])
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.elementName.toLowerCase().includes(q))
      .sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name));
  }, [characters, addSearch]);

  const filteredMotivesForAdd = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return motives
      .filter((m) => ASCENSION_DATA.motives[String(m.id)])
      .filter((m) => !q || m.name.toLowerCase().includes(q) || m.identityName.toLowerCase().includes(q))
      .sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name));
  }, [motives, addSearch]);

  const ounceItem = ASCENSION_DATA.items[String(OUNCE_ITEM_ID)];
  const totalPlans = charPlans.length + motivePlans.length;

  return (
    <div className="space-y-4">
      {/* TOP HEADER & QUICK ACTIONS */}
      <section className="sp-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#d4af68]/15 border border-[#d4af68]/45 flex items-center justify-center shrink-0">
              {plannerTab === 'epiphany' ? (
                <Dices className="w-5 h-5 text-[#f3d99d]" />
              ) : (
                <Hammer className="w-5 h-5 text-[#f3d99d]" />
              )}
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#f3d99d] tracking-wide">
                {plannerTab === 'epiphany'
                  ? 'Epiphany Ending Effect Guesstimation'
                  : 'Ascension & Material Farming Planner'}
              </h2>
              <p className="text-xs text-slate-400">
                {plannerTab === 'epiphany'
                  ? 'Predict exact rolls, Surplus Materials, Ounce, Vitality runs, and farming days for your desired Ending Effects.'
                  : 'Queue Characters & Motives, track your owned materials, and click any item to jump directly to its farming location on the Interactive Map.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-[#0b0e16] p-1 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setPlannerTab('ascension')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  plannerTab === 'ascension'
                    ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/50'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Hammer className="w-3.5 h-3.5" />
                <span>Ascension &amp; Materials</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlannerTab('epiphany');
                  setAddMenuOpen(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  plannerTab === 'epiphany'
                    ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/50'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Dices className="w-3.5 h-3.5" />
                <span>Epiphany Guesstimation</span>
              </button>
            </div>
          </div>
        </div>

        {plannerTab === 'ascension' && (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/8">
            {activeCharacter && activeBuild && (
              <button
                type="button"
                onClick={handleImportFromCalculator}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#d4af68]/18 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/45 transition"
                title={`Copies your currently selected Damage Calculator build (${activeCharacter.name} Lv.${activeBuild.charLevel} + equipped Motive & Method nodes) into the planner queue`}
              >
                <Download className="w-3.5 h-3.5" />
                Add Active Calc Build ({activeCharacter.name})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setAddMenuOpen((m) => (m === 'char' ? null : 'char'));
                setAddSearch('');
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/45 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Character
            </button>
            <button
              type="button"
              onClick={() => {
                setAddMenuOpen((m) => (m === 'motive' ? null : 'motive'));
                setAddSearch('');
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-400/45 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Motive
            </button>
          </div>
        )}
      </section>

      {plannerTab === 'epiphany' ? (
        <EpiphanyForecasterPanel
          epiphanies={epiphanies}
          activeBuild={activeBuild}
          difficultyTier={difficultyTier}
          onChangeDifficultyTier={setDifficultyTier}
          inventory={inventory}
          onChangeInventoryItem={setItemHave}
        />
      ) : (
        <>

      {/* INLINE PICKER DRAWER FOR ADDING CHARACTER OR MOTIVE */}
      {addMenuOpen && (
        <section className="sp-panel rounded-2xl p-4 border-[#d4af68]/45 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-display font-bold uppercase tracking-wider text-[#f3d99d]">
              {addMenuOpen === 'char' ? 'Select Character to Plan' : 'Select Motive to Plan'}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
                placeholder={addMenuOpen === 'char' ? 'Search character...' : 'Search Motive...'}
                autoFocus
                className="sp-input px-3 py-1 text-xs w-52"
              />
              <button
                type="button"
                onClick={() => setAddMenuOpen(null)}
                className="px-2.5 py-1 rounded-lg text-xs bg-white/8 hover:bg-white/15 text-slate-300"
              >
                Close
              </button>
            </div>
          </div>

          {addMenuOpen === 'char' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-7 gap-2 max-h-64 overflow-y-auto pr-1">
              {filteredCharsForAdd.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setAddCharId(c.id);
                    handleAddCharacter(c.id);
                  }}
                  className={`flex items-center gap-2 p-2 rounded-xl border text-left transition hover:brightness-115 ${
                    c.rarity === 5
                      ? 'border-[#d4af68]/45 bg-[#d4af68]/10'
                      : 'border-violet-400/40 bg-violet-500/10'
                  } ${addCharId === c.id ? 'ring-1 ring-[#f3d99d]/60' : ''}`}
                >
                  <img
                    src={`./${c.headIcon}`}
                    alt={c.name}
                    className="w-9 h-9 rounded-lg object-cover object-top bg-[#0a0d14] border border-white/15 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{c.name}</div>
                    <div className="text-[10.5px] font-mono-num flex items-center gap-1 mt-0.5">
                      <span className={c.rarity === 5 ? 'text-amber-300 font-bold' : 'text-purple-300 font-bold'}>
                        {c.rarity}★
                      </span>
                      {c.elementIcon && (
                        <img
                          src={`./${c.elementIcon}`}
                          alt=""
                          className="w-3.5 h-3.5 object-contain shrink-0"
                        />
                      )}
                      <span
                        className="font-semibold truncate"
                        style={{ color: getDesignElementColor(c.elementKey, c.elementColor) }}
                      >
                        {c.elementName}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 max-h-64 overflow-y-auto pr-1">
              {filteredMotivesForAdd.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setAddMotiveId(m.id);
                    handleAddMotive(m.id);
                  }}
                  className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition hover:brightness-115 ${
                    m.rarity === 5
                      ? 'border-[#d4af68]/45 bg-[#d4af68]/10'
                      : m.rarity === 4
                      ? 'border-violet-400/40 bg-violet-500/10'
                      : 'border-sky-400/35 bg-sky-500/10'
                  } ${addMotiveId === m.id ? 'ring-1 ring-[#f3d99d]/60' : ''}`}
                >
                  {m.icon ? (
                    <img
                      src={`./${m.icon}`}
                      alt={m.name}
                      className="w-9 h-9 rounded-lg object-cover bg-[#0a0d14] border border-white/15 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-[#0a0d14] border border-white/15 flex items-center justify-center shrink-0">
                      <Swords className="w-4 h-4 text-slate-400" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{m.name}</div>
                    <div className="text-[10px] font-mono-num flex items-center gap-1.5">
                      <span className={rarityTextClass(m.rarity)}>{m.rarity}★</span>
                      <span className="text-slate-400">{m.identityName}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* MAIN TWO-COLUMN LAYOUT */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: QUEUED CHARACTERS & MOTIVES (5 cols) */}
        <div className="xl:col-span-5 space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-display font-bold uppercase tracking-wider text-slate-300">
              Upgrade Queue ({totalPlans})
            </span>
            {totalPlans > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCharPlans([]);
                  setMotivePlans([]);
                }}
                className="text-[11px] text-rose-300/80 hover:text-rose-200 flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                Clear Queue
              </button>
            )}
          </div>

          {totalPlans === 0 ? (
            <section className="sp-panel rounded-2xl p-6 text-center space-y-3 border-dashed border-white/15">
              <Sparkles className="w-8 h-8 text-[#d4af68]/70 mx-auto" />
              <div className="text-sm font-semibold text-white">No Characters or Motives Queued</div>
              <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                Add any Character or Motive (or import your current build from the Damage
                Calculator) to calculate exact Breakthrough, Leveling, Skill, and Method Tree
                materials.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {activeCharacter && activeBuild && (
                  <button
                    type="button"
                    onClick={handleImportFromCalculator}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#d4af68]/20 hover:bg-[#d4af68]/35 text-[#f3d99d] border border-[#d4af68]/50 transition"
                  >
                    Add Active Calc Build ({activeCharacter.name})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAddMenuOpen('char')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/45 transition"
                >
                  + Add Character
                </button>
              </div>
            </section>
          ) : (
            <div className="space-y-3">
              {/* CHARACTER PLAN CARDS */}
              {charPlans.map((plan) => {
                const char = charById.get(plan.charId);
                const def = ASCENSION_DATA.characters[String(plan.charId)];
                if (!char || !def) return null;
                const expanded = expandedIds[plan.id] ?? false;
                const [curMinB, curMaxB] = getValidBreakRange(plan.curLevel, ASCENSION_DATA.charLevelCaps);
                const [tgtMinB, tgtMaxB] = getValidBreakRange(plan.targetLevel, ASCENSION_DATA.charLevelCaps);
                const nodesGoalCount = def.attrNodes.filter(
                  (n) => !plan.attrNodes[n.nodeId]?.cur && plan.attrNodes[n.nodeId]?.target
                ).length;

                return (
                  <section
                    key={plan.id}
                    className={`sp-panel rounded-2xl overflow-hidden border transition ${
                      plan.enabled
                        ? char.rarity === 5
                          ? 'border-[#d4af68]/45'
                          : 'border-violet-400/40'
                        : 'border-white/8 opacity-55'
                    }`}
                  >
                    {/* Header */}
                    <div className="p-3 flex items-center gap-2.5 bg-[#0b0e16]/85">
                      <input
                        type="checkbox"
                        checked={plan.enabled}
                        onChange={(e) =>
                          updateCharPlan(plan.id, (p) => ({ ...p, enabled: e.target.checked }))
                        }
                        className="accent-[#d4af68] w-4 h-4 shrink-0 cursor-pointer"
                        title="Include in totals"
                      />
                      <img
                        src={`./${char.headIcon}`}
                        alt={char.name}
                        className={`w-10 h-10 rounded-xl object-cover object-top bg-[#090b10] border shrink-0 ${
                          char.rarity === 5 ? 'border-[#e6c88a]/70' : 'border-violet-400/60'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-display font-bold text-sm text-white truncate">
                            {char.name}
                          </span>
                          <span
                            className={`text-[10px] font-mono-num font-bold ${
                              char.rarity === 5 ? 'text-[#f3d99d]' : 'text-violet-300'
                            }`}
                          >
                            {char.rarity}★
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-num text-slate-400">
                          Lv {plan.curLevel} (B{plan.curBreak}) →{' '}
                          <span className="text-[#f3d99d] font-semibold">
                            Lv {plan.targetLevel} (B{plan.targetBreak})
                          </span>
                          {nodesGoalCount > 0 && (
                            <span className="ml-2 text-sky-300">+{nodesGoalCount} nodes</span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIds((prev) => ({ ...prev, [plan.id]: !expanded }))
                        }
                        className="p-1.5 rounded-lg bg-white/6 hover:bg-white/14 text-slate-300 transition"
                        title={expanded ? 'Collapse details' : 'Configure levels, skills & nodes'}
                      >
                        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCharPlans((prev) => prev.filter((p) => p.id !== plan.id))}
                        className="p-1.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/25 text-rose-300 transition"
                        title="Remove from queue"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {expanded && (
                      <div className="p-3.5 space-y-3.5 border-t border-white/8 text-xs">
                        {/* Level & Break Row (stacks cleanly on mobile, 2-col on sm+) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="rounded-xl bg-[#0a0d14] border border-white/8 p-2.5 space-y-1.5 min-w-0">
                            <div className="text-[10px] uppercase tracking-wider text-slate-400">
                              Current Lv &amp; Break
                            </div>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <NumericLevelInput
                                value={plan.curLevel}
                                min={1}
                                max={80}
                                ariaLabel="Current character level"
                                onCommit={(lv) => {
                                  updateCharPlan(plan.id, (p) => {
                                    const nb = clampBreakForLevel(lv, p.curBreak, ASCENSION_DATA.charLevelCaps);
                                    const tLv = Math.max(lv, p.targetLevel);
                                    const tBrk = Math.max(
                                      nb,
                                      clampBreakForLevel(tLv, p.targetBreak, ASCENSION_DATA.charLevelCaps)
                                    );
                                    return { ...p, curLevel: lv, curBreak: nb, targetLevel: tLv, targetBreak: tBrk };
                                  });
                                }}
                                className="sp-input w-14 shrink-0 px-2 py-1 text-xs font-mono-num text-center"
                              />
                              <select
                                value={plan.curBreak}
                                onChange={(e) => {
                                  const b = Number(e.target.value);
                                  updateCharPlan(plan.id, (p) => ({
                                    ...p,
                                    curBreak: b,
                                    targetBreak: Math.max(b, p.targetBreak),
                                  }));
                                }}
                                className="sp-input flex-1 min-w-0 px-2 py-1 text-xs font-mono-num"
                              >
                                {Array.from({ length: curMaxB - curMinB + 1 }, (_, i) => curMinB + i).map((b) => (
                                  <option key={b} value={b}>
                                    Break {b} (/{ASCENSION_DATA.charLevelCaps[b]})
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="rounded-xl bg-[#0a0d14] border border-[#d4af68]/30 p-2.5 space-y-1.5 min-w-0">
                            <div className="text-[10px] uppercase tracking-wider text-[#e6c88a]">
                              Target Lv &amp; Break
                            </div>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <NumericLevelInput
                                value={plan.targetLevel}
                                min={plan.curLevel}
                                max={80}
                                ariaLabel="Target character level"
                                onCommit={(lv) => {
                                  updateCharPlan(plan.id, (p) => ({
                                    ...p,
                                    targetLevel: lv,
                                    targetBreak: Math.max(
                                      p.curBreak,
                                      clampBreakForLevel(lv, p.targetBreak, ASCENSION_DATA.charLevelCaps)
                                    ),
                                  }));
                                }}
                                className="sp-input w-14 shrink-0 px-2 py-1 text-xs font-mono-num text-center"
                              />
                              <select
                                value={plan.targetBreak}
                                onChange={(e) =>
                                  updateCharPlan(plan.id, (p) => ({
                                    ...p,
                                    targetBreak: Math.max(p.curBreak, Number(e.target.value)),
                                  }))
                                }
                                className="sp-input flex-1 min-w-0 px-2 py-1 text-xs font-mono-num"
                              >
                                {Array.from({ length: tgtMaxB - tgtMinB + 1 }, (_, i) => tgtMinB + i).map((b) => (
                                  <option key={b} value={b} disabled={b < plan.curBreak}>
                                    Break {b} (/{ASCENSION_DATA.charLevelCaps[b]})
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>

                        {/* Quick Presets */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10.5px] text-slate-400 mr-1">Presets:</span>
                          {[
                            { label: 'Lv 60 / Sk 6', lv: 60, brk: 4, sk: 6, nodes: false },
                            { label: 'Lv 70 / Sk 8', lv: 70, brk: 5, sk: 8, nodes: true },
                            { label: 'Max Lv 80 / All 10', lv: 80, brk: 6, sk: 10, nodes: true },
                          ].map((pre) => (
                            <button
                              key={pre.label}
                              type="button"
                              onClick={() =>
                                updateCharPlan(plan.id, (p) => {
                                  const nextSkills = { ...p.skills };
                                  for (const sk of def.skills) {
                                    const cur = nextSkills[sk.nodeId]?.cur ?? (sk.isPassive ? 0 : 1);
                                    nextSkills[sk.nodeId] = sk.isPassive
                                      ? { cur, target: 1 }
                                      : { cur, target: Math.max(cur, Math.min(sk.maxLevel, pre.sk)) };
                                  }
                                  const nextNodes = { ...p.attrNodes };
                                  for (const n of def.attrNodes) {
                                    const cur = nextNodes[n.nodeId]?.cur ?? false;
                                    nextNodes[n.nodeId] = { cur, target: cur || pre.nodes };
                                  }
                                  return {
                                    ...p,
                                    targetLevel: Math.max(p.curLevel, pre.lv),
                                    targetBreak: Math.max(p.curBreak, pre.brk),
                                    skills: nextSkills,
                                    attrNodes: nextNodes,
                                  };
                                })
                              }
                              className="px-2 py-0.5 rounded-md bg-white/6 hover:bg-white/14 text-slate-200 text-[10.5px] border border-white/10 transition"
                            >
                              {pre.label}
                            </button>
                          ))}
                        </div>

                        {/* Visual 5-Branch Character Methods Tree (matches in-game Character Methods screen) */}
                        <PlannerMethodsTree
                          character={char}
                          skillsState={plan.skills}
                          attrNodesState={plan.attrNodes}
                          onChangeSkill={(ascNodeId, cur, target) =>
                            updateCharPlan(plan.id, (p) => ({
                              ...p,
                              skills: { ...p.skills, [ascNodeId]: { cur, target } },
                            }))
                          }
                          onCycleAttrNode={(nodeId) =>
                            updateCharPlan(plan.id, (p) => {
                              const st = p.attrNodes[nodeId] ?? { cur: false, target: false };
                              const mode = st.cur ? 'owned' : st.target ? 'goal' : 'skip';
                              return {
                                ...p,
                                attrNodes: {
                                  ...p.attrNodes,
                                  [nodeId]:
                                    mode === 'goal'
                                      ? { cur: true, target: true }
                                      : mode === 'owned'
                                      ? { cur: false, target: false }
                                      : { cur: false, target: true },
                                },
                              };
                            })
                          }
                          onSetAllAttrMode={(mode) =>
                            updateCharPlan(plan.id, (p) => {
                              const next = { ...p.attrNodes };
                              for (const n of def.attrNodes) {
                                next[n.nodeId] =
                                  mode === 'owned'
                                    ? { cur: true, target: true }
                                    : mode === 'goal'
                                    ? { cur: false, target: true }
                                    : { cur: false, target: false };
                              }
                              return { ...p, attrNodes: next };
                            })
                          }
                          onSkipAllSkills={() =>
                            updateCharPlan(plan.id, (p) => {
                              const nextSkills = { ...p.skills };
                              for (const sk of def.skills) {
                                const cur = nextSkills[sk.nodeId]?.cur ?? (sk.isPassive ? 0 : 1);
                                nextSkills[sk.nodeId] = { cur, target: cur };
                              }
                              return { ...p, skills: nextSkills };
                            })
                          }
                        />
                      </div>
                    )}
                  </section>
                );
              })}

              {/* MOTIVE PLAN CARDS */}
              {motivePlans.map((plan) => {
                const motive = motiveById.get(plan.motiveId);
                if (!motive) return null;
                const expanded = expandedIds[plan.id] ?? false;
                const [curMinB, curMaxB] = getValidBreakRange(plan.curLevel, ASCENSION_DATA.motiveLevelCaps);
                const [tgtMinB, tgtMaxB] = getValidBreakRange(plan.targetLevel, ASCENSION_DATA.motiveLevelCaps);

                return (
                  <section
                    key={plan.id}
                    className={`sp-panel rounded-2xl overflow-hidden border transition ${
                      plan.enabled
                        ? motive.rarity === 5
                          ? 'border-[#d4af68]/45'
                          : motive.rarity === 4
                          ? 'border-violet-400/40'
                          : 'border-sky-400/35'
                        : 'border-white/8 opacity-55'
                    }`}
                  >
                    <div className="p-3 flex items-center gap-2.5 bg-[#0b0e16]/85">
                      <input
                        type="checkbox"
                        checked={plan.enabled}
                        onChange={(e) =>
                          updateMotivePlan(plan.id, (p) => ({ ...p, enabled: e.target.checked }))
                        }
                        className="accent-[#d4af68] w-4 h-4 shrink-0 cursor-pointer"
                      />
                      {motive.icon ? (
                        <img
                          src={`./${motive.icon}`}
                          alt={motive.name}
                          className="w-10 h-10 rounded-xl object-cover bg-[#090b10] border border-white/15 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-[#090b10] border border-white/15 flex items-center justify-center shrink-0">
                          <Swords className="w-4 h-4 text-slate-400" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-display font-bold text-sm text-white truncate">
                            {motive.name}
                          </span>
                          <span className={`text-[10px] font-mono-num font-bold ${rarityTextClass(motive.rarity)}`}>
                            {motive.rarity}★
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-num text-slate-400">
                          Motive · Lv {plan.curLevel} (B{plan.curBreak}) →{' '}
                          <span className="text-[#f3d99d] font-semibold">
                            Lv {plan.targetLevel} (B{plan.targetBreak})
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIds((prev) => ({ ...prev, [plan.id]: !expanded }))
                        }
                        className="p-1.5 rounded-lg bg-white/6 hover:bg-white/14 text-slate-300 transition"
                      >
                        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMotivePlans((prev) => prev.filter((p) => p.id !== plan.id))}
                        className="p-1.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/25 text-rose-300 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {expanded && (
                      <div className="p-3.5 border-t border-white/8 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div className="rounded-xl bg-[#0a0d14] border border-white/8 p-2.5 space-y-1.5 min-w-0">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">
                            Current Lv &amp; Break
                          </div>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <NumericLevelInput
                              value={plan.curLevel}
                              min={1}
                              max={80}
                              ariaLabel="Current motive level"
                              onCommit={(lv) => {
                                updateMotivePlan(plan.id, (p) => {
                                  const nb = clampBreakForLevel(lv, p.curBreak, ASCENSION_DATA.motiveLevelCaps);
                                  const tLv = Math.max(lv, p.targetLevel);
                                  const tBrk = Math.max(
                                    nb,
                                    clampBreakForLevel(tLv, p.targetBreak, ASCENSION_DATA.motiveLevelCaps)
                                  );
                                  return { ...p, curLevel: lv, curBreak: nb, targetLevel: tLv, targetBreak: tBrk };
                                });
                              }}
                              className="sp-input w-14 shrink-0 px-2 py-1 text-xs font-mono-num text-center"
                            />
                            <select
                              value={plan.curBreak}
                              onChange={(e) => {
                                const b = Number(e.target.value);
                                updateMotivePlan(plan.id, (p) => ({
                                  ...p,
                                  curBreak: b,
                                  targetBreak: Math.max(b, p.targetBreak),
                                }));
                              }}
                              className="sp-input flex-1 min-w-0 px-2 py-1 text-xs font-mono-num"
                            >
                              {Array.from({ length: curMaxB - curMinB + 1 }, (_, i) => curMinB + i).map((b) => (
                                <option key={b} value={b}>
                                  Break {b} {b === 7 ? '(Max Key)' : `(/${ASCENSION_DATA.motiveLevelCaps[b]})`}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#0a0d14] border border-[#d4af68]/30 p-2.5 space-y-1.5 min-w-0">
                          <div className="text-[10px] uppercase tracking-wider text-[#e6c88a]">
                            Target Lv &amp; Break
                          </div>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <NumericLevelInput
                              value={plan.targetLevel}
                              min={plan.curLevel}
                              max={80}
                              ariaLabel="Target motive level"
                              onCommit={(lv) => {
                                updateMotivePlan(plan.id, (p) => ({
                                  ...p,
                                  targetLevel: lv,
                                  targetBreak: Math.max(
                                    p.curBreak,
                                    clampBreakForLevel(lv, p.targetBreak, ASCENSION_DATA.motiveLevelCaps)
                                  ),
                                }));
                              }}
                              className="sp-input w-14 shrink-0 px-2 py-1 text-xs font-mono-num text-center"
                            />
                            <select
                              value={plan.targetBreak}
                              onChange={(e) =>
                                updateMotivePlan(plan.id, (p) => ({
                                  ...p,
                                  targetBreak: Math.max(p.curBreak, Number(e.target.value)),
                                }))
                              }
                              className="sp-input flex-1 min-w-0 px-2 py-1 text-xs font-mono-num"
                            >
                              {Array.from({ length: tgtMaxB - tgtMinB + 1 }, (_, i) => tgtMinB + i).map((b) => (
                                <option key={b} value={b} disabled={b < plan.curBreak}>
                                  Break {b} {b === 7 ? '(Max Key)' : `(/${ASCENSION_DATA.motiveLevelCaps[b]})`}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: TOTALS, INVENTORY & CLICKABLE MAP-LINKED MATERIALS (7 cols) */}
        <div className="xl:col-span-7 space-y-4">
          {/* SUMMARY & INVENTORY CONTROLS */}
          <section className="sp-panel rounded-2xl p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[#f3d99d]" />
                <span className="font-display text-sm font-bold uppercase tracking-wider text-white">
                  Required Materials &amp; Inventory
                </span>
                <span className="text-xs font-mono-num font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-400/35 px-2 py-0.5 rounded-md">
                  {summary.completionPct.toFixed(0)}% Ready
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setUseCrafting((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg border font-medium transition ${
                    useCrafting
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/45'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                  title="Automatically count excess lower-tier materials as 3→1 craftable higher-tier materials"
                >
                  3→1 Crafting: {useCrafting ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setMissingOnly((v) => !v)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium transition ${
                    missingOnly
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/45'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  <Filter className="w-3 h-3" />
                  Missing Only
                </button>
                <button
                  type="button"
                  onClick={() => setInventory({})}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-200 border border-white/10 transition"
                  title="Reset all entered inventory counts to 0"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Have
                </button>
              </div>
            </div>

            {/* Readiness Progress Bar */}
            <div className="w-full h-2 rounded-full bg-white/8 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#b58a3e] via-[#e6c88a] to-emerald-400 transition-all duration-300"
                style={{ width: `${Math.min(100, summary.completionPct)}%` }}
              />
            </div>

            {/* VITALITY (STAMINA) COST ESTIMATOR FOR REMAINING MATERIALS */}
            {totalPlans > 0 && (
              <div className="rounded-xl bg-gradient-to-r from-[#13192a] via-[#0c111e] to-[#121622] border border-cyan-400/30 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-cyan-400/15 border border-cyan-400/40 flex items-center justify-center shrink-0">
                      <Zap className="w-4 h-4 text-cyan-300" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-display font-bold uppercase tracking-wider text-cyan-200">
                          Remaining Vitality Needed
                        </span>
                        <span className="font-mono-num text-base font-bold text-white">
                          {vitalityEstimate.totalVitality.toLocaleString()}
                        </span>
                        <span className="text-[11px] font-mono-num text-cyan-300 bg-cyan-500/12 border border-cyan-400/30 px-2 py-0.5 rounded-full">
                          ~{vitalityEstimate.estimatedDays.toFixed(1)} days
                        </span>
                        <span className="text-[10.5px] font-mono-num text-slate-400">
                          ({vitalityEstimate.totalRuns} runs)
                        </span>
                        {vitalityEstimate.estimatedWeeks > 0 && (
                          <span
                            title="Case Review Weekly Bosses allow 3 reward claims per week (60 Vitality each)"
                            className="text-[10.5px] font-mono-num text-rose-200 bg-rose-500/15 border border-rose-400/35 px-2 py-0.5 rounded-full"
                          >
                            {vitalityEstimate.estimatedWeeks} wk{vitalityEstimate.estimatedWeeks === 1 ? '' : 's'} Weekly Boss
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Natural regen: {VITALITY_PER_DAY} Vitality/day (1 every 6 min) · Overworld Specialties &amp; Enemy Drops cost 0 Vitality.
                      </div>
                    </div>
                  </div>

                  {/* Domain Difficulty Selector */}
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="text-slate-400">Domain Tier:</span>
                    <select
                      value={difficultyTier}
                      onChange={(e) =>
                        setDifficultyTier(Number(e.target.value) as FarmingDifficultyTier)
                      }
                      className="sp-input px-2 py-1 text-[11px] font-mono-num"
                      title="Select your unlocked domain difficulty tier for expected drops per run"
                    >
                      {DIFFICULTY_TIERS.map((t) => (
                        <option key={t.tier} value={t.tier}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {vitalityEstimate.breakdown.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 pt-1 border-t border-white/8">
                    {vitalityEstimate.breakdown.map((row) => (
                      <div
                        key={row.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#090c14]/85 border border-white/8 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-200 truncate">{row.label}</div>
                          <div className="text-[9.5px] text-slate-400 truncate">{row.detail}</div>
                        </div>
                        <div className="text-right font-mono-num shrink-0">
                          <div className="font-bold text-cyan-300">
                            {row.vitality.toLocaleString()}
                          </div>
                          <div className="text-[9.5px] text-slate-400">{row.runs}× runs</div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-emerald-300 pt-1 border-t border-white/8">
                    0 Vitality needed — all domain materials, EXP, and Ounce are covered by your inventory!
                  </div>
                )}
              </div>
            )}

            {/* OUNCE + CHARACTER EXP + MOTIVE EXP CARDS */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {/* Ounce */}
              <div className="rounded-xl bg-[#0a0d14] border border-[#d4af68]/30 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      ounceItem?.mapTarget &&
                      onJumpToMap({ ...ounceItem.mapTarget, label: 'Ounce · Funds Gathering' })
                    }
                    className="flex items-center gap-2 text-left group"
                    title="Click to locate Funds Gathering on the Interactive Map"
                  >
                    {ounceItem?.icon ? (
                      <img src={`./${ounceItem.icon}`} alt="Ounce" className="w-7 h-7 object-contain" />
                    ) : (
                      <Coins className="w-5 h-5 text-[#f3d99d]" />
                    )}
                    <div>
                      <div className="text-xs font-bold text-[#f3d99d] group-hover:underline flex items-center gap-1">
                        Ounce <MapPin className="w-3 h-3 opacity-70" />
                      </div>
                      <div className="text-[10px] text-slate-400">Funds Gathering</div>
                    </div>
                  </button>
                </div>
                <div className="text-xs font-mono-num space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Need</span>
                    <span className="font-bold text-white">
                      {summary.totalOunceNeeded.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Have</span>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={summary.ounceHave || ''}
                      placeholder="0"
                      onChange={(e) => setItemHave(OUNCE_ITEM_ID, Number(e.target.value))}
                      className="sp-input w-24 px-2 py-0.5 text-right text-xs font-mono-num"
                    />
                  </div>
                  <div className="flex justify-between pt-0.5 border-t border-white/6">
                    <span className="text-slate-400">Missing</span>
                    <span
                      className={`font-bold ${
                        summary.ounceMissing === 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {summary.ounceMissing === 0 ? 'Done ✓' : summary.ounceMissing.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Character EXP */}
              <div className="rounded-xl bg-[#0a0d14] border border-sky-400/25 p-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToMap({
                        category: 'daily_routine',
                        pinId: 'npc_104115',
                        label: 'Character EXP · Combat Training',
                      })
                    }
                    className="text-left group min-w-0"
                    title="Locate Combat Training on the Interactive Map"
                  >
                    <div className="text-xs font-bold text-sky-200 group-hover:underline flex items-center gap-1">
                      Character EXP <MapPin className="w-3 h-3 opacity-75" />
                    </div>
                    <div className="text-[10.5px] font-mono-num text-slate-400 mt-0.5">
                      Need {summary.charExp.totalExpNeeded.toLocaleString()} ·{' '}
                      <span
                        className={
                          summary.charExp.missingExp === 0
                            ? 'text-emerald-300 font-semibold'
                            : 'text-rose-300 font-semibold'
                        }
                      >
                        {summary.charExp.missingExp === 0
                          ? 'Done ✓'
                          : `${summary.charExp.missingExp.toLocaleString()} left`}
                      </span>
                    </div>
                  </button>
                  {summary.charExp.missingExp > 0 && summary.charExp.items.length > 0 && (
                    <span
                      className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-200 border border-amber-400/35 shrink-0"
                      title="Equivalent Vol. IV books (20,000 EXP each) needed for remaining EXP"
                    >
                      ≈{summary.charExp.items[summary.charExp.items.length - 1].equivMissingCount}× Vol.IV
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {summary.charExp.items.map((e) => (
                    <div
                      key={e.item.id}
                      className={`flex items-center gap-2 rounded-lg p-1.5 border ${rarityFrameClass(
                        e.item.rarity
                      )}`}
                      title={`${e.item.name} (${e.expValue.toLocaleString()} EXP each)`}
                    >
                      {e.item.icon && (
                        <img
                          src={`./${e.item.icon}`}
                          alt={e.item.name}
                          className="w-9 h-9 object-contain shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className={`text-[10px] font-mono-num font-bold leading-none ${rarityTextClass(e.item.rarity)}`}>
                          {formatExpBadge(e.expValue)}
                        </div>
                        <input
                          type="number"
                          min={0}
                          value={e.have || ''}
                          placeholder="0"
                          onChange={(ev) => setItemHave(e.item.id, Number(ev.target.value))}
                          className="w-full mt-1 bg-black/35 rounded px-1.5 py-0.5 text-right text-xs font-mono-num font-semibold text-white border border-white/10 focus:border-[#d4af68] outline-none"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Motive EXP */}
              <div className="rounded-xl bg-[#0a0d14] border border-purple-400/30 p-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToMap({
                        category: 'daily_routine',
                        pinId: 'npc_104114',
                        label: 'Motive EXP · Motive Analysis',
                      })
                    }
                    className="text-left group min-w-0"
                    title="Locate Motive Analysis on the Interactive Map"
                  >
                    <div className="text-xs font-bold text-purple-200 group-hover:underline flex items-center gap-1">
                      Motive EXP <MapPin className="w-3 h-3 opacity-75" />
                    </div>
                    <div className="text-[10.5px] font-mono-num text-slate-400 mt-0.5">
                      Need {summary.motiveExp.totalExpNeeded.toLocaleString()} ·{' '}
                      <span
                        className={
                          summary.motiveExp.missingExp === 0
                            ? 'text-emerald-300 font-semibold'
                            : 'text-rose-300 font-semibold'
                        }
                      >
                        {summary.motiveExp.missingExp === 0
                          ? 'Done ✓'
                          : `${summary.motiveExp.missingExp.toLocaleString()} left`}
                      </span>
                    </div>
                  </button>
                  {summary.motiveExp.missingExp > 0 && summary.motiveExp.items.length > 0 && (
                    <span
                      className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-200 border border-amber-400/35 shrink-0"
                      title="Equivalent Crystal Bookmarks (16,000 EXP each) needed for remaining EXP"
                    >
                      ≈{summary.motiveExp.items[summary.motiveExp.items.length - 1].equivMissingCount}× 5★
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {summary.motiveExp.items.map((e) => (
                    <div
                      key={e.item.id}
                      className={`flex items-center gap-2 rounded-lg p-1.5 border ${rarityFrameClass(
                        e.item.rarity
                      )}`}
                      title={`${e.item.name} (${e.expValue.toLocaleString()} EXP each)`}
                    >
                      {e.item.icon && (
                        <img
                          src={`./${e.item.icon}`}
                          alt={e.item.name}
                          className="w-9 h-9 object-contain shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className={`text-[10px] font-mono-num font-bold leading-none ${rarityTextClass(e.item.rarity)}`}>
                          {formatExpBadge(e.expValue)}
                        </div>
                        <input
                          type="number"
                          min={0}
                          value={e.have || ''}
                          placeholder="0"
                          onChange={(ev) => setItemHave(e.item.id, Number(ev.target.value))}
                          className="w-full mt-1 bg-black/35 rounded px-1.5 py-0.5 text-right text-xs font-mono-num font-semibold text-white border border-white/10 focus:border-[#d4af68] outline-none"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* GROUPED MATERIAL CARDS */}
          {groupedMaterials.length === 0 ? (
            <section className="sp-panel rounded-2xl p-8 text-center text-xs text-slate-400">
              {totalPlans === 0
                ? 'Add a Character or Motive on the left to see required farming materials.'
                : missingOnly
                ? 'All required materials are satisfied! 🎉'
                : 'No ascension materials required for the current level/skill range.'}
            </section>
          ) : (
            groupedMaterials.map((grp) => (
              <section key={grp.id} className="sp-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#e6c88a]">
                    {grp.title}
                  </h3>
                  <span className="text-[11px] text-slate-400">{grp.subtitle}</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {grp.items.map((mat) => (
                    <MaterialNeedCard
                      key={mat.item.id}
                      mat={mat}
                      charById={charById}
                      motiveById={motiveById}
                      onSetHave={(val) => setItemHave(mat.item.id, val)}
                      onAdjustHave={(delta) => adjustItemHave(mat.item.id, delta)}
                      onJumpToMap={onJumpToMap}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* MATERIAL NEED CARD                                                         */
/* -------------------------------------------------------------------------- */
const MaterialNeedCard: React.FC<{
  mat: ComputedMaterialNeed;
  charById: Map<number, CharacterDef>;
  motiveById: Map<number, MotiveDef>;
  onSetHave: (val: number) => void;
  onAdjustHave: (delta: number) => void;
  onJumpToMap: (target: MapJumpTarget) => void;
}> = ({ mat, charById, motiveById, onSetHave, onAdjustHave, onJumpToMap }) => {
  const { item, need, have, craftable, consumedByHigherCraft, missing, status, sources } = mat;
  const hasMap = Boolean(item.mapTarget);
  const [showMenuGuide, setShowMenuGuide] = useState(false);

  const handleOpenMap = () => {
    if (item.mapTarget) {
      onJumpToMap({ ...item.mapTarget, label: `${item.name} (${item.sourceLabel})` });
    } else if (item.menuHint) {
      setShowMenuGuide((v) => !v);
    }
  };

  return (
    <div
      className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition ${
        status === 'done'
          ? 'bg-emerald-500/[0.06] border-emerald-400/35'
          : status === 'craftable'
          ? 'bg-sky-500/[0.07] border-sky-400/40'
          : 'bg-[#0a0d14]/90 border-white/10'
      }`}
    >
      <div className="flex items-start gap-2.5">
        {/* Clickable Material Icon -> Jump to Map */}
        <button
          type="button"
          onClick={handleOpenMap}
          disabled={!hasMap && !item.menuHint}
          title={
            hasMap
              ? `Click to view "${item.sourceLabel}" on the Interactive Map`
              : item.menuHint || item.sourceLabel
          }
          className={`w-12 h-12 rounded-xl border p-1 shrink-0 flex items-center justify-center relative ${rarityFrameClass(
            item.rarity
          )} ${hasMap || item.menuHint ? 'cursor-pointer hover:brightness-125 hover:scale-[1.03] transition' : 'cursor-default'}`}
        >
          {item.icon ? (
            <img
              src={`./${item.icon}`}
              alt={item.name}
              className="w-full h-full object-contain"
              loading="lazy"
            />
          ) : (
            <Package className="w-5 h-5 text-slate-400" />
          )}
          {hasMap ? (
            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#0c111b] border border-[#d4af68]/60 flex items-center justify-center">
              <MapPin className="w-2.5 h-2.5 text-[#f3d99d]" />
            </span>
          ) : item.menuHint ? (
            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#0c111b] border border-sky-400/60 flex items-center justify-center">
              <Compass className="w-2.5 h-2.5 text-sky-300" />
            </span>
          ) : null}
        </button>

        {/* Name, Source & Need/Missing */}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-1.5">
            {hasMap ? (
              <button
                type="button"
                onClick={handleOpenMap}
                className={`text-xs font-bold text-left leading-snug hover:underline ${rarityTextClass(
                  item.rarity
                )}`}
              >
                {item.name}
              </button>
            ) : (
              <div className={`text-xs font-bold leading-snug ${rarityTextClass(item.rarity)}`}>
                {item.name}
              </div>
            )}

            {/* Status Pill */}
            {status === 'done' ? (
              <span className="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 shrink-0">
                Done ✓
              </span>
            ) : status === 'craftable' ? (
              <span className="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-400/45 shrink-0">
                Craft {craftable}
              </span>
            ) : (
              <span className="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-rose-500/18 text-rose-300 border border-rose-400/40 shrink-0">
                −{missing.toLocaleString()}
              </span>
            )}
          </div>

          <div className="text-[10.5px] text-slate-400 truncate mt-0.5" title={item.sourceLabel}>
            {item.sourceLabel}
          </div>

          {/* Per-character/motive usage pills */}
          {sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 mt-1">
              {sources.slice(0, 4).map((s) => {
                const label =
                  s.kind === 'character'
                    ? charById.get(s.refId)?.name ?? `#${s.refId}`
                    : motiveById.get(s.refId)?.name ?? `#${s.refId}`;
                return (
                  <span
                    key={`${s.kind}:${s.refId}`}
                    className="text-[9.5px] font-mono-num px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-300 border border-white/8 max-w-[125px] truncate"
                    title={`${label}: needs ${s.amount}`}
                  >
                    {label} ×{s.amount}
                  </span>
                );
              })}
              {sources.length > 4 && (
                <span className="text-[9.5px] text-slate-500">+{sources.length - 4}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Bar: Have Input + Need + Map Jump Button */}
      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/6">
        <div className="flex items-center gap-1">
          <span className="text-[10.5px] text-slate-400 mr-0.5">Have:</span>
          <button
            type="button"
            onClick={() => onAdjustHave(-1)}
            className="w-6 h-6 rounded-md bg-white/6 hover:bg-white/15 flex items-center justify-center text-slate-300"
            title="Decrease owned count"
          >
            <Minus className="w-3 h-3" />
          </button>
          <input
            type="number"
            min={0}
            value={have || ''}
            placeholder="0"
            onChange={(e) => onSetHave(Number(e.target.value))}
            className="sp-input w-14 px-1.5 py-0.5 text-center text-xs font-mono-num"
          />
          <button
            type="button"
            onClick={() => onAdjustHave(1)}
            className="w-6 h-6 rounded-md bg-white/6 hover:bg-white/15 flex items-center justify-center text-slate-300"
            title="Increase owned count"
          >
            <Plus className="w-3 h-3" />
          </button>
          <span className="text-[11px] font-mono-num text-slate-400 ml-1">
            / <strong className="text-slate-200">{need.toLocaleString()}</strong>
          </span>
          {have < need && (
            <button
              type="button"
              onClick={() => onSetHave(need)}
              className="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-400/35 text-[10px] font-semibold"
              title="Mark as complete (set Have = Need)"
            >
              <Check className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {craftable > 0 && missing > 0 && (
            <span className="text-[10px] font-mono-num text-sky-300" title="Craftable from lower-tier surplus">
              +{craftable} craft
            </span>
          )}
          {consumedByHigherCraft > 0 && (
            <span
              className="text-[10px] font-mono-num text-amber-300/80"
              title={`${consumedByHigherCraft} surplus reserved to craft higher tier`}
            >
              ({consumedByHigherCraft}→up)
            </span>
          )}
          {hasMap ? (
            <button
              type="button"
              onClick={handleOpenMap}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#d4af68]/15 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/40 text-[10.5px] font-semibold transition"
              title={`Open ${item.sourceLabel} on Interactive Map`}
            >
              <MapPin className="w-3 h-3" />
              Map
              <ExternalLink className="w-2.5 h-2.5 opacity-75" />
            </button>
          ) : item.menuHint ? (
            <button
              type="button"
              onClick={() => setShowMenuGuide((v) => !v)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-semibold transition ${
                showMenuGuide
                  ? 'bg-sky-500/25 text-sky-200 border-sky-400/50'
                  : 'bg-sky-500/12 hover:bg-sky-500/22 text-sky-300 border-sky-400/35'
              }`}
              title={item.menuHint}
            >
              <Info className="w-3 h-3" />
              Menu Only
            </button>
          ) : null}
        </div>
      </div>

      {/* Expandable In-Game Menu Location Explanation (Weekly Bosses / Shop / Crown) */}
      {!hasMap && item.menuHint && showMenuGuide && (
        <div className="rounded-lg bg-sky-500/10 border border-sky-400/30 px-2.5 py-2 text-[11px] text-sky-100 leading-relaxed flex items-start gap-2">
          <Compass className="w-3.5 h-3.5 text-sky-300 shrink-0 mt-0.5" />
          <span>{item.menuHint}</span>
        </div>
      )}
    </div>
  );
};
