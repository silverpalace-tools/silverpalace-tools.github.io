import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  MessageSquareText,
  Search,
  Share2,
  ShieldAlert,
  User,
  X,
} from 'lucide-react';
import type { CharacterDef } from '../types';

/** Compact tuple: [speakerIdx, text, kindCode? (0=line, 1=choice, 2=narration), branch?] */
type CompactDialogueLine = [number, string, number?, number?];

interface QuestScene {
  id: string;
  kind: string;
  step: string;
  lines: CompactDialogueLine[];
}

export interface QuestDialogueEntry {
  id: number;
  typeId: number;
  type: string;
  title: string;
  subtitle: string;
  desc: string;
  lineCount: number;
  speakers: string[];
  scenes: QuestScene[];
}

interface QuestDialogueDataset {
  stats: {
    quests: number;
    scenes: number;
    lines: number;
    speakers: number;
  };
  speakers: [string, string?][];
  quests: QuestDialogueEntry[];
}

interface Props {
  characters: CharacterDef[];
  initialQuestId?: number | null;
  onSelectQuestId?: (questId: number | null) => void;
  onShareQuest?: (questId: number, questTitle: string) => void;
}

const QUEST_TYPE_BADGE: Record<string, string> = {
  'Major Cases': 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50',
  'Private Requests': 'bg-purple-500/20 text-purple-200 border-purple-400/45',
  'Rendezvous Invitation': 'bg-rose-500/20 text-rose-200 border-rose-400/45',
  'Curious Deduction': 'bg-sky-500/20 text-sky-200 border-sky-400/45',
  'Collective Nightmares': 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/45',
  'Anecdote Quest': 'bg-emerald-500/18 text-emerald-200 border-emerald-400/40',
  'Business Expansion': 'bg-amber-500/18 text-amber-200 border-amber-400/40',
  'Advancement Test': 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40',
};

const SPEAKER_PALETTE = [
  '#f3d99d',
  '#7dd3fc',
  '#f9a8d4',
  '#c4b5fd',
  '#6ee7b7',
  '#fdba74',
  '#93c5fd',
  '#fda4af',
  '#a5f3fc',
  '#fcd34d',
];

function hashSpeakerColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) | 0;
  }
  return SPEAKER_PALETTE[Math.abs(h) % SPEAKER_PALETTE.length];
}

/** Resolve Unreal gender templates: {PlayerGender}|gender(m,f), {SecondPlayerGender}|gender(m,f), <Gender M={...} F={...}> */
function resolveGenderText(text: string, gender: 'M' | 'F'): string {
  let out = text.replace(
    /\{PlayerGender\}\|gender\(([^,)]+),([^)]+)\)/g,
    (_, m, f) => (gender === 'M' ? m : f)
  );
  // Second player (partner/sibling) has opposite gender in Silver Palace
  out = out.replace(
    /\{SecondPlayerGender\}\|gender\(([^,)]+),([^)]+)\)/g,
    (_, m, f) => (gender === 'M' ? f : m)
  );
  out = out.replace(
    /<Gender\s+M=\{([^}]*)\}\s+F=\{([^}]*)\}\s*>/gi,
    (_, m, f) => (gender === 'M' ? m : f)
  );
  out = out.replace(
    /<Gender\s+F=\{([^}]*)\}\s+M=\{([^}]*)\}\s*>/gi,
    (_, f, m) => (gender === 'M' ? m : f)
  );
  return out;
}

