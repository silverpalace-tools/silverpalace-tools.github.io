import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  MessageSquareText,
  Pause,
  Play,
  Search,
  Share2,
  ShieldAlert,
  Square,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CharacterDef } from '../types';

/** Compact tuple: [speakerIdx, text, kindCode? (0=line, 1=choice, 2=narration), branch?] */
type CompactDialogueLine = [number, string, number?, number?];

/**
 * Voice cue tuple in milliseconds:
 * - [startMs, durMs] for shared voice lines
 * - [muninStartMs, muninDurMs, huginStartMs, huginDurMs] for MC gender-variant lines
 */
type VoiceCue = [number, number] | [number, number, number, number];

interface QuestScene {
  id: string;
  kind: string;
  step: string;
  lines: CompactDialogueLine[];
  v?: Record<string, VoiceCue>;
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
  voice?: string;
  voiceCount?: number;
}

interface QuestDialogueDataset {
  stats: {
    quests: number;
    scenes: number;
    lines: number;
    speakers: number;
    voicedQuests?: number;
    voicedLines?: number;
    genderVariantLines?: number;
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

interface PlayingTarget {
  questId: number;
  sceneIdx: number;
  lineIdx: number;
  speaker: string;
  startMs: number;
  durMs: number;
  autoPlayScene: boolean;
}

const MC_GENDER_STORAGE_KEY = 'sp_story_mc_gender_v1';
const VOICE_VOLUME_STORAGE_KEY = 'sp_story_voice_vol_v1';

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

function resolveVoiceCue(cue: VoiceCue | undefined, gender: 'M' | 'F'): {
  startMs: number;
  durMs: number;
  hasGenderVariant: boolean;
} | null {
  if (!cue || cue.length < 2) return null;
  if (cue.length >= 4 && gender === 'M') {
    return { startMs: cue[2]!, durMs: cue[3]!, hasGenderVariant: true };
  }
  return { startMs: cue[0], durMs: cue[1], hasGenderVariant: cue.length >= 4 };
}

function formatSec(ms: number): string {
  const s = ms / 1000;
  return s < 10 ? `${s.toFixed(1)}s` : `${Math.round(s)}s`;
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
  const [gender, setGender] = useState<'M' | 'F'>(() => {
    try {
      const saved = localStorage.getItem(MC_GENDER_STORAGE_KEY);
      if (saved === 'M' || saved === 'F') return saved;
    } catch {
      // ignore
    }
    return 'F'; // Munin default; easily toggled to Hugin (M)
  });
  const [spoilersRevealed, setSpoilersRevealed] = useState<boolean>(Boolean(initialQuestId));
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  // Voice playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedVoiceUrlRef = useRef<string | null>(null);
  const playSeqRef = useRef<number>(0);
  const nextTimerRef = useRef<number | null>(null);
  const lineRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const [playing, setPlaying] = useState<PlayingTarget | null>(null);
  const [audioBuffering, setAudioBuffering] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [playProgress, setPlayProgress] = useState<number>(0);
  const [volume, setVolume] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem(VOICE_VOLUME_STORAGE_KEY));
      if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
    } catch {
      // ignore
    }
    return 0.85;
  });
  const [muted, setMuted] = useState(false);

  // Persist MC preference & volume
  useEffect(() => {
    try {
      localStorage.setItem(MC_GENDER_STORAGE_KEY, gender);
    } catch {
      // ignore
    }
  }, [gender]);

  useEffect(() => {
    try {
      localStorage.setItem(VOICE_VOLUME_STORAGE_KEY, String(volume));
    } catch {
      // ignore
    }
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  // Lazy-fetch public/data/questDialogues.json only when Story tab is opened
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    const base = import.meta.env.BASE_URL || './';
    fetch(`${base}data/questDialogues.json?v=${__BUILD_ID__}`)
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

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      if (nextTimerRef.current != null) window.clearTimeout(nextTimerRef.current);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
        audioRef.current = null;
      }
    };
  }, []);

  // Sync external deep-link quest ID
  useEffect(() => {
    if (initialQuestId != null) {
      setSelectedQuestId(initialQuestId);
      setSpoilersRevealed(true);
    }
  }, [initialQuestId]);

  // Match speaker names to playable character portraits + grab Hugin (1002) & Munin (1001) icons
  const { charAvatarByName, muninIcon, huginIcon } = useMemo(() => {
    const map = new Map<string, string>();
    let mIcon: string | null = null;
    let hIcon: string | null = null;
    for (const c of characters) {
      if (!c.headIcon) continue;
      if (c.id === 1001) mIcon = c.headIcon;
      if (c.id === 1002) hIcon = c.headIcon;
      map.set(c.name.toLowerCase(), c.headIcon);
      if (c.code) map.set(c.code.toLowerCase(), c.headIcon);
      if (c.id === 1501) map.set('ashley', c.headIcon);
      if (c.id === 1504) map.set('rosy', c.headIcon);
      if (c.id === 1505) map.set('cynthia', c.headIcon);
      if (c.id === 1009) map.set('lisa', c.headIcon);
      if (c.id === 1014) map.set('faessy', c.headIcon);
      if (c.id === 1016) map.set('guna', c.headIcon);
    }
    return { charAvatarByName: map, muninIcon: mIcon, huginIcon: hIcon };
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

  const stopVoice = useCallback(() => {
    playSeqRef.current += 1;
    if (nextTimerRef.current != null) {
      window.clearTimeout(nextTimerRef.current);
      nextTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setPlaying(null);
    setAudioBuffering(false);
    setPlayProgress(0);
  }, []);

  // Stop voice when switching quests or hiding spoilers
  useEffect(() => {
    stopVoice();
    setAudioError(null);
  }, [activeQuest?.id, spoilersRevealed, stopVoice]);

  const playVoiceLine = useCallback(
    async (
      quest: QuestDialogueEntry,
      sceneIdx: number,
      lineIdx: number,
      autoPlayScene: boolean,
      overrideGender?: 'M' | 'F'
    ) => {
      if (!dataset || !quest.voice) return;
      const scene = quest.scenes[sceneIdx];
      const cue = scene?.v?.[String(lineIdx)];
      const useGender = overrideGender ?? gender;
      const resolved = resolveVoiceCue(cue, useGender);
      if (!resolved) return;

      const ln = scene.lines[lineIdx];
      const spName = dataset.speakers[ln?.[0] ?? 0]?.[0] ?? 'Narrator';

      const mySeq = ++playSeqRef.current;
      if (nextTimerRef.current != null) {
        window.clearTimeout(nextTimerRef.current);
        nextTimerRef.current = null;
      }

      setAudioError(null);
      setPlayProgress(0);
      setPlaying({
        questId: quest.id,
        sceneIdx,
        lineIdx,
        speaker: spName,
        startMs: resolved.startMs,
        durMs: resolved.durMs,
        autoPlayScene,
      });

      if (autoPlayScene) {
        const el = lineRefs.current.get(`${sceneIdx}:${lineIdx}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      const base = import.meta.env.BASE_URL || './';
      const voiceUrl = `${base}${quest.voice}`;

      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.preload = 'auto';
      }
      const audio = audioRef.current;
      audio.volume = muted ? 0 : volume;

      try {
        if (loadedVoiceUrlRef.current !== voiceUrl) {
          setAudioBuffering(true);
          audio.pause();
          audio.src = voiceUrl;
          loadedVoiceUrlRef.current = voiceUrl;
          await new Promise<void>((resolve, reject) => {
            const onReady = () => {
              cleanup();
              resolve();
            };
            const onErr = () => {
              cleanup();
              reject(new Error('Could not load voice audio'));
            };
            const cleanup = () => {
              audio.removeEventListener('loadedmetadata', onReady);
              audio.removeEventListener('canplay', onReady);
              audio.removeEventListener('error', onErr);
            };
            if (audio.readyState >= 1) {
              resolve();
              return;
            }
            audio.addEventListener('loadedmetadata', onReady);
            audio.addEventListener('canplay', onReady);
            audio.addEventListener('error', onErr);
            audio.load();
          });
          if (playSeqRef.current !== mySeq) return;
        }

        // Seek slightly into the 150ms pre-silence buffer to avoid AAC frame clipping
        const seekSec = Math.max(0, (resolved.startMs - 30) / 1000);
        audio.currentTime = seekSec;
        setAudioBuffering(false);
        await audio.play();
      } catch (err) {
        if (playSeqRef.current !== mySeq) return;
        setAudioBuffering(false);
        setPlaying(null);
        setAudioError(err instanceof Error ? err.message : 'Audio playback blocked');
      }
    },
    [dataset, gender, muted, volume]
  );

  // Monitor audio currentTime to stop cleanly at cue end and advance in Auto-Play mode
  useEffect(() => {
    if (!playing || !activeQuest || !dataset) return;
    const stopSec = (playing.startMs + playing.durMs + 60) / 1000;
    const startSec = playing.startMs / 1000;
    const durSec = Math.max(0.1, playing.durMs / 1000);

    const tick = window.setInterval(() => {
      const audio = audioRef.current;
      if (!audio) return;
      const t = audio.currentTime;
      const pct = Math.max(0, Math.min(1, (t - startSec) / durSec));
      setPlayProgress(pct);

      if (t >= stopSec || audio.ended) {
        audio.pause();
        setPlayProgress(1);
        window.clearInterval(tick);

        if (playing.autoPlayScene) {
          const sc = activeQuest.scenes[playing.sceneIdx];
          let nextLineIdx: number | null = null;
          if (sc?.v) {
            for (let i = playing.lineIdx + 1; i < sc.lines.length; i++) {
              const spName = dataset.speakers[sc.lines[i][0]]?.[0] ?? 'Narrator';
              if (speakerFilter && spName !== speakerFilter) continue;
              if (sc.v[String(i)]) {
                nextLineIdx = i;
                break;
              }
            }
          }
          if (nextLineIdx != null) {
            const targetIdx = nextLineIdx;
            nextTimerRef.current = window.setTimeout(() => {
              playVoiceLine(activeQuest, playing.sceneIdx, targetIdx, true);
            }, 350);
          } else {
            setPlaying(null);
            setPlayProgress(0);
          }
        } else {
          setPlaying(null);
          setPlayProgress(0);
        }
      }
    }, 30);

    return () => window.clearInterval(tick);
  }, [playing, activeQuest, dataset, speakerFilter, playVoiceLine]);

  // If user switches Hugin <-> Munin while a gender-variant line is playing, switch voice immediately!
  const handleSwitchGender = (nextGender: 'M' | 'F') => {
    setGender(nextGender);
    if (playing && activeQuest && playing.questId === activeQuest.id) {
      const cue = activeQuest.scenes[playing.sceneIdx]?.v?.[String(playing.lineIdx)];
      if (cue && cue.length >= 4) {
        playVoiceLine(activeQuest, playing.sceneIdx, playing.lineIdx, playing.autoPlayScene, nextGender);
      }
    }
  };

  const handlePlayScene = (sceneIdx: number) => {
    if (!activeQuest || !dataset) return;
    if (playing && playing.sceneIdx === sceneIdx && playing.autoPlayScene) {
      stopVoice();
      return;
    }
    const sc = activeQuest.scenes[sceneIdx];
    if (!sc?.v) return;
    for (let i = 0; i < sc.lines.length; i++) {
      const spName = dataset.speakers[sc.lines[i][0]]?.[0] ?? 'Narrator';
      if (speakerFilter && spName !== speakerFilter) continue;
      if (sc.v[String(i)]) {
        playVoiceLine(activeQuest, sceneIdx, i, true);
        return;
      }
    }
  };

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
                {dataset.stats.lines.toLocaleString()} Lines
                {dataset.stats.voicedLines ? (
                  <span className="text-[#e6c88a]">
                    {' '}
                    · {dataset.stats.voicedLines.toLocaleString()} EN Voiced
                  </span>
                ) : null}
              </p>
            </div>
          </div>

          {/* Right Controls: Detective MC (Munin / Hugin) Switch + Spoiler Toggle */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div
              className="inline-flex items-center gap-1 bg-[#0a0d14] p-0.5 rounded-lg border border-white/10"
              title="Switch Detective MC text pronouns & English voice actor (Munin / Hugin)"
            >
              <span className="px-2 text-[10.5px] text-slate-400 hidden sm:inline">MC Voice:</span>
              <button
                type="button"
                onClick={() => handleSwitchGender('F')}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold transition ${
                  gender === 'F'
                    ? 'bg-[#d4af68]/25 text-[#f3d99d] border border-[#d4af68]/45'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {muninIcon && (
                  <img
                    src={`./${muninIcon}`}
                    alt=""
                    className="w-4 h-4 rounded-full object-cover object-top border border-white/20"
                  />
                )}
                <span>Munin</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchGender('M')}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold transition ${
                  gender === 'M'
                    ? 'bg-[#d4af68]/25 text-[#f3d99d] border border-[#d4af68]/45'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {huginIcon && (
                  <img
                    src={`./${huginIcon}`}
                    alt=""
                    className="w-4 h-4 rounded-full object-cover object-top border border-white/20"
                  />
                )}
                <span>Hugin</span>
              </button>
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
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-mono-num text-slate-400">
                      {quest.voiceCount ? (
                        <span
                          title={`${quest.voiceCount} English voiced lines`}
                          className="inline-flex items-center gap-0.5 text-[#e6c88a]"
                        >
                          <Volume2 className="w-3 h-3" />
                        </span>
                      ) : null}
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
                      {activeQuest.voiceCount ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono-num font-semibold bg-[#d4af68]/15 text-[#f3d99d] border border-[#d4af68]/40">
                          <Volume2 className="w-3 h-3" />
                          {activeQuest.voiceCount} EN Voiced
                        </span>
                      ) : null}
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

                {/* Voice Control Strip (when quest has audio & spoilers revealed) */}
                {spoilersRevealed && activeQuest.voice && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-black/30 border border-[#d4af68]/25 px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {playing ? (
                        <>
                          <button
                            type="button"
                            onClick={stopVoice}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/45 text-[11px] font-semibold text-rose-200 transition shrink-0"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop</span>
                          </button>
                          <div className="text-[11px] text-slate-200 truncate">
                            {audioBuffering ? (
                              <span className="inline-flex items-center gap-1.5 text-[#f3d99d]">
                                <Loader2 className="w-3 h-3 animate-spin" /> Loading quest audio...
                              </span>
                            ) : (
                              <span>
                                <span className="text-[#f3d99d] font-semibold">
                                  {playing.speaker}
                                </span>{' '}
                                <span className="text-slate-400 font-mono-num">
                                  ({formatSec(playing.durMs)}
                                  {playing.autoPlayScene ? ' · Auto-Play' : ''})
                                </span>
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                          <Volume2 className="w-3.5 h-3.5 text-[#d4af68] shrink-0" />
                          <span>
                            Click <strong className="text-slate-200">Play</strong> on any voiced
                            line or scene · Active MC:{' '}
                            <strong className="text-[#f3d99d]">
                              {gender === 'M' ? 'Hugin' : 'Munin'}
                            </strong>
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        title={muted ? 'Unmute' : 'Mute'}
                        className="p-1 rounded-md text-slate-300 hover:text-[#f3d99d] hover:bg-white/10 transition"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="w-3.5 h-3.5 text-rose-300" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setVolume(v);
                          if (v > 0 && muted) setMuted(false);
                        }}
                        aria-label="Voice volume"
                        className="w-20 accent-[#d4af68] cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                {audioError && (
                  <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-400/30 rounded-lg px-3 py-1.5">
                    Voice playback error: {audioError}
                  </div>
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
                    const indexedLines = scene.lines
                      .map((ln, idx) => ({ ln, idx }))
                      .filter(({ ln }) => {
                        const spName = dataset.speakers[ln[0]]?.[0] ?? 'Narrator';
                        if (speakerFilter && spName !== speakerFilter) return false;
                        return true;
                      });
                    if (indexedLines.length === 0) return null;

                    const sceneHasVoice =
                      Boolean(activeQuest.voice && scene.v) &&
                      indexedLines.some(({ idx }) => Boolean(scene.v?.[String(idx)]));
                    const isPlayingThisScene =
                      Boolean(playing && playing.sceneIdx === sIdx && playing.autoPlayScene);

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
                          <div className="ml-auto flex items-center gap-2">
                            {sceneHasVoice && (
                              <button
                                type="button"
                                onClick={() => handlePlayScene(sIdx)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold border transition ${
                                  isPlayingThisScene
                                    ? 'bg-rose-500/20 text-rose-200 border-rose-400/45 hover:bg-rose-500/30'
                                    : 'bg-[#d4af68]/16 text-[#f3d99d] border-[#d4af68]/40 hover:bg-[#d4af68]/28'
                                }`}
                              >
                                {isPlayingThisScene ? (
                                  <>
                                    <Pause className="w-3 h-3" />
                                    <span>Stop Scene</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="w-3 h-3 fill-current" />
                                    <span>Play Scene</span>
                                  </>
                                )}
                              </button>
                            )}
                            <span className="text-[10px] font-mono-num text-slate-500">
                              {scene.id}
                            </span>
                          </div>
                        </div>

                        {/* Dialogue Lines */}
                        <div className="space-y-2">
                          {indexedLines.map(({ ln, idx: origIdx }) => {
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

                            const cueInfo = activeQuest.voice
                              ? resolveVoiceCue(scene.v?.[String(origIdx)], gender)
                              : null;
                            const isThisPlaying =
                              playing?.questId === activeQuest.id &&
                              playing.sceneIdx === sIdx &&
                              playing.lineIdx === origIdx;

                            const handleToggleLinePlay = () => {
                              if (!cueInfo) return;
                              if (isThisPlaying) {
                                stopVoice();
                              } else {
                                playVoiceLine(activeQuest, sIdx, origIdx, false);
                              }
                            };

                            if (kind === 1) {
                              return (
                                <div
                                  key={origIdx}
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
                                  key={origIdx}
                                  ref={(el) => {
                                    const k = `${sIdx}:${origIdx}`;
                                    if (el) lineRefs.current.set(k, el);
                                    else lineRefs.current.delete(k);
                                  }}
                                  className={`relative overflow-hidden rounded-xl px-3.5 py-2 text-xs italic border transition flex items-center justify-between gap-2.5 ${
                                    isThisPlaying
                                      ? 'bg-[#d4af68]/14 border-[#d4af68]/65 text-[#fff4d4]'
                                      : 'text-slate-300 bg-white/[0.03] border-white/8'
                                  } ${isSearchHit ? 'ring-1 ring-sky-400/60' : ''}`}
                                >
                                  <span className="flex-1 text-center">{renderedText}</span>
                                  {cueInfo && (
                                    <button
                                      type="button"
                                      onClick={handleToggleLinePlay}
                                      title={
                                        isThisPlaying
                                          ? 'Stop voice line'
                                          : `Play voice (${formatSec(cueInfo.durMs)})`
                                      }
                                      className={`not-italic shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-mono-num font-semibold border transition ${
                                        isThisPlaying
                                          ? 'bg-[#d4af68]/30 text-[#fff3d2] border-[#f3d99d]/70'
                                          : 'bg-white/[0.05] hover:bg-[#d4af68]/20 text-slate-300 hover:text-[#f3d99d] border-white/10 hover:border-[#d4af68]/45'
                                      }`}
                                    >
                                      {isThisPlaying && audioBuffering ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : isThisPlaying ? (
                                        <Square className="w-2.5 h-2.5 fill-current" />
                                      ) : (
                                        <Play className="w-2.5 h-2.5 fill-current" />
                                      )}
                                      <span>{formatSec(cueInfo.durMs)}</span>
                                    </button>
                                  )}
                                  {isThisPlaying && (
                                    <span
                                      aria-hidden="true"
                                      className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-[#f3d99d] transition-[width] duration-75"
                                      style={{ width: `${Math.round(playProgress * 100)}%` }}
                                    />
                                  )}
                                </div>
                              );
                            }

                            const color = hashSpeakerColor(spName);
                            const avatar =
                              spName === 'Detective'
                                ? (gender === 'M' ? huginIcon : muninIcon) ?? undefined
                                : charAvatarByName.get(spName.toLowerCase());

                            return (
                              <div
                                key={origIdx}
                                ref={(el) => {
                                  const k = `${sIdx}:${origIdx}`;
                                  if (el) lineRefs.current.set(k, el);
                                  else lineRefs.current.delete(k);
                                }}
                                className={`relative overflow-hidden flex items-start gap-2.5 rounded-xl px-3 py-2 border transition ${
                                  branch ? 'ml-4 sm:ml-8' : ''
                                } ${
                                  isThisPlaying
                                    ? 'bg-[#d4af68]/14 border-[#d4af68]/70 shadow-[0_0_20px_rgba(212,175,104,0.14)]'
                                    : isSearchHit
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
                                      {spName === 'Detective'
                                        ? `Detective (${gender === 'M' ? 'Hugin' : 'Munin'})`
                                        : spName}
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
                                    {cueInfo?.hasGenderVariant && (
                                      <span
                                        title="Has both Munin and Hugin English voice recordings"
                                        className="text-[9px] font-mono-num px-1.5 py-0.2 rounded bg-purple-500/18 text-purple-200 border border-purple-400/35"
                                      >
                                        {gender === 'M' ? 'Hugin VO' : 'Munin VO'}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs sm:text-[13px] text-slate-100 leading-relaxed mt-0.5 whitespace-pre-line">
                                    {renderedText}
                                  </p>
                                </div>

                                {cueInfo && (
                                  <button
                                    type="button"
                                    onClick={handleToggleLinePlay}
                                    title={
                                      isThisPlaying
                                        ? 'Stop voice line'
                                        : `Play English voice (${formatSec(cueInfo.durMs)})`
                                    }
                                    className={`shrink-0 mt-0.5 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-mono-num font-semibold border transition ${
                                      isThisPlaying
                                        ? 'bg-[#d4af68]/30 text-[#fff3d2] border-[#f3d99d]/75'
                                        : 'bg-white/[0.04] hover:bg-[#d4af68]/20 text-slate-300 hover:text-[#f3d99d] border-white/10 hover:border-[#d4af68]/45'
                                    }`}
                                  >
                                    {isThisPlaying && audioBuffering ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : isThisPlaying ? (
                                      <Square className="w-2.5 h-2.5 fill-current" />
                                    ) : (
                                      <Play className="w-2.5 h-2.5 fill-current" />
                                    )}
                                    <span>{formatSec(cueInfo.durMs)}</span>
                                  </button>
                                )}

                                {isThisPlaying && (
                                  <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-[#f3d99d] transition-[width] duration-75"
                                    style={{ width: `${Math.round(playProgress * 100)}%` }}
                                  />
                                )}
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
