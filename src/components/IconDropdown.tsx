import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface IconDropdownOption<T extends string | number> {
  value: T;
  label: string;
  sublabel?: string;
  icon?: string;
  badge?: string;
  badgeTone?: 'gold' | 'violet' | 'rose' | 'amber' | 'sky' | 'emerald' | 'slate';
  keywords?: string;
}

interface Props<T extends string | number> {
  options: IconDropdownOption<T>[];
  value: T | null;
  onChange: (value: T | null) => void;
  placeholder?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  searchPlaceholder?: string;
  fallbackIcon?: React.ReactNode;
}

const BADGE_CLASSES: Record<string, string> = {
  gold: 'bg-amber-500/20 text-[#f3d99d] border-amber-400/35',
  violet: 'bg-violet-500/20 text-violet-300 border-violet-400/35',
  rose: 'bg-rose-500/20 text-rose-300 border-rose-500/35',
  amber: 'bg-amber-500/20 text-amber-300 border-amber-500/35',
  sky: 'bg-sky-500/20 text-sky-300 border-sky-500/35',
  emerald: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
  slate: 'bg-slate-500/20 text-slate-300 border-slate-500/35',
};

export function IconDropdown<T extends string | number>({
  options,
  value,
  onChange,
  placeholder = 'Select...',
  allowEmpty = false,
  emptyLabel = '— None —',
  searchPlaceholder = 'Search...',
  fallbackIcon,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => (value !== null ? options.find((o) => o.value === value) ?? null : null),
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => {
      return (
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q)) ||
        (o.badge && o.badge.toLowerCase().includes(q)) ||
        (o.keywords && o.keywords.toLowerCase().includes(q))
      );
    });
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative w-full">
      {/* Trigger button */}
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setQuery('');
        }}
        className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left transition border ${
          open
            ? 'bg-[#121622] border-[#d4af68]/70 shadow-[0_0_0_2px_rgba(212,175,104,0.18)]'
            : 'bg-[#0b0e15] border-white/14 hover:border-white/28'
        }`}
      >
        <div className="w-9 h-9 rounded-lg bg-[#141824] border border-white/10 shrink-0 overflow-hidden flex items-center justify-center">
          {selected?.icon ? (
            <img
              src={`./${selected.icon}`}
              alt={selected.label}
              className="w-full h-full object-contain p-0.5"
            />
          ) : (
            fallbackIcon ?? <span className="text-[10px] text-slate-500">—</span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          {selected ? (
            <>
              <div className="flex items-center gap-1.5">
                {selected.badge && (
                  <span
                    className={`shrink-0 text-[9.5px] font-mono-num font-semibold px-1.5 py-0.2 rounded border ${
                      BADGE_CLASSES[selected.badgeTone || 'slate']
                    }`}
                  >
                    {selected.badge}
                  </span>
                )}
                <span className="text-xs font-semibold text-slate-100 truncate">
                  {selected.label}
                </span>
              </div>
              {selected.sublabel && (
                <div className="text-[10.5px] text-slate-400 truncate mt-0.5">
                  {selected.sublabel}
                </div>
              )}
            </>
          ) : (
            <span className="text-xs text-slate-400">{placeholder}</span>
          )}
        </div>

        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
            open ? 'rotate-180 text-[#f3d99d]' : ''
          }`}
        />
      </button>

      {/* Dropdown Popover */}
      {open && (
        <div className="absolute z-40 mt-1.5 left-0 right-0 rounded-xl bg-[#0e121b] border border-[#d4af68]/40 shadow-[0_18px_50px_rgba(0,0,0,0.75)] overflow-hidden">
          <div className="p-2 border-b border-white/10 bg-[#0a0d14]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="sp-input w-full pl-8 pr-7 py-1.5 text-xs"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.04]">
            {allowEmpty && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs transition ${
                  value === null
                    ? 'bg-[#d4af68]/15 text-[#f3d99d]'
                    : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                }`}
              >
                <div className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-500 shrink-0">
                  <X className="w-3.5 h-3.5" />
                </div>
                <span className="flex-1">{emptyLabel}</span>
                {value === null && <Check className="w-3.5 h-3.5 text-[#f3d99d]" />}
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">No matches found</div>
            ) : (
              filtered.map((opt) => {
                const isSel = opt.value === value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-left transition ${
                      isSel
                        ? 'bg-[#d4af68]/18 text-white'
                        : 'hover:bg-white/[0.06] text-slate-200'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-lg bg-[#141824] border border-white/10 shrink-0 overflow-hidden flex items-center justify-center">
                      {opt.icon ? (
                        <img
                          src={`./${opt.icon}`}
                          alt={opt.label}
                          className="w-full h-full object-contain p-0.5"
                          loading="lazy"
                        />
                      ) : (
                        fallbackIcon ?? <span className="text-[10px] text-slate-500">—</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {opt.badge && (
                          <span
                            className={`shrink-0 text-[9.5px] font-mono-num font-semibold px-1.5 py-0.2 rounded border ${
                              BADGE_CLASSES[opt.badgeTone || 'slate']
                            }`}
                          >
                            {opt.badge}
                          </span>
                        )}
                        <span className="text-xs font-medium truncate">{opt.label}</span>
                      </div>
                      {opt.sublabel && (
                        <div className="text-[10.5px] text-slate-400 truncate mt-0.5">
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    {isSel && <Check className="w-3.5 h-3.5 text-[#f3d99d] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