export const QuestDialogueReader: React.FC<Props> = ({
  characters,
  initialQuestId = null,
  onSelectQuestId,
  onShareQuest,
}) => {
  const [dataset, setDataset] = useState<QuestDialogueDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedQuestId, setSelectedQuestId] = useState<number | null>(initialQuestId);
  const [speakerFilter, setSpeakerFilter] = useState<string | null>(null);
  const [gender, setGender] = useState<'M' | 'F'>('M');
  const [spoilersRevealed, setSpoilersRevealed] = useState<boolean>(Boolean(initialQuestId));
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  // Lazy-fetch public/data/questDialogues.json only when Quests tab is opened
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    const base = import.meta.env.BASE_URL || './';
    fetch(`${base}data/questDialogues.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: QuestDialogueDataset) => {
        if (cancelled) return;
        setDataset(data);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load quest scripts');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync external deep-link quest ID
  useEffect(() => {
    if (initialQuestId != null) {
      setSelectedQuestId(initialQuestId);
      setSpoilersRevealed(true);
    }
  }, [initialQuestId]);

  // Match speaker names to playable character portraits
  const charAvatarByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of characters) {
      if (!c.headIcon) continue;
      map.set(c.name.toLowerCase(), c.headIcon);
      if (c.code) map.set(c.code.toLowerCase(), c.headIcon);
      if (c.id === 1501) map.set('ashley', c.headIcon);
      if (c.id === 1504) map.set('rosy', c.headIcon);
      if (c.id === 1505) map.set('cynthia', c.headIcon);
      if (c.id === 1009) map.set('lisa', c.headIcon);
      if (c.id === 1014) map.set('faessy', c.headIcon);
      if (c.id === 1016) map.set('guna', c.headIcon);
    }
    return map;
  }, [characters]);

  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!dataset) return counts;
    for (const q of dataset.quests) {
      counts.set(q.type, (counts.get(q.type) ?? 0) + 1);
    }
    return counts;
  }, [dataset]);

  const filteredQuests = useMemo(() => {
    if (!dataset) return [];
    const qLower = searchQuery.trim().toLowerCase();
    const out: { quest: QuestDialogueEntry; matchLines: number }[] = [];

    for (const quest of dataset.quests) {
      if (typeFilter !== 'ALL' && quest.type !== typeFilter) continue;
      if (!qLower) {
        out.push({ quest, matchLines: 0 });
        continue;
      }
      const inMeta =
        quest.title.toLowerCase().includes(qLower) ||
        quest.subtitle.toLowerCase().includes(qLower) ||
        quest.desc.toLowerCase().includes(qLower) ||
        String(quest.id).includes(qLower) ||
        quest.speakers.some((s) => s.toLowerCase().includes(qLower));

      let lineMatches = 0;
      for (const sc of quest.scenes) {
        for (const ln of sc.lines) {
          const sp = dataset.speakers[ln[0]]?.[0] ?? '';
          if (
            ln[1].toLowerCase().includes(qLower) ||
            sp.toLowerCase().includes(qLower)
          ) {
            lineMatches++;
          }
        }
      }

      if (inMeta || lineMatches > 0) {
        out.push({ quest, matchLines: lineMatches });
      }
    }
    return out;
  }, [dataset, typeFilter, searchQuery]);

  // Auto-select first quest once loaded if none chosen yet
  const activeQuest = useMemo(() => {
    if (!dataset) return null;
    if (selectedQuestId != null) {
      const exact = dataset.quests.find((q) => q.id === selectedQuestId);
      if (exact) return exact;
    }
    return filteredQuests[0]?.quest ?? dataset.quests[0] ?? null;
  }, [dataset, selectedQuestId, filteredQuests]);

  const handleSelectQuest = (qid: number) => {
    setSelectedQuestId(qid);
    setSpeakerFilter(null);
    onSelectQuestId?.(qid);
  };

  const handleCopyTranscript = () => {
    if (!dataset || !activeQuest) return;
    const chunks: string[] = [
      `${activeQuest.title} [${activeQuest.type} #${activeQuest.id}]`,
      activeQuest.desc ? `${activeQuest.desc}\n` : '',
    ];
    activeQuest.scenes.forEach((sc, sIdx) => {
      chunks.push(`--- Scene ${sIdx + 1} (${sc.kind}${sc.step ? ` · ${sc.step}` : ''}) ---`);
      for (const ln of sc.lines) {
        const spTuple = dataset.speakers[ln[0]] ?? ['Narrator'];
        const spName = spTuple[0];
        const kind = ln[2] ?? 0;
        const text = resolveGenderText(ln[1], gender);
        if (kind === 1) {
          chunks.push(`  [Choice ${ln[3] ?? ''}] ${text}`);
        } else if (kind === 2) {
          chunks.push(`  *${text}*`);
        } else {
          chunks.push(`${spName}: ${text}`);
        }
      }
      chunks.push('');
    });
    navigator.clipboard?.writeText(chunks.join('\n')).then(() => {
      setCopiedTranscript(true);
      window.setTimeout(() => setCopiedTranscript(false), 1800);
    });
  };

  if (loading) {
    return (
      <div className="sp-panel rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-slate-300 text-xs">
        <Loader2 className="w-6 h-6 animate-spin text-[#d4af68]" />
        <span>Loading Silver Palace Quest &amp; Story Dialogue Archive...</span>
      </div>
    );
  }

  if (loadError || !dataset) {
    return (
      <div className="sp-panel rounded-2xl p-8 text-center text-xs text-rose-300">
        Could not load quest dialogue data ({loadError || 'Unknown error'}).
      </div>
    );
  }

  const qLower = searchQuery.trim().toLowerCase();

  return (
    <div className="space-y-4">
      {/* TOP FILTER & SEARCH BAR */}
      <section className="sp-panel rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#d4af68]/18 border border-[#d4af68]/45 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-4 h-4 text-[#f3d99d]" />
            </div>
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold text-[#f3d99d]">
                Story &amp; Quest Dialogue Reader
              </h2>
              <p className="text-[11px] text-slate-400 font-mono-num">
                {dataset.stats.quests} Quests · {dataset.stats.scenes.toLocaleString()} Scenes ·{' '}
                {dataset.stats.lines.toLocaleString()} Spoken Lines · {dataset.stats.speakers} Speakers
              </p>
            </div>
          </div>

          {/* Right Controls: Detective Gender + Spoiler Toggle */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-1 bg-[#0a0d14] p-0.5 rounded-lg border border-white/10">
              <span className="px-2 text-[10.5px] text-slate-400">Detective:</span>
              {(['M', 'F'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGender(g)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition ${
                    gender === g
                      ? 'bg-[#d4af68]/25 text-[#f3d99d]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {g === 'M' ? 'Male' : 'Female'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSpoilersRevealed((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                spoilersRevealed
                  ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/40'
                  : 'bg-amber-500/18 text-amber-200 border-amber-400/45'
              }`}
            >
              {spoilersRevealed ? (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Spoilers Shown</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Spoilers Hidden</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Search Input + Quest Type Filter Pills */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search quest title, speaker (e.g. Lorin, Red Rose, Alf), or any spoken quote..."
              className="sp-input w-full pl-8 pr-8 py-2 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setTypeFilter('ALL')}
            className={`px-2.5 py-1 rounded-lg border font-semibold transition ${
              typeFilter === 'ALL'
                ? 'bg-[#d4af68]/22 text-[#f3d99d] border-[#d4af68]/50'
                : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 border-white/10'
            }`}
          >
            All ({dataset.quests.length})
          </button>
          {Array.from(typeCounts.entries()).map(([tname, cnt]) => (
            <button
              key={tname}
              type="button"
              onClick={() => setTypeFilter(tname)}
              className={`px-2.5 py-1 rounded-lg border font-semibold transition ${
                typeFilter === tname
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border-[#d4af68]/50'
                  : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 border-white/10'
              }`}
            >
              {tname} ({cnt})
            </button>
          ))}
        </div>
      </section>

      {/* MAIN TWO-COLUMN READER: QUEST LIST (LEFT) + TRANSCRIPT PANE (RIGHT) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Quest List */}
        <aside className="lg:col-span-4 sp-panel rounded-2xl p-2.5 max-h-[75vh] overflow-y-auto space-y-1.5">
          {filteredQuests.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No quests or spoken lines match &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            filteredQuests.map(({ quest, matchLines }) => {
              const active = activeQuest?.id === quest.id;
              const badgeCls =
                QUEST_TYPE_BADGE[quest.type] ?? 'bg-white/10 text-slate-300 border-white/15';
              return (
                <button
                  key={quest.id}
                  type="button"
                  onClick={() => handleSelectQuest(quest.id)}
                  className={`w-full text-left rounded-xl p-2.5 border transition ${
                    active
                      ? 'bg-[#d4af68]/16 border-[#d4af68]/55 shadow'
                      : 'bg-[#0a0d14]/70 border-white/8 hover:border-white/20 hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${badgeCls}`}
                    >
                      {quest.type}
                    </span>
                    <span className="text-[10px] font-mono-num text-slate-400">
                      #{quest.id} · {quest.lineCount} lines
                    </span>
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-white mt-1 leading-snug">
                    {quest.title}
                  </div>
                  {(quest.subtitle && quest.subtitle !== quest.title
                    ? quest.subtitle
                    : quest.scenes.find((s) => s.step)?.step) && (
                    <div className="text-[10.5px] text-slate-400 truncate mt-0.5">
                      {resolveGenderText(
                        quest.subtitle && quest.subtitle !== quest.title
                          ? quest.subtitle
                          : quest.scenes.find((s) => s.step)?.step || '',
                        gender
                      )}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-slate-500">
                    <span className="truncate">
                      {quest.speakers.slice(0, 4).join(', ')}
                    </span>
                    {matchLines > 0 && (
                      <span className="shrink-0 px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-200 border border-sky-400/35 font-mono-num">
                        {matchLines} hit{matchLines === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Active Quest Transcript Pane */}
        <section className="lg:col-span-8 sp-panel rounded-2xl overflow-hidden">
          {!activeQuest ? (
            <div className="p-10 text-center text-xs text-slate-400">
              Select a quest on the left to read its spoken script.
            </div>
          ) : (
            <>
              {/* Quest Header */}
              <div className="p-4 sm:p-5 border-b border-white/8 bg-white/[0.02] space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${
                          QUEST_TYPE_BADGE[activeQuest.type] ??
                          'bg-white/10 text-slate-300 border-white/15'
                        }`}
                      >
                        {activeQuest.type}
                      </span>
                      <span className="text-[10.5px] font-mono-num text-slate-400">
                        Quest #{activeQuest.id} · {activeQuest.scenes.length} scenes ·{' '}
                        {activeQuest.lineCount} lines
                      </span>
                    </div>
                    <h3 className="font-display text-lg sm:text-xl font-bold text-[#f3d99d] mt-1">
                      {activeQuest.title}
                    </h3>
                    {activeQuest.subtitle && activeQuest.subtitle !== activeQuest.title && (
                      <p className="text-xs text-slate-300 mt-0.5">{activeQuest.subtitle}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyTranscript}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-xs text-slate-200 font-medium transition"
                    >
                      {copiedTranscript ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                          <span className="text-emerald-200">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Script</span>
                        </>
                      )}
                    </button>
                    {onShareQuest && (
                      <button
                        type="button"
                        onClick={() => {
                          onShareQuest(activeQuest.id, activeQuest.title);
                          setCopiedShare(true);
                          window.setTimeout(() => setCopiedShare(false), 1800);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#d4af68]/18 hover:bg-[#d4af68]/30 border border-[#d4af68]/45 text-xs text-[#f3d99d] font-semibold transition"
                      >
                        {copiedShare ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-300" />
                            <span>Link Copied</span>
                          </>
                        ) : (
                          <>
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Share</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {activeQuest.desc && (
                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {resolveGenderText(activeQuest.desc, gender)}
                  </p>
                )}

                {/* Clickable Speaker Cast Chips */}
                {activeQuest.speakers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10.5px] uppercase tracking-wider text-slate-500 font-semibold mr-1">
                      Cast Filter:
                    </span>
                    <button
                      type="button"
                      onClick={() => setSpeakerFilter(null)}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition ${
                        speakerFilter === null
                          ? 'bg-[#d4af68]/22 text-[#f3d99d] border-[#d4af68]/50'
                          : 'bg-white/[0.04] text-slate-400 border-white/10 hover:text-slate-200'
                      }`}
                    >
                      All Speakers
                    </button>
                    {activeQuest.speakers.map((sp) => {
                      const active = speakerFilter === sp;
                      const color = hashSpeakerColor(sp);
                      return (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setSpeakerFilter(active ? null : sp)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border transition ${
                            active
                              ? 'bg-white/15 text-white border-white/40'
                              : 'bg-white/[0.03] text-slate-300 border-white/10 hover:border-white/25'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: color }}
                          />
                          <span>{sp}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Spoiler Shield Gate or Full Dialogue Script */}
              {!spoilersRevealed ? (
                <div className="p-10 sm:p-14 flex flex-col items-center justify-center text-center space-y-3 bg-[#090c13]/90">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/45 flex items-center justify-center text-amber-300">
                    <ShieldAlert className="w-6 h-6" />
                  </div>
                  <h4 className="font-display text-base font-bold text-[#f3d99d]">
                    Story Spoilers Protected
                  </h4>
                  <p className="text-xs text-slate-400 max-w-md leading-relaxed">
                    This quest transcript contains full unedited in-game dialogue, character plot
                    reveals, and story choices for{' '}
                    <strong className="text-slate-200">{activeQuest.title}</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSpoilersRevealed(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#d4af68]/22 hover:bg-[#d4af68]/35 border border-[#d4af68]/55 text-xs font-semibold text-[#f3d99d] transition shadow-lg"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Reveal Quest Dialogue</span>
                  </button>
                </div>
              ) : (
                <div className="p-4 sm:p-5 space-y-5 max-h-[70vh] overflow-y-auto">
                  {activeQuest.scenes.map((scene, sIdx) => {
                    const visibleLines = scene.lines.filter((ln) => {
                      const spName = dataset.speakers[ln[0]]?.[0] ?? 'Narrator';
                      if (speakerFilter && spName !== speakerFilter) return false;
                      return true;
                    });
                    if (visibleLines.length === 0) return null;

                    return (
                      <div key={`${scene.id}_${sIdx}`} className="space-y-2.5">
                        {/* Scene Header */}
                        <div className="flex flex-wrap items-center gap-2 pb-1.5 border-b border-white/10">
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-white/8 text-[#f3d99d] border border-white/12">
                            <BookOpen className="w-3 h-3" />
                            Scene {sIdx + 1} · {scene.kind}
                          </span>
                          {scene.step && (
                            <span className="text-xs text-slate-300 font-medium">
                              {resolveGenderText(scene.step, gender)}
                            </span>
                          )}
                          <span className="ml-auto text-[10px] font-mono-num text-slate-500">
                            {scene.id}
                          </span>
                        </div>

                        {/* Dialogue Lines */}
                        <div className="space-y-2">
                          {visibleLines.map((ln, lIdx) => {
                            const spTuple = dataset.speakers[ln[0]] ?? ['Narrator'];
                            const spName = spTuple[0];
                            const spTitle = spTuple[1] ?? '';
                            const kind = ln[2] ?? 0; // 0=line, 1=choice, 2=narration
                            const branch = ln[3];
                            const renderedText = resolveGenderText(ln[1], gender);
                            const isSearchHit =
                              qLower.length > 0 &&
                              (renderedText.toLowerCase().includes(qLower) ||
                                spName.toLowerCase().includes(qLower));

                            if (kind === 1) {
                              return (
                                <div
                                  key={lIdx}
                                  className={`ml-4 sm:ml-8 rounded-xl px-3 py-2 border text-xs flex items-start gap-2 ${
                                    isSearchHit
                                      ? 'bg-sky-500/18 border-sky-400/50 text-sky-100'
                                      : 'bg-[#d4af68]/10 border-[#d4af68]/35 text-[#f3d99d]'
                                  }`}
                                >
                                  <span className="shrink-0 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#d4af68]/25 text-[#f3d99d] font-mono-num">
                                    Choice {branch ?? ''}
                                  </span>
                                  <span className="leading-relaxed">{renderedText}</span>
                                </div>
                              );
                            }

                            if (kind === 2) {
                              return (
                                <div
                                  key={lIdx}
                                  className={`rounded-xl px-3.5 py-2 text-xs italic text-slate-300 bg-white/[0.03] border border-white/8 text-center ${
                                    isSearchHit ? 'ring-1 ring-sky-400/60' : ''
                                  }`}
                                >
                                  {renderedText}
                                </div>
                              );
                            }

                            const color = hashSpeakerColor(spName);
                            const avatar = charAvatarByName.get(spName.toLowerCase());

                            return (
                              <div
                                key={lIdx}
                                className={`flex items-start gap-2.5 rounded-xl px-3 py-2 border transition ${
                                  branch ? 'ml-4 sm:ml-8' : ''
                                } ${
                                  isSearchHit
                                    ? 'bg-sky-500/14 border-sky-400/45'
                                    : 'bg-[#0b0e16]/80 border-white/[0.06]'
                                }`}
                              >
                                {avatar ? (
                                  <img
                                    src={`./${avatar}`}
                                    alt={spName}
                                    className="w-8 h-8 rounded-lg object-cover object-top border border-white/15 shrink-0 mt-0.5 bg-[#0a0d14]"
                                  />
                                ) : (
                                  <div
                                    className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold bg-[#0a0d14]"
                                    style={{ borderColor: `${color}55`, color }}
                                  >
                                    {spName === 'Detective' ? (
                                      <User className="w-4 h-4" />
                                    ) : (
                                      spName.slice(0, 1).toUpperCase()
                                    )}
                                  </div>
                                )}

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className="text-xs font-bold"
                                      style={{ color }}
                                    >
                                      {spName}
                                    </span>
                                    {spTitle && (
                                      <span className="text-[10px] text-slate-400">
                                        · {spTitle}
                                      </span>
                                    )}
                                    {branch && (
                                      <span className="text-[9.5px] font-mono-num px-1.5 rounded bg-white/6 text-slate-400">
                                        Branch {branch}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs sm:text-[13px] text-slate-100 leading-relaxed mt-0.5 whitespace-pre-line">
                                    {renderedText}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
