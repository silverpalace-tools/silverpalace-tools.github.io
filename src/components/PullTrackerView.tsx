import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  CloudUpload,
  Copy,
  Download,
  Filter,
  Globe,
  Grid,
  HelpCircle,
  History,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type { CharacterDef, MotiveDef } from '../types';
import {
  analyzePullExport,
  buildPersonalChartDataset,
  getPityTone,
  mergePullExports,
  parsePullExportJson,
  type BannerSummary,
  type GachaCatalog,
  type RawGachaExport,
} from '../engine/pullTracker';
import { PullAnalyticsCharts } from './PullAnalyticsCharts';
import { PullScreenshotImportPanel } from './PullScreenshotImportPanel';
import {
  fetchGlobalPullStats,
  isFirebaseConfigured,
  submitAnonymizedPullStats,
  type GlobalCommunityStats,
} from '../engine/firebaseStats';

interface Props {
  gacha: GachaCatalog;
  characters: CharacterDef[];
  motives: MotiveDef[];
}

interface StoredPullsState {
  activeUid: string | null;
  accounts: Record<string, RawGachaExport>;
}

const PULLS_STORAGE_KEY = 'sp_pull_tracker_accounts_v1';
const PAGE_SIZE = 50;

type TrackerTab = 'overview' | 'history' | 'collection' | 'global';

