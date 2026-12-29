import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  ShoppingBag,
  Shuffle,
  Spade,
  Sparkles,
  Trash2,
  Trophy,
  Wand2,
  X,
} from 'lucide-react';
import {
  evaluateShopOffers,
  findBestDiscard,
  findBestJokerOrder,
  findBestPlays,
  getJokerDef,
  getMaxJokerSlots,
  makeDefaultHandLevels,
  RANK_LABELS,
  SCARLET_GAMBIT_DATA,
  type CardRank,
  type EditionType,
  type EnhancementType,
  type SGCard,
  type SGEquippedJoker,
  type SGRunState,
  type SGShopOffer,
  type SuitId,
} from '../engine/scarletGambit';
import { IconDropdown, type IconDropdownOption } from './IconDropdown';

type GambitSubTab = 'play' | 'shop' | 'levels';

const RANKS: CardRank[] = [1, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];

const InsiderInfoIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => {
  const src = SCARLET_GAMBIT_DATA.insiderInfoIcon;
  if (!src) return null;
  return (
    <img
      src={`./${src}`}
      alt="Insider Info"
      className={`${className} object-contain shrink-0`}
    />
  );
};

function qualityTone(q: number): 'slate' | 'emerald' | 'sky' | 'violet' | 'gold' {
  if (q >= 4) return 'gold';
  if (q === 3) return 'violet';
  if (q === 2) return 'sky';
  return 'slate';
}

function verdictStyle(v: 'MUST BUY' | 'STRONG BUY' | 'SITUATIONAL' | 'SKIP'): string {
  if (v === 'MUST BUY') return 'bg-amber-400/22 text-amber-200 border-amber-400/55';
  if (v === 'STRONG BUY') return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45';
  if (v === 'SITUATIONAL') return 'bg-sky-500/18 text-sky-200 border-sky-400/40';
  return 'bg-slate-600/20 text-slate-400 border-slate-500/35';
}

function makeSampleHand(): SGCard[] {
  return [
    { uid: 's1', suit: 2, rank: 13, enhancement: 0, edition: 0 },
    { uid: 's2', suit: 2, rank: 12, enhancement: 0, edition: 0 },
    { uid: 's3', suit: 2, rank: 10, enhancement: 2, edition: 0 },
    { uid: 's4', suit: 2, rank: 7, enhancement: 0, edition: 0 },
    { uid: 's5', suit: 2, rank: 4, enhancement: 0, edition: 0 },
    { uid: 's6', suit: 1, rank: 13, enhancement: 0, edition: 0 },
    { uid: 's7', suit: 3, rank: 12, enhancement: 5, edition: 0 },
    { uid: 's8', suit: 4, rank: 5, enhancement: 0, edition: 0 },
  ];
}

export const ScarletGambitView: React.FC = () => {
  const [subTab, setSubTab] = useState<GambitSubTab>('play');
  const [characterId, setCharacterId] = useState<number>(SCARLET_GAMBIT_DATA.characters[0]?.id ?? 1);
  const [stageId, setStageId] = useState<number>(SCARLET_GAMBIT_DATA.stages[0]?.id ?? 1);
  const [roundIdx, setRoundIdx] = useState<number>(1);
  const [targetScore, setTargetScore] = useState<number>(
    SCARLET_GAMBIT_DATA.stages[0]?.rounds[0]?.goal ?? 300
  );
  const [currentScore, setCurrentScore] = useState<number>(0);
  const [handsRemaining, setHandsRemaining] = useState<number>(4);
  const [discardsRemaining, setDiscardsRemaining] = useState<number>(4);
  const [money, setMoney] = useState<number>(10);
  const [useExpectedLucky, setUseExpectedLucky] = useState<boolean>(true);
  const [handLevels, setHandLevels] = useState<Record<number, number>>(() => makeDefaultHandLevels());
  const [hand, setHand] = useState<SGCard[]>(() => makeSampleHand());
  const [editingCardUid, setEditingCardUid] = useState<string | null>(null);
  const [jokers, setJokers] = useState<SGEquippedJoker[]>([
    { uid: 'init_j1', jokerId: 2, edition: 0, stacks: 0 }, // Bloodrose Crown
    { uid: 'init_j2', jokerId: 19, edition: 0, stacks: 0 }, // Family Ties
  ]);
  const [addJokerId, setAddJokerId] = useState<number | null>(null);
  const [expandedPlayIdx, setExpandedPlayIdx] = useState<number | null>(0);

  // Shop offers state
  const [shopOffers, setShopOffers] = useState<SGShopOffer[]>([]);
  const [shopPickKind, setShopPickKind] = useState<'joker' | 'planet' | 'tarot'>('joker');
  const [shopPickId, setShopPickId] = useState<number | null>(null);
  const [shopPickEdition, setShopPickEdition] = useState<EditionType>(0);

  const selectedCharacter = useMemo(
    () => SCARLET_GAMBIT_DATA.characters.find((c) => c.id === characterId) ?? SCARLET_GAMBIT_DATA.characters[0],
    [characterId]
  );

  const opponentStages = useMemo(() => {
    const filtered = SCARLET_GAMBIT_DATA.stages.filter(
      (s) => (s.characterId ?? 1) === characterId
    );
    return filtered.length > 0 ? filtered : SCARLET_GAMBIT_DATA.stages;
  }, [characterId]);

  const selectedStage = useMemo(
    () => opponentStages.find((s) => s.id === stageId) ?? opponentStages[0],
    [opponentStages, stageId]
  );

  const handleSelectOpponent = (newCharId: number) => {
    setCharacterId(newCharId);
    const stagesForChar = SCARLET_GAMBIT_DATA.stages.filter(
      (s) => (s.characterId ?? 1) === newCharId
    );
    const firstStage = stagesForChar[0];
    if (firstStage) {
      setStageId(firstStage.id);
      const r1 = firstStage.rounds[0];
      if (r1) {
        setRoundIdx(r1.round);
        setTargetScore(r1.goal);
      }
    }
  };

  const runState: SGRunState = useMemo(
    () => ({
      characterId,
      hand,
      jokers,
      handLevels,
      handsRemaining,
      discardsRemaining,
      money,
      currentScore,
      targetScore,
      useExpectedLucky,
    }),
    [
      characterId,
      hand,
      jokers,
      handLevels,
      handsRemaining,
      discardsRemaining,
      money,
      currentScore,
      targetScore,
      useExpectedLucky,
    ]
  );

  const maxSlots = useMemo(() => getMaxJokerSlots(runState), [runState]);
  const bestPlays = useMemo(() => findBestPlays(runState, 5), [runState]);
  const topPlay = bestPlays[0] ?? null;

  const reorderSuggestion = useMemo(
    () => (topPlay ? findBestJokerOrder(runState, topPlay.playedCards) : null),
    [runState, topPlay]
  );

  const discardAdvice = useMemo(() => findBestDiscard(runState), [runState]);
  const shopAdvice = useMemo(
    () => evaluateShopOffers(runState, shopOffers),
    [runState, shopOffers]
  );

  // IconDropdown options
  const jokerOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      SCARLET_GAMBIT_DATA.jokers.map((j) => ({
        value: j.id,
        label: j.name,
        sublabel: j.desc,
        icon: j.icon,
        badge: `$${j.buyPrices[0] ?? 5}`,
        badgeTone: qualityTone(j.quality),
        keywords: `${j.enumName} ${j.desc}`,
      })),
    []
  );

  const planetOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      SCARLET_GAMBIT_DATA.planets.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: p.desc,
        icon: p.icon,
        badge: `$${p.buyPrice}`,
        badgeTone: 'sky',
      })),
    []
  );

  const tarotOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      SCARLET_GAMBIT_DATA.tarots.map((t) => ({
        value: t.id,
        label: t.name,
        sublabel: t.desc,
        icon: t.icon,
        badge: `$${t.buyPrice}`,
        badgeTone: 'violet',
      })),
    []
  );

  const addCardToHand = (suit: SuitId, rank: CardRank) => {
    if (hand.length >= 12) return;
    const uid = `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setHand((prev) => [...prev, { uid, suit, rank, enhancement: 0, edition: 0 }]);
  };

  const removeCard = (uid: string) => {
    setHand((prev) => prev.filter((c) => c.uid !== uid));
    if (editingCardUid === uid) setEditingCardUid(null);
  };

  const updateCard = (uid: string, patch: Partial<SGCard>) => {
    setHand((prev) => prev.map((c) => (c.uid === uid ? { ...c, ...patch } : c)));
  };

  const addEquippedJoker = (jokerId: number | null) => {
    if (!jokerId) return;
    setJokers((prev) => [
      ...prev,
      {
        uid: `j_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        jokerId,
        edition: 0,
        stacks: 0,
      },
    ]);
    setAddJokerId(null);
  };

  const moveJoker = (idx: number, delta: number) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= jokers.length) return;
    setJokers((prev) => {
      const copy = [...prev];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      return copy;
    });
  };

  const applyOptimalJokerOrder = () => {
    if (!reorderSuggestion?.improved) return;
    const byUid = new Map(jokers.map((j) => [j.uid, j]));
    const reordered = reorderSuggestion.bestOrderUids
      .map((u) => byUid.get(u))
      .filter((x): x is SGEquippedJoker => !!x);
    if (reordered.length === jokers.length) {
      setJokers(reordered);
    }
  };

  const handleAddShopOffer = () => {
    if (!shopPickId) return;
    let price = 4;
    if (shopPickKind === 'joker') {
      const d = getJokerDef(shopPickId);
      price = d?.buyPrices[shopPickEdition] ?? d?.buyPrices[0] ?? 5;
    } else if (shopPickKind === 'planet') {
      price = SCARLET_GAMBIT_DATA.planets.find((p) => p.id === shopPickId)?.buyPrice ?? 3;
    } else {
      price = SCARLET_GAMBIT_DATA.tarots.find((t) => t.id === shopPickId)?.buyPrice ?? 3;
    }
    setShopOffers((prev) => [
      ...prev,
      {
        uid: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        kind: shopPickKind,
        itemId: shopPickId,
        edition: shopPickKind === 'joker' ? shopPickEdition : 0,
        price,
      },
    ]);
    setShopPickId(null);
  };

  const handleApplyShopOffer = (offer: SGShopOffer) => {
    if (offer.kind === 'joker') {
      setJokers((prev) => [
        ...prev,
        {
          uid: `bought_${Date.now()}`,
          jokerId: offer.itemId,
          edition: offer.edition ?? 0,
          stacks: 0,
        },
      ]);
      setMoney((m) => Math.max(0, m - offer.price));
    } else if (offer.kind === 'planet') {
      const p = SCARLET_GAMBIT_DATA.planets.find((x) => x.id === offer.itemId);
      if (p) {
        setHandLevels((prev) => ({ ...prev, [p.handType]: (prev[p.handType] ?? 1) + 1 }));
        setMoney((m) => Math.max(0, m - offer.price));
      }
    } else if (offer.kind === 'tarot') {
      setMoney((m) => Math.max(0, m - offer.price));
    }
    setShopOffers((prev) => prev.filter((o) => o.uid !== offer.uid));
  };

  const editingCard = hand.find((c) => c.uid === editingCardUid) ?? null;
  const remainingGoal = Math.max(0, targetScore - currentScore);
  const topPlayUids = useMemo(
    () => new Set(topPlay?.playedCards.map((c) => c.uid) ?? []),
    [topPlay]
  );

  return (
    <div className="space-y-4">
      {/* HEADER + RUN STATE BAR */}
      <section className="sp-panel rounded-2xl p-4 space-y-3.5 border-[#d4af68]/35">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/18 border border-rose-400/45 flex items-center justify-center shrink-0">
              <Spade className="w-5 h-5 text-rose-300" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#f3d99d] tracking-wide flex flex-wrap items-center gap-2">
                <span>Scarlet Gambit Advisor</span>
                <span className="text-[10px] font-sans font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
                  Web · Android / iOS / Mac / Linux / Windows
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Exact Silver Palace Balatro scoring engine across all 72 Informants, 9 Hands, 8
                Insignias &amp; 4 Editions — finds Best Play, Optimal Informant Order, Best Discard
                &amp; Table Service Buys.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a
              href="https://github.com/silverpalace-tools/silverpalace-tools.github.io/releases/download/scarlet-gambit-overlay-v1.0.0/ScarletGambitOverlay.exe"
              download="ScarletGambitOverlay.exe"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/18 hover:bg-sky-500/30 border border-sky-400/45 text-sky-200 text-xs font-semibold transition"
              title="Standalone single-file Windows click-through overlay (no other files needed). Hotkeys: F7 Calibrate · F8 Edit/Click-Through · F9 Scan · F10 Hide."
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              Download Windows Overlay (.exe)
            </a>
            <button
              type="button"
              onClick={() => {
                setHand(makeSampleHand());
                setCurrentScore(0);
                setHandsRemaining(4);
                setDiscardsRemaining(4);
                setHandLevels(makeDefaultHandLevels());
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-white/14 text-slate-300 border border-white/10 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Run
            </button>
          </div>
        </div>

        {/* Run Parameters Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
          <label className="bg-[#0a0d14] border border-white/10 rounded-xl p-2 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              {selectedCharacter?.icon && (
                <img
                  src={`./${selectedCharacter.icon}`}
                  alt={selectedCharacter.opponentName ?? selectedCharacter.name}
                  className="w-4 h-4 rounded-full object-cover border border-[#d4af68]/40"
                />
              )}
              Opponent / Deck
            </span>
            <select
              value={characterId}
              onChange={(e) => handleSelectOpponent(Number(e.target.value))}
              className="w-full bg-transparent text-xs font-semibold text-white outline-none"
            >
              {SCARLET_GAMBIT_DATA.characters.map((ch) => (
                <option key={ch.id} value={ch.id} className="bg-[#0d111a]">
                  {ch.number ? `${ch.number} ` : ''}
                  {ch.opponentName ?? ch.name}
                </option>
              ))}
            </select>
          </label>

          <label className="bg-[#0a0d14] border border-white/10 rounded-xl p-2 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
              Challenge ({opponentStages.length})
            </span>
            <select
              value={selectedStage?.id ?? stageId}
              onChange={(e) => {
                const sid = Number(e.target.value);
                setStageId(sid);
                const st = opponentStages.find((x) => x.id === sid);
                const r1 = st?.rounds[0];
                if (r1) {
                  setRoundIdx(r1.round);
                  setTargetScore(r1.goal);
                }
              }}
              className="w-full bg-transparent text-xs font-semibold text-white outline-none"
            >
              {opponentStages.map((st) => (
                <option key={st.id} value={st.id} className="bg-[#0d111a]">
                  {st.difficultyRoman ? `${st.difficultyRoman} · ` : ''}
                  {st.name}
                </option>
              ))}
            </select>
          </label>

          <label className="bg-[#0a0d14] border border-white/10 rounded-xl p-2 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Round</span>
            <select
              value={roundIdx}
              onChange={(e) => {
                const rNum = Number(e.target.value);
                setRoundIdx(rNum);
                const found = selectedStage?.rounds.find((r) => r.round === rNum);
                if (found) setTargetScore(found.goal);
              }}
              className="w-full bg-transparent text-xs font-mono-num font-semibold text-[#f3d99d] outline-none"
            >
              {(selectedStage?.rounds ?? []).map((r) => (
                <option key={r.round} value={r.round} className="bg-[#0d111a]">
                  R{r.round} ({r.goal.toLocaleString()})
                </option>
              ))}
            </select>
          </label>

          <label className="bg-[#0a0d14] border border-[#d4af68]/30 rounded-xl p-2 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-[#e6c88a] block">
              Goal Score
            </span>
            <input
              type="number"
              min={0}
              value={targetScore}
              onChange={(e) => setTargetScore(Math.max(0, Number(e.target.value) || 0))}
              className="w-full bg-transparent text-xs font-mono-num font-bold text-[#f3d99d] outline-none"
            />
          </label>

          <label className="bg-[#0a0d14] border border-white/10 rounded-xl p-2 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
              Current Score
            </span>
            <input
              type="number"
              min={0}
              value={currentScore}
              onChange={(e) => setCurrentScore(Math.max(0, Number(e.target.value) || 0))}
              className="w-full bg-transparent text-xs font-mono-num font-bold text-white outline-none"
            />
          </label>

          <div className="bg-[#0a0d14] border border-white/10 rounded-xl p-2 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase text-sky-300">Plays</div>
              <input
                type="number"
                min={1}
                max={12}
                value={handsRemaining}
                onChange={(e) => setHandsRemaining(Math.max(1, Number(e.target.value) || 1))}
                className="w-10 bg-transparent text-sm font-mono-num font-bold text-sky-200 outline-none"
              />
            </div>
            <div className="border-l border-white/10 pl-2">
              <div className="text-[10px] uppercase text-rose-300">Discards</div>
              <input
                type="number"
                min={0}
                max={12}
                value={discardsRemaining}
                onChange={(e) => setDiscardsRemaining(Math.max(0, Number(e.target.value) || 0))}
                className="w-10 bg-transparent text-sm font-mono-num font-bold text-rose-200 outline-none"
              />
            </div>
          </div>

          <label className="bg-[#0a0d14] border border-amber-400/25 rounded-xl p-2 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-amber-300 flex items-center gap-1">
              <InsiderInfoIcon className="w-3.5 h-3.5" /> Insider Info
            </span>
            <input
              type="number"
              min={0}
              value={money}
              onChange={(e) => setMoney(Math.max(0, Number(e.target.value) || 0))}
              className="w-full bg-transparent text-xs font-mono-num font-bold text-amber-200 outline-none"
            />
          </label>
        </div>

        {/* Opponent rule + prominent mode switcher right in the top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/8">
          <div className="inline-flex items-center gap-1 bg-[#0a0d14] p-1 rounded-xl border border-[#d4af68]/25">
            {(
              [
                { id: 'play', label: 'Best Move & Discard', icon: Trophy },
                { id: 'shop', label: `Shop Evaluator (${shopOffers.length})`, icon: ShoppingBag },
                { id: 'levels', label: 'Hand Levels (Lagers)', icon: Layers },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    subTab === t.id
                      ? 'bg-[#d4af68]/25 text-[#f3d99d] border border-[#d4af68]/50'
                      : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {selectedCharacter && (
            <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
              <span className="text-[#f3d99d] font-semibold">
                {selectedCharacter.opponentName ?? selectedCharacter.name}:
              </span>
              <span className="text-slate-400">{selectedCharacter.desc}</span>
            </div>
          )}
        </div>
      </section>

      {/* ACTIVE INFORMANTS (JOKERS) BAR */}
      <section className="sp-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#f3d99d]" />
            <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-white">
              Active Informants ({jokers.length} / {maxSlots})
            </h3>
            <span className="text-[10.5px] text-slate-400">
              Left-to-right order affects +Integrity vs ×Integrity scoring!
            </span>
          </div>
          <div className="w-full sm:w-80">
            <IconDropdown
              options={jokerOptions}
              value={addJokerId}
              onChange={addEquippedJoker}
              placeholder="+ Add Informant (72 available)..."
              searchPlaceholder="Search Informant by name or effect..."
              fallbackIcon={<Sparkles className="w-4 h-4 text-[#e6c88a]" />}
            />
          </div>
        </div>

        {/* Optimal Reorder Suggestion Banner */}
        {reorderSuggestion?.improved && (
          <div className="rounded-xl bg-amber-400/14 border border-amber-400/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-100">
              <Shuffle className="w-4 h-4 text-amber-300 shrink-0" />
              <span>
                <strong className="text-amber-200">Optimal Informant Order Found!</strong> Reordering
                boosts your best play by{' '}
                <strong className="font-mono-num text-emerald-300">
                  +{reorderSuggestion.gain.toLocaleString()} pts
                </strong>{' '}
                ({reorderSuggestion.currentScore.toLocaleString()} →{' '}
                {reorderSuggestion.bestScore.toLocaleString()}).
              </span>
            </div>
            <button
              type="button"
              onClick={applyOptimalJokerOrder}
              className="px-3 py-1 rounded-lg bg-amber-400/25 hover:bg-amber-400/40 text-amber-100 border border-amber-300/60 font-semibold transition"
            >
              Auto-Reorder
            </button>
          </div>
        )}

        {jokers.length === 0 ? (
          <div className="text-xs text-slate-500 text-center py-4 bg-[#0a0d14] rounded-xl border border-dashed border-white/10">
            No Informants equipped — use the selector above to add your active run buffs.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5">
            {jokers.map((eq, idx) => {
              const def = getJokerDef(eq.jokerId);
              if (!def) return null;
              return (
                <div
                  key={eq.uid}
                  className="rounded-xl bg-[#0a0d14] border border-white/12 p-2.5 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    {def.icon && (
                      <img
                        src={`./${def.icon}`}
                        alt={def.name}
                        className="w-11 h-14 object-contain rounded-lg bg-[#141824] border border-white/10 p-0.5 shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-[#f3d99d] truncate">
                          {idx + 1}. {def.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => setJokers((p) => p.filter((x) => x.uid !== eq.uid))}
                          className="text-slate-500 hover:text-rose-300 p-0.5"
                          title="Remove Informant"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-[10.5px] text-slate-400 leading-snug line-clamp-2 mt-0.5">
                        {def.desc}
                      </p>
                    </div>
                  </div>

                  {/* Edition + Reorder + Optional Stack Counter */}
                  <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/8">
                    <select
                      value={eq.edition}
                      onChange={(e) =>
                        setJokers((p) =>
                          p.map((x) =>
                            x.uid === eq.uid
                              ? { ...x, edition: Number(e.target.value) as EditionType }
                              : x
                          )
                        )
                      }
                      className="sp-input px-1.5 py-0.5 text-[10.5px] flex-1 min-w-0"
                    >
                      {SCARLET_GAMBIT_DATA.editions.map((ed) => (
                        <option key={ed.id} value={ed.id}>
                          {ed.name}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveJoker(idx, -1)}
                        className="p-1 rounded bg-white/6 hover:bg-white/15 disabled:opacity-25 text-slate-300"
                        title="Move Left"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === jokers.length - 1}
                        onClick={() => moveJoker(idx, 1)}
                        className="p-1 rounded bg-white/6 hover:bg-white/15 disabled:opacity-25 text-slate-300"
                        title="Move Right"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {def.scaling && (
                    <div className="flex items-center justify-between gap-1.5 bg-white/[0.03] rounded-lg px-2 py-1 text-[10.5px]">
                      <span className="text-slate-300 truncate">{def.scaling.label}:</span>
                      <div className="flex items-center gap-1 shrink-0 font-mono-num">
                        <button
                          type="button"
                          onClick={() =>
                            setJokers((p) =>
                              p.map((x) =>
                                x.uid === eq.uid ? { ...x, stacks: Math.max(0, x.stacks - 1) } : x
                              )
                            )
                          }
                          className="p-0.5 rounded bg-white/8 hover:bg-white/20 text-slate-200"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center font-bold text-[#f3d99d]">{eq.stacks}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setJokers((p) =>
                              p.map((x) =>
                                x.uid === eq.uid ? { ...x, stacks: x.stacks + 1 } : x
                              )
                            )
                          }
                          className="p-0.5 rounded bg-white/8 hover:bg-white/20 text-slate-200"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SUB-MODE TABS */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 bg-white/[0.04] p-1 rounded-xl border border-white/10">
          {(
            [
              { id: 'play', label: 'Best Move & Discard', icon: Trophy },
              { id: 'shop', label: `Table Service Shop (${shopOffers.length})`, icon: ShoppingBag },
              { id: 'levels', label: 'Hand Levels (Lagers)', icon: Layers },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  subTab === t.id
                    ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <label className="flex items-center gap-1.5 text-xs text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={useExpectedLucky}
            onChange={(e) => setUseExpectedLucky(e.target.checked)}
            className="accent-[#d4af68]"
          />
          Include Expected Value for Opportune Chance (+4 avg Mult)
        </label>
      </div>

      {/* ======================== TAB 1: BEST MOVE & DISCARD ======================== */}
      {subTab === 'play' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* LEFT 7 COLS: CURRENT HAND + VISUAL 4-SUIT CARD PICKER */}
          <div className="xl:col-span-7 space-y-4">
            {/* Current Hand Strip */}
            <section className="sp-panel rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display text-xs font-bold uppercase tracking-wider text-[#e6c88a]">
                  Your Current Hand ({hand.length} cards) — Click a card to edit Insignia / Edition
                </span>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setHand(makeSampleHand())}
                    className="text-sky-300 hover:underline"
                  >
                    Sample Hand
                  </button>
                  <span className="text-slate-600">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setHand([]);
                      setEditingCardUid(null);
                    }}
                    className="text-rose-300 hover:underline flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" /> Clear
                  </button>
                </div>
              </div>

              {hand.length === 0 ? (
                <div className="text-xs text-slate-500 text-center py-8 bg-[#0a0d14] rounded-xl border border-dashed border-white/10">
                  Tap cards on the board below to build your hand (up to 12 cards).
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {hand.map((c) => {
                    const iconRel = SCARLET_GAMBIT_DATA.cardIcons[`${c.suit}_${c.rank}`];
                    const isRecommended = topPlayUids.has(c.uid);
                    const isEditing = editingCardUid === c.uid;
                    const enh = SCARLET_GAMBIT_DATA.enhancements.find((e) => e.type === c.enhancement);
                    const ed = SCARLET_GAMBIT_DATA.editions.find((e) => e.id === c.edition);
                    return (
                      <div
                        key={c.uid}
                        onClick={() => setEditingCardUid(isEditing ? null : c.uid)}
                        className={`relative group cursor-pointer rounded-xl p-1 border-2 transition ${
                          isEditing
                            ? 'border-sky-400 bg-sky-500/15 -translate-y-1'
                            : isRecommended
                            ? 'border-[#f3d99d] bg-[#d4af68]/15 -translate-y-1.5 shadow-[0_0_14px_rgba(243,217,157,0.32)]'
                            : 'border-white/12 bg-[#0a0d14] hover:border-white/30'
                        }`}
                      >
                        {isRecommended && (
                          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-1.5 py-0.2 rounded-full bg-[#f3d99d] text-[#090b10] text-[8.5px] font-bold uppercase tracking-wider shadow">
                            Play
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeCard(c.uid);
                          }}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
                          title="Remove card"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                        {iconRel ? (
                          <img
                            src={`./${iconRel}`}
                            alt={`${RANK_LABELS[c.rank]}`}
                            className="w-14 h-20 sm:w-16 sm:h-[90px] object-contain"
                          />
                        ) : (
                          <div className="w-14 h-20 flex items-center justify-center font-mono-num font-bold text-white">
                            {RANK_LABELS[c.rank]}
                          </div>
                        )}
                        {(enh || (ed && ed.id > 0)) && (
                          <div className="flex flex-wrap justify-center gap-0.5 mt-0.5">
                            {enh && (
                              <span className="px-1 py-0.2 rounded bg-purple-500/25 text-purple-200 text-[8.5px] font-semibold">
                                {enh.name.slice(0, 6)}
                              </span>
                            )}
                            {ed && ed.id > 0 && (
                              <span
                                className="px-1 py-0.2 rounded text-[8.5px] font-semibold"
                                style={{
                                  backgroundColor: `${ed.color}28`,
                                  color: ed.color,
                                }}
                              >
                                {ed.name.split(' ')[0]}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Selected Card Enhancement & Edition Editor */}
              {editingCard && (
                <div className="rounded-xl bg-[#090c14] border border-sky-400/40 p-3 flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-semibold text-sky-200 flex items-center gap-1.5">
                    <Wand2 className="w-3.5 h-3.5" />
                    Editing {RANK_LABELS[editingCard.rank]}{' '}
                    {SCARLET_GAMBIT_DATA.suits.find((s) => s.id === editingCard.suit)?.name}:
                  </span>
                  <label className="flex items-center gap-1.5">
                    <span className="text-slate-400">Insignia:</span>
                    <select
                      value={editingCard.enhancement}
                      onChange={(e) =>
                        updateCard(editingCard.uid, {
                          enhancement: Number(e.target.value) as EnhancementType,
                        })
                      }
                      className="sp-input px-2 py-1 text-xs"
                    >
                      <option value={0}>None</option>
                      {SCARLET_GAMBIT_DATA.enhancements.map((en) => (
                        <option key={en.type} value={en.type}>
                          {en.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <span className="text-slate-400">Edition:</span>
                    <select
                      value={editingCard.edition}
                      onChange={(e) =>
                        updateCard(editingCard.uid, {
                          edition: Number(e.target.value) as EditionType,
                        })
                      }
                      className="sp-input px-2 py-1 text-xs"
                    >
                      {SCARLET_GAMBIT_DATA.editions
                        .filter((e) => e.id !== 4)
                        .map((ed) => (
                          <option key={ed.id} value={ed.id}>
                            {ed.name} ({ed.desc})
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => setEditingCardUid(null)}
                    className="ml-auto text-slate-400 hover:text-white"
                  >
                    Done
                  </button>
                </div>
              )}
            </section>

            {/* Quick 4-Suit x 13-Rank Visual Card Picker */}
            <section className="sp-panel rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold uppercase tracking-wider text-slate-300">
                  Tap Cards to Add to Hand
                </span>
                <span className="text-[10.5px] text-slate-400">
                  Supports duplicates &amp; custom decks
                </span>
              </div>
              <div className="space-y-1.5">
                {SCARLET_GAMBIT_DATA.suits.map((suit) => (
                  <div
                    key={suit.id}
                    className="flex items-center gap-1.5 bg-[#0a0d14] border border-white/8 rounded-xl p-1.5"
                  >
                    <div className="w-20 shrink-0 flex items-center gap-1.5 px-1">
                      {suit.icon && (
                        <img src={`./${suit.icon}`} alt={suit.name} className="w-5 h-5 object-contain" />
                      )}
                      <span className="text-[11px] font-semibold truncate" style={{ color: suit.color }}>
                        {suit.name}
                      </span>
                    </div>
                    <div className="grid grid-cols-7 sm:grid-cols-13 gap-1 flex-1">
                      {RANKS.map((rk) => (
                        <button
                          key={rk}
                          type="button"
                          onClick={() => addCardToHand(suit.id, rk)}
                          className="py-1 rounded-md text-[11px] font-mono-num font-bold bg-white/[0.05] hover:bg-[#d4af68]/25 hover:text-[#f3d99d] border border-white/10 hover:border-[#d4af68]/50 text-slate-200 transition"
                        >
                          {RANK_LABELS[rk]}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* RIGHT 5 COLS: TOP RECOMMENDED PLAYS + BEST DISCARD */}
          <div className="xl:col-span-5 space-y-4">
            <section className="sp-panel rounded-2xl p-4 space-y-3 border-[#d4af68]/35">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#f3d99d]" />
                  <h3 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-[#f3d99d]">
                    Best Recommended Plays
                  </h3>
                </div>
                <span className="text-[11px] font-mono-num text-slate-400">
                  Need {remainingGoal.toLocaleString()} pts
                </span>
              </div>

              {bestPlays.length === 0 ? (
                <div className="text-xs text-slate-500 text-center py-6">
                  Add cards to your hand to calculate optimal plays.
                </div>
              ) : (
                <div className="space-y-2">
                  {bestPlays.map((ev, idx) => {
                    const isBest = idx === 0;
                    const expanded = expandedPlayIdx === idx;
                    return (
                      <div
                        key={idx}
                        className={`rounded-xl border p-3 space-y-2 transition ${
                          isBest
                            ? 'bg-gradient-to-br from-[#d4af68]/15 to-[#0c101b] border-[#e6c88a]/65'
                            : 'bg-[#0a0d14] border-white/10'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedPlayIdx(expanded ? null : idx)}
                          className="w-full flex items-center justify-between gap-2 text-left"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-[10px] font-mono-num font-bold px-1.5 py-0.2 rounded ${
                                  isBest
                                    ? 'bg-[#f3d99d] text-[#090b10]'
                                    : 'bg-white/10 text-slate-300'
                                }`}
                              >
                                #{idx + 1}
                              </span>
                              <span className="text-xs font-bold text-white">
                                {ev.handName} <span className="text-slate-400">Lv.{ev.handLevel}</span>
                              </span>
                              {ev.clearsTarget && (
                                <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/45">
                                  <CheckCircle2 className="w-3 h-3" /> Clears Blind
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                              <span className="text-sky-300">{ev.finalChips.toLocaleString()}</span> ×{' '}
                              <span className="text-rose-300">{ev.finalMult.toLocaleString()}</span>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div
                              className={`font-mono-num font-bold ${
                                isBest ? 'text-xl text-[#f3d99d]' : 'text-base text-slate-100'
                              }`}
                            >
                              {ev.totalScore.toLocaleString()}
                            </div>
                            <div className="text-[9.5px] text-slate-400">
                              {expanded ? 'Hide breakdown' : 'Click breakdown'}
                            </div>
                          </div>
                        </button>

                        {/* Played Cards Mini-Row */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ev.playedCards.map((c) => {
                            const iconRel = SCARLET_GAMBIT_DATA.cardIcons[`${c.suit}_${c.rank}`];
                            const isScoring = ev.scoringCardUids.includes(c.uid);
                            return (
                              <div
                                key={c.uid}
                                className={`rounded-md p-0.5 border ${
                                  isScoring
                                    ? 'border-[#e6c88a]/65 bg-[#d4af68]/10'
                                    : 'border-white/10 opacity-50'
                                }`}
                                title={isScoring ? 'Scores' : 'Unscored kicker'}
                              >
                                {iconRel ? (
                                  <img
                                    src={`./${iconRel}`}
                                    alt={RANK_LABELS[c.rank]}
                                    className="w-8 h-11 object-contain"
                                  />
                                ) : (
                                  <span className="px-1.5 text-xs font-mono-num">
                                    {RANK_LABELS[c.rank]}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {/* Expandable Step-by-Step Calculation Log */}
                        {expanded && ev.steps.length > 0 && (
                          <div className="pt-2 border-t border-white/10 space-y-1 max-h-48 overflow-y-auto text-[11px]">
                            {ev.steps.map((st, sIdx) => (
                              <div
                                key={sIdx}
                                className="flex items-center justify-between gap-2 px-2 py-0.5 rounded bg-black/25"
                              >
                                <span className="text-slate-300 truncate">
                                  <span className="text-[9.5px] uppercase text-slate-500 mr-1.5">
                                    {st.phase}
                                  </span>
                                  {st.source}
                                </span>
                                <span className="font-mono-num shrink-0 flex items-center gap-2">
                                  {st.chipsDelta ? (
                                    <span className="text-sky-300">+{st.chipsDelta}</span>
                                  ) : null}
                                  {st.multDelta ? (
                                    <span className="text-rose-300">+{st.multDelta}</span>
                                  ) : null}
                                  {st.multFactor ? (
                                    <span className="text-amber-300 font-bold">×{st.multFactor}</span>
                                  ) : null}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Best Discard Advice */}
            {discardAdvice && (
              <section className="sp-panel rounded-2xl p-4 space-y-2.5 border-rose-400/30">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-xs font-bold uppercase tracking-wider text-rose-300">
                    Best Discard Option ({discardsRemaining} left)
                  </h3>
                  <span
                    className={`text-[11px] font-mono-num font-bold ${
                      discardAdvice.expectedGain > 0 ? 'text-emerald-300' : 'text-slate-400'
                    }`}
                  >
                    Avg Next: {discardAdvice.expectedNextScore.toLocaleString()} pts (
                    {discardAdvice.expectedGain >= 0 ? '+' : ''}
                    {discardAdvice.expectedGain.toLocaleString()})
                  </span>
                </div>
                <p className="text-xs text-slate-300">{discardAdvice.reason}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10.5px] uppercase text-rose-300 font-semibold mr-1">
                    Discard:
                  </span>
                  {discardAdvice.discardCards.map((c) => {
                    const iconRel = SCARLET_GAMBIT_DATA.cardIcons[`${c.suit}_${c.rank}`];
                    return (
                      <div
                        key={c.uid}
                        className="rounded-md p-0.5 border border-rose-400/45 bg-rose-500/12"
                      >
                        {iconRel ? (
                          <img
                            src={`./${iconRel}`}
                            alt={RANK_LABELS[c.rank]}
                            className="w-8 h-11 object-contain"
                          />
                        ) : (
                          <span className="px-1 text-xs">{RANK_LABELS[c.rank]}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* ======================== TAB 2: TABLE SERVICE SHOP ADVISOR ======================== */}
      {subTab === 'shop' && (
        <section className="sp-panel rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#f3d99d]">
                Table Service — Best Buy Evaluator
              </h3>
              <p className="text-xs text-slate-400">
                Add what&apos;s offered in your current shop to rank exact score upgrades, synergies,
                and Informant swaps.
              </p>
            </div>
            <div className="text-xs font-mono-num text-amber-200 bg-amber-400/12 border border-amber-400/35 px-3 py-1 rounded-lg inline-flex items-center gap-1.5">
              <InsiderInfoIcon className="w-4 h-4" />
              <span>
                Insider Info: <strong>{money}</strong> (Interest: +
                {Math.min(5, Math.floor(money / 5))}/round)
              </span>
            </div>
          </div>

          {/* Add Offer Bar */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-[#0a0d14] p-3 rounded-xl border border-white/10">
            <div className="md:col-span-3 flex gap-1">
              {(['joker', 'planet', 'tarot'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setShopPickKind(k);
                    setShopPickId(null);
                  }}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                    shopPickKind === k
                      ? 'bg-[#d4af68]/22 text-[#f3d99d] border-[#d4af68]/50'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  {k === 'joker' ? 'Informant' : k === 'planet' ? 'Lager' : 'Wax Seal'}
                </button>
              ))}
            </div>

            <div className={shopPickKind === 'joker' ? 'md:col-span-5' : 'md:col-span-7'}>
              <IconDropdown
                options={
                  shopPickKind === 'joker'
                    ? jokerOptions
                    : shopPickKind === 'planet'
                    ? planetOptions
                    : tarotOptions
                }
                value={shopPickId}
                onChange={setShopPickId}
                placeholder={`Select ${
                  shopPickKind === 'joker' ? 'Informant' : shopPickKind === 'planet' ? 'Lager' : 'Wax Seal'
                }...`}
                searchPlaceholder="Search shop item..."
              />
            </div>

            {shopPickKind === 'joker' && (
              <div className="md:col-span-2">
                <select
                  value={shopPickEdition}
                  onChange={(e) => setShopPickEdition(Number(e.target.value) as EditionType)}
                  className="sp-input w-full px-2 py-2 text-xs"
                >
                  {SCARLET_GAMBIT_DATA.editions.map((ed) => (
                    <option key={ed.id} value={ed.id}>
                      {ed.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="md:col-span-2">
              <button
                type="button"
                disabled={!shopPickId}
                onClick={handleAddShopOffer}
                className="w-full py-2 px-3 rounded-lg bg-[#d4af68]/25 hover:bg-[#d4af68]/40 disabled:opacity-35 text-[#f3d99d] border border-[#d4af68]/50 text-xs font-semibold transition"
              >
                + Add Offer
              </button>
            </div>
          </div>

          {shopAdvice.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-8 bg-[#0a0d14] rounded-xl border border-dashed border-white/10">
              Add 1 or more Shop items above to get ranked Buy / Skip recommendations.
            </div>
          ) : (
            <div className="space-y-2">
              {shopAdvice.map((adv, idx) => (
                <div
                  key={adv.offer.uid}
                  className="rounded-xl bg-[#0a0d14] border border-white/12 p-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="font-mono-num text-xs font-bold text-slate-400 w-5">
                      #{idx + 1}
                    </span>
                    {adv.icon && (
                      <img
                        src={`./${adv.icon}`}
                        alt={adv.name}
                        className="w-10 h-12 object-contain rounded-lg bg-[#141824] border border-white/10 p-0.5 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-white">{adv.name}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded border ${verdictStyle(
                            adv.verdict
                          )}`}
                        >
                          {adv.verdict}
                        </span>
                        <span
                          className={`text-[10.5px] font-mono-num inline-flex items-center gap-1 ${
                            adv.affordable ? 'text-amber-300' : 'text-rose-400'
                          }`}
                        >
                          <InsiderInfoIcon className="w-3.5 h-3.5" />
                          {adv.offer.price}{' '}
                          {!adv.affordable ? '(Need more Insider Info)' : ''}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 mt-0.5">{adv.reason}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApplyShopOffer(adv.offer)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/18 hover:bg-emerald-500/32 text-emerald-200 border border-emerald-400/45 text-xs font-semibold transition"
                    >
                      Buy &amp; Apply
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setShopOffers((p) => p.filter((x) => x.uid !== adv.offer.uid))
                      }
                      className="p-1.5 rounded-lg bg-white/6 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ======================== TAB 3: HAND LEVELS (LAGERS) ======================== */}
      {subTab === 'levels' && (
        <section className="sp-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#f3d99d]">
              Poker Hand Levels (Lager Upgrades)
            </h3>
            <button
              type="button"
              onClick={() => setHandLevels(makeDefaultHandLevels())}
              className="text-xs text-slate-400 hover:text-white"
            >
              Reset All to Lv.1
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {SCARLET_GAMBIT_DATA.hands.map((h) => {
              const lv = handLevels[h.type] ?? 1;
              const chips = h.baseChips + h.growthChips * (lv - 1);
              const mult = h.baseMult + h.growthMult * (lv - 1);
              const planet = SCARLET_GAMBIT_DATA.planets.find((p) => p.handType === h.type);
              return (
                <div
                  key={h.type}
                  className="rounded-xl bg-[#0a0d14] border border-white/10 p-3 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {planet?.icon && (
                      <img
                        src={`./${planet.icon}`}
                        alt={planet.name}
                        className="w-8 h-10 object-contain shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{h.name}</div>
                      <div className="text-[11px] font-mono-num">
                        <span className="text-sky-300">{chips}</span> ×{' '}
                        <span className="text-rose-300">{mult}</span>
                        <span className="text-slate-500 text-[10px] ml-1.5">
                          (+{h.growthChips}/+{h.growthMult})
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 font-mono-num shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setHandLevels((p) => ({ ...p, [h.type]: Math.max(1, (p[h.type] ?? 1) - 1) }))
                      }
                      className="p-1 rounded bg-white/8 hover:bg-white/18 text-slate-200"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-10 text-center text-xs font-bold text-[#f3d99d]">
                      Lv.{lv}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setHandLevels((p) => ({ ...p, [h.type]: (p[h.type] ?? 1) + 1 }))
                      }
                      className="p-1 rounded bg-white/8 hover:bg-white/18 text-slate-200"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
