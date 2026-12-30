import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  Compass,
  Hammer,
  MapPin,
  Package,
  ScrollText,
  Share2,
  Sparkles,
  Users,
} from 'lucide-react';
import rawItemsData from '../data/items.json';
import type { CharacterDef } from '../types';

export interface WikiItemCategoryDef {
  id: string;
  name: string;
  color: string;
  desc: string;
  count: number;
}

export interface WikiItemRecipeInput {
  id: number;
  qty: number;
}

export interface WikiItemEntryDef {
  id: number;
  name: string;
  cat: string;
  subType: string;
  rarity: number;
  rarities?: number[];
  icon: string;
  desc?: string;
  lore?: string;
  sources?: string[];
  holdLimit?: number;
  stackable?: boolean;
  satiety?: number;
  expValue?: number;
  mapTarget?: { category: string; pinId?: string };
  wikiLink?: {
    section: 'characters' | 'motives' | 'epiphanies' | 'suits';
    id: number;
    label: string;
  };
  craftFrom?: { ounce: number; inputs: WikiItemRecipeInput[] };
  usedToCraft?: WikiItemRecipeInput[];
  usedByChars?: number[];
  usedByMotivesCount?: number;
  quests?: { id: number; name: string; qty: number }[];
  questsTotal?: number;
}

export interface WikiItemsDataset {
  summary: {
    totalItems: number;
    withIcons: number;
    withLore: number;
    withSources: number;
    withRecipes: number;
  };
  categories: WikiItemCategoryDef[];
  items: WikiItemEntryDef[];
}

export const ITEMS_DATA = rawItemsData as unknown as WikiItemsDataset;

/** Rarity colors per DESIGN.md (5★ gold, 4★ purple, 3★ sky, 2★ emerald, 1★ slate) */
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

function rarityFrameClass(rarity: number): string {
  switch (rarity) {
    case 5:
      return 'bg-gradient-to-br from-amber-500/20 to-amber-950/35 border-amber-400/45';
    case 4:
      return 'bg-gradient-to-br from-purple-500/22 to-purple-950/35 border-purple-400/45';
    case 3:
      return 'bg-gradient-to-br from-sky-500/20 to-sky-950/35 border-sky-400/40';
    case 2:
      return 'bg-gradient-to-br from-emerald-500/20 to-emerald-950/35 border-emerald-400/40';
    default:
      return 'bg-gradient-to-br from-slate-500/15 to-slate-900/40 border-slate-400/30';
  }
}

function rarityLabel(item: WikiItemEntryDef): string {
  if (item.rarities && item.rarities.length > 1) {
    return `${item.rarities[0]}★–${item.rarities[item.rarities.length - 1]}★`;
  }
  return `${item.rarity}★`;
}

interface Props {
  query: string;
  selectedItemId: number | null;
  onSelectItem: (itemId: number | null) => void;
  characters: CharacterDef[];
  copiedShareKey: string | null;
  onCopyShareLink: (itemId: number, feedbackKey?: string) => void;
  onJumpToWikiEntry: (
    section: 'characters' | 'motives' | 'epiphanies' | 'suits' | 'quests',
    id: number
  ) => void;
  onJumpToMap?: (target: { category: string; pinId?: string }) => void;
  renderFormattedText: (text: string, className?: string) => React.ReactNode;
}

