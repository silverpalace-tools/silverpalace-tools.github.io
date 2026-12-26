import React from 'react';

export const SiteFooter: React.FC = () => {
  return (
    <footer className="mt-auto border-t border-white/8 bg-[#07090e]/90 backdrop-blur-sm">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-center sm:text-left">
        <div className="flex items-center gap-2 shrink-0">
          <img
            src="./assets/ui/Silver_palace.png"
            alt=""
            className="w-5 h-5 rounded object-cover border border-[#e6c88a]/35"
          />
          <span className="font-display text-xs font-bold tracking-wider text-slate-200">
            SILVER PALACE <span className="text-[#e6c88a]">TOOLS</span>
          </span>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed max-w-2xl">
          Unofficial fan-made companion tool for Silver Palace, not affiliated with or endorsed by
          Elementa / Silver Studio. All game assets, images, and trademarks belong to their
          respective owners.
        </p>
      </div>
    </footer>
  );
};
