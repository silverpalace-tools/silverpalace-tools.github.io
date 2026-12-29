import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Gift,
  HelpCircle,
} from 'lucide-react';
import {
  OFFICIAL_REDEEM_BASE_URL,
  REDEEM_CODES,
  buildOfficialRedeemUrl,
  parseRewardLabel,
  type RedeemCodeDef,
} from '../data/redeemCodes';

export const REDEEMED_CODES_STORAGE_KEY = 'sp_redeemed_codes_v1';

function loadClaimedCodes(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(REDEEMED_CODES_STORAGE_KEY) || '[]');
    if (Array.isArray(raw)) {
      return new Set(raw.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    // ignore
  }
  return new Set();
}

function formatCountdown(ms: number): string {
  const abs = Math.max(0, Math.abs(ms));
  const totalMins = Math.floor(abs / 60_000);
  const days = Math.floor(totalMins / 1440);
  const hours = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;
  if (days >= 1) return `${days}d ${hours}h`;
  if (hours >= 1) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

function formatLocalExpiry(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function rarityBorderCls(rarity: 1 | 2 | 3 | 4 | 5): string {
  if (rarity === 5) return 'border-amber-400/50';
  if (rarity === 4) return 'border-purple-400/50';
  if (rarity === 3) return 'border-sky-400/45';
  if (rarity === 2) return 'border-emerald-400/45';
  return 'border-slate-400/35';
}

export function isCodeExpired(c: RedeemCodeDef, nowMs: number): boolean {
  if (c.manualExpired) return true;
  if (c.expiresAt && nowMs >= Date.parse(c.expiresAt)) return true;
  return false;
}

export const RedeemCodesPanel: React.FC = () => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [claimed, setClaimed] = useState<Set<string>>(() => loadClaimedCodes());
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [showExpired, setShowExpired] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(REDEEMED_CODES_STORAGE_KEY, JSON.stringify(Array.from(claimed)));
    } catch {
      // ignore
    }
  }, [claimed]);

  const { activeCodes, expiredCodes, unclaimedActiveCount } = useMemo(() => {
    const active: RedeemCodeDef[] = [];
    const expired: RedeemCodeDef[] = [];

    for (const entry of REDEEM_CODES) {
      if (isCodeExpired(entry, nowMs)) expired.push(entry);
      else active.push(entry);
    }

    // Sort active: unclaimed first -> expiring soonest -> highlighted -> newest
    active.sort((a, b) => {
      const aClaimed = claimed.has(a.code) ? 1 : 0;
      const bClaimed = claimed.has(b.code) ? 1 : 0;
      if (aClaimed !== bClaimed) return aClaimed - bClaimed;
      const aExp = a.expiresAt ? Date.parse(a.expiresAt) : Infinity;
      const bExp = b.expiresAt ? Date.parse(b.expiresAt) : Infinity;
      if (aExp !== bExp) return aExp - bExp;
      if (!!a.highlight !== !!b.highlight) return a.highlight ? -1 : 1;
      return Date.parse(b.addedAt) - Date.parse(a.addedAt);
    });

    expired.sort((a, b) => {
      const aExp = a.expiresAt ? Date.parse(a.expiresAt) : Date.parse(a.addedAt);
      const bExp = b.expiresAt ? Date.parse(b.expiresAt) : Date.parse(b.addedAt);
      return bExp - aExp;
    });

    const unclaimedActive = active.filter((c) => !claimed.has(c.code)).length;
    return { activeCodes: active, expiredCodes: expired, unclaimedActiveCount: unclaimedActive };
  }, [nowMs, claimed]);

  const toggleClaimed = (code: string) => {
    setClaimed((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const handleCopy = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopiedCode(code);
    window.setTimeout(() => setCopiedCode((cur) => (cur === code ? null : cur)), 1800);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <section className="sp-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#d4af68]/16 border border-[#d4af68]/45 flex items-center justify-center shrink-0">
              <Gift className="w-5 h-5 text-[#f3d99d]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-base sm:text-lg font-bold tracking-wide text-[#f3d99d]">
                  ACTIVE REDEEM CODES
                </h2>
                <span className="text-[11px] font-mono-num font-bold px-2 py-0.5 rounded-full bg-emerald-500/18 text-emerald-300 border border-emerald-400/40">
                  {activeCodes.length} Active
                </span>
                {unclaimedActiveCount > 0 && (
                  <span className="text-[11px] font-mono-num font-semibold px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-200 border border-amber-400/40">
                    {unclaimedActiveCount} Unclaimed
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Click <strong className="text-slate-200">Redeem Online</strong> to open the official
                Silver Palace gift page with the code pre-filled automatically.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/12 text-slate-200 border border-white/10 transition"
            >
              <HelpCircle className="w-3.5 h-3.5 text-sky-300" />
              {showGuide ? 'Hide Guide' : 'How to Redeem'}
            </button>
            <a
              href={OFFICIAL_REDEEM_BASE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#d4af68]/20 hover:bg-[#d4af68]/32 text-[#f3d99d] border border-[#d4af68]/45 transition"
            >
              <span>Official Redeem Site</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {showGuide && (
          <div className="rounded-xl bg-[#0a0d14] border border-white/10 p-3.5 text-xs text-slate-300 grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="font-semibold text-[#f3d99d]">Option 1 — Official Website (Fastest)</div>
              <ol className="list-decimal list-inside space-y-1 text-[11.5px] leading-relaxed">
                <li>Click <strong>Redeem Online ↗</strong> on any code card below.</li>
                <li>Log in to your Elementa account — the code is already pre-filled!</li>
                <li>Click <strong>Redeem</strong>, confirm your character, and claim from in-game <strong>Mail</strong>.</li>
              </ol>
            </div>
            <div className="space-y-1">
              <div className="font-semibold text-sky-300">Option 2 — In-Game</div>
              <ol className="list-decimal list-inside space-y-1 text-[11.5px] leading-relaxed">
                <li>Click <strong>Copy</strong> on any code below.</li>
                <li>In Silver Palace, open <strong>Settings → Account → Redemption Code</strong>.</li>
                <li>Paste the code, confirm, and collect rewards from your in-game <strong>Mail</strong>.</li>
              </ol>
            </div>
          </div>
        )}
      </section>

      {/* ACTIVE CODES GRID */}
      {activeCodes.length === 0 ? (
        <section className="sp-panel rounded-2xl p-8 text-center text-xs text-slate-400">
          No active redeem codes listed right now. Check back soon!
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {activeCodes.map((entry) => {
            const isClaimed = claimed.has(entry.code);
            const expMs = entry.expiresAt ? Date.parse(entry.expiresAt) : null;
            const remainingMs = expMs !== null ? expMs - nowMs : null;
            const isUrgent = remainingMs !== null && remainingMs <= 48 * 3_600_000;

            return (
              <div
                key={entry.code}
                className={`sp-panel rounded-2xl p-4 flex flex-col justify-between gap-3 transition ${
                  isClaimed
                    ? 'opacity-60 border-emerald-400/25'
                    : entry.highlight
                    ? 'border-[#d4af68]/50'
                    : 'border-white/10'
                }`}
              >
                <div className="space-y-3">
                  {/* Top row: Code + Expiry Badge */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <code className="font-mono-num text-base font-bold tracking-wider text-white bg-[#0a0d14] px-2.5 py-1 rounded-lg border border-white/12 select-all">
                      {entry.code}
                    </code>

                    {/* Availability / Countdown Pill */}
                    {remainingMs !== null ? (
                      <span
                        title={`Expires: ${formatLocalExpiry(entry.expiresAt!)}`}
                        className={`inline-flex items-center gap-1 text-[10.5px] font-mono-num font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                          isUrgent
                            ? 'bg-rose-500/20 text-rose-200 border-rose-400/50'
                            : 'bg-amber-400/18 text-amber-200 border-amber-400/40'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        Ends in {formatCountdown(remainingMs)}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-mono-num font-semibold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 shrink-0">
                        <Clock className="w-3 h-3" />
                        Active · No Expiry Set
                      </span>
                    )}
                  </div>

                  {/* Rewards with Official Painted Item Boxes */}
                  <div className="flex flex-wrap items-start gap-2">
                    {entry.rewards.map((rw) => {
                      const parsed = parseRewardLabel(rw);
                      if (!parsed.visual) {
                        return (
                          <span
                            key={rw}
                            className="text-[11px] px-2.5 py-1.5 rounded-lg border bg-black/30 text-slate-200 border-white/10"
                          >
                            {rw}
                          </span>
                        );
                      }
                      const vis = parsed.visual;
                      return (
                        <div
                          key={rw}
                          title={`${parsed.name}${parsed.qty ? ` ${parsed.qty}` : ''}`}
                          className={`flex items-center gap-2 pr-2.5 pl-1 py-1 rounded-xl bg-[#0a0d14]/90 border ${rarityBorderCls(
                            vis.rarity
                          )}`}
                        >
                          <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-[#0b0e16] shrink-0 flex items-center justify-center">
                            <img
                              src={`./${vis.bg}`}
                              alt=""
                              className="absolute inset-0 w-full h-full object-cover scale-110 pointer-events-none select-none"
                              loading="lazy"
                            />
                            <img
                              src={`./${vis.icon}`}
                              alt={parsed.name}
                              className="relative z-10 w-10 h-10 object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
                              loading="lazy"
                            />
                          </div>
                          <div className="min-w-0 leading-tight">
                            <div className="text-[11px] font-semibold text-slate-100 truncate max-w-[120px]">
                              {vis.shortName}
                            </div>
                            {parsed.qty && (
                              <div className="font-mono-num text-xs font-bold text-[#f3d99d] mt-0.5">
                                {parsed.qty}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {entry.expiresAt && (
                    <div className="text-[10.5px] font-mono-num text-slate-400">
                      Valid until:{' '}
                      <span className="text-slate-200">{formatLocalExpiry(entry.expiresAt)}</span>
                    </div>
                  )}

                  {entry.note && (
                    <p className="text-[11px] text-slate-400 leading-relaxed">{entry.note}</p>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/8">
                  <div className="flex items-center gap-1.5">
                    <a
                      href={buildOfficialRedeemUrl(entry.code)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#d4af68]/22 hover:bg-[#d4af68]/36 text-[#f3d99d] border border-[#d4af68]/50 transition"
                    >
                      <span>Redeem Online</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopy(entry.code)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/14 text-slate-200 border border-white/10 transition"
                    >
                      {copiedCode === entry.code ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                          <span className="text-emerald-200">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleClaimed(entry.code)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                      isClaimed
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                        : 'bg-white/[0.04] hover:bg-white/10 text-slate-400 hover:text-slate-200 border-white/10'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isClaimed ? 'Claimed ✓' : 'Mark Claimed'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* COLLAPSIBLE EXPIRED CODES ARCHIVE */}
      {expiredCodes.length > 0 && (
        <section className="sp-panel rounded-2xl overflow-hidden border-white/8">
          <button
            type="button"
            onClick={() => setShowExpired((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-400 hover:text-slate-200 transition"
          >
            <span>Expired Codes Archive ({expiredCodes.length})</span>
            {showExpired ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showExpired && (
            <div className="px-4 pb-4 pt-1 border-t border-white/8 grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {expiredCodes.map((entry) => (
                <div
                  key={entry.code}
                  className="rounded-xl bg-[#0a0d14]/70 border border-white/8 p-3 opacity-70 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono-num text-xs font-bold text-slate-300 line-through">
                      {entry.code}
                    </code>
                    <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-400/30">
                      {entry.expiresAt
                        ? `Expired ${formatLocalExpiry(entry.expiresAt)}`
                        : 'Expired'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {entry.rewards.map((rw) => {
                      const parsed = parseRewardLabel(rw);
                      if (!parsed.visual) {
                        return (
                          <span
                            key={rw}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400"
                          >
                            {rw}
                          </span>
                        );
                      }
                      const vis = parsed.visual;
                      return (
                        <span
                          key={rw}
                          title={rw}
                          className="inline-flex items-center gap-1.5 pl-0.5 pr-2 py-0.5 rounded-md bg-white/[0.04] border border-white/10 text-[10px] text-slate-300"
                        >
                          <span className="relative w-5 h-5 rounded overflow-hidden shrink-0 flex items-center justify-center">
                            <img
                              src={`./${vis.bg}`}
                              alt=""
                              className="absolute inset-0 w-full h-full object-cover scale-110"
                              loading="lazy"
                            />
                            <img
                              src={`./${vis.icon}`}
                              alt={parsed.name}
                              className="relative z-10 w-4 h-4 object-contain"
                              loading="lazy"
                            />
                          </span>
                          <span>{vis.shortName}</span>
                          {parsed.qty && (
                            <span className="font-mono-num text-amber-200/80 font-semibold">
                              {parsed.qty}
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};