import React, { useMemo, useState } from 'react';
import { Search, Star } from 'lucide-react';
import type { CharacterDef, ElementDef } from '../types';

interface Props {
  characters: CharacterDef[];
  elements: ElementDef[];
  selectedId: number;
  onSelect: (id: number) => void;
}

export const CharacterSelector: React.FC<Props> = ({
  characters,
  elements,
  selectedId,
  onSelect,
}) => {
  const [elemFilter, setElemFilter] = useState<number | null>(null);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return characters.filter((c) => {
      if (elemFilter !== null && c.elementId !== elemFilter) return false;
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.code.toLowerCase().includes(q) &&
        !c.elementName.toLowerCase().includes(q) &&
        !c.identityName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [characters, elemFilter, query]);

  return (
    <section className="sp-panel rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5">
          <span className="font-display text-sm tracking-widest uppercase text-[#e6c88a]">
            Characters
          </span>
          <span className="text-xs px-2 py-0.5 rounded-full bg-white/5 text-slate-400 font-mono-num">
            {filtered.length}/{characters.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setElemFilter(null)}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
              elemFilter === null
                ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/50'
                : 'bg-white/5 text-slate-400 border border-transparent hover:bg-white/10 hover:text-slate-200'
            }`}
          >
            All
          </button>
          {elements.map((el) => {
            const active = elemFilter === el.id;
            return (
              <button
                key={el.id}
                type="button"
                onClick={() => setElemFilter(active ? null : el.id)}
                title={el.name}
                className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium transition border ${
                  active
                    ? 'bg-white/12 text-white border-white/30'
                    : 'bg-white/4 text-slate-400 border-transparent hover:bg-white/10 hover:text-slate-200'
                }`}
                style={active ? { borderColor: el.color, boxShadow: `0 0 12px ${el.color}55` } : undefined}
              >
                {el.icon && (
                  <img
                    src={`./${el.icon}`}
                    alt={el.name}
                    className="w-4 h-4 object-contain"
                    loading="lazy"
                  />
                )}
                <span className="hidden sm:inline">{el.name}</span>
              </button>
            );
          })}

          <div className="relative ml-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter roster..."
              className="sp-input pl-8 pr-2.5 py-1 text-xs w-36 sm:w-44"
            />
          </div>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1.5">
        {filtered.map((c) => {
          const isSelected = c.id === selectedId;
          const is5 = c.rarity >= 5;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelect(c.id)}
              className={`group relative shrink-0 w-[86px] rounded-xl p-1.5 text-left transition-all border ${
                isSelected
                  ? 'bg-gradient-to-b from-[#d4af68]/25 to-[#161a26] border-[#e6c88a] shadow-[0_0_20px_rgba(212,175,104,0.25)] -translate-y-0.5'
                  : 'bg-[#0e111a]/90 border-white/8 hover:border-white/25 hover:bg-[#141926]'
              }`}
            >
              <div
                className="relative w-full aspect-square rounded-lg overflow-hidden bg-[#090b10]"
                style={{
                  boxShadow: `inset 0 0 0 1px ${is5 ? 'rgba(212,175,104,0.35)' : 'rgba(148,114,224,0.35)'}`,
                }}
              >
                {c.headIcon ? (
                  <img
                    src={`./${c.headIcon}`}
                    alt={c.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    loading="lazy"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-slate-500">
                    {c.name.slice(0, 2)}
                  </div>
                )}

                {c.elementIcon && (
                  <div
                    className="absolute top-1 left-1 w-5 h-5 rounded-full bg-black/75 backdrop-blur-sm flex items-center justify-center border border-white/15"
                    title={c.elementName}
                  >
                    <img
                      src={`./${c.elementIcon}`}
                      alt={c.elementName}
                      className="w-3.5 h-3.5 object-contain"
                    />
                  </div>
                )}

                <div
                  className={`absolute bottom-0 inset-x-0 h-1 ${
                    is5
                      ? 'bg-gradient-to-r from-amber-500 via-[#f3d99d] to-amber-500'
                      : 'bg-gradient-to-r from-violet-500 via-purple-400 to-violet-500'
                  }`}
                />
              </div>

              <div className="mt-1.5 px-0.5">
                <div className="text-[11px] font-semibold text-slate-100 truncate leading-tight">
                  {c.name}
                </div>
                <div className="flex items-center justify-between mt-0.5 gap-1">
                  <span className="inline-flex items-center gap-0.5 text-[9.5px] text-slate-400 truncate">
                    {c.identityIcon && (
                      <img
                        src={`./${c.identityIcon}`}
                        alt={c.identityName}
                        className="w-3 h-3 object-contain opacity-85 shrink-0"
                      />
                    )}
                    <span className="truncate">{c.identityName}</span>
                  </span>
                  <span
                    className={`flex items-center text-[9.5px] font-mono-num ${
                      is5 ? 'text-[#e6c88a]' : 'text-violet-300'
                    }`}
                  >
                    {c.rarity}
                    <Star className="w-2.5 h-2.5 fill-current ml-0.5" />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