export const WikiItemsSection: React.FC<Props> = ({
  query,
  selectedItemId,
  onSelectItem,
  characters,
  copiedShareKey,
  onCopyShareLink,
  onJumpToWikiEntry,
  onJumpToMap,
  renderFormattedText,
}) => {
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [rarityFilter, setRarityFilter] = useState<number | null>(null);
  const [onlyRecipes, setOnlyRecipes] = useState(false);
  const [onlyMap, setOnlyMap] = useState(false);
  const [onlyLore, setOnlyLore] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(72);

  const itemById = useMemo(
    () => new Map(ITEMS_DATA.items.map((it) => [it.id, it])),
    []
  );
  const catById = useMemo(
    () => new Map(ITEMS_DATA.categories.map((c) => [c.id, c])),
    []
  );
  const charById = useMemo(
    () => new Map(characters.map((c) => [c.id, c])),
    [characters]
  );

  const q = query.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    return ITEMS_DATA.items.filter((it) => {
      if (catFilter !== 'ALL' && it.cat !== catFilter) return false;
      if (rarityFilter !== null) {
        const hasR = it.rarities ? it.rarities.includes(rarityFilter) : it.rarity === rarityFilter;
        if (!hasR) return false;
      }
      if (onlyRecipes && !it.craftFrom && !it.usedToCraft) return false;
      if (onlyMap && !it.mapTarget) return false;
      if (onlyLore && !it.lore) return false;
      if (q) {
        const catName = catById.get(it.cat)?.name.toLowerCase() || '';
        const srcText = (it.sources || []).join(' ').toLowerCase();
        if (
          !it.name.toLowerCase().includes(q) &&
          !String(it.id).includes(q) &&
          !it.subType.toLowerCase().includes(q) &&
          !catName.includes(q) &&
          !(it.desc && it.desc.toLowerCase().includes(q)) &&
          !(it.lore && it.lore.toLowerCase().includes(q)) &&
          !srcText.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [catFilter, rarityFilter, onlyRecipes, onlyMap, onlyLore, q, catById]);

  const selectedItem = selectedItemId != null ? itemById.get(selectedItemId) ?? null : null;

  const relatedItems = useMemo(() => {
    if (!selectedItem) return [];
    return ITEMS_DATA.items
      .filter((it) => it.cat === selectedItem.cat && it.id !== selectedItem.id)
      .slice(0, 8);
  }, [selectedItem]);

  // ==================== FULL ITEM DETAIL PAGE ====================
  if (selectedItem) {
    const catInfo = catById.get(selectedItem.cat);
    const shareKey = `items:${selectedItem.id}`;
    const isCopied = copiedShareKey === shareKey;

    return (
      <section className="space-y-4">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectItem(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.05] hover:bg-white/10 text-slate-200 border border-white/10 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Items ({ITEMS_DATA.summary.totalItems.toLocaleString()})</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {selectedItem.wikiLink && (
              <button
                type="button"
                onClick={() =>
                  onJumpToWikiEntry(selectedItem.wikiLink!.section, selectedItem.wikiLink!.id)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#d4af68]/20 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/45 transition"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{selectedItem.wikiLink.label}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}

            {selectedItem.mapTarget && onJumpToMap && (
              <button
                type="button"
                onClick={() => onJumpToMap(selectedItem.mapTarget!)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/18 hover:bg-emerald-500/28 text-emerald-200 border border-emerald-400/40 transition"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Locate on Silvernia Map</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onCopyShareLink(selectedItem.id, shareKey)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                isCopied
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                  : 'bg-white/[0.05] hover:bg-sky-500/15 text-slate-200 hover:text-sky-200 border-white/12 hover:border-sky-400/45'
              }`}
            >
              {isCopied ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : (
                <Share2 className="w-3.5 h-3.5 text-sky-300" />
              )}
              <span>{isCopied ? 'Link Copied!' : 'Share Item'}</span>
            </button>
          </div>
        </div>

        {/* Hero Card */}
        <div className="sp-panel rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row gap-5 items-start">
            {/* Large Icon Frame */}
            <div
              className={`w-24 h-24 sm:w-28 sm:h-28 rounded-2xl border p-2.5 flex items-center justify-center shrink-0 shadow-lg ${rarityFrameClass(
                selectedItem.rarity
              )}`}
            >
              {selectedItem.icon ? (
                <img
                  src={`./${selectedItem.icon}`}
                  alt={selectedItem.name}
                  className="w-full h-full object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)]"
                />
              ) : (
                <Package className="w-10 h-10 text-slate-500" />
              )}
            </div>

            {/* Header Metadata */}
            <div className="flex-1 min-w-0 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold ${rarityBadgeClass(
                    selectedItem.rarity
                  )}`}
                >
                  {rarityLabel(selectedItem)}
                </span>
                {catInfo && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-white/[0.06] border border-white/10 text-slate-200"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: catInfo.color }}
                    />
                    {catInfo.name}
                  </span>
                )}
                {selectedItem.subType && selectedItem.subType !== catInfo?.name && (
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-black/30 border border-white/8 text-slate-400">
                    {selectedItem.subType}
                  </span>
                )}
                <span className="text-[11px] font-mono text-slate-500 ml-auto">
                  ID #{selectedItem.id}
                </span>
              </div>

              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#f3d99d] tracking-wide">
                {selectedItem.name}
              </h2>

              {/* Quick Spec Chips */}
              <div className="flex flex-wrap gap-2 pt-0.5">
                {selectedItem.expValue != null && (
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                    EXP Value: +{selectedItem.expValue.toLocaleString()}
                  </span>
                )}
                {selectedItem.satiety != null && (
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-orange-500/15 text-orange-300 border border-orange-400/30">
                    Satiety: {selectedItem.satiety}
                  </span>
                )}
                {selectedItem.holdLimit != null && selectedItem.holdLimit > 0 && (
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-white/[0.04] text-slate-300 border border-white/10">
                    Max Stack: {selectedItem.holdLimit.toLocaleString()}
                  </span>
                )}
                {selectedItem.stackable === false && (
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/[0.04] text-slate-400 border border-white/10">
                    Unique / Non-Stackable
                  </span>
                )}
                {selectedItem.usedByMotivesCount != null && selectedItem.usedByMotivesCount > 0 && (
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-purple-500/15 text-purple-200 border border-purple-400/30">
                    Used by {selectedItem.usedByMotivesCount} Motive
                    {selectedItem.usedByMotivesCount === 1 ? '' : 's'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Description & Lore */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="rounded-xl bg-black/30 border border-white/8 p-4 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#e6c88a] flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Effect &amp; Description</span>
              </div>
              {selectedItem.desc ? (
                renderFormattedText(selectedItem.desc, 'text-[13px] text-slate-200 leading-relaxed')
              ) : (
                <p className="text-xs text-slate-500 italic">
                  No mechanical description listed in game data.
                </p>
              )}
            </div>

            {selectedItem.lore && (
              <div className="rounded-xl bg-black/25 border border-white/8 p-4 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#d4af68]" />
                  <span>Lore &amp; Background</span>
                </div>
                <p className="text-[12.5px] italic text-slate-300/90 leading-relaxed pl-3 border-l-2 border-[#d4af68]/40 whitespace-pre-line">
                  “{selectedItem.lore}”
                </p>
              </div>
            )}
          </div>

          {/* Sources / Obtain Methods */}
          {selectedItem.sources && selectedItem.sources.length > 0 && (
            <div className="rounded-xl bg-black/25 border border-white/8 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5" />
                  <span>How to Obtain</span>
                </div>
                {selectedItem.mapTarget && onJumpToMap && (
                  <button
                    type="button"
                    onClick={() => onJumpToMap(selectedItem.mapTarget!)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 hover:text-emerald-200"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Show Farming Spot on Map ↗</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedItem.sources.map((src, i) => (
                  <span
                    key={i}
                    className="px-3 py-1.5 rounded-lg text-xs bg-white/[0.04] border border-white/10 text-slate-200"
                  >
                    {src}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Crafting & Synthesis Recipes */}
          {(selectedItem.craftFrom || (selectedItem.usedToCraft && selectedItem.usedToCraft.length > 0)) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {selectedItem.craftFrom && (
                <div className="rounded-xl bg-black/25 border border-white/8 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                      <Hammer className="w-3.5 h-3.5" />
                      <span>Crafted / Synthesized From</span>
                    </div>
                    {selectedItem.craftFrom.ounce > 0 && (
                      <span className="text-[11px] font-mono text-amber-200">
                        {selectedItem.craftFrom.ounce.toLocaleString()} Ounce
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedItem.craftFrom.inputs.map((inp, i) => {
                      const target = itemById.get(inp.id);
                      return (
                        <button
                          key={`${inp.id}_${i}`}
                          type="button"
                          onClick={() => target && onSelectItem(target.id)}
                          className={`inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-xl text-xs transition hover:brightness-115 ${rarityBadgeClass(
                            target?.rarity ?? 1
                          )}`}
                        >
                          {target?.icon && (
                            <img
                              src={`./${target.icon}`}
                              alt=""
                              className="w-6 h-6 object-contain shrink-0"
                            />
                          )}
                          <span className="font-medium">
                            {target?.name || `Item #${inp.id}`}
                          </span>
                          <span className="font-mono font-bold text-white">×{inp.qty}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedItem.usedToCraft && selectedItem.usedToCraft.length > 0 && (
                <div className="rounded-xl bg-black/25 border border-white/8 p-4 space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                    <Hammer className="w-3.5 h-3.5" />
                    <span>Used to Synthesize</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedItem.usedToCraft.map((out, i) => {
                      const target = itemById.get(out.id);
                      return (
                        <button
                          key={`${out.id}_${i}`}
                          type="button"
                          onClick={() => target && onSelectItem(target.id)}
                          className={`inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-xl text-xs transition hover:brightness-115 ${rarityBadgeClass(
                            target?.rarity ?? 1
                          )}`}
                        >
                          {target?.icon && (
                            <img
                              src={`./${target.icon}`}
                              alt=""
                              className="w-6 h-6 object-contain shrink-0"
                            />
                          )}
                          <span className="font-medium">
                            {target?.name || `Item #${out.id}`}
                          </span>
                          <span className="text-[10px] font-mono text-slate-300">
                            (needs ×{out.qty})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Used By Characters */}
          {selectedItem.usedByChars && selectedItem.usedByChars.length > 0 && (
            <div className="rounded-xl bg-black/25 border border-white/8 p-4 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#f3d99d] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>Used by Characters ({selectedItem.usedByChars.length})</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedItem.usedByChars.map((cid) => {
                  const ch = charById.get(cid);
                  if (!ch) return null;
                  return (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => onJumpToWikiEntry('characters', cid)}
                      className="inline-flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full text-xs font-medium bg-white/[0.05] hover:bg-[#d4af68]/20 text-slate-200 hover:text-[#f3d99d] border border-white/10 hover:border-[#d4af68]/45 transition"
                    >
                      <img
                        src={ch.headIcon}
                        alt={ch.name}
                        className="w-5 h-5 rounded-full object-cover shrink-0"
                      />
                      <span>{ch.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Rewarded By Quests */}
          {selectedItem.quests && selectedItem.quests.length > 0 && (
            <div className="rounded-xl bg-black/25 border border-white/8 p-4 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <ScrollText className="w-3.5 h-3.5" />
                <span>
                  Rewarded By Quests ({selectedItem.questsTotal ?? selectedItem.quests.length})
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {selectedItem.quests.map((qu) => (
                  <button
                    key={qu.id}
                    type="button"
                    onClick={() => onJumpToWikiEntry('quests', qu.id)}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/8 text-left transition"
                  >
                    <span className="text-xs text-slate-200 truncate">{qu.name}</span>
                    <span className="text-[11px] font-mono font-bold text-amber-200 shrink-0">
                      ×{qu.qty.toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Related Items in Same Category */}
        {relatedItems.length > 0 && (
          <div className="sp-panel rounded-2xl p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              More in {catInfo?.name || selectedItem.cat}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {relatedItems.map((rel) => (
                <button
                  key={rel.id}
                  type="button"
                  onClick={() => {
                    onSelectItem(rel.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="flex items-center gap-2.5 p-2 rounded-xl bg-black/25 hover:bg-white/[0.06] border border-white/8 text-left transition"
                >
                  <div
                    className={`w-10 h-10 rounded-lg border p-1 flex items-center justify-center shrink-0 ${rarityFrameClass(
                      rel.rarity
                    )}`}
                  >
                    {rel.icon ? (
                      <img
                        src={`./${rel.icon}`}
                        alt=""
                        className="w-full h-full object-contain"
                        loading="lazy"
                      />
                    ) : (
                      <Package className="w-4 h-4 text-slate-500" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">{rel.name}</div>
                    <div className="text-[10px] font-mono text-slate-400">{rarityLabel(rel)}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  }

  // ==================== ITEMS BROWSE GRID ====================
  const visibleItems = filteredItems.slice(0, visibleLimit);

  return (
    <section className="space-y-3.5">
      {/* Category & Rarity Filter Panel */}
      <div className="sp-panel rounded-2xl p-3.5 space-y-3">
        {/* Category Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setCatFilter('ALL');
              setVisibleLimit(72);
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
              catFilter === 'ALL'
                ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10 hover:text-slate-200'
            }`}
          >
            All Categories ({ITEMS_DATA.summary.totalItems.toLocaleString()})
          </button>
          {ITEMS_DATA.categories.map((cat) => {
            const active = catFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setCatFilter(active ? 'ALL' : cat.id);
                  setVisibleLimit(72);
                }}
                title={cat.desc}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                  active
                    ? 'bg-white/12 text-white border-white/30 shadow-sm'
                    : 'bg-white/[0.04] text-slate-400 border-transparent hover:bg-white/10 hover:text-slate-200'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: cat.color }}
                />
                <span>{cat.name}</span>
                <span className="text-[10px] font-mono text-slate-400">{cat.count}</span>
              </button>
            );
          })}
        </div>

        {/* Rarity + Quick Toggles + Match Counter */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/8">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setRarityFilter(null);
                setVisibleLimit(72);
              }}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${
                rarityFilter === null
                  ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                  : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10'
              }`}
            >
              All ★
            </button>
            {[5, 4, 3, 2, 1].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setRarityFilter(rarityFilter === r ? null : r);
                  setVisibleLimit(72);
                }}
                className={`px-2 py-1 rounded-lg text-[11px] font-mono font-semibold border transition ${
                  rarityFilter === r
                    ? rarityBadgeClass(r)
                    : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10'
                }`}
              >
                {r}★
              </button>
            ))}

            <span className="w-px h-4 bg-white/10 mx-1 hidden sm:inline-block" />

            <button
              type="button"
              onClick={() => {
                setOnlyRecipes((v) => !v);
                setVisibleLimit(72);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                onlyRecipes
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/45'
                  : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10'
              }`}
            >
              <Hammer className="w-3 h-3" />
              <span>Craftable</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOnlyMap((v) => !v);
                setVisibleLimit(72);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                onlyMap
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                  : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10'
              }`}
            >
              <MapPin className="w-3 h-3" />
              <span>On Map</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOnlyLore((v) => !v);
                setVisibleLimit(72);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                onlyLore
                  ? 'bg-purple-500/20 text-purple-200 border-purple-400/45'
                  : 'bg-white/5 text-slate-400 border-transparent hover:bg-white/10'
              }`}
            >
              <BookOpen className="w-3 h-3" />
              <span>Has Lore</span>
            </button>
          </div>

          <div className="text-[11px] font-mono text-slate-400">
            Showing{' '}
            <strong className="text-slate-200">{visibleItems.length.toLocaleString()}</strong> /{' '}
            <strong className="text-[#f3d99d]">{filteredItems.length.toLocaleString()}</strong>{' '}
            items
          </div>
        </div>
      </div>

      {/* Item Cards Grid */}
      {visibleItems.length === 0 ? (
        <div className="sp-panel rounded-2xl p-8 text-center text-sm text-slate-400">
          No items match your current search or filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
          {visibleItems.map((it) => {
            const catInfo = catById.get(it.cat);
            const previewText = it.desc || it.lore || '';
            const cardShareKey = `items:card:${it.id}`;
            const isCardCopied = copiedShareKey === cardShareKey;
            return (
              <div
                key={it.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  onSelectItem(it.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectItem(it.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                className="sp-panel rounded-2xl p-3 text-left flex flex-col gap-2 hover:border-[#d4af68]/45 hover:bg-white/[0.04] transition group cursor-pointer"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-14 h-14 rounded-xl border p-1.5 flex items-center justify-center shrink-0 ${rarityFrameClass(
                      it.rarity
                    )}`}
                  >
                    {it.icon ? (
                      <img
                        src={`./${it.icon}`}
                        alt={it.name}
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform"
                        loading="lazy"
                      />
                    ) : (
                      <Package className="w-6 h-6 text-slate-500" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${rarityBadgeClass(
                          it.rarity
                        )}`}
                      >
                        {rarityLabel(it)}
                      </span>
                      <span className="text-[10px] text-slate-400 truncate max-w-[125px]">
                        {it.subType}
                      </span>
                    </div>
                    <div className="text-[13px] font-semibold text-slate-100 group-hover:text-[#f3d99d] transition-colors line-clamp-2 leading-snug">
                      {it.name}
                    </div>
                  </div>
                </div>

                {previewText && (
                  <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                    {previewText}
                  </p>
                )}

                {/* Footer Badges + Share */}
                <div className="mt-auto pt-1.5 border-t border-white/[0.06] flex items-center justify-between gap-1.5 text-[10px]">
                  <span className="inline-flex items-center gap-1 text-slate-400 truncate">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: catInfo?.color || '#94a3b8' }}
                    />
                    <span className="truncate">{catInfo?.name || it.cat}</span>
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {(it.craftFrom || it.usedToCraft) && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 font-medium">
                        Craft
                      </span>
                    )}
                    {it.mapTarget && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-medium">
                        Map
                      </span>
                    )}
                    {it.quests && it.quests.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200 font-mono">
                        {it.questsTotal ?? it.quests.length}Q
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCopyShareLink(it.id, cardShareKey);
                      }}
                      title={`Copy shareable link to ${it.name}`}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold border transition ${
                        isCardCopied
                          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                          : 'bg-white/[0.05] hover:bg-sky-500/15 text-slate-300 hover:text-sky-200 border-white/10 hover:border-sky-400/40'
                      }`}
                    >
                      {isCardCopied ? (
                        <Check className="w-3 h-3 text-emerald-300" />
                      ) : (
                        <Share2 className="w-3 h-3 text-sky-300" />
                      )}
                      <span>{isCardCopied ? 'Copied' : 'Share'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {filteredItems.length > visibleLimit && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            onClick={() => setVisibleLimit((n) => n + 72)}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#d4af68]/20 hover:bg-[#d4af68]/30 text-[#f3d99d] border border-[#d4af68]/45 transition"
          >
            Load More ({(filteredItems.length - visibleLimit).toLocaleString()} remaining)
          </button>
          <button
            type="button"
            onClick={() => setVisibleLimit(filteredItems.length)}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition"
          >
            Show All {filteredItems.length.toLocaleString()}
          </button>
        </div>
      )}
    </section>
  );
};