function loadStoredPulls(): StoredPullsState {
  try {
    const raw = JSON.parse(localStorage.getItem(PULLS_STORAGE_KEY) || 'null');
    if (raw && typeof raw === 'object' && raw.accounts && typeof raw.accounts === 'object') {
      return {
        activeUid: typeof raw.activeUid === 'string' ? raw.activeUid : null,
        accounts: raw.accounts,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { activeUid: null, accounts: {} };
}

function pityBadgeClass(tone: 'emerald' | 'amber' | 'rose'): string {
  if (tone === 'emerald') return 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45';
  if (tone === 'amber') return 'bg-amber-500/20 text-amber-200 border-amber-400/45';
  return 'bg-rose-500/20 text-rose-300 border-rose-400/45';
}

function pityBarClass(tone: 'emerald' | 'amber' | 'rose'): string {
  if (tone === 'emerald') return 'bg-gradient-to-r from-emerald-500 to-teal-400';
  if (tone === 'amber') return 'bg-gradient-to-r from-amber-500 to-[#f3d99d]';
  return 'bg-gradient-to-r from-rose-500 to-orange-400';
}

export const PullTrackerView: React.FC<Props> = ({ gacha, characters, motives }) => {
  const [stored, setStored] = useState<StoredPullsState>(loadStoredPulls);
  const [subTab, setSubTab] = useState<TrackerTab>('overview');
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importMethod, setImportMethod] = useState<'pc' | 'media'>(() => {
    if (typeof navigator === 'undefined') return 'pc';
    const ua = navigator.userAgent || '';
    return /Android|iPhone|iPad|iPod|Linux/i.test(ua) && !/Windows/i.test(ua) ? 'media' : 'pc';
  });
  const [showGuide, setShowGuide] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Overview analytics banner filter
  const [chartPool, setChartPool] = useState<string>('all');

  // History filters
  const [histPool, setHistPool] = useState<string>('all');
  const [histRarity, setHistRarity] = useState<number | 'all'>('all');
  const [histType, setHistType] = useState<'all' | 'Character' | 'Motive'>('all');
  const [histSearch, setHistSearch] = useState('');
  const [histPage, setHistPage] = useState(1);

  // Collection filters
  const [colType, setColType] = useState<'all' | 'Character' | 'Motive'>('all');
  const [colRarity, setColRarity] = useState<number | 'all'>('all');

  // Firebase Global Community Stats state
  const firebaseReady = isFirebaseConfigured();
  const [copiedPsCmd, setCopiedPsCmd] = useState(false);
  const psScriptUrl = 'https://sp-tools.cubethefirst.de/get-pulls.ps1';
  const psOneLiner = `[Net.ServicePointManager]::SecurityProtocol='Tls12'; iex (New-Object Net.WebClient).DownloadString('${psScriptUrl}')`;
  const [globalStats, setGlobalStats] = useState<GlobalCommunityStats | null>(null);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [submittingGlobal, setSubmittingGlobal] = useState(false);
  const [submittedUidKey, setSubmittedUidKey] = useState<string | null>(null);

  const loadGlobalStats = async (force = false) => {
    if (!firebaseReady) return;
    setGlobalLoading(true);
    setGlobalError(null);
    const res = await fetchGlobalPullStats(force);
    setGlobalLoading(false);
    if (res.error) {
      setGlobalError(res.error);
    } else if (res.stats) {
      setGlobalStats(res.stats);
    }
  };

  useEffect(() => {
    if (subTab === 'global' && firebaseReady && !globalStats && !globalLoading) {
      void loadGlobalStats(false);
    }
  }, [subTab, firebaseReady]);

  const handleSubmitToGlobal = async () => {
    if (!analysis) return;
    setSubmittingGlobal(true);
    const res = await submitAnonymizedPullStats(analysis);
    setSubmittingGlobal(false);
    if (res.ok) {
      setSubmittedUidKey(`${analysis.uid}:${analysis.totalPulls}`);
      setStatusMsg({
        kind: 'ok',
        text: `Shared anonymized stats (${analysis.totalPulls} pulls) to Global Community Tracker!`,
      });
      if (subTab === 'global') {
        void loadGlobalStats(true);
      }
    } else {
      setStatusMsg({
        kind: 'err',
        text: res.error || 'Could not submit to Global Stats.',
      });
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(PULLS_STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // ignore quota errors
    }
  }, [stored]);

  const accountUids = useMemo(() => Object.keys(stored.accounts).sort(), [stored.accounts]);
  const activeExport: RawGachaExport | null = useMemo(() => {
    if (stored.activeUid && stored.accounts[stored.activeUid]) {
      return stored.accounts[stored.activeUid];
    }
    const firstUid = accountUids[0];
    return firstUid ? stored.accounts[firstUid] : null;
  }, [stored, accountUids]);

  const analysis = useMemo(() => {
    if (!activeExport) return null;
    return analyzePullExport(activeExport, gacha, characters, motives);
  }, [activeExport, gacha, characters, motives]);

  // Auto-share to Global Stats right after a successful import/merge (manual button remains available)
  const autoSubmitPendingRef = useRef(false);
  useEffect(() => {
    if (!autoSubmitPendingRef.current || !analysis || !firebaseReady) return;
    autoSubmitPendingRef.current = false;
    void (async () => {
      const res = await submitAnonymizedPullStats(analysis);
      if (res.ok) {
        setSubmittedUidKey(`${analysis.uid}:${analysis.totalPulls}`);
        if (subTab === 'global') void loadGlobalStats(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis]);

  const handleImportExport = (incoming: RawGachaExport) => {
    const existing = stored.accounts[incoming.uid] ?? null;
    const { merged, addedCount } = mergePullExports(existing, incoming);
    const totalAfter = Object.values(merged.pools).reduce((s, arr) => s + arr.length, 0);

    autoSubmitPendingRef.current = true;
    setStored((prev) => ({
      activeUid: merged.uid,
      accounts: {
        ...prev.accounts,
        [merged.uid]: merged,
      },
    }));
    setPasteText('');
    setShowImportPanel(false);
    setHistPage(1);
    setStatusMsg({
      kind: 'ok',
      text: existing
        ? `Merged +${addedCount} new pull${addedCount === 1 ? '' : 's'} into UID ${merged.uid} (${merged.region.toUpperCase()}) · ${totalAfter.toLocaleString()} total.`
        : `Imported ${totalAfter.toLocaleString()} pulls for UID ${merged.uid} (${merged.region.toUpperCase()}).`,
    });
  };

  const handleImportRawText = (rawText: string) => {
    const parsed = parsePullExportJson(rawText);
    if (parsed.error || !parsed.data) {
      setStatusMsg({ kind: 'err', text: parsed.error || 'Failed to parse JSON.' });
      return;
    }
    handleImportExport(parsed.data);
  };

  const handleFileSelected = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      handleImportRawText(String(reader.result || ''));
    };
    reader.onerror = () => {
      setStatusMsg({ kind: 'err', text: 'Could not read the selected file.' });
    };
    reader.readAsText(file);
  };

  const handleExportMergedJson = () => {
    if (!activeExport) return;
    const blob = new Blob([JSON.stringify(activeExport, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sp_pulls_${activeExport.uid || 'export'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteActiveAccount = () => {
    if (!activeExport) return;
    const uidToRemove = activeExport.uid;
    setStored((prev) => {
      const nextAccs = { ...prev.accounts };
      delete nextAccs[uidToRemove];
      const remaining = Object.keys(nextAccs).sort();
      return {
        activeUid: remaining[0] ?? null,
        accounts: nextAccs,
      };
    });
    setStatusMsg({ kind: 'ok', text: `Removed saved pull history for UID ${uidToRemove}.` });
  };

  const filteredHistory = useMemo(() => {
    if (!analysis) return [];
    const q = histSearch.trim().toLowerCase();
    return analysis.allPulls.filter((p) => {
      if (histPool !== 'all' && p.poolId !== histPool) return false;
      if (histRarity !== 'all' && p.rarity !== histRarity) return false;
      if (histType !== 'all' && p.itemType !== histType) return false;
      if (
        q &&
        !p.displayName.toLowerCase().includes(q) &&
        !p.itemName.toLowerCase().includes(q) &&
        !p.poolTypeName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [analysis, histPool, histRarity, histType, histSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredHistory.length / PAGE_SIZE));
  const clampedPage = Math.min(histPage, totalPages);
  const pageItems = useMemo(() => {
    const start = (clampedPage - 1) * PAGE_SIZE;
    return filteredHistory.slice(start, start + PAGE_SIZE);
  }, [filteredHistory, clampedPage]);

  const filteredCollection = useMemo(() => {
    if (!analysis) return [];
    return analysis.collection.filter((c) => {
      if (colType !== 'all' && c.itemType !== colType) return false;
      if (colRarity !== 'all' && c.rarity !== colRarity) return false;
      return true;
    });
  }, [analysis, colType, colRarity]);

  const personalChartData = useMemo(() => {
    if (!analysis) return null;
    return buildPersonalChartDataset(analysis, chartPool);
  }, [analysis, chartPool]);

  const openBannerHistory = (poolId: string) => {
    setHistPool(poolId);
    setHistRarity('all');
    setHistType('all');
    setHistSearch('');
    setHistPage(1);
    setSubTab('history');
  };

  const handleCopyPsCommand = () => {
    navigator.clipboard?.writeText(psOneLiner).catch(() => undefined);
    setCopiedPsCmd(true);
    window.setTimeout(() => setCopiedPsCmd(false), 2000);
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setStatusMsg({ kind: 'err', text: 'Clipboard is empty. Run the PowerShell command first.' });
        return;
      }
      handleImportRawText(text);
    } catch {
      setStatusMsg({
        kind: 'err',
        text: 'Browser blocked clipboard read. Press Ctrl+V into the JSON box below instead.',
      });
    }
  };

  const renderImportBox = () => (
    <section className="sp-panel rounded-2xl p-5 space-y-4 border-[#d4af68]/35">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-[#f3d99d] tracking-wide flex items-center gap-2">
            {importMethod === 'pc' ? (
              <Terminal className="w-5 h-5 text-[#e6c88a]" />
            ) : (
              <Camera className="w-5 h-5 text-[#e6c88a]" />
            )}
            Import Revelation Pull History
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {importMethod === 'pc'
              ? 'Run the one-line PowerShell script on Windows to fetch all 5 banners automatically. Re-importing merges new pulls without duplicates.'
              : 'Import directly from Mobile, Linux, or Mac using Revelation Records screenshots or a short screen recording — 100% local in your browser.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!analysis && (
            <button
              type="button"
              onClick={() => setSubTab(subTab === 'global' ? 'overview' : 'global')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                subTab === 'global'
                  ? 'bg-sky-500/25 text-sky-200 border-sky-400/50'
                  : 'bg-white/6 hover:bg-white/14 text-slate-200 border-white/12'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              {subTab === 'global' ? 'Back to Import' : 'Global Stats'}
            </button>
          )}
          {analysis && (
            <button
              type="button"
              onClick={() => setShowImportPanel(false)}
              className="p-1.5 rounded-lg bg-white/6 hover:bg-white/15 text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Import Method Switcher */}
      <div className="flex flex-wrap gap-2 p-1 rounded-xl bg-[#070a11] border border-white/10 w-fit">
        <button
          type="button"
          onClick={() => setImportMethod('pc')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
            importMethod === 'pc'
              ? 'bg-[#d4af68]/25 text-[#f3d99d] border border-[#d4af68]/50'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          Windows · PowerShell
        </button>
        <button
          type="button"
          onClick={() => setImportMethod('media')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
            importMethod === 'media'
              ? 'bg-[#d4af68]/25 text-[#f3d99d] border border-[#d4af68]/50'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          Mobile / Linux · Screenshots &amp; Video
        </button>
      </div>

      {importMethod === 'media' ? (
        <PullScreenshotImportPanel
          gacha={gacha}
          defaultUid={activeExport?.uid}
          onImportExport={handleImportExport}
        />
      ) : (
        <>
          {/* STEP 1: WuWa Tracker-style PowerShell One-Liner */}
      <div className="rounded-xl bg-[#090c14] border border-[#d4af68]/30 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-[#d4af68]/25 border border-[#d4af68]/60 text-[#f3d99d] text-[11px] font-mono-num font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <span className="text-xs font-semibold text-white">
              Open Windows PowerShell, paste &amp; press Enter
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 text-xs font-medium"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            {showGuide ? 'Hide steps' : 'How it works'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 min-w-0 rounded-lg bg-[#05070c] border border-white/10 px-3 py-2.5 overflow-x-auto">
            <code className="text-xs font-mono-num text-emerald-300 whitespace-nowrap select-all">
              {psOneLiner}
            </code>
          </div>
          <button
            type="button"
            onClick={handleCopyPsCommand}
            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-semibold border transition shrink-0 ${
              copiedPsCmd
                ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50'
                : 'bg-[#d4af68]/25 hover:bg-[#d4af68]/40 text-[#f3d99d] border-[#d4af68]/55'
            }`}
          >
            {copiedPsCmd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedPsCmd ? 'Copied!' : 'Copy Command'}
          </button>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          The script automatically copies your full pull JSON to your clipboard and saves a backup{' '}
          <span className="font-mono-num text-slate-300">sp_pulls_&lt;UID&gt;.json</span> in your
          Downloads folder (overwriting any previous export for that UID).
        </p>

        {showGuide && (
          <div className="rounded-lg bg-white/[0.03] border border-white/8 p-3 text-xs text-slate-300 space-y-1.5">
            <ol className="list-decimal list-inside space-y-1 leading-relaxed">
              <li>
                Make sure you have signed in to <strong className="text-white">Silver Palace</strong>{' '}
                at least once on this PC (the game does not even need to be open while running the
                script).
              </li>
              <li>
                Press <span className="font-mono-num text-white">Win + S</span>, search{' '}
                <strong className="text-white">PowerShell</strong>, and open{' '}
                <strong className="text-white">Windows PowerShell</strong>.
              </li>
              <li>
                Paste the command above and press <span className="font-mono-num text-white">Enter</span>.
                If your account has multiple servers/characters, choose which UID to export.
              </li>
              <li>
                Once it says{' '}
                <span className="text-emerald-300 font-medium">copied to clipboard</span>, click{' '}
                <strong className="text-white">Paste &amp; Import</strong> below (or drop the saved
                Downloads JSON file).
              </li>
            </ol>
          </div>
        )}
      </div>

      {/* STEP 2: Paste Clipboard JSON OR Drop Saved File */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-[#d4af68]/25 border border-[#d4af68]/60 text-[#f3d99d] text-[11px] font-mono-num font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <span className="text-xs font-semibold text-white">
              Paste copied JSON or drop <span className="font-mono-num text-[#f3d99d]">sp_pulls_&lt;UID&gt;.json</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handlePasteFromClipboard()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/32 text-emerald-200 border border-emerald-400/45 transition"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Paste &amp; Import from Clipboard
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <textarea
            rows={2}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder='Press Ctrl+V here to paste the JSON copied by the PowerShell script...'
            className="sp-input flex-1 px-3 py-2 text-xs font-mono-num resize-none"
          />
          <button
            type="button"
            disabled={!pasteText.trim()}
            onClick={() => handleImportRawText(pasteText)}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#d4af68]/25 hover:bg-[#d4af68]/40 disabled:opacity-40 text-[#f3d99d] border border-[#d4af68]/50 transition shrink-0"
          >
            Import JSON
          </button>
        </div>

        {/* Drag & Drop File Fallback */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const f = e.dataTransfer.files?.[0] ?? null;
            handleFileSelected(f);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition ${
            dragActive
              ? 'border-[#e6c88a] bg-[#d4af68]/15'
              : 'border-white/15 bg-[#0a0d14]/80 hover:border-[#d4af68]/50 hover:bg-[#d4af68]/[0.05]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              handleFileSelected(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <Upload className="w-4 h-4 text-[#e6c88a]" />
            <span className="font-semibold text-white">
              Or drop <span className="font-mono-num text-[#f3d99d]">sp_pulls_*.json</span> from
              Downloads here / click to browse
            </span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            100% local in your browser · Your login token never touches this website
          </div>
        </div>
      </div>
        </>
      )}
    </section>
  );

  return (
    <div className="space-y-4">
      {/* Status Toast */}
      {statusMsg && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs flex items-center justify-between gap-3 border ${
            statusMsg.kind === 'ok'
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
              : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
          }`}
        >
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusMsg.text}
          </span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="p-0.5 rounded hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Account Header & Controls (when data exists) */}
      {analysis && (
        <section className="sp-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#e6c88a]" />
              {accountUids.length > 1 ? (
                <select
                  value={analysis.uid}
                  onChange={(e) => {
                    setStored((prev) => ({ ...prev, activeUid: e.target.value }));
                    setHistPage(1);
                  }}
                  className="sp-input px-2.5 py-1 text-xs font-mono-num font-bold text-white"
                >
                  {accountUids.map((u) => (
                    <option key={u} value={u}>
                      UID {u} ({(stored.accounts[u]?.region || 'global').toUpperCase()})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-mono-num text-sm font-bold text-white">
                  UID {analysis.uid}
                </span>
              )}
              <span className="text-[10.5px] font-mono-num font-semibold uppercase px-2 py-0.5 rounded-full bg-[#d4af68]/18 text-[#f3d99d] border border-[#d4af68]/40">
                {analysis.region}
              </span>
            </div>

            {/* Sub-Navigation Tabs */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1 bg-[#0a0d14] p-1 rounded-xl border border-white/10 w-full sm:w-auto">
              {[
                { id: 'overview' as TrackerTab, label: 'Overview & Pity', icon: BarChart3 },
                {
                  id: 'history' as TrackerTab,
                  label: `Pull History (${analysis.totalPulls})`,
                  icon: History,
                },
                {
                  id: 'collection' as TrackerTab,
                  label: `Collection (${analysis.collection.length})`,
                  icon: Grid,
                },
                {
                  id: 'global' as TrackerTab,
                  label: 'Global Stats',
                  icon: Globe,
                },
              ].map(({ id, label, icon: Icon }) => {
                const active = subTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSubTab(id)}
                    className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                      active
                        ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {firebaseReady && (
              <button
                type="button"
                disabled={submittingGlobal}
                onClick={handleSubmitToGlobal}
                title="Share anonymized pull counts & 5★ pity numbers to Global Community Stats (UID is SHA-256 hashed locally)"
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  submittedUidKey === `${analysis.uid}:${analysis.totalPulls}`
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                    : 'bg-sky-500/18 hover:bg-sky-500/30 text-sky-200 border-sky-400/45'
                }`}
              >
                <CloudUpload className="w-3.5 h-3.5" />
                {submittingGlobal
                  ? 'Syncing...'
                  : submittedUidKey === `${analysis.uid}:${analysis.totalPulls}`
                  ? 'Synced to Global ✓'
                  : 'Share to Global'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowImportPanel((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#d4af68]/20 hover:bg-[#d4af68]/35 text-[#f3d99d] border border-[#d4af68]/45 transition"
            >
              <Terminal className="w-3.5 h-3.5" />
              Import / Update Pulls
            </button>
            <button
              type="button"
              onClick={handleExportMergedJson}
              title="Download merged pull history JSON"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/14 text-slate-200 border border-white/10 transition"
            >
              <Download className="w-3.5 h-3.5" />
              Export
            </button>
            <button
              type="button"
              onClick={handleDeleteActiveAccount}
              title="Delete saved pull history for this UID"
              className="p-1.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* Import Box (always shown when empty, or toggled open) */}
      {(!analysis || showImportPanel) && renderImportBox()}

      {/* MAIN TRACKER CONTENT */}
      {analysis && (
        <>
          {/* GLOBAL ACCOUNT SUMMARY STRIP */}
          <section className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
            <div className="sp-panel rounded-2xl p-3.5">
              <div className="text-[10.5px] uppercase tracking-wider text-slate-400">
                Total Revelations
              </div>
              <div className="text-2xl font-mono-num font-bold text-white mt-1">
                {analysis.totalPulls.toLocaleString()}
              </div>
              <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                ~{analysis.estimatedCurrency.toLocaleString()} Currency (×160)
              </div>
            </div>

            <div className="sp-panel rounded-2xl p-3.5 border-[#d4af68]/35">
              <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-[#e6c88a]">
                <span>5★ Obtained</span>
                <Star className="w-3.5 h-3.5 fill-[#e6c88a] text-[#e6c88a]" />
              </div>
              <div className="text-2xl font-mono-num font-bold text-[#f3d99d] mt-1">
                {analysis.total5Stars}
                <span className="text-xs font-semibold text-slate-400 ml-2">
                  ({analysis.fiveStarRatePct.toFixed(2)}%)
                </span>
              </div>
              <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                {analysis.totalFeatured5Stars} Featured · {analysis.totalOffRate5Stars} Standard
              </div>
            </div>

            <div className="sp-panel rounded-2xl p-3.5">
              <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-slate-400">
                <span>Avg 5★ Pity</span>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                    analysis.luckTone === 'emerald'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : analysis.luckTone === 'sky'
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                      : analysis.luckTone === 'amber'
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                      : analysis.luckTone === 'rose'
                      ? 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                      : 'bg-white/6 text-slate-400 border-white/10'
                  }`}
                >
                  {analysis.luckLabel}
                </span>
              </div>
              <div className="mt-1.5 space-y-1">
                {(() => {
                  const active = analysis.banners.filter((b) => b.fiveStarCount > 0);
                  if (active.length === 0) {
                    return (
                      <div className="text-xl font-mono-num font-bold text-slate-500">—</div>
                    );
                  }
                  const shortLabel = (b: BannerSummary) =>
                    b.poolId.startsWith('2')
                      ? 'Ltd Char'
                      : b.poolId.startsWith('3')
                      ? 'Ltd Motive'
                      : b.poolId === '1001'
                      ? 'Std Char'
                      : b.poolId === '1002'
                      ? 'Std Motive'
                      : b.poolId.startsWith('4')
                      ? 'Debut'
                      : b.poolTypeName;
                  return active.map((b) => (
                    <div
                      key={b.poolId}
                      className="flex items-baseline justify-between gap-2 text-xs font-mono-num"
                      title={`${b.poolTypeName} (${b.bannerName}) · ${b.fiveStarCount} × 5★ · Max pity ${b.hardPity}`}
                    >
                      <span className="text-slate-400 truncate text-[11px]">
                        {shortLabel(b)}
                      </span>
                      <span className="font-bold text-sky-300 shrink-0">
                        {b.avgPity5 !== null ? b.avgPity5.toFixed(1) : '—'}
                        <span className="text-[10px] font-normal text-slate-500">
                          /{b.hardPity}
                        </span>
                      </span>
                    </div>
                  ));
                })()}
              </div>
            </div>

            <div className="sp-panel rounded-2xl p-3.5 border-violet-400/25">
              <div className="text-[10.5px] uppercase tracking-wider text-violet-300">
                4★ Obtained
              </div>
              <div className="text-2xl font-mono-num font-bold text-violet-200 mt-1">
                {analysis.total4Stars}
                <span className="text-xs font-semibold text-slate-400 ml-2">
                  ({analysis.fourStarRatePct.toFixed(2)}%)
                </span>
              </div>
              <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                {analysis.totalFeatured4Stars} Rate-Up · Official 12.0%
              </div>
            </div>

            <div className="sp-panel rounded-2xl p-3.5 col-span-2 sm:col-span-1">
              <div className="text-[10.5px] uppercase tracking-wider text-slate-400">
                Unique Pulled
              </div>
              <div className="text-2xl font-mono-num font-bold text-emerald-300 mt-1">
                {analysis.collection.length}
              </div>
              <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                {analysis.collection.filter((c) => c.itemType === 'Character').length} Characters ·{' '}
                {analysis.collection.filter((c) => c.itemType === 'Motive').length} Motives
              </div>
            </div>
          </section>

          {/* TAB 1: OVERVIEW & ANALYTICS */}
          {subTab === 'overview' && (
            <div className="space-y-4">
              {/* Banner Cards Grid */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {analysis.banners.map((b) => (
                  <BannerCard
                    key={b.poolId}
                    banner={b}
                    onInspectHistory={() => openBannerHistory(b.poolId)}
                  />
                ))}
              </div>

              {/* Pull Analytics Charts (Pulls per Day, Pulls per Rarity Donut, 5★ & 4★ Pulls per Pity) */}
              {personalChartData && (
                <PullAnalyticsCharts
                  data={personalChartData}
                  headerSlot={
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
                          Analytics Scope:
                        </span>
                        <button
                          type="button"
                          onClick={() => setChartPool('all')}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                            chartPool === 'all'
                              ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                              : 'bg-white/5 text-slate-400 border border-transparent hover:bg-white/10'
                          }`}
                        >
                          All Banners ({analysis.totalPulls})
                        </button>
                        {analysis.banners
                          .filter((b) => b.totalPulls > 0)
                          .map((b) => (
                            <button
                              key={b.poolId}
                              type="button"
                              onClick={() => setChartPool(b.poolId)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                                chartPool === b.poolId
                                  ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                                  : 'bg-white/5 text-slate-400 border border-transparent hover:bg-white/10'
                              }`}
                            >
                              {b.poolTypeName} ({b.totalPulls})
                            </button>
                          ))}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        <strong className="text-slate-200">Guarantee Rule:</strong> Off-rate 5★ on
                        Limited banners do <span className="text-emerald-300 font-semibold">not</span>{' '}
                        reset Featured pity.
                      </span>
                    </div>
                  }
                />
              )}
            </div>
          )}

          {/* TAB 2: FULL SEARCHABLE PULL HISTORY */}
          {subTab === 'history' && (
            <section className="sp-panel rounded-2xl overflow-hidden">
              <div className="p-3.5 border-b border-white/8 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-400 mr-0.5" />
                  <button
                    type="button"
                    onClick={() => {
                      setHistPool('all');
                      setHistPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                      histPool === 'all'
                        ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                        : 'bg-white/5 text-slate-400 border border-transparent hover:bg-white/10'
                    }`}
                  >
                    All Banners ({analysis.totalPulls})
                  </button>
                  {analysis.banners
                    .filter((b) => b.totalPulls > 0)
                    .map((b) => (
                      <button
                        key={b.poolId}
                        type="button"
                        onClick={() => {
                          setHistPool(b.poolId);
                          setHistPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                          histPool === b.poolId
                            ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                            : 'bg-white/5 text-slate-400 border border-transparent hover:bg-white/10'
                        }`}
                      >
                        {b.poolTypeName} ({b.totalPulls})
                      </button>
                    ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Rarity Filter */}
                  <div className="flex items-center gap-1 bg-[#0a0d14] p-0.5 rounded-lg border border-white/10 text-xs">
                    {(['all', 5, 4, 3] as const).map((r) => (
                      <button
                        key={String(r)}
                        type="button"
                        onClick={() => {
                          setHistRarity(r);
                          setHistPage(1);
                        }}
                        className={`px-2 py-0.5 rounded-md font-mono-num font-semibold transition ${
                          histRarity === r
                            ? r === 5
                              ? 'bg-[#d4af68]/25 text-[#f3d99d]'
                              : r === 4
                              ? 'bg-violet-500/25 text-violet-200'
                              : 'bg-white/15 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {r === 'all' ? 'All ★' : `${r}★`}
                      </button>
                    ))}
                  </div>

                  {/* Type Filter */}
                  <div className="flex items-center gap-1 bg-[#0a0d14] p-0.5 rounded-lg border border-white/10 text-xs">
                    {(['all', 'Character', 'Motive'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setHistType(t);
                          setHistPage(1);
                        }}
                        className={`px-2 py-0.5 rounded-md font-medium transition ${
                          histType === t
                            ? 'bg-white/15 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {t === 'all' ? 'All' : t}
                      </button>
                    ))}
                  </div>

                  {/* Search */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={histSearch}
                      onChange={(e) => {
                        setHistSearch(e.target.value);
                        setHistPage(1);
                      }}
                      placeholder="Search character or Motive..."
                      className="sp-input pl-8 pr-2.5 py-1 text-xs w-48"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/8 text-[10.5px] uppercase tracking-wider text-slate-400 bg-[#0b0e15]/80">
                      <th className="py-2.5 pl-4 pr-2 w-14">#</th>
                      <th className="py-2.5 px-2">Item</th>
                      <th className="py-2.5 px-2">Rarity</th>
                      <th className="py-2.5 px-2">Banner</th>
                      <th className="py-2.5 px-2 text-right">Pity</th>
                      <th className="py-2.5 pl-2 pr-4 text-right">Date & Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] text-xs">
                    {pageItems.map((p) => {
                      const hard = p.poolId.startsWith('2') ? 100 : p.poolId.startsWith('4') ? 50 : 80;
                      const shownPity = p.rarity === 4 ? p.pity4 : p.pity5Any;
                      const rowBg =
                        p.rarity === 5
                          ? 'bg-gradient-to-r from-[#d4af68]/15 via-[#d4af68]/6 to-transparent'
                          : p.rarity === 4
                          ? 'bg-violet-500/[0.06]'
                          : 'hover:bg-white/[0.02]';
                      return (
                        <tr key={p.uidKey} className={rowBg}>
                          <td className="py-2 pl-4 pr-2 font-mono-num text-slate-500">
                            {p.index}
                          </td>
                          <td className="py-2 px-2">
                            <div className="flex items-center gap-2.5">
                              <div
                                className={`w-8 h-8 rounded-lg overflow-hidden bg-[#0a0d14] border shrink-0 flex items-center justify-center ${
                                  p.rarity === 5
                                    ? 'border-[#e6c88a]/80'
                                    : p.rarity === 4
                                    ? 'border-violet-400/60'
                                    : 'border-white/10'
                                }`}
                              >
                                {p.icon ? (
                                  <img
                                    src={`./${p.icon}`}
                                    alt={p.displayName}
                                    className="w-full h-full object-cover object-top"
                                  />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5 text-slate-500" />
                                )}
                              </div>
                              <div>
                                <div
                                  className={`font-semibold ${
                                    p.rarity === 5
                                      ? 'text-[#f3d99d]'
                                      : p.rarity === 4
                                      ? 'text-violet-200'
                                      : 'text-slate-200'
                                  }`}
                                >
                                  {p.displayName}
                                </div>
                                <div className="text-[10px] text-slate-500">{p.itemType}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2 px-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`font-mono-num font-bold ${
                                  p.rarity === 5
                                    ? 'text-[#f3d99d]'
                                    : p.rarity === 4
                                    ? 'text-violet-300'
                                    : 'text-sky-300/75'
                                }`}
                              >
                                {'★'.repeat(p.rarity)}
                              </span>
                              {p.isFeatured && (
                                <span
                                  className={`text-[9.5px] font-semibold uppercase px-1.5 py-0.5 rounded border ${
                                    p.rarity === 5
                                      ? 'bg-amber-500/20 text-[#f3d99d] border-amber-400/45'
                                      : 'bg-violet-500/20 text-violet-200 border-violet-400/40'
                                  }`}
                                >
                                  Rate-Up
                                </span>
                              )}
                              {p.rarity === 5 && !p.isFeatured && (
                                <span className="text-[9.5px] font-semibold uppercase px-1.5 py-0.5 rounded bg-white/8 text-slate-300 border border-white/12">
                                  Standard
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-2 text-slate-300">{p.poolTypeName}</td>
                          <td className="py-2 px-2 text-right font-mono-num whitespace-nowrap">
                            {p.rarity === 5 ? (
                              <span
                                title={
                                  p.pity5 !== p.pity5Any
                                    ? `${shownPity} pull${shownPity === 1 ? '' : 's'} since last 5★ · Featured Guarantee ${p.pity5}/${hard}`
                                    : `${shownPity} pull${shownPity === 1 ? '' : 's'} since last 5★`
                                }
                                className={`px-2 py-0.5 rounded-md font-bold border ${pityBadgeClass(
                                  getPityTone(shownPity, hard)
                                )}`}
                              >
                                {shownPity}
                              </span>
                            ) : p.rarity === 4 ? (
                              <span className="text-violet-300 font-semibold">{shownPity}</span>
                            ) : (
                              <span className="text-slate-500">{shownPity}</span>
                            )}
                          </td>
                          <td className="py-2 pl-2 pr-4 text-right font-mono-num text-slate-400 whitespace-nowrap">
                            {p.date}
                          </td>
                        </tr>
                      );
                    })}
                    {pageItems.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">
                          No pulls match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {filteredHistory.length > PAGE_SIZE && (
                <div className="p-3 border-t border-white/8 flex items-center justify-between text-xs text-slate-400">
                  <span className="font-mono-num">
                    Showing {(clampedPage - 1) * PAGE_SIZE + 1}–
                    {Math.min(clampedPage * PAGE_SIZE, filteredHistory.length)} of{' '}
                    {filteredHistory.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={clampedPage <= 1}
                      onClick={() => setHistPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg bg-white/6 hover:bg-white/14 disabled:opacity-30 text-slate-200"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-mono-num px-2 text-slate-200">
                      {clampedPage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={clampedPage >= totalPages}
                      onClick={() => setHistPage((p) => Math.min(totalPages, p + 1))}
                      className="p-1.5 rounded-lg bg-white/6 hover:bg-white/14 disabled:opacity-30 text-slate-200"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* TAB 3: PULLED COLLECTION (CHARACTERS & MOTIVES) */}
          {subTab === 'collection' && (
            <section className="sp-panel rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {(['all', 'Character', 'Motive'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setColType(t)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                        colType === t
                          ? 'bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45'
                          : 'bg-white/5 text-slate-400 border border-transparent hover:bg-white/10'
                      }`}
                    >
                      {t === 'all' ? 'All Items' : `${t}s`}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 bg-[#0a0d14] p-0.5 rounded-lg border border-white/10 text-xs">
                  {(['all', 5, 4, 3] as const).map((r) => (
                    <button
                      key={String(r)}
                      type="button"
                      onClick={() => setColRarity(r)}
                      className={`px-2.5 py-0.5 rounded-md font-mono-num font-semibold transition ${
                        colRarity === r
                          ? r === 5
                            ? 'bg-[#d4af68]/25 text-[#f3d99d]'
                            : r === 4
                            ? 'bg-violet-500/25 text-violet-200'
                            : 'bg-white/15 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {r === 'all' ? 'All ★' : `${r}★`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {filteredCollection.map((entry) => {
                  const borderCls =
                    entry.rarity === 5
                      ? 'border-[#e6c88a]/65 bg-gradient-to-b from-[#d4af68]/15 to-[#0b0e15]'
                      : entry.rarity === 4
                      ? 'border-violet-400/50 bg-gradient-to-b from-violet-500/12 to-[#0b0e15]'
                      : 'border-white/10 bg-[#0b0e15]';
                  const copyBadge =
                    entry.itemType === 'Character'
                      ? `C${Math.min(6, Math.max(0, entry.count - 1))}`
                      : `R${Math.min(5, entry.count)}`;
                  return (
                    <div
                      key={entry.key}
                      className={`rounded-xl border p-2.5 flex flex-col items-center text-center gap-2 relative ${borderCls}`}
                    >
                      <span className="absolute top-2 right-2 text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-black/70 text-white border border-white/15">
                        {copyBadge} · ×{entry.count}
                      </span>
                      <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#090b10] border border-white/10 flex items-center justify-center mt-1">
                        {entry.icon ? (
                          <img
                            src={`./${entry.icon}`}
                            alt={entry.displayName}
                            className="w-full h-full object-cover object-top"
                          />
                        ) : (
                          <Sparkles className="w-6 h-6 text-slate-500" />
                        )}
                      </div>
                      <div className="w-full">
                        <div className="text-xs font-semibold text-white truncate" title={entry.displayName}>
                          {entry.displayName}
                        </div>
                        <div
                          className={`text-[10.5px] font-mono-num mt-0.5 ${
                            entry.rarity === 5
                              ? 'text-[#f3d99d]'
                              : entry.rarity === 4
                              ? 'text-violet-300'
                              : 'text-sky-300/75'
                          }`}
                        >
                          {'★'.repeat(entry.rarity)} · {entry.itemType}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* TAB 4: GLOBAL COMMUNITY STATS (FIREBASE FIRESTORE — VIEWABLE EVEN WITHOUT PERSONAL IMPORT) */}
      {subTab === 'global' && (
        <GlobalStatsSection
          firebaseReady={firebaseReady}
          loading={globalLoading}
          error={globalError}
          stats={globalStats}
          gacha={gacha}
          characters={characters}
          motives={motives}
          hasLocalData={!!analysis}
          submitting={submittingGlobal}
          alreadySynced={
            !!analysis && submittedUidKey === `${analysis.uid}:${analysis.totalPulls}`
          }
          onRefresh={() => void loadGlobalStats(true)}
          onSubmitLocal={() => void handleSubmitToGlobal()}
        />
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* BANNER CARD SUB-COMPONENT                                                  */
/* -------------------------------------------------------------------------- */
const BannerCard: React.FC<{
  banner: BannerSummary;
  onInspectHistory: () => void;
}> = ({ banner, onInspectHistory }) => {
  const pity5Pct = Math.min(100, (banner.currentPity5 / Math.max(1, banner.hardPity)) * 100);
  const pity4Pct = Math.min(100, (banner.currentPity4 / Math.max(1, banner.srPity)) * 100);
  const pity5Tone = getPityTone(banner.currentPity5, banner.hardPity);
  const selectorPct =
    banner.selectorAt > 0
      ? Math.min(100, (banner.totalPulls / banner.selectorAt) * 100)
      : 0;

  return (
    <section
      className={`sp-panel rounded-2xl overflow-hidden relative flex flex-col justify-between ${
        banner.isLimited ? 'border-[#d4af68]/40' : 'border-white/10'
      }`}
    >
      {/* Subtle Official Banner Portrait Backdrop */}
      {banner.portrait && (
        <img
          src={`./${banner.portrait}`}
          alt=""
          className="pointer-events-none absolute right-0 top-0 h-32 w-44 object-cover object-top opacity-25 [mask-image:linear-gradient(to_left,black_30%,transparent_100%)] select-none"
        />
      )}

      <div className="relative z-10 p-4 space-y-3.5">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border ${
                  banner.isLimited
                    ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/45'
                    : 'bg-sky-500/15 text-sky-200 border-sky-400/35'
                }`}
              >
                {banner.poolTypeName}
              </span>
              <span className="text-[10px] font-mono-num text-slate-400">
                Pool #{banner.poolId} · {banner.ticketName}
              </span>
            </div>
            <h3 className="font-display text-base font-bold text-white mt-1">
              {banner.bannerName}
            </h3>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] uppercase text-slate-400">Total Pulls</div>
            <div className="text-xl font-mono-num font-bold text-white">
              {banner.totalPulls.toLocaleString()}
            </div>
          </div>
        </div>

        {/* 5★ Guarantee Pity Progress */}
        <div className="space-y-1.5 bg-[#0a0d14]/85 rounded-xl p-3 border border-white/8">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">
              {banner.isLimited ? '5★ Featured Guarantee Pity' : '5★ Guarantee Pity'}
            </span>
            <span className="font-mono-num font-bold text-white">
              <span
                className={
                  pity5Tone === 'emerald'
                    ? 'text-emerald-300'
                    : pity5Tone === 'amber'
                    ? 'text-[#f3d99d]'
                    : 'text-rose-300'
                }
              >
                {banner.currentPity5}
              </span>{' '}
              <span className="text-slate-500">/ {banner.hardPity}</span>
              {banner.isLimited && banner.currentPity5 !== banner.currentPity5Any && (
                <span
                  title="Pulls since your last 5★ (off-banner 5★s do not reset the Featured Guarantee counter)"
                  className="ml-1.5 text-[10.5px] font-normal text-slate-400"
                >
                  ({banner.currentPity5Any} since 5★)
                </span>
              )}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-white/8 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${pityBarClass(pity5Tone)}`}
              style={{ width: `${pity5Pct}%` }}
            />
          </div>

          {/* 4★ Pity Bar */}
          <div className="flex items-center justify-between text-[11px] pt-1">
            <span className="text-slate-400">4★ Guarantee Pity</span>
            <span className="font-mono-num text-violet-300 font-semibold">
              {banner.currentPity4} <span className="text-slate-500">/ {banner.srPity}</span>
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/6 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-all"
              style={{ width: `${pity4Pct}%` }}
            />
          </div>

          {/* Standard Repertoire Opening Act Curation 200-Pull 5★ Selector */}
          {banner.selectorAt > 0 && (
            <div className="pt-1.5 mt-1 border-t border-white/6 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-sky-300 font-medium">
                  Opening Act Curation (Free 5★ Selector)
                </span>
                <span className="font-mono-num font-semibold text-sky-200">
                  {Math.min(banner.totalPulls, banner.selectorAt)} / {banner.selectorAt}
                  {banner.totalPulls >= banner.selectorAt ? ' ✓' : ''}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/6 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all"
                  style={{ width: `${selectorPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Mini Stats */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono-num">
          <div className="rounded-lg bg-white/[0.03] border border-white/6 py-1.5 px-2">
            <div className="text-[10px] text-slate-400">5★ Pulls</div>
            <div className="font-bold text-[#f3d99d]">{banner.fiveStarCount}</div>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-white/6 py-1.5 px-2">
            <div className="text-[10px] text-slate-400">Avg 5★ Pity</div>
            <div className="font-bold text-sky-300">
              {banner.avgPity5 !== null ? banner.avgPity5.toFixed(1) : '—'}
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-white/6 py-1.5 px-2">
            <div className="text-[10px] text-slate-400">4★ Pulls</div>
            <div className="font-bold text-violet-300">{banner.fourStarCount}</div>
          </div>
        </div>

        {/* Recent 5★ History Chips (Paimon.moe / Star Rail Station style) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-slate-400">
            <span>Recent 5★ Pulls</span>
            {banner.totalPulls > 0 && (
              <button
                type="button"
                onClick={onInspectHistory}
                className="text-[#e6c88a] hover:text-[#f3d99d] normal-case font-medium"
              >
                View all {banner.totalPulls} →
              </button>
            )}
          </div>
          {banner.fiveStarPulls.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {banner.fiveStarPulls.map((p) => {
                const shownPity = p.pity5Any;
                const showGuaranteeTag =
                  banner.isLimited && p.isFeatured && p.pity5 !== p.pity5Any;
                const showStdTag = banner.isLimited && !p.isFeatured;
                const tone = getPityTone(shownPity, banner.hardPity);
                const chipTitle = showGuaranteeTag
                  ? `${p.displayName} · ${shownPity} pulls since last 5★ · Featured Guarantee ${p.pity5}/${banner.hardPity} · ${p.date}`
                  : showStdTag
                  ? `${p.displayName} (Standard / off-banner — does not reset Featured Guarantee) · ${shownPity} pulls · ${p.date}`
                  : `${p.displayName} · Pity ${shownPity} · ${p.date}`;
                return (
                  <div
                    key={p.uidKey}
                    title={chipTitle}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-xl bg-[#090b10] border border-[#d4af68]/40 text-xs"
                  >
                    <div className="w-6 h-6 rounded-lg overflow-hidden bg-[#141824] border border-[#e6c88a]/60 shrink-0 flex items-center justify-center">
                      {p.icon ? (
                        <img
                          src={`./${p.icon}`}
                          alt={p.displayName}
                          className="w-full h-full object-cover object-top"
                        />
                      ) : (
                        <Star className="w-3 h-3 text-[#f3d99d]" />
                      )}
                    </div>
                    <span className="font-semibold text-slate-100 max-w-[140px] truncate">
                      {p.displayName}
                    </span>
                    {showStdTag && (
                      <span className="text-[9px] font-semibold uppercase px-1 py-0.5 rounded bg-white/8 text-slate-300 border border-white/12">
                        STD
                      </span>
                    )}
                    <span
                      className={`text-[10.5px] font-mono-num font-bold px-1.5 py-0.5 rounded border ${pityBadgeClass(
                        tone
                      )}`}
                    >
                      {shownPity}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-xs text-slate-500 italic py-1">
              {banner.totalPulls > 0
                ? 'No 5★ pulled yet on this banner.'
                : 'No pulls recorded for this banner.'}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

/* -------------------------------------------------------------------------- */
/* GLOBAL COMMUNITY STATS (FIREBASE FIRESTORE) SUB-COMPONENT                  */
/* -------------------------------------------------------------------------- */
const GlobalStatsSection: React.FC<{
  firebaseReady: boolean;
  loading: boolean;
  error: string | null;
  stats: GlobalCommunityStats | null;
  gacha: GachaCatalog;
  characters: CharacterDef[];
  motives: MotiveDef[];
  hasLocalData: boolean;
  submitting: boolean;
  alreadySynced: boolean;
  onRefresh: () => void;
  onSubmitLocal: () => void;
}> = ({
  firebaseReady,
  loading,
  error,
  stats,
  gacha,
  characters,
  motives,
  hasLocalData,
  submitting,
  alreadySynced,
  onRefresh,
  onSubmitLocal,
}) => {
  const resolveItemIcon = (itemType: 'Character' | 'Motive', rawName: string) => {
    const low = rawName.trim().toLowerCase();
    if (itemType === 'Character') {
      const target = low === 'cinderella' ? 'ashley' : low;
      const ch = characters.find(
        (c) => c.name.toLowerCase() === target || c.code.toLowerCase() === target
      );
      return {
        icon: ch?.headIcon || ch?.bustIcon || '',
        display: ch && ch.name.toLowerCase() !== low ? `${ch.name} (${rawName})` : ch?.name || rawName,
      };
    }
    const mv = motives.find((m) => m.name.toLowerCase() === low);
    return { icon: mv?.icon || '', display: mv?.name || rawName };
  };

  if (!firebaseReady) {
    return (
      <section className="sp-panel rounded-2xl p-5 space-y-4 border-sky-400/30">
        <div className="flex items-center gap-2.5">
          <Globe className="w-5 h-5 text-sky-300" />
          <div>
            <h3 className="font-display text-base font-bold text-white">
              Global Community Pull Stats (Firebase Firestore)
            </h3>
            <p className="text-xs text-slate-400">
              Track total Revelations, 5★ pity curves, and most-pulled Characters & Motives across
              all players.
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#090b10] border border-white/10 p-4 text-xs text-slate-300 space-y-2">
          <div className="font-semibold text-[#f3d99d]">
            Firebase is ready to connect — 4 quick steps for the site owner:
          </div>
          <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
            <li>
              Create a free project at{' '}
              <span className="font-mono-num text-sky-300">console.firebase.google.com</span> and
              enable <strong className="text-white">Cloud Firestore</strong> (Spark Free Plan).
            </li>
            <li>
              Paste the security rules from{' '}
              <span className="font-mono-num text-amber-200">firestore.rules</span> into Firebase →
              Firestore → <strong className="text-white">Rules</strong> and click Publish.
            </li>
            <li>
              In your GitHub repo go to{' '}
              <strong className="text-white">
                Settings → Secrets and variables → Actions → Variables
              </strong>{' '}
              and add <span className="font-mono-num text-emerald-300">VITE_FIREBASE_PROJECT_ID</span>{' '}
              (and optional <span className="font-mono-num text-emerald-300">VITE_FIREBASE_API_KEY</span>).
            </li>
            <li>
              Re-run the <strong className="text-white">Deploy to GitHub Pages</strong> workflow —
              Global Stats will go live automatically!
            </li>
          </ol>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <section className="sp-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border-sky-400/30">
        <div className="flex items-center gap-2.5">
          <Globe className="w-5 h-5 text-sky-300" />
          <div>
            <h3 className="font-display text-base font-bold text-white">
              Global Community Pull Statistics
            </h3>
            <p className="text-xs text-slate-400">
              Aggregated from anonymized player submissions (UIDs are SHA-256 hashed locally; repeat
              uploads update without double-counting).
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {hasLocalData && (
            <button
              type="button"
              disabled={submitting}
              onClick={onSubmitLocal}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                alreadySynced
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                  : 'bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 border-sky-400/45'
              }`}
            >
              <CloudUpload className="w-3.5 h-3.5" />
              {submitting
                ? 'Submitting...'
                : alreadySynced
                ? 'Your Stats Synced ✓'
                : 'Submit My Pulls'}
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/14 text-slate-200 border border-white/10 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </section>

      {error && (
        <div className="rounded-xl px-4 py-3 text-xs bg-rose-500/15 border border-rose-400/40 text-rose-200">
          {error}
        </div>
      )}

      {loading && !stats && (
        <div className="sp-panel rounded-2xl p-10 text-center text-xs text-slate-400">
          Loading community pull data from Firebase Firestore...
        </div>
      )}

      {stats && (
        <>
          {/* Global KPI Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="sp-panel rounded-2xl p-3.5">
              <div className="text-[10.5px] uppercase text-slate-400">Community Revelations</div>
              <div className="text-2xl font-mono-num font-bold text-white mt-1">
                {stats.totalPulls.toLocaleString()}
              </div>
              <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                {stats.contributorCount.toLocaleString()} contributor
                {stats.contributorCount === 1 ? '' : 's'}
              </div>
            </div>
            <div className="sp-panel rounded-2xl p-3.5 border-[#d4af68]/35">
              <div className="text-[10.5px] uppercase text-[#e6c88a]">Global 5★ Rate</div>
              <div className="text-2xl font-mono-num font-bold text-[#f3d99d] mt-1">
                {stats.fiveStarRatePct.toFixed(2)}%
              </div>
              <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                {stats.total5Stars.toLocaleString()} total ({stats.totalFeatured5Stars} Rate-Up)
              </div>
            </div>
            <div className="sp-panel rounded-2xl p-3.5">
              <div className="text-[10.5px] uppercase text-slate-400">Global Avg 5★ Pity</div>
              <div className="mt-1.5 space-y-1">
                {(() => {
                  const active = stats.banners.filter((gb) => gb.fiveStars > 0 && gb.avgPity5 !== null);
                  if (active.length === 0) {
                    return (
                      <div className="text-xl font-mono-num font-bold text-slate-500">—</div>
                    );
                  }
                  const shortGlobalLabel = (poolId: string, fallback: string) =>
                    poolId.startsWith('2')
                      ? 'Ltd Char'
                      : poolId.startsWith('3')
                      ? 'Ltd Motive'
                      : poolId === '1001'
                      ? 'Std Char'
                      : poolId === '1002'
                      ? 'Std Motive'
                      : poolId.startsWith('4')
                      ? 'Debut'
                      : fallback;
                  return active.map((gb) => {
                    const def = gacha.banners.find((x) => x.id === gb.poolId);
                    const maxPity = def?.hardPity ?? (gb.poolId.startsWith('2') ? 100 : gb.poolId.startsWith('4') ? 50 : 80);
                    return (
                      <div
                        key={gb.poolId}
                        className="flex items-baseline justify-between gap-2 text-xs font-mono-num"
                        title={`${def?.poolTypeName || `Pool #${gb.poolId}`} · ${gb.fiveStars} × 5★ · Max pity ${maxPity}`}
                      >
                        <span className="text-slate-400 truncate text-[11px]">
                          {shortGlobalLabel(gb.poolId, def?.poolTypeName || `Pool #${gb.poolId}`)}
                        </span>
                        <span className="font-bold text-sky-300 shrink-0">
                          {gb.avgPity5 !== null ? gb.avgPity5.toFixed(1) : '—'}
                          <span className="text-[10px] font-normal text-slate-500">
                            /{maxPity}
                          </span>
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
            <div className="sp-panel rounded-2xl p-3.5 border-violet-400/25">
              <div className="text-[10.5px] uppercase text-violet-300">Global 4★ Rate</div>
              <div className="text-2xl font-mono-num font-bold text-violet-200 mt-1">
                {stats.fourStarRatePct.toFixed(2)}%
              </div>
              <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                {stats.total4Stars.toLocaleString()} total 4★
              </div>
            </div>
          </section>

          {/* Global Pull Analytics Charts (Pulls per Day, Pulls per Rarity Donut, 5★ & 4★ Pulls per Pity) */}
          <PullAnalyticsCharts
            data={{
              totalPulls: stats.totalPulls,
              total5Stars: stats.total5Stars,
              total4Stars: stats.total4Stars,
              total3Stars: stats.total3Stars,
              pity5Exact: stats.pity5Exact,
              pity5CharLimited: stats.pity5CharLimited,
              pity5CharStandard: stats.pity5CharStandard,
              pity5Motive: stats.pity5Motive,
              pity4Exact: stats.pity4Exact,
              dailyTimeline: stats.dailyTimeline,
              maxPity5: stats.maxPity5,
            }}
            emptyDailyHint="Daily global timeline populates as players sync with the updated tracker — click 'Submit My Pulls' to contribute!"
            emptyPity4Hint="Global 4★ pity breakdown populates as players sync with the updated tracker — click 'Submit My Pulls' to contribute!"
          />

          {/* Per-Banner Global Breakdown */}
          <section className="sp-panel rounded-2xl p-4 space-y-3">
            <h4 className="font-display text-sm uppercase tracking-wider text-[#e6c88a]">
              Global Totals by Banner
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              {stats.banners.map((gb) => {
                const def = gacha.banners.find((x) => x.id === gb.poolId);
                return (
                  <div
                    key={gb.poolId}
                    className="rounded-xl bg-[#0a0d14] border border-white/8 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-semibold text-white">
                        {def?.poolTypeName || `Pool #${gb.poolId}`}
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        {def?.bannerName || `Pool ${gb.poolId}`}
                      </div>
                    </div>
                    <div className="text-right font-mono-num">
                      <div className="text-slate-100 font-bold">
                        {gb.totalPulls.toLocaleString()} pulls
                      </div>
                      <div className="text-[10.5px] text-[#f3d99d]">
                        {gb.fiveStars} × 5★ ({gb.fiveStarRatePct.toFixed(2)}%) · Avg{' '}
                        {gb.avgPity5 !== null ? gb.avgPity5.toFixed(1) : '—'}
                      </div>
                    </div>
                  </div>
                );
              })}
              {stats.banners.length === 0 && (
                <div className="text-slate-500 italic py-4 text-center md:col-span-2">
                  No submissions yet — be the first to share your pull stats!
                </div>
              )}
            </div>
          </section>

          {/* Most-Pulled 5★ Characters & Motives */}
          {(stats.topCharacters.length > 0 || stats.topMotives.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {[
                { title: 'Most-Pulled 5★ Characters', list: stats.topCharacters },
                { title: 'Most-Pulled 5★ Motives', list: stats.topMotives },
              ].map(({ title, list }) => (
                <section key={title} className="sp-panel rounded-2xl p-4 space-y-2.5">
                  <h4 className="font-display text-sm uppercase tracking-wider text-[#e6c88a]">
                    {title}
                  </h4>
                  <div className="space-y-1.5">
                    {list.slice(0, 8).map((item) => {
                      const info = resolveItemIcon(item.itemType, item.name);
                      return (
                        <div
                          key={item.key}
                          className="flex items-center gap-2.5 rounded-xl bg-[#0a0d14] border border-white/8 p-2 text-xs"
                        >
                          <div className="w-8 h-8 rounded-lg overflow-hidden bg-[#141824] border border-[#e6c88a]/50 shrink-0 flex items-center justify-center">
                            {info.icon ? (
                              <img
                                src={`./${info.icon}`}
                                alt={info.display}
                                className="w-full h-full object-cover object-top"
                              />
                            ) : (
                              <Star className="w-3.5 h-3.5 text-[#f3d99d]" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white truncate">
                                {info.display}
                              </span>
                              <span className="font-mono-num text-[#f3d99d] font-bold shrink-0">
                                {item.count.toLocaleString()}{' '}
                                <span className="text-slate-400 font-normal">
                                  ({item.sharePct.toFixed(1)}%)
                                </span>
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-white/6 overflow-hidden mt-1">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#b58a3e] to-[#f3d99d]"
                                style={{ width: `${Math.max(4, item.sharePct)}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {list.length === 0 && (
                      <div className="text-xs text-slate-500 italic py-3 text-center">
                        No 5★ drops recorded yet.
                      </div>
                    )}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
