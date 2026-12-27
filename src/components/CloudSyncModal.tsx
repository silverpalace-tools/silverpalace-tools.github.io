import React, { useMemo, useState } from 'react';
import {
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  applyNonCalcSyncPayload,
  collectLocalSyncPayload,
  countSyncedPulls,
  deriveSyncCredentials,
  generateSyncCode,
  getDetectedPullTrackerUid,
  isCloudSyncConfigured,
  isValidUid,
  loadCloudSync,
  loadLocalSyncMeta,
  normalizeUid,
  saveCloudSync,
  saveLocalSyncMeta,
  type CloudSyncPayload,
  type LocalSyncMeta,
  type SyncCredentials,
} from '../engine/cloudSync';

interface Props {
  calculatorState: NonNullable<CloudSyncPayload['calculator']>;
  onApplyCloudPayload: (payload: CloudSyncPayload) => void;
  onClose: () => void;
}

export const CloudSyncModal: React.FC<Props> = ({
  calculatorState,
  onApplyCloudPayload,
  onClose,
}) => {
  const configured = isCloudSyncConfigured();
  const [savedMeta, setSavedMeta] = useState<LocalSyncMeta | null>(() => loadLocalSyncMeta());
  const [uid, setUid] = useState<string>(
    () => savedMeta?.uid || getDetectedPullTrackerUid()
  );
  const [syncCode, setSyncCode] = useState<string>('');
  const [rememberDevice, setRememberDevice] = useState<boolean>(true);
  const [busy, setBusy] = useState<'save' | 'load' | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const localSummary = useMemo(() => {
    const snap = collectLocalSyncPayload(calculatorState);
    return {
      builds: Object.keys(snap.calculator?.buildsByChar || {}).length,
      plannerItems:
        (snap.planner?.charPlans?.length || 0) + (snap.planner?.motivePlans?.length || 0),
      pulls: countSyncedPulls(snap.pulls),
      mapPins: snap.mapFoundPins?.length || 0,
      quests: snap.wikiCompletedQuests?.length || 0,
    };
  }, [calculatorState]);

  const canUseRememberedCreds =
    Boolean(savedMeta) &&
    normalizeUid(uid) === savedMeta?.uid &&
    syncCode.trim() === '';

  const resolveCredentials = async (): Promise<{
    creds: SyncCredentials;
    codeUsed: string | null;
  } | null> => {
    if (!isValidUid(uid)) {
      setStatus({
        kind: 'err',
        text: 'Please enter a valid Game UID (4–32 letters/numbers, no spaces).',
      });
      return null;
    }

    if (canUseRememberedCreds && savedMeta) {
      return {
        creds: {
          uid: savedMeta.uid,
          uidHash: savedMeta.uidHash,
          keyHash: savedMeta.keyHash,
          encKeyB64: savedMeta.encKeyB64,
        },
        codeUsed: null,
      };
    }

    const cleanCode = syncCode.trim();
    if (cleanCode.length < 6) {
      setStatus({
        kind: 'err',
        text: 'Enter a Sync Code of at least 6 characters (or click Generate Code).',
      });
      return null;
    }

    const creds = await deriveSyncCredentials(uid, cleanCode);
    return { creds, codeUsed: cleanCode };
  };

  const handleSaveToCloud = async () => {
    setStatus(null);
    const resolved = await resolveCredentials();
    if (!resolved) return;

    setBusy('save');
    try {
      const payload = collectLocalSyncPayload(calculatorState);
      const res = await saveCloudSync(resolved.creds, resolved.codeUsed, payload);
      if (!res.ok) {
        setStatus({ kind: 'err', text: res.error || 'Could not save to cloud.' });
      } else {
        if (rememberDevice) {
          const nextMeta: LocalSyncMeta = {
            ...resolved.creds,
            lastSyncedAt: res.updatedAt ?? Date.now(),
          };
          saveLocalSyncMeta(nextMeta);
          setSavedMeta(nextMeta);
        }
        setStatus({
          kind: 'ok',
          text: `Saved to Cloud for UID ${resolved.creds.uid} (${localSummary.builds} builds, ${localSummary.plannerItems} planner, ${localSummary.pulls} pulls, ${localSummary.mapPins} map pins, ${localSummary.quests} quests).`,
        });
      }
    } finally {
      setBusy(null);
    }
  };

  const handleLoadFromCloud = async () => {
    setStatus(null);
    const resolved = await resolveCredentials();
    if (!resolved) return;

    setBusy('load');
    try {
      const res = await loadCloudSync(resolved.creds);
      if (res.notFound) {
        setStatus({
          kind: 'err',
          text: 'No cloud backup found for this UID yet. Save from your first device first.',
        });
        return;
      }
      if (res.error || !res.record) {
        setStatus({ kind: 'err', text: res.error || 'Failed to load cloud backup.' });
        return;
      }

      applyNonCalcSyncPayload(res.record.payload);
      onApplyCloudPayload(res.record.payload);

      if (rememberDevice) {
        const nextMeta: LocalSyncMeta = {
          ...resolved.creds,
          lastSyncedAt: res.record.updatedAt || Date.now(),
        };
        saveLocalSyncMeta(nextMeta);
        setSavedMeta(nextMeta);
      }

      const loadedPulls = countSyncedPulls(res.record.payload.pulls);
      const when = res.record.updatedAt
        ? new Date(res.record.updatedAt).toLocaleString()
        : 'recently';
      setStatus({
        kind: 'ok',
        text: `Loaded Cloud Backup for UID ${resolved.creds.uid} (${loadedPulls} pulls synced · saved ${when}).`,
      });
    } finally {
      setBusy(null);
    }
  };

  const handleGenerate = () => {
    setSyncCode(generateSyncCode());
    setStatus(null);
  };

  const handleCopyCode = () => {
    if (!syncCode.trim()) return;
    navigator.clipboard?.writeText(syncCode.trim()).catch(() => undefined);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleUnlinkDevice = () => {
    saveLocalSyncMeta(null);
    setSavedMeta(null);
    setSyncCode('');
    setStatus({
      kind: 'ok',
      text: 'Unlinked from this browser. Your Cloud Backup stays safely stored.',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="sp-panel rounded-2xl max-w-lg w-full p-5 space-y-4 border-[#d4af68]/45"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#d4af68]/18 border border-[#d4af68]/45 flex items-center justify-center shrink-0">
              <Cloud className="w-4 h-4 text-[#f3d99d]" />
            </div>
            <div>
              <h3 className="font-display text-sm uppercase tracking-wider text-[#f3d99d] font-bold">
                Cross-Device Cloud Sync
              </h3>
              <p className="text-[11px] text-slate-400">
                1 encrypted cloud slot per UID — syncs Builds, Planner, Pulls, Map &amp; Quests.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!configured ? (
          <div className="rounded-xl bg-amber-500/12 border border-amber-400/35 p-3 text-xs text-amber-200">
            Firebase environment variables are not configured on this build yet.
          </div>
        ) : (
          <>
            {/* Local Data Summary */}
            <div className="grid grid-cols-5 gap-1.5 text-center text-[10.5px] bg-[#0a0d14] p-2.5 rounded-xl border border-white/8">
              <div>
                <div className="text-slate-400">Builds</div>
                <div className="font-mono-num font-bold text-[#f3d99d]">{localSummary.builds}</div>
              </div>
              <div>
                <div className="text-slate-400">Planner</div>
                <div className="font-mono-num font-bold text-sky-300">
                  {localSummary.plannerItems}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Pulls</div>
                <div className="font-mono-num font-bold text-amber-300">{localSummary.pulls}</div>
              </div>
              <div>
                <div className="text-slate-400">Map Pins</div>
                <div className="font-mono-num font-bold text-emerald-300">
                  {localSummary.mapPins}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Quests</div>
                <div className="font-mono-num font-bold text-purple-300">
                  {localSummary.quests}
                </div>
              </div>
            </div>

            {/* Linked Banner */}
            {savedMeta && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/35 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="text-emerald-200 font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Linked to UID {savedMeta.uid}</span>
                  </div>
                  {savedMeta.lastSyncedAt && (
                    <div className="text-[10.5px] text-slate-400 font-mono-num">
                      Last synced: {new Date(savedMeta.lastSyncedAt).toLocaleString()}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleUnlinkDevice}
                  className="text-[11px] text-slate-300 hover:text-white underline shrink-0"
                >
                  Switch UID
                </button>
              </div>
            )}

            {/* UID + Sync Code Form */}
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-300">Game UID</span>
                <input
                  type="text"
                  value={uid}
                  onChange={(e) => setUid(e.target.value)}
                  placeholder="e.g. 100482915"
                  className="sp-input w-full px-3 py-2 text-xs font-mono-num"
                />
              </label>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                    <KeyRound className="w-3 h-3 text-[#e6c88a]" />
                    Sync Code{' '}
                    {canUseRememberedCreds ? '(remembered on this browser)' : '(min. 6 chars)'}
                  </span>
                  {!canUseRememberedCreds && (
                    <button
                      type="button"
                      onClick={handleGenerate}
                      className="inline-flex items-center gap-1 text-[11px] text-[#f3d99d] hover:underline font-medium"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Generate Code
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={syncCode}
                    onChange={(e) => setSyncCode(e.target.value)}
                    placeholder={
                      canUseRememberedCreds
                        ? 'Leave blank to use saved link'
                        : 'Click Generate Code or enter your existing Sync Code'
                    }
                    className="sp-input flex-1 px-3 py-2 text-xs font-mono-num"
                  />
                  {syncCode.trim() && (
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      title="Copy Sync Code"
                      className="px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-slate-200 transition"
                    >
                      {copiedCode ? (
                        <Check className="w-4 h-4 text-emerald-300" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>
                <p className="text-[10.5px] text-slate-400">
                  Do <strong className="text-slate-200">not</strong> reuse a real password. Each UID
                  locks to its first Sync Code — keep it saved to sync on other devices.
                </p>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="accent-[#d4af68]"
                />
                Remember this sync link on this browser
              </label>
            </div>

            {/* Save / Load Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleSaveToCloud()}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[#d4af68]/22 hover:bg-[#d4af68]/35 disabled:opacity-45 text-[#f3d99d] border border-[#d4af68]/50 transition"
              >
                <CloudUpload className="w-4 h-4" />
                {busy === 'save' ? 'Saving...' : 'Save Local → Cloud'}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleLoadFromCloud()}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-sky-500/20 hover:bg-sky-500/32 disabled:opacity-45 text-sky-200 border border-sky-400/45 transition"
              >
                <CloudDownload className="w-4 h-4" />
                {busy === 'load' ? 'Loading...' : 'Load Cloud → Device'}
              </button>
            </div>

            {status && (
              <div
                className={`rounded-xl px-3 py-2 text-xs border ${
                  status.kind === 'ok'
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                    : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                }`}
              >
                {status.text}
              </div>
            )}

            {/* Transparent EU/GDPR Notice */}
            <p className="text-[10.5px] text-slate-500 leading-relaxed border-t border-white/8 pt-2.5">
              Privacy: No email, cookies, or account login are used. Your builds, planner, pull
              history, map pins, and quests are encrypted in your browser with your Sync Code and
              stored under a one-way UID hash, plus an admin-only recovery entry so forgotten Sync
              Codes can be recovered on request.
            </p>
          </>
        )}
      </div>
    </div>
  );
};