import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Film,
  ImagePlus,
  Languages,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import gachaI18nRaw from '../data/gachaI18n.json';
import type { GachaCatalog, RawGachaExport } from '../engine/pullTracker';
import {
  buildExportFromPreview,
  inferPullLevel,
  type AssembledImportPreview,
  type GachaI18nCatalog,
  type ParsedScreenshotRow,
  type PoolImportPreview,
} from '../engine/pullScreenshotParser';
import { processPullMediaFiles, type OcrProgressUpdate } from '../engine/pullScreenshotOcr';

const gachaI18n = gachaI18nRaw as unknown as GachaI18nCatalog;

interface Props {
  gacha: GachaCatalog;
  defaultUid?: string;
  onImportExport: (exp: RawGachaExport) => void;
}

function rarityBadgeClass(rarity: 3 | 4 | 5): string {
  if (rarity === 5) return 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50';
  if (rarity === 4) return 'bg-purple-500/20 text-purple-200 border-purple-400/45';
  return 'bg-sky-500/15 text-sky-200 border-sky-400/35';
}

function mergePreviews(
  prev: AssembledImportPreview | null,
  next: AssembledImportPreview
): AssembledImportPreview {
  if (!prev) return next;

  const poolMap = new Map<string, PoolImportPreview>();
  for (const p of prev.pools) {
    poolMap.set(p.poolId, {
      ...p,
      capturedPages: [...p.capturedPages],
      missingPages: [...p.missingPages],
      rows: [...p.rows],
    });
  }

  for (const np of next.pools) {
    const existing = poolMap.get(np.poolId);
    if (!existing) {
      poolMap.set(np.poolId, np);
      continue;
    }
    const existingKeys = new Set(existing.rows.map((r) => `${r.itemName}|${r.date}`));
    const freshRows = np.rows.filter((r) => !existingKeys.has(`${r.itemName}|${r.date}`));
    const combinedRows = [...existing.rows, ...freshRows].sort((a, b) =>
      (b.date || '').localeCompare(a.date || '')
    );
    const mergedPages = Array.from(new Set([...existing.capturedPages, ...np.capturedPages])).sort(
      (a, b) => a - b
    );
    const expected = Math.max(existing.expectedPages ?? 0, np.expectedPages ?? 0) || null;
    const missing: number[] = [];
    if (expected && mergedPages.length > 0) {
      const cap = new Set(mergedPages);
      for (let i = 1; i <= expected; i++) {
        if (!cap.has(i)) missing.push(i);
      }
    }
    poolMap.set(np.poolId, {
      ...existing,
      expectedPages: expected,
      capturedPages: mergedPages,
      missingPages: missing,
      incompletePages: Array.from(
        new Set([...(existing.incompletePages ?? []), ...(np.incompletePages ?? [])])
      ).sort((a, b) => a - b),
      duplicatePagesSkipped: existing.duplicatePagesSkipped + np.duplicatePagesSkipped,
      rows: combinedRows,
    });
  }

  const pools = Array.from(poolMap.values());
  let totalRows = 0;
  let reviewCount = 0;
  for (const p of pools) {
    totalRows += p.rows.length;
    reviewCount += p.rows.filter((r) => r.needsReview).length;
  }

  return {
    uid: prev.uid || next.uid,
    pools,
    totalRows,
    reviewCount,
    skippedImages: [...prev.skippedImages, ...next.skippedImages],
  };
}

export const PullScreenshotImportPanel: React.FC<Props> = ({
  gacha,
  defaultUid,
  onImportExport,
}) => {
  const [langCode, setLangCode] = useState<string>('en');
  const [uidInput, setUidInput] = useState<string>(defaultUid && defaultUid !== 'Unknown' ? defaultUid : '');
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<OcrProgressUpdate | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<AssembledImportPreview | null>(null);
  const [activePoolId, setActivePoolId] = useState<string | null>(null);
  const [onlyNeedsReview, setOnlyNeedsReview] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const sortedCatalogItems = useMemo(() => {
    return [...gachaI18n.items].sort((a, b) => {
      if (b.rarity !== a.rarity) return b.rarity - a.rarity;
      if (a.kind !== b.kind) return a.kind === 'Character' ? -1 : 1;
      return a.canonical.localeCompare(b.canonical);
    });
  }, []);

  const handleFiles = async (fileList: FileList | File[], appendMode = false) => {
    const files = Array.from(fileList).filter((f) => f.size > 0);
    if (files.length === 0) return;

    setErrorMsg(null);
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await processPullMediaFiles(
        files,
        langCode,
        gachaI18n,
        gacha,
        (u) => setProgress(u),
        controller.signal
      );

      if (result.totalRows === 0) {
        setErrorMsg(
          'No Revelation Records table could be detected. Make sure the full in-game Revelation Records popup is visible and not cropped.'
        );
      } else {
        setPreview((prev) => {
          const merged = appendMode ? mergePreviews(prev, result) : result;
          if (!uidInput.trim() && merged.uid) {
            setUidInput(merged.uid);
          }
          setActivePoolId((cur) =>
            cur && merged.pools.some((p) => p.poolId === cur)
              ? cur
              : merged.pools[0]?.poolId ?? null
          );
          return merged;
        });
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setErrorMsg('Scan cancelled.');
      } else {
        setErrorMsg(
          `OCR failed: ${err instanceof Error ? err.message : 'Unable to process media files.'}`
        );
      }
    } finally {
      setBusy(false);
      setProgress(null);
      abortRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const updateRow = (
    poolId: string,
    rowId: string,
    updater: (row: ParsedScreenshotRow) => ParsedScreenshotRow
  ) => {
    setPreview((prev) => {
      if (!prev) return prev;
      let totalRows = 0;
      let reviewCount = 0;
      const pools = prev.pools.map((p) => {
        if (p.poolId !== poolId) {
          totalRows += p.rows.length;
          reviewCount += p.rows.filter((r) => r.needsReview).length;
          return p;
        }
        const rows = p.rows.map((r) => (r.rowId === rowId ? updater(r) : r));
        totalRows += rows.length;
        reviewCount += rows.filter((r) => r.needsReview).length;
        return { ...p, rows };
      });
      return { ...prev, pools, totalRows, reviewCount };
    });
  };

  const addManualRow = (poolId: string) => {
    const defaultItem = gachaI18n.items.find((it) => it.rarity === 3) ?? gachaI18n.items[0];
    if (!defaultItem) return;
    setPreview((prev) => {
      if (!prev) return prev;
      let totalRows = 0;
      let reviewCount = 0;
      const pools = prev.pools.map((p) => {
        if (p.poolId !== poolId) {
          totalRows += p.rows.length;
          reviewCount += p.rows.filter((r) => r.needsReview).length;
          return p;
        }
        const refDate = p.rows[0]?.date || new Date().toISOString().replace('T', ' ').slice(0, 19);
        const newRow: ParsedScreenshotRow = {
          rowId: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          rawType: defaultItem.kind,
          rawName: defaultItem.canonical,
          rawPool: p.poolTypeName,
          rawTime: refDate,
          itemName: defaultItem.canonical,
          itemType: defaultItem.kind,
          itemId: defaultItem.id,
          rarity: defaultItem.rarity,
          date: refDate,
          level: inferPullLevel(poolId, defaultItem.id, defaultItem.kind, defaultItem.rarity, gacha),
          matchScore: 1,
          needsReview: false,
        };
        const rows = [...p.rows, newRow];
        totalRows += rows.length;
        reviewCount += rows.filter((r) => r.needsReview).length;
        return { ...p, rows };
      });
      return { ...prev, pools, totalRows, reviewCount };
    });
  };

  const deleteRow = (poolId: string, rowId: string) => {
    setPreview((prev) => {
      if (!prev) return prev;
      let totalRows = 0;
      let reviewCount = 0;
      const pools = prev.pools
        .map((p) => {
          const rows = p.poolId === poolId ? p.rows.filter((r) => r.rowId !== rowId) : p.rows;
          totalRows += rows.length;
          reviewCount += rows.filter((r) => r.needsReview).length;
          return { ...p, rows };
        })
        .filter((p) => p.rows.length > 0);
      return { ...prev, pools, totalRows, reviewCount };
    });
  };

  const reassignPool = (fromPoolId: string, toPoolId: string) => {
    if (fromPoolId === toPoolId) return;
    const targetPoolDef = gachaI18n.pools.find((p) => p.poolId === toPoolId);
    if (!targetPoolDef) return;
    setPreview((prev) => {
      if (!prev) return prev;
      const src = prev.pools.find((p) => p.poolId === fromPoolId);
      if (!src) return prev;
      const updatedRows = src.rows.map((r) => ({
        ...r,
        level: inferPullLevel(toPoolId, r.itemId, r.itemType, r.rarity, gacha),
      }));
      const remaining = prev.pools.filter((p) => p.poolId !== fromPoolId);
      const existingTarget = remaining.find((p) => p.poolId === toPoolId);
      let pools: PoolImportPreview[];
      if (existingTarget) {
        pools = remaining.map((p) =>
          p.poolId === toPoolId
            ? {
                ...p,
                rows: [...p.rows, ...updatedRows].sort((a, b) =>
                  (b.date || '').localeCompare(a.date || '')
                ),
              }
            : p
        );
      } else {
        pools = [
          ...remaining,
          {
            ...src,
            poolId: toPoolId,
            poolTypeName: targetPoolDef.canonical,
            rows: updatedRows,
          },
        ];
      }
      setActivePoolId(toPoolId);
      return { ...prev, pools };
    });
  };

  const handleConfirmImport = () => {
    if (!preview || preview.totalRows === 0) return;
    const exp = buildExportFromPreview(preview, uidInput);
    onImportExport(exp);
    setPreview(null);
  };

  const activePool = useMemo(() => {
    if (!preview) return null;
    return preview.pools.find((p) => p.poolId === activePoolId) ?? preview.pools[0] ?? null;
  }, [preview, activePoolId]);

  const visibleRows = useMemo(() => {
    if (!activePool) return [];
    return onlyNeedsReview ? activePool.rows.filter((r) => r.needsReview) : activePool.rows;
  }, [activePool, onlyNeedsReview]);

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : 0;

  return (
    <div className="space-y-4">
      {/* Top settings row: Game Language + Optional UID */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-[#090c14] border border-white/10 p-3.5">
        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
            <Languages className="w-3.5 h-3.5 text-[#e6c88a]" />
            In-Game UI Language
          </label>
          <select
            value={langCode}
            disabled={busy}
            onChange={(e) => setLangCode(e.target.value)}
            className="sp-input w-full px-3 py-2 text-xs"
          >
            {gachaI18n.languages.map((l) => (
              <option key={l.code} value={l.code} className="bg-[#0e131f] text-slate-100">
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold flex items-center justify-between">
            <span>Account UID (auto-detected if visible)</span>
            {preview?.uid && (
              <span className="text-emerald-300 font-mono-num normal-case">
                Found: {preview.uid}
              </span>
            )}
          </label>
          <input
            type="text"
            value={uidInput}
            onChange={(e) => setUidInput(e.target.value)}
            placeholder="e.g. 4000044014 (auto-read from bottom-left)"
            className="sp-input w-full px-3 py-2 text-xs font-mono-num"
          />
        </div>
      </div>

      {/* Upload Drop Zone (hidden once preview is open, replaced by Add More button) */}
      {!preview && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (!busy && e.dataTransfer.files?.length) {
              void handleFiles(e.dataTransfer.files, false);
            }
          }}
          onClick={() => !busy && fileInputRef.current?.click()}
          className={`rounded-xl border-2 border-dashed p-5 text-center transition ${
            busy
              ? 'border-[#d4af68]/40 bg-[#0a0d14]/90 cursor-wait'
              : dragActive
              ? 'border-[#e6c88a] bg-[#d4af68]/15 cursor-pointer'
              : 'border-white/15 bg-[#0a0d14]/80 hover:border-[#d4af68]/50 hover:bg-[#d4af68]/[0.05] cursor-pointer'
          }`}
        >
          {busy ? (
            <div className="space-y-3 py-2">
              <div className="flex items-center justify-center gap-2 text-[#f3d99d] text-sm font-semibold">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>{progress?.message || 'Processing...'}</span>
              </div>
              <div className="max-w-md mx-auto h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#d4af68] to-emerald-400 transition-all duration-200"
                  style={{ width: `${Math.max(8, progressPct)}%` }}
                />
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCancel();
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs bg-white/8 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-white/10 transition"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-center gap-3 text-[#e6c88a]">
                <Camera className="w-6 h-6" />
                <span className="text-slate-600">+</span>
                <Film className="w-6 h-6 text-sky-300" />
              </div>
              <div className="text-sm font-semibold text-white">
                Select Revelation Records Screenshots or a Screen Recording
              </div>
              <p className="text-xs text-slate-400 max-w-xl mx-auto leading-relaxed">
                <strong className="text-slate-200">Screenshots:</strong> Pick all pages at once from
                your gallery — pages are auto-sorted by <span className="font-mono-num">1 / N</span>{' '}
                and missing pages are flagged.
                <br />
                <strong className="text-sky-300">Fastest (Video):</strong> Record a short{' '}
                <span className="font-mono-num">.mp4 / .mov / .webm</span> (H.264 &amp; HEVC
                supported) while tapping <span className="font-mono-num">&gt;</span> (~1s per page)
                — unique pages are extracted &amp; read{' '}
                <strong className="text-slate-200">100% locally in your browser</strong>.
                <br />
                <span className="text-[11px] text-slate-500">
                  Mobile tip: If a page has 2+ long wrapped names cutting off the 5th row at the
                  bottom, briefly scroll down — top &amp; bottom views of the same page merge
                  automatically.
                </span>
              </p>
              <div className="pt-1">
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#d4af68]/20 text-[#f3d99d] border border-[#d4af68]/45">
                  <Upload className="w-3.5 h-3.5" />
                  Choose Screenshots or Video
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Hidden shared file input (for both initial upload & "Add More Pages") */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,.mp4,.mov,.webm,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleFiles(e.target.files, preview !== null);
          }
        }}
      />

      {errorMsg && (
        <div className="rounded-xl px-3.5 py-2.5 text-xs bg-rose-500/15 border border-rose-400/40 text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Review & Correction Preview */}
      {preview && (
        <div className="rounded-xl bg-[#090c14] border border-[#d4af68]/35 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#f3d99d] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Review Extracted Pulls ({preview.totalRows})
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Verify names, dates, and page coverage below before merging into your Pull Tracker.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 border border-sky-400/40 transition"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                Add More Pages
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPreview(null);
                  setErrorMsg(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-white/6 hover:bg-white/14 text-slate-300 border border-white/10 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>

          {busy && progress && (
            <div className="rounded-lg bg-white/[0.03] border border-white/10 p-2.5 flex items-center gap-3 text-xs text-[#f3d99d]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span className="flex-1 truncate">{progress.message}</span>
              <span className="font-mono-num">{progressPct}%</span>
            </div>
          )}

          {preview.skippedImages.length > 0 && (
            <div className="rounded-lg px-3 py-2 text-[11px] bg-amber-500/12 border border-amber-400/35 text-amber-200">
              Skipped {preview.skippedImages.length} file(s) without a detectable Revelation Records
              table: <span className="font-mono-num">{preview.skippedImages.slice(0, 4).join(', ')}</span>
              {preview.skippedImages.length > 4 ? '…' : ''}
            </div>
          )}

          {/* Banner tabs with Page Coverage indicators */}
          <div className="flex flex-wrap gap-2">
            {preview.pools.map((p) => {
              const selected = activePool?.poolId === p.poolId;
              const complete = p.expectedPages != null && p.missingPages.length === 0;
              const hasMissing = p.missingPages.length > 0;
              return (
                <button
                  key={p.poolId}
                  type="button"
                  onClick={() => setActivePoolId(p.poolId)}
                  className={`px-3 py-2 rounded-lg text-left border transition ${
                    selected
                      ? 'bg-[#d4af68]/20 border-[#d4af68]/60 text-white'
                      : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <span>{p.poolTypeName}</span>
                    <span className="font-mono-num text-[11px] text-[#f3d99d]">
                      ({p.rows.length})
                    </span>
                  </div>
                  <div className="text-[10px] mt-0.5 flex items-center gap-1.5">
                    {complete && (
                      <span className="text-emerald-300">
                        Pages 1–{p.expectedPages} complete
                      </span>
                    )}
                    {hasMissing && (
                      <span className="text-amber-300">
                        Missing {p.missingPages.length} page{p.missingPages.length === 1 ? '' : 's'}
                      </span>
                    )}
                    {!complete && !hasMissing && (
                      <span className="text-slate-400">
                        {p.capturedPages.length > 0
                          ? `Pages: ${p.capturedPages.join(', ')}`
                          : 'Unnumbered pages'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {activePool && (
            <div className="space-y-2.5">
              {/* Missing pages warning + Pool override selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-400">Banner:</span>
                  <select
                    value={activePool.poolId}
                    onChange={(e) => reassignPool(activePool.poolId, e.target.value)}
                    className="sp-input px-2.5 py-1 text-xs"
                  >
                    {gachaI18n.pools.map((p) => (
                      <option key={p.poolId} value={p.poolId} className="bg-[#0e131f]">
                        {p.canonical}
                      </option>
                    ))}
                  </select>
                  {activePool.duplicatePagesSkipped > 0 && (
                    <span className="text-[11px] text-slate-400">
                      ({activePool.duplicatePagesSkipped} duplicate page
                      {activePool.duplicatePagesSkipped === 1 ? '' : 's'} merged)
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => addManualRow(activePool.poolId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/14 text-slate-200 border border-white/12 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Row
                  </button>

                  {preview.reviewCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setOnlyNeedsReview((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                        onlyNeedsReview
                          ? 'bg-amber-500/25 border-amber-400/55 text-amber-200'
                          : 'bg-amber-500/10 border-amber-400/35 text-amber-300 hover:bg-amber-500/20'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {onlyNeedsReview
                        ? `Showing ${activePool.rows.filter((r) => r.needsReview).length} flagged`
                        : `${preview.reviewCount} row${preview.reviewCount === 1 ? '' : 's'} to double-check`}
                    </button>
                  )}
                </div>
              </div>

              {activePool.incompletePages.length > 0 && (
                <div className="rounded-lg px-3 py-2 text-xs bg-sky-500/12 border border-sky-400/35 text-sky-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-sky-300" />
                  <div>
                    <strong>Scrollbar clipped row 5 on page(s):</strong>{' '}
                    <span className="font-mono-num">{activePool.incompletePages.join(', ')}</span>.
                    On mobile, pages with two wrapped 2-line names hide the 5th row below the
                    scrollbar — either briefly scroll down on that page and click{' '}
                    <strong className="text-white">Add More Pages</strong> (auto-stitched!) or use{' '}
                    <strong className="text-white">+ Add Row</strong>.
                  </div>
                </div>
              )}

              {activePool.missingPages.length > 0 && (
                <div className="rounded-lg px-3 py-2 text-xs bg-amber-500/12 border border-amber-400/40 text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <strong>Missing page(s) in {activePool.poolTypeName}:</strong>{' '}
                    <span className="font-mono-num">
                      {activePool.missingPages.slice(0, 15).join(', ')}
                      {activePool.missingPages.length > 15
                        ? ` … (+${activePool.missingPages.length - 15} more)`
                        : ''}
                    </span>{' '}
                    (out of {activePool.expectedPages}). You can click{' '}
                    <strong className="text-white">Add More Pages</strong> to fill them in before
                    importing so pity counts stay 100% accurate.
                  </div>
                </div>
              )}

              {/* Editable pull rows */}
              <div className="max-h-72 overflow-y-auto rounded-lg border border-white/10 divide-y divide-white/8 bg-[#05070c]">
                {visibleRows.map((row, idx) => (
                  <div
                    key={row.rowId}
                    className={`p-2 flex flex-wrap sm:flex-nowrap items-center gap-2 text-xs ${
                      row.needsReview ? 'bg-amber-500/[0.08]' : ''
                    }`}
                  >
                    <span className="font-mono-num text-[11px] text-slate-500 w-7 text-right shrink-0">
                      #{idx + 1}
                    </span>

                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${rarityBadgeClass(
                        row.rarity
                      )}`}
                    >
                      {row.rarity}★
                    </span>

                    <select
                      value={row.itemId ?? `__raw:${row.itemName}`}
                      onChange={(e) => {
                        const val = e.target.value;
                        const found = gachaI18n.items.find((it) => String(it.id) === val);
                        if (!found) return;
                        updateRow(activePool.poolId, row.rowId, (cur) => ({
                          ...cur,
                          itemId: found.id,
                          itemName: found.canonical,
                          itemType: found.kind,
                          rarity: found.rarity,
                          level: inferPullLevel(
                            activePool.poolId,
                            found.id,
                            found.kind,
                            found.rarity,
                            gacha
                          ),
                          matchScore: 1,
                          needsReview: !cur.date || !/^20\d{2}-\d{2}-\d{2}/.test(cur.date),
                          reviewReason:
                            !cur.date || !/^20\d{2}-\d{2}-\d{2}/.test(cur.date)
                              ? 'Check date/time'
                              : undefined,
                        }));
                      }}
                      className="sp-input flex-1 min-w-[160px] px-2 py-1 text-xs"
                    >
                      {row.itemId == null && (
                        <option value={`__raw:${row.itemName}`} className="bg-[#0e131f]">
                          ⚠ {row.itemName} (unmatched)
                        </option>
                      )}
                      {sortedCatalogItems.map((it) => (
                        <option key={`${it.kind}-${it.id}`} value={it.id} className="bg-[#0e131f]">
                          {it.rarity}★ {it.canonical} ({it.kind})
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={row.date}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        updateRow(activePool.poolId, row.rowId, (cur) => ({
                          ...cur,
                          date: nextDate,
                          needsReview:
                            cur.itemId == null ||
                            cur.matchScore < 0.72 ||
                            !/^20\d{2}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/.test(nextDate.trim()),
                        }));
                      }}
                      placeholder="YYYY-MM-DD HH:MM:SS"
                      className="sp-input w-40 px-2 py-1 text-[11px] font-mono-num shrink-0"
                    />

                    {row.needsReview && row.reviewReason && (
                      <span
                        title={`OCR read: "${row.rawName}" | "${row.rawTime}"`}
                        className="text-[10px] text-amber-300 shrink-0"
                      >
                        {row.reviewReason}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => deleteRow(activePool.poolId, row.rowId)}
                      title="Remove row"
                      className="p-1 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Confirm Import Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
            <p className="text-[11px] text-slate-400">
              Existing pulls for this UID are preserved and deduplicated automatically.
            </p>
            <button
              type="button"
              disabled={busy || preview.totalRows === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-emerald-500/25 hover:bg-emerald-500/38 disabled:opacity-40 text-emerald-100 border border-emerald-400/55 transition"
            >
              <Plus className="w-4 h-4" />
              Import &amp; Merge {preview.totalRows} Pull{preview.totalRows === 1 ? '' : 's'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
