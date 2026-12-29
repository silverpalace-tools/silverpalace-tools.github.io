import rawData from '../data/scarletGambitData.json';

export type SuitId = 1 | 2 | 3 | 4; // 1=Moon(Spade), 2=Rose(Heart), 3=Snowflake(Diamond), 4=Feather(Club)
export type CardRank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13; // 1=A, 11=J, 12=Q, 13=K
export type EnhancementType = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
// 0=None, 1=Bellow(Mult +4), 2=Seize(Bonus +30), 3=Morph(Wild), 4=Sacrifice(Glass x2),
// 5=Lurk(Steel x1.5 held), 6=Bind(Gold +3 held), 7=OpportuneChance(Lucky), 8=Chaos(Stone +50)
export type EditionType = 0 | 1 | 2 | 3 | 4; // 0=Base, 1=Fear(+50), 2=Cunning(+10), 3=Delight(x1.5), 4=Negative(+1 slot)

export interface SGHandDef {
  type: number;
  priority: number;
  minCards: number;
  name: string;
  baseChips: number;
  baseMult: number;
  growthChips: number;
  growthMult: number;
}

export interface SGSuitDef {
  id: SuitId;
  key: string;
  name: string;
  pokerSuit: string;
  color: string;
  icon: string;
}

export interface SGEnhancementDef {
  id: number;
  type: EnhancementType;
  name: string;
  desc: string;
  params: string[];
  icon: string;
}

export interface SGEditionDef {
  id: EditionType;
  key: string;
  name: string;
  desc: string;
  color: string;
}

export interface SGCharacterDef {
  id: number;
  number?: string;
  opponentName?: string;
  charId: number;
  effectType: number;
  params: string[];
  name: string;
  desc: string;
  icon: string;
}

export interface SGJokerScalingMeta {
  scaling: 'chips' | 'mult' | 'multMul' | 'both';
  step?: number;
  base?: number;
  chipStep?: number;
  baseChips?: number;
  multStep?: number;
  baseMult?: number;
  label: string;
}

export interface SGJokerDef {
  id: number;
  type: number;
  enumName: string;
  className: string;
  quality: number; // 1=Common, 2=Uncommon, 3=Rare, 4=Legendary
  buyPrices: number[];
  sellPrices: number[];
  params: string[];
  name: string;
  desc: string;
  icon: string;
  scaling: SGJokerScalingMeta | null;
}

export interface SGPlanetDef {
  id: number;
  handType: number;
  buyPrice: number;
  sellPrice: number;
  name: string;
  desc: string;
  icon: string;
}

export interface SGTarotDef {
  id: number;
  type: number;
  useCount: number;
  buyPrice: number;
  sellPrice: number;
  name: string;
  desc: string;
  icon: string;
}

export interface SGStageDef {
  id: number;
  characterId?: number;
  difficultyIndex?: number;
  difficultyRoman?: string;
  fieldId: number;
  name: string;
  hellStartRound: number;
  rounds: { round: number; goal: number }[];
}

export interface SGDataset {
  constants: {
    initialMoney: number;
    interestCap: number;
    interestStep: number;
    initialHands: number;
    initialDiscards: number;
    handLimit: number;
    maxJokerSlots: number;
    maxConsumableSlots: number;
    shopRefreshCost: number;
    shopRefreshCostAdd: number;
    foilChips: number;
    holographicMult: number;
    polychromeMult: number;
    glassBreakChance: number;
  };
  insiderInfoIcon?: string;
  suits: SGSuitDef[];
  cardIcons: Record<string, string>;
  hands: SGHandDef[];
  enhancements: SGEnhancementDef[];
  editions: SGEditionDef[];
  characters: SGCharacterDef[];
  jokers: SGJokerDef[];
  planets: SGPlanetDef[];
  tarots: SGTarotDef[];
  stages: SGStageDef[];
}

export const SCARLET_GAMBIT_DATA = rawData as unknown as SGDataset;

export const HAND_TYPE = {
  STRAIGHT_FLUSH: 4,
  FOUR_OF_A_KIND: 5,
  FULL_HOUSE: 6,
  FLUSH: 7,
  STRAIGHT: 8,
  THREE_OF_A_KIND: 9,
  TWO_PAIR: 10,
  ONE_PAIR: 11,
  HIGH_CARD: 12,
} as const;

export const RANK_LABELS: Record<CardRank, string> = {
  1: 'A',
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
};

export interface SGCard {
  uid: string;
  suit: SuitId;
  rank: CardRank;
  enhancement: EnhancementType;
  edition: EditionType;
}

export interface SGEquippedJoker {
  uid: string;
  jokerId: number;
  edition: EditionType;
  /** User-tracked stacks for scaling jokers (e.g. face cards discarded, wax seals used, refreshes) */
  stacks: number;
}

export interface SGRunState {
  characterId: number;
  hand: SGCard[];
  jokers: SGEquippedJoker[];
  handLevels: Record<number, number>; // handType -> level (1+)
  handsRemaining: number;
  discardsRemaining: number;
  money: number;
  currentScore: number;
  targetScore: number;
  /** Whether to include average EV (+4 Mult) for Opportune Chance (Lucky) cards */
  useExpectedLucky: boolean;
}

export interface SGScoreStep {
  phase: 'Base' | 'Card' | 'Held' | 'Informant';
  source: string;
  chipsDelta?: number;
  multDelta?: number;
  multFactor?: number;
}

export interface SGPlayEvaluation {
  playedCards: SGCard[];
  heldCards: SGCard[];
  handType: number;
  handName: string;
  handLevel: number;
  allHandTypes: number[];
  scoringCardUids: string[];
  baseChips: number;
  baseMult: number;
  finalChips: number;
  finalMult: number;
  totalScore: number;
  clearsTarget: boolean;
  steps: SGScoreStep[];
}

export interface SGReorderSuggestion {
  improved: boolean;
  currentScore: number;
  bestScore: number;
  gain: number;
  bestOrderUids: string[];
}

export interface SGDiscardRecommendation {
  discardCards: SGCard[];
  keepCards: SGCard[];
  expectedNextScore: number;
  currentBestScore: number;
  expectedGain: number;
  reason: string;
}

export interface SGShopOffer {
  uid: string;
  kind: 'joker' | 'planet' | 'tarot';
  itemId: number;
  edition?: EditionType;
  price: number;
}

export interface SGShopAdvice {
  offer: SGShopOffer;
  name: string;
  icon: string;
  affordable: boolean;
  verdict: 'MUST BUY' | 'STRONG BUY' | 'SITUATIONAL' | 'SKIP';
  score: number;
  projectedScoreGain: number;
  reason: string;
  replaceJokerName?: string;
}

const JOKER_BY_ID = new Map(SCARLET_GAMBIT_DATA.jokers.map((j) => [j.id, j]));
const HAND_BY_TYPE = new Map(SCARLET_GAMBIT_DATA.hands.map((h) => [h.type, h]));
const PLANET_BY_ID = new Map(SCARLET_GAMBIT_DATA.planets.map((p) => [p.id, p]));
const TAROT_BY_ID = new Map(SCARLET_GAMBIT_DATA.tarots.map((t) => [t.id, t]));

export function getJokerDef(id: number): SGJokerDef | undefined {
  return JOKER_BY_ID.get(id);
}

export function getCardBaseChips(rank: CardRank): number {
  if (rank === 1) return 11;
  if (rank >= 2 && rank <= 10) return rank;
  return 10;
}

export function getEffectiveSuitGroup(suit: SuitId, hasAlliance: boolean): number {
  if (!hasAlliance) return suit;
  // Alliance (ID 20): Moons(1) & Roses(2) same suit; Snowflakes(3) & Feathers(4) same suit
  return suit === 1 || suit === 2 ? 1 : 3;
}

export function isCardFace(card: SGCard, hasEnsemble: boolean): boolean {
  if (card.enhancement === 8) return false; // Chaos/Stone has no rank
  if (hasEnsemble) return true;
  return card.rank >= 11 && card.rank <= 13;
}

export function makeDefaultHandLevels(): Record<number, number> {
  const lv: Record<number, number> = {};
  for (const h of SCARLET_GAMBIT_DATA.hands) {
    lv[h.type] = 1;
  }
  return lv;
}

export function getMaxJokerSlots(state: Pick<SGRunState, 'characterId' | 'jokers'>): number {
  let slots = SCARLET_GAMBIT_DATA.constants.maxJokerSlots; // 5
  if (state.characterId === 2) slots += 1; // Unsated Curiosity (+1 Informant, -1 play)
  for (const j of state.jokers) {
    if (j.edition === 4) slots += 1; // Negative edition (+1 slot)
  }
  return slots;
}

interface RecognizedHand {
  handType: number;
  allHandTypes: number[];
  scoringCards: SGCard[];
}

function findStraightCards(nonStone: SGCard[], minLen: number, allowGap: boolean): SGCard[] | null {
  if (nonStone.length < minLen) return null;
  // Deduplicate by rank (keeping highest-value card per rank for scoring)
  const byRank = new Map<number, SGCard>();
  for (const c of nonStone) {
    const prev = byRank.get(c.rank);
    if (!prev || c.enhancement > prev.enhancement || c.edition > prev.edition) {
      byRank.set(c.rank, c);
    }
  }
  // Build candidate values (Ace can be 1 or 14)
  const entries: { val: number; card: SGCard }[] = [];
  byRank.forEach((card, rank) => {
    entries.push({ val: rank, card });
    if (rank === 1) entries.push({ val: 14, card });
  });
  entries.sort((a, b) => b.val - a.val);

  const maxStep = allowGap ? 2 : 1;
  // Find longest valid descending chain of unique cards
  for (let start = 0; start < entries.length; start++) {
    const chain: SGCard[] = [entries[start].card];
    const usedUids = new Set<string>([entries[start].card.uid]);
    let prevVal = entries[start].val;

    for (let j = start + 1; j < entries.length && chain.length < 5; j++) {
      const cand = entries[j];
      if (usedUids.has(cand.card.uid)) continue;
      const diff = prevVal - cand.val;
      if (diff >= 1 && diff <= maxStep) {
        chain.push(cand.card);
        usedUids.add(cand.card.uid);
        prevVal = cand.val;
      }
    }
    if (chain.length >= minLen) {
      // Include all cards matching ranks in the straight
      const chainRanks = new Set(chain.map((c) => c.rank));
      return nonStone.filter((c) => chainRanks.has(c.rank));
    }
  }
  return null;
}

function findFlushCards(nonStone: SGCard[], minLen: number, hasAlliance: boolean): SGCard[] | null {
  if (nonStone.length < minLen) return null;
  const groups = hasAlliance ? [1, 3] : [1, 2, 3, 4];
  let best: SGCard[] | null = null;
  for (const g of groups) {
    const matching = nonStone.filter(
      (c) => c.enhancement === 3 || getEffectiveSuitGroup(c.suit, hasAlliance) === g
    );
    if (matching.length >= minLen && (!best || matching.length > best.length)) {
      best = matching;
    }
  }
  return best;
}

/**
 * Exact Silver Palace Scarlet Gambit hand recognizer (mirrors lc_B_HandRecognizer.lua).
 */
export function recognizeHand(playedCards: SGCard[], jokers: SGEquippedJoker[]): RecognizedHand {
  const jokerIds = new Set(jokers.map((j) => j.jokerId));
  const hasSplash = jokerIds.has(15);     // Radiatio: every played card scores
  const hasFourFinger = jokerIds.has(18); // Clemency: 4-card Flush/Straight
  const hasAlliance = jokerIds.has(20);   // Alliance: Moon=Rose, Snowflake=Feather
  const hasShortcut = jokerIds.has(29);   // Leap of Faith: 1-rank gap in Straight

  const minSF = hasFourFinger ? 4 : 5;
  const nonStone = playedCards.filter((c) => c.enhancement !== 8);
  const stoneCards = playedCards.filter((c) => c.enhancement === 8);

  // Group non-stone cards by rank
  const rankGroups = new Map<CardRank, SGCard[]>();
  for (const c of nonStone) {
    const arr = rankGroups.get(c.rank) ?? [];
    arr.push(c);
    rankGroups.set(c.rank, arr);
  }
  const sortedGroups = Array.from(rankGroups.values()).sort(
    (a, b) =>
      b.length - a.length ||
      getCardBaseChips(b[0].rank) - getCardBaseChips(a[0].rank) ||
      b[0].rank - a[0].rank
  );

  const flushCards = findFlushCards(nonStone, minSF, hasAlliance);
  const straightCards = findStraightCards(nonStone, minSF, hasShortcut);

  const hasFlush = flushCards !== null;
  const hasStraight = straightCards !== null;
  const hasFour = sortedGroups.length > 0 && sortedGroups[0].length >= 4;
  const hasThree = sortedGroups.length > 0 && sortedGroups[0].length >= 3;
  const pairGroups = sortedGroups.filter((g) => g.length >= 2);
  const hasFullHouse = sortedGroups.length >= 2 && sortedGroups[0].length >= 3 && sortedGroups[1].length >= 2;
  const hasTwoPair = pairGroups.length >= 2;
  const hasPair = pairGroups.length >= 1;

  // Straight Flush check (with Clemency, Flush + Straight simultaneously qualifies just like Balatro)
  let hasStraightFlush = false;
  let sfScoring: SGCard[] = [];
  if (hasFlush && hasStraight && flushCards && straightCards) {
    const sfSub = findStraightCards(flushCards, minSF, hasShortcut);
    if (sfSub) {
      hasStraightFlush = true;
      sfScoring = sfSub;
    } else if (hasFourFinger) {
      hasStraightFlush = true;
      const uids = new Set([...flushCards.map((c) => c.uid), ...straightCards.map((c) => c.uid)]);
      sfScoring = nonStone.filter((c) => uids.has(c.uid));
    }
  }

  const allHandTypes: number[] = [];
  if (hasStraightFlush) allHandTypes.push(HAND_TYPE.STRAIGHT_FLUSH);
  if (hasFour) allHandTypes.push(HAND_TYPE.FOUR_OF_A_KIND);
  if (hasFullHouse) allHandTypes.push(HAND_TYPE.FULL_HOUSE);
  if (hasFlush) allHandTypes.push(HAND_TYPE.FLUSH);
  if (hasStraight) allHandTypes.push(HAND_TYPE.STRAIGHT);
  if (hasThree) allHandTypes.push(HAND_TYPE.THREE_OF_A_KIND);
  if (hasTwoPair) allHandTypes.push(HAND_TYPE.TWO_PAIR);
  if (hasPair) allHandTypes.push(HAND_TYPE.ONE_PAIR);
  allHandTypes.push(HAND_TYPE.HIGH_CARD);

  const primaryType = allHandTypes[0];

  let baseScoring: SGCard[];
  if (primaryType === HAND_TYPE.STRAIGHT_FLUSH) {
    baseScoring = sfScoring;
  } else if (primaryType === HAND_TYPE.FOUR_OF_A_KIND) {
    baseScoring = sortedGroups[0].slice(0, 4);
  } else if (primaryType === HAND_TYPE.FULL_HOUSE) {
    baseScoring = [...sortedGroups[0].slice(0, 3), ...sortedGroups[1].slice(0, 2)];
  } else if (primaryType === HAND_TYPE.FLUSH) {
    baseScoring = flushCards!;
  } else if (primaryType === HAND_TYPE.STRAIGHT) {
    baseScoring = straightCards!;
  } else if (primaryType === HAND_TYPE.THREE_OF_A_KIND) {
    baseScoring = sortedGroups[0].slice(0, 3);
  } else if (primaryType === HAND_TYPE.TWO_PAIR) {
    baseScoring = [...pairGroups[0].slice(0, 2), ...pairGroups[1].slice(0, 2)];
  } else if (primaryType === HAND_TYPE.ONE_PAIR) {
    baseScoring = pairGroups[0].slice(0, 2);
  } else {
    // High Card: highest chip card (or empty if all stone)
    baseScoring = sortedGroups.length > 0 ? [sortedGroups[0][0]] : [];
  }

  // Stone (Chaos) cards ALWAYS score; Radiatio (Splash) makes ALL played cards score
  const scoringSet = new Set<string>(baseScoring.map((c) => c.uid));
  for (const sc of stoneCards) scoringSet.add(sc.uid);
  if (hasSplash) {
    for (const c of playedCards) scoringSet.add(c.uid);
  }

  // Preserve played left-to-right order
  const scoringCards = playedCards.filter((c) => scoringSet.has(c.uid));

  return {
    handType: primaryType,
    allHandTypes,
    scoringCards,
  };
}

function cardMatchesSuit(card: SGCard, targetSuit: SuitId, hasAlliance: boolean): boolean {
  if (card.enhancement === 8) return false;
  if (card.enhancement === 3) return true; // Morph (Wild)
  return getEffectiveSuitGroup(card.suit, hasAlliance) === getEffectiveSuitGroup(targetSuit, hasAlliance);
}

/**
 * Exact Silver Palace Scarlet Gambit Score Evaluator (mirrors lc_B_ScoreCalculator.lua).
 */
export function evaluatePlay(
  state: SGRunState,
  playedCards: SGCard[],
  recordSteps: boolean = false
): SGPlayEvaluation {
  const playedUidSet = new Set(playedCards.map((c) => c.uid));
  const heldCards = state.hand.filter((c) => !playedUidSet.has(c.uid));
  const steps: SGScoreStep[] = [];

  if (playedCards.length === 0) {
    return {
      playedCards: [],
      heldCards,
      handType: HAND_TYPE.HIGH_CARD,
      handName: 'None',
      handLevel: 1,
      allHandTypes: [],
      scoringCardUids: [],
      baseChips: 0,
      baseMult: 0,
      finalChips: 0,
      finalMult: 0,
      totalScore: 0,
      clearsTarget: false,
      steps,
    };
  }

  const recognized = recognizeHand(playedCards, state.jokers);
  const handDef = HAND_BY_TYPE.get(recognized.handType) ?? SCARLET_GAMBIT_DATA.hands[8];
  const handLevel = Math.max(1, state.handLevels[recognized.handType] ?? 1);
  const baseChips = handDef.baseChips + handDef.growthChips * (handLevel - 1);
  const baseMult = handDef.baseMult + handDef.growthMult * (handLevel - 1);

  let totalChips = baseChips;
  let totalMult = baseMult;

  if (recordSteps) {
    steps.push({
      phase: 'Base',
      source: `${handDef.name} Lv.${handLevel}`,
      chipsDelta: baseChips,
      multDelta: baseMult,
    });
  }

  const hasAlliance = state.jokers.some((j) => j.jokerId === 20);
  const hasEnsemble = state.jokers.some((j) => j.jokerId === 31);
  const hasHandType = (ht: number) => recognized.allHandTypes.includes(ht);

  // Clone scoring cards so Phase B (Devouring Crown / Vampire ID 47) doesn't mutate caller state
  const workingScoring = recognized.scoringCards.map((c) => ({ ...c }));
  const vampireExtraByUid = new Map<string, number>();

  // ---- PHASE B: CardModify (Devouring Crown ID 47 absorbs enhancements before scoring) ----
  for (const eq of state.jokers) {
    if (eq.jokerId === 47) {
      let absorbed = 0;
      for (const c of workingScoring) {
        if (c.enhancement > 0) {
          c.enhancement = 0;
          absorbed++;
        }
      }
      vampireExtraByUid.set(eq.uid, absorbed);
    }
  }

  // ---- PHASE C: PerCard (scoring cards left-to-right with retriggers) ----
  const ODD_RANKS = new Set([1, 3, 5, 7, 9]);
  const EVEN_RANKS = new Set([2, 4, 6, 8, 10]);

  for (const card of workingScoring) {
    const isStone = card.enhancement === 8;
    let retriggerCount = 0;
    if (!isStone) {
      for (const eq of state.jokers) {
        if (eq.jokerId === 26 && ODD_RANKS.has(card.rank)) retriggerCount += 1; // Odd Supremacy
        else if (eq.jokerId === 27 && EVEN_RANKS.has(card.rank)) retriggerCount += 1; // Even Supremacy
        else if (eq.jokerId === 34 && isCardFace(card, hasEnsemble)) retriggerCount += 1; // Encore
      }
    }

    const triggers = 1 + retriggerCount;
    for (let trig = 0; trig < triggers; trig++) {
      // 1. Base Card Chips + Seize/Chaos
      let cChips = isStone ? 50 : getCardBaseChips(card.rank);
      if (card.enhancement === 2) cChips += 30; // Seize (Bonus)
      totalChips += cChips;

      // 2. Card Enhancement Mult
      let cMultAdd = 0;
      let cMultMul = 1;
      if (card.enhancement === 1) {
        cMultAdd += 4; // Bellow (Mult)
      } else if (card.enhancement === 4) {
        cMultMul *= 2; // Sacrifice (Glass)
      } else if (card.enhancement === 7 && state.useExpectedLucky) {
        cMultAdd += 4; // Opportune Chance EV: 20% * +20 = +4.0
      }

      // 3. Card Edition
      if (card.edition === 1) totalChips += 50; // Fear (Foil)
      else if (card.edition === 2) cMultAdd += 10; // Cunning (Holo)
      else if (card.edition === 3) cMultMul *= 1.5; // Delight (Poly)

      if (cMultAdd !== 0) totalMult += cMultAdd;
      if (cMultMul !== 1) totalMult *= cMultMul;

      if (recordSteps) {
        const suitName = SCARLET_GAMBIT_DATA.suits.find((s) => s.id === card.suit)?.name ?? '';
        const lbl = isStone
          ? `Chaos Card${trig > 0 ? ' (Retrigger)' : ''}`
          : `${RANK_LABELS[card.rank]} ${suitName}${trig > 0 ? ' (Retrigger)' : ''}`;
        steps.push({
          phase: 'Card',
          source: lbl,
          chipsDelta: cChips + (card.edition === 1 ? 50 : 0),
          multDelta: cMultAdd || undefined,
          multFactor: cMultMul !== 1 ? cMultMul : undefined,
        });
      }

      // 4. Per-Card Informant Triggers
      if (!isStone) {
        for (const eq of state.jokers) {
          let jChips = 0;
          let jMult = 0;
          let jMul = 1;

          switch (eq.jokerId) {
            case 1: // Frost Crown: Snowflake -> +3 Mult
              if (cardMatchesSuit(card, 3, hasAlliance)) jMult = 3;
              break;
            case 2: // Bloodrose Crown: Rose -> +3 Mult
              if (cardMatchesSuit(card, 2, hasAlliance)) jMult = 3;
              break;
            case 3: // Crescent Crown: Moon -> +3 Mult
              if (cardMatchesSuit(card, 1, hasAlliance)) jMult = 3;
              break;
            case 4: // Windswept Crown: Feather -> +3 Mult
              if (cardMatchesSuit(card, 4, hasAlliance)) jMult = 3;
              break;
            case 32: // Elite Privilege: Face -> +30 Chips
              if (isCardFace(card, hasEnsemble)) jChips = 30;
              break;
            case 33: // Grand Debut: Face -> +6 Mult
              if (isCardFace(card, hasEnsemble)) jMult = 6;
              break;
            case 35: // Coronation (Triboulet): K or Q -> x2 Mult
              if (card.rank === 12 || card.rank === 13) jMul = 2;
              break;
            case 45: // Convergence Crown (Even Steven): 2,4,6,8,10 -> +4 Mult
              if (EVEN_RANKS.has(card.rank)) jMult = 4;
              break;
            case 46: // Wonder Crown (Odd Todd): A,3,5,7,9 -> +31 Chips
              if (ODD_RANKS.has(card.rank)) jChips = 31;
              break;
          }

          if (jChips !== 0) totalChips += jChips;
          if (jMult !== 0) totalMult += jMult;
          if (jMul !== 1) totalMult *= jMul;

          if (recordSteps && (jChips !== 0 || jMult !== 0 || jMul !== 1)) {
            steps.push({
              phase: 'Card',
              source: getJokerDef(eq.jokerId)?.name ?? `Informant #${eq.jokerId}`,
              chipsDelta: jChips || undefined,
              multDelta: jMult || undefined,
              multFactor: jMul !== 1 ? jMul : undefined,
            });
          }
        }
      }
    }
  }

  // ---- PHASE D: PerHeld (Lurk Steel cards held in hand) ----
  for (const hCard of heldCards) {
    if (hCard.enhancement === 5) {
      totalMult *= 1.5;
      if (recordSteps) {
        steps.push({
          phase: 'Held',
          source: `Held ${RANK_LABELS[hCard.rank]} (Lurk)`,
          multFactor: 1.5,
        });
      }
    }
  }

  // ---- PHASE E: PerJoker (left-to-right: OnJokerChips -> OnJokerMult -> OnJokerMultMul -> Edition) ----
  const unscoredCount = Math.max(0, playedCards.length - workingScoring.length);
  const totalHandLevelSum = SCARLET_GAMBIT_DATA.hands.reduce(
    (s, h) => s + Math.max(1, state.handLevels[h.type] ?? 1),
    0
  );

  for (const eq of state.jokers) {
    let jChips = 0;
    let jMult = 0;
    let jMul = 1;
    const stacks = Math.max(0, eq.stacks || 0);

    switch (eq.jokerId) {
      case 5: // Pair Crown (+8 Mult if One Pair)
        if (hasHandType(HAND_TYPE.ONE_PAIR)) jMult = 8;
        break;
      case 6: // Trio Crown (+12 Mult if Three of a Kind)
        if (hasHandType(HAND_TYPE.THREE_OF_A_KIND)) jMult = 12;
        break;
      case 7: // Mirror Crown (+10 Mult if Two Pair)
        if (hasHandType(HAND_TYPE.TWO_PAIR)) jMult = 10;
        break;
      case 8: // Flow Crown (+12 Mult if Straight)
        if (hasHandType(HAND_TYPE.STRAIGHT)) jMult = 12;
        break;
      case 9: // Family Crown (+10 Mult if Flush)
        if (hasHandType(HAND_TYPE.FLUSH)) jMult = 10;
        break;
      case 10: // Gemini Crown (+50 Chips if One Pair)
        if (hasHandType(HAND_TYPE.ONE_PAIR)) jChips = 50;
        break;
      case 11: // Triple Crown (+80 Chips if Three of a Kind)
        if (hasHandType(HAND_TYPE.THREE_OF_A_KIND)) jChips = 80;
        break;
      case 12: // Synergy Crown (+60 Chips if Two Pair)
        if (hasHandType(HAND_TYPE.TWO_PAIR)) jChips = 60;
        break;
      case 13: // Consecutive Crown (+60 Chips if Straight)
        if (hasHandType(HAND_TYPE.STRAIGHT)) jChips = 60;
        break;
      case 14: // Lineage Crown (+60 Chips if Flush)
        if (hasHandType(HAND_TYPE.FLUSH)) jChips = 60;
        break;
      case 16: // Wax Collector (+0.2x per 3 Wax Seals)
        jMul = 1 + stacks * 0.2;
        break;
      case 19: // Family Ties (Tribe: x2 if Flush)
        if (hasHandType(HAND_TYPE.FLUSH)) jMul = 2;
        break;
      case 22: // Betrayal (+5 Chips per face card discarded)
        jChips = stacks * 5;
        break;
      case 23: // Austerity (+0.3x per round ended with 3+ discards)
        jMul = 1 + stacks * 0.3;
        break;
      case 24: // Frugality (TheBanner: +25 Chips per remaining discard)
        jChips = Math.max(0, state.discardsRemaining) * 25;
        break;
      case 28: // Rhythm Crown (TheRunner: +15 Chips per Straight played, +15 if this play has Straight)
        jChips = (stacks + (hasHandType(HAND_TYPE.STRAIGHT) ? 1 : 0)) * 15;
        break;
      case 30: // Straight and Narrow (Order: x3 if Straight)
        if (hasHandType(HAND_TYPE.STRAIGHT)) jMul = 3;
        break;
      case 36: // Cornered Crown (+15 Mult while >= 2 discards remaining)
        if (state.discardsRemaining >= 2) jMult = 15;
        break;
      case 37: // Chaos Crown (+25 Chips per Chaos card in deck)
        jChips = stacks * 25;
        break;
      case 38: // The Benevolent (Hologram: +0.25x per card added)
        jMul = 1 + stacks * 0.25;
        break;
      case 40: // Acquaintances (AbstractJoker: +3 Mult per Informant owned)
        jMult = state.jokers.length * 3;
        break;
      case 42: // Final Throes (Acrobat: x3 on last hand)
        if (state.handsRemaining === 1) jMul = 3;
        break;
      case 44: // The Lurker (SteelJoker: +0.15x per 2 Insignia cards in deck)
        jMul = 1 + stacks * 0.15;
        break;
      case 47: { // Devouring Crown (Vampire: +0.1x per absorbed Insignia)
        const extra = vampireExtraByUid.get(eq.uid) ?? 0;
        jMul = 1 + (stacks + extra) * 0.1;
        break;
      }
      case 51: // Goodwill Crown (sum of all 9 hand levels * 2 -> +Mult)
        jMult = totalHandLevelSum * 2;
        break;
      case 54: // Twin Crown (+2 Mult per One Pair played, +2 on this play if Pair)
        jMult = (stacks + (hasHandType(HAND_TYPE.ONE_PAIR) ? 1 : 0)) * 2;
        break;
      case 55: // Double Dealer (+0.1x per 1-play win)
        jMul = 1 + stacks * 0.1;
        break;
      case 56: // Solitary Crown (base 5 + 4 per unscored card played)
        jMult = 5 + (stacks + unscoredCount) * 4;
        break;
      case 58: // Refreshing Approach (20 + 20*refreshes Chips, 1 + 0.1*refreshes xMult)
        jChips = 20 + stacks * 20;
        jMul = 1 + stacks * 0.1;
        break;
      case 59: // Higher Education (+15 Chips * played hand level)
        jChips = handLevel * 15;
        break;
      case 60: { // Diversity Set (+60 Chips if >=2 scoring cards & all distinct ranks)
        const nonStoneScored = workingScoring.filter((c) => c.enhancement !== 8);
        const uniq = new Set(nonStoneScored.map((c) => c.rank));
        if (nonStoneScored.length >= 2 && uniq.size === nonStoneScored.length) {
          jChips = 60;
        }
        break;
      }
      case 61: { // Cajoling (base 50 + 50 per Straight + 3 same suit)
        const has3Suit = findFlushCards(
          playedCards.filter((c) => c.enhancement !== 8),
          3,
          hasAlliance
        ) !== null;
        const trigNow = hasHandType(HAND_TYPE.STRAIGHT) && has3Suit ? 1 : 0;
        jChips = 50 + (stacks + trigNow) * 50;
        break;
      }
      case 62: // Complete Set (+4 Mult per 5-card all-scoring play)
        jMult = (stacks + (workingScoring.length === 5 ? 1 : 0)) * 4;
        break;
      case 63: // Duality Crown (+15 Mult if exactly 2 scoring cards)
        if (workingScoring.length === 2) jMult = 15;
        break;
      case 64: // Sacrificial Crown (+20 Chips per unscored card)
        jChips = unscoredCount * 20;
        break;
      case 65: // Thief (+20 Chips per card destroyed)
        jChips = stacks * 20;
        break;
      case 66: // Spy (+0.3x per face card destroyed)
        jMul = 1 + stacks * 0.3;
        break;
      case 67: // Assassin (+10 Mult per card below 52)
        jMult = stacks * 10;
        break;
      case 68: // Speculator (+0.2x per Chance trigger)
        jMul = 1 + stacks * 0.2;
        break;
      case 69: // Collector (+0.3x per distinct Insignia type in deck)
        jMul = 1 + stacks * 0.3;
        break;
      case 71: // High Stability (+10 Mult per play with exactly 2 unscored cards)
        jMult = (stacks + (unscoredCount === 2 ? 1 : 0)) * 10;
        break;
      case 72: { // Heir Crown (+3 Chips & +2 Mult per unenhanced scored card)
        const plainCnt = workingScoring.filter((c) => c.enhancement === 0).length;
        jChips = plainCnt * 3;
        jMult = plainCnt * 2;
        break;
      }
    }

    // Apply Informant effect
    if (jChips !== 0) totalChips += jChips;
    if (jMult !== 0) totalMult += jMult;
    if (jMul !== 1) totalMult *= jMul;

    // Apply Informant Edition (after Joker's own effect, exact Lua order!)
    let edChips = 0;
    let edMult = 0;
    let edMul = 1;
    if (eq.edition === 1) edChips = 50;
    else if (eq.edition === 2) edMult = 10;
    else if (eq.edition === 3) edMul = 1.5;

    if (edChips !== 0) totalChips += edChips;
    if (edMult !== 0) totalMult += edMult;
    if (edMul !== 1) totalMult *= edMul;

    if (recordSteps && (jChips !== 0 || jMult !== 0 || jMul !== 1 || edChips !== 0 || edMult !== 0 || edMul !== 1)) {
      const def = getJokerDef(eq.jokerId);
      steps.push({
        phase: 'Informant',
        source: def?.name ?? `Informant #${eq.jokerId}`,
        chipsDelta: jChips + edChips || undefined,
        multDelta: jMult + edMult || undefined,
        multFactor: jMul * edMul !== 1 ? Number((jMul * edMul).toFixed(3)) : undefined,
      });
    }
  }

  const totalScore = Math.floor(totalChips * totalMult);
  const remainingNeeded = Math.max(0, state.targetScore - state.currentScore);

  return {
    playedCards,
    heldCards,
    handType: recognized.handType,
    handName: handDef.name,
    handLevel,
    allHandTypes: recognized.allHandTypes,
    scoringCardUids: workingScoring.map((c) => c.uid),
    baseChips,
    baseMult,
    finalChips: Math.round(totalChips),
    finalMult: Number(totalMult.toFixed(2)),
    totalScore,
    clearsTarget: remainingNeeded > 0 && totalScore >= remainingNeeded,
    steps,
  };
}

/**
 * Evaluates EVERY valid 1–5 card combination from the current hand and returns the top N plays.
 */
export function findBestPlays(state: SGRunState, topN: number = 5): SGPlayEvaluation[] {
  const hand = state.hand;
  const n = hand.length;
  if (n === 0) return [];

  const all: SGPlayEvaluation[] = [];
  const chosen: SGCard[] = [];

  const dfs = (start: number, maxPick: number) => {
    if (chosen.length > 0) {
      all.push(evaluatePlay(state, [...chosen], false));
    }
    if (chosen.length === maxPick) return;
    for (let i = start; i < n; i++) {
      chosen.push(hand[i]);
      dfs(i + 1, maxPick);
      chosen.pop();
    }
  };

  dfs(0, Math.min(5, n));

  all.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    // Prefer preserving Lurk (Steel) & Bind (Gold) cards in hand on ties
    const heldBonus = (ev: SGPlayEvaluation) =>
      ev.heldCards.reduce((s, c) => s + (c.enhancement === 5 ? 3 : c.enhancement === 6 ? 2 : 0), 0);
    const hb = heldBonus(b) - heldBonus(a);
    if (hb !== 0) return hb;
    return a.playedCards.length - b.playedCards.length;
  });

  // Deduplicate identical (handType + totalScore + scoringCardUids) so top plays show genuinely distinct options
  const unique: SGPlayEvaluation[] = [];
  const seen = new Set<string>();
  for (const ev of all) {
    const key = `${ev.handType}:${ev.totalScore}:${ev.scoringCardUids.join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(evaluatePlay(state, ev.playedCards, true));
    if (unique.length >= topN) break;
  }
  return unique;
}

/**
 * Checks whether reordering your equipped Informants (e.g. putting +Integrity before xIntegrity)
 * strictly increases your score on the given play.
 */
export function findBestJokerOrder(
  state: SGRunState,
  playedCards: SGCard[]
): SGReorderSuggestion {
  const currentScore = evaluatePlay(state, playedCards, false).totalScore;
  const jokers = state.jokers;
  if (jokers.length <= 1 || playedCards.length === 0) {
    return {
      improved: false,
      currentScore,
      bestScore: currentScore,
      gain: 0,
      bestOrderUids: jokers.map((j) => j.uid),
    };
  }

  let bestScore = currentScore;
  let bestOrder = jokers.map((j) => j.uid);

  if (jokers.length <= 6) {
    // Exact permutation search (<= 720 permutations, runs in ~1ms)
    const arr = [...jokers];
    const permute = (k: number) => {
      if (k === arr.length) {
        const sc = evaluatePlay({ ...state, jokers: arr }, playedCards, false).totalScore;
        if (sc > bestScore) {
          bestScore = sc;
          bestOrder = arr.map((j) => j.uid);
        }
        return;
      }
      for (let i = k; i < arr.length; i++) {
        [arr[k], arr[i]] = [arr[i], arr[k]];
        permute(k + 1);
        [arr[k], arr[i]] = [arr[i], arr[k]];
      }
    };
    permute(0);
  } else {
    // Heuristic for 7+ Informants: +Chips / +Mult first, xMult / Polychrome last
    const weight = (eq: SGEquippedJoker) => {
      const def = getJokerDef(eq.jokerId);
      const isX =
        eq.edition === 3 ||
        def?.scaling?.scaling === 'multMul' ||
        def?.scaling?.scaling === 'both' ||
        [19, 30, 42].includes(eq.jokerId);
      return isX ? 2 : 1;
    };
    const sorted = [...jokers].sort((a, b) => weight(a) - weight(b));
    const sc = evaluatePlay({ ...state, jokers: sorted }, playedCards, false).totalScore;
    if (sc > bestScore) {
      bestScore = sc;
      bestOrder = sorted.map((j) => j.uid);
    }
  }

  return {
    improved: bestScore > currentScore,
    currentScore,
    bestScore,
    gain: bestScore - currentScore,
    bestOrderUids: bestOrder,
  };
}

/**
 * Recommends the best 1–5 cards to discard when you have discards remaining,
 * using deterministic draw sampling over a standard remaining deck.
 */
export function findBestDiscard(state: SGRunState): SGDiscardRecommendation | null {
  if (state.discardsRemaining <= 0 || state.hand.length < 2) return null;

  const currentBest = findBestPlays(state, 1)[0];
  const currentBestScore = currentBest?.totalScore ?? 0;

  // Build approximate remaining deck (standard 52 minus cards in hand; excluding face cards for The Crownless)
  const inHandKeys = new Set(state.hand.map((c) => `${c.suit}_${c.rank}`));
  const deckPool: SGCard[] = [];
  for (let s = 1 as SuitId; s <= 4; s = (s + 1) as SuitId) {
    for (let r = 1 as CardRank; r <= 13; r = (r + 1) as CardRank) {
      if (state.characterId === 3 && r >= 11) continue; // The Crownless has no face cards
      if (inHandKeys.has(`${s}_${r}`)) continue;
      deckPool.push({
        uid: `sim_${s}_${r}`,
        suit: s,
        rank: r,
        enhancement: 0,
        edition: 0,
      });
    }
  }
  if (deckPool.length < 5) return null;

  // Generate smart discard candidates:
  // 1. Keep dominant suit (chase Flush)
  // 2. Keep pairs / trips (chase Full House / 4oaK)
  // 3. Keep best 4-card Straight draw
  // 4. Keep top high cards + Lurk/Steel cards
  const hasAlliance = state.jokers.some((j) => j.jokerId === 20);
  const candidates: { keep: SGCard[]; reason: string }[] = [];
  const seenKeep = new Set<string>();
  const addCandidate = (keep: SGCard[], reason: string) => {
    const discardCount = state.hand.length - keep.length;
    if (discardCount < 1 || discardCount > 5) return;
    const key = keep
      .map((c) => c.uid)
      .sort()
      .join('|');
    if (seenKeep.has(key)) return;
    seenKeep.add(key);
    candidates.push({ keep, reason });
  };

  // Strategy A: Keep cards of each suit group (Flush chase)
  const suitGroups = hasAlliance ? [1, 3] : [1, 2, 3, 4];
  for (const sg of suitGroups) {
    const matching = state.hand.filter(
      (c) =>
        c.enhancement === 3 ||
        (c.enhancement !== 8 && getEffectiveSuitGroup(c.suit, hasAlliance) === sg)
    );
    if (matching.length >= 3) {
      const suitName =
        hasAlliance
          ? sg === 1
            ? 'Moon/Rose'
            : 'Snowflake/Feather'
          : SCARLET_GAMBIT_DATA.suits.find((s) => s.id === sg)?.name ?? 'Suit';
      addCandidate(matching, `Chase ${suitName} Flush (${matching.length} suited cards)`);
    }
  }

  // Strategy B: Keep all paired/tripled ranks + Steel/Lurk cards (Full House / 4oaK chase)
  const rankCounts = new Map<number, SGCard[]>();
  for (const c of state.hand) {
    if (c.enhancement === 8) continue;
    const arr = rankCounts.get(c.rank) ?? [];
    arr.push(c);
    rankCounts.set(c.rank, arr);
  }
  const pairedCards = Array.from(rankCounts.values())
    .filter((g) => g.length >= 2)
    .flat();
  if (pairedCards.length >= 2) {
    const steelExtra = state.hand.filter(
      (c) => c.enhancement === 5 && !pairedCards.some((p) => p.uid === c.uid)
    );
    addCandidate([...pairedCards, ...steelExtra], 'Keep pairs/trips to chase Full House or 4-of-a-Kind');
  }

  // Strategy C: Keep highest chip cards & enhanced cards (drop weakest 3–5 cards)
  const byValue = [...state.hand].sort((a, b) => {
    const scoreCard = (c: SGCard) =>
      getCardBaseChips(c.rank) +
      (c.enhancement === 5 ? 25 : c.enhancement > 0 ? 12 : 0) +
      (c.edition > 0 ? 18 : 0);
    return scoreCard(b) - scoreCard(a);
  });
  for (const dropN of [3, 4, 5]) {
    if (state.hand.length - dropN >= 2) {
      addCandidate(
        byValue.slice(0, state.hand.length - dropN),
        `Cycle ${dropN} lowest-value cards for stronger draws`
      );
    }
  }

  // Deterministic LCG sampler so recommendations never flicker between renders
  let seed = 133742;
  const randInt = (max: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  };

  const SAMPLES = 24;
  const nextStateBase: SGRunState = {
    ...state,
    discardsRemaining: Math.max(0, state.discardsRemaining - 1),
  };

  let bestRec: SGDiscardRecommendation | null = null;
  for (const cand of candidates) {
    const keepUids = new Set(cand.keep.map((c) => c.uid));
    const discardCards = state.hand.filter((c) => !keepUids.has(c.uid));
    const drawN = discardCards.length;
    let sumScore = 0;

    for (let s = 0; s < SAMPLES; s++) {
      // Sample drawN distinct cards from deckPool
      const drawn: SGCard[] = [];
      const pickedIdx = new Set<number>();
      while (drawn.length < drawN && pickedIdx.size < deckPool.length) {
        const idx = randInt(deckPool.length);
        if (!pickedIdx.has(idx)) {
          pickedIdx.add(idx);
          drawn.push(deckPool[idx]);
        }
      }
      const simHand = [...cand.keep, ...drawn];
      const top = findBestPlays({ ...nextStateBase, hand: simHand }, 1)[0];
      sumScore += top?.totalScore ?? 0;
    }

    const avgNext = Math.round(sumScore / SAMPLES);
    if (!bestRec || avgNext > bestRec.expectedNextScore) {
      bestRec = {
        discardCards,
        keepCards: cand.keep,
        expectedNextScore: avgNext,
        currentBestScore,
        expectedGain: avgNext - currentBestScore,
        reason: cand.reason,
      };
    }
  }

  return bestRec;
}

/**
 * Evaluates Shop ("Table Service") offers against your active run, measuring exact marginal
 * score gain + scaling/economy value + open slot constraints.
 */
export function evaluateShopOffers(state: SGRunState, offers: SGShopOffer[]): SGShopAdvice[] {
  const baseBest = state.hand.length > 0 ? findBestPlays(state, 1)[0] : null;
  const baseScore = baseBest?.totalScore ?? 0;
  const maxSlots = getMaxJokerSlots(state);
  const hasFreeSlot = state.jokers.length < maxSlots;

  // Baseline hand to score against even if user is in Shop with empty hand picker
  const probeHand: SGCard[] =
    state.hand.length >= 5
      ? state.hand
      : [
          { uid: 'p1', suit: 2, rank: 13, enhancement: 0, edition: 0 },
          { uid: 'p2', suit: 2, rank: 12, enhancement: 0, edition: 0 },
          { uid: 'p3', suit: 2, rank: 11, enhancement: 0, edition: 0 },
          { uid: 'p4', suit: 2, rank: 10, enhancement: 0, edition: 0 },
          { uid: 'p5', suit: 2, rank: 9, enhancement: 0, edition: 0 },
          { uid: 'p6', suit: 1, rank: 13, enhancement: 0, edition: 0 },
          { uid: 'p7', suit: 3, rank: 12, enhancement: 0, edition: 0 },
        ];
  const probeState: SGRunState = state.hand.length >= 5 ? state : { ...state, hand: probeHand };
  const probeBaseScore =
    state.hand.length >= 5 ? baseScore : findBestPlays(probeState, 1)[0]?.totalScore ?? 1;

  const advice: SGShopAdvice[] = offers.map((offer) => {
    const affordable = state.money >= offer.price;

    if (offer.kind === 'joker') {
      const def = getJokerDef(offer.itemId);
      if (!def) {
        return {
          offer,
          name: `Informant #${offer.itemId}`,
          icon: '',
          affordable,
          verdict: 'SKIP',
          score: 0,
          projectedScoreGain: 0,
          reason: 'Unknown Informant',
        };
      }

      const simEq: SGEquippedJoker = {
        uid: `shop_${offer.uid}`,
        jokerId: def.id,
        edition: offer.edition ?? 0,
        stacks: def.scaling ? 3 : 0, // modest early-mid run scaling projection
      };

      let bestGain = 0;
      let replaceName: string | undefined;

      if (hasFreeSlot || offer.edition === 4) {
        const nextScore =
          findBestPlays({ ...probeState, jokers: [...probeState.jokers, simEq] }, 1)[0]
            ?.totalScore ?? probeBaseScore;
        bestGain = nextScore - probeBaseScore;
      } else {
        // Evaluate swapping with each currently equipped Informant
        for (let i = 0; i < probeState.jokers.length; i++) {
          const swapped = [...probeState.jokers];
          swapped[i] = simEq;
          const nextScore =
            findBestPlays({ ...probeState, jokers: swapped }, 1)[0]?.totalScore ?? probeBaseScore;
          const gain = nextScore - probeBaseScore;
          if (gain > bestGain) {
            bestGain = gain;
            replaceName = getJokerDef(probeState.jokers[i].jokerId)?.name;
          }
        }
      }

      const pctGain = probeBaseScore > 0 ? (bestGain / probeBaseScore) * 100 : 0;
      // Extra utility weight for rule-changers, economy, and S-tier xMult scalers
      const utilityBonus =
        [17, 43, 53].includes(def.id)
          ? 28 // Economy
          : [18, 20, 29, 31, 15, 26, 27, 34].includes(def.id)
          ? 38 // Enablers & Retriggers
          : def.scaling?.scaling === 'multMul' || def.scaling?.scaling === 'both'
          ? 42 // xMult scaling
          : def.quality >= 3
          ? 25
          : 0;

      const editionBonus = offer.edition === 4 ? 35 : offer.edition === 3 ? 30 : offer.edition ? 15 : 0;
      const rating = Math.round(pctGain * 1.4 + utilityBonus + editionBonus - offer.price * 2);

      const verdict: SGShopAdvice['verdict'] =
        rating >= 65
          ? 'MUST BUY'
          : rating >= 35
          ? 'STRONG BUY'
          : rating >= 15
          ? 'SITUATIONAL'
          : 'SKIP';

      const parts: string[] = [];
      if (bestGain > 0) parts.push(`+${bestGain.toLocaleString()} pts (+${pctGain.toFixed(0)}%)`);
      if (def.scaling) parts.push(`Scales via ${def.scaling.label}`);
      if (replaceName) parts.push(`Swap out ${replaceName}`);
      if (parts.length === 0) parts.push(def.desc);

      return {
        offer,
        name: def.name,
        icon: def.icon,
        affordable,
        verdict,
        score: rating,
        projectedScoreGain: bestGain,
        reason: parts.join(' · '),
        replaceJokerName: replaceName,
      };
    }

    if (offer.kind === 'planet') {
      const def = PLANET_BY_ID.get(offer.itemId);
      if (!def) {
        return {
          offer,
          name: `Lager #${offer.itemId}`,
          icon: '',
          affordable,
          verdict: 'SKIP',
          score: 0,
          projectedScoreGain: 0,
          reason: 'Unknown Lager',
        };
      }
      const nextLevels = {
        ...probeState.handLevels,
        [def.handType]: (probeState.handLevels[def.handType] ?? 1) + 1,
      };
      const nextScore =
        findBestPlays({ ...probeState, handLevels: nextLevels }, 1)[0]?.totalScore ??
        probeBaseScore;
      const gain = Math.max(0, nextScore - probeBaseScore);
      const pctGain = probeBaseScore > 0 ? (gain / probeBaseScore) * 100 : 0;
      const hasGoodwill = state.jokers.some((j) => j.jokerId === 51); // Goodwill Crown
      const hasQuaffer = state.jokers.some((j) => j.jokerId === 43); // Professional Quaffer
      const synergy = (hasGoodwill ? 24 : 0) + (hasQuaffer ? 20 : 0);
      const rating = Math.round(pctGain * 1.5 + synergy + 12 - offer.price * 2);

      const verdict: SGShopAdvice['verdict'] =
        rating >= 50 ? 'MUST BUY' : rating >= 25 ? 'STRONG BUY' : rating >= 10 ? 'SITUATIONAL' : 'SKIP';
      const handName = HAND_BY_TYPE.get(def.handType)?.name ?? 'Hand';

      return {
        offer,
        name: def.name,
        icon: def.icon,
        affordable,
        verdict,
        score: rating,
        projectedScoreGain: gain,
        reason:
          gain > 0
            ? `Upgrades ${handName} (+${gain.toLocaleString()} pts on current hand)${hasGoodwill ? ' + Goodwill Crown +2 Mult' : ''}`
            : `Upgrades ${handName} (+${HAND_BY_TYPE.get(def.handType)?.growthChips ?? 0} Chips / +${HAND_BY_TYPE.get(def.handType)?.growthMult ?? 0} Mult)${hasGoodwill ? ' + Goodwill Crown synergy' : ''}`,
      };
    }

    // Tarot (Wax Seal)
    const def = TAROT_BY_ID.get(offer.itemId);
    if (!def) {
      return {
        offer,
        name: `Wax Seal #${offer.itemId}`,
        icon: '',
        affordable,
        verdict: 'SKIP',
        score: 0,
        projectedScoreGain: 0,
        reason: 'Unknown Wax Seal',
      };
    }

    const hasWaxCollector = state.jokers.some((j) => j.jokerId === 16);
    const hasDestroyer = state.jokers.some((j) => [65, 66, 67].includes(j.jokerId));
    const hasVampire = state.jokers.some((j) => j.jokerId === 47);

    let rating = 18;
    let reason = def.desc;
    if (def.type === 4) {
      // Data Leak (Hermit: double money up to 20)
      const profit = Math.min(20, state.money) - offer.price;
      rating = profit >= 10 ? 78 : profit >= 4 ? 48 : 8;
      reason = `Instant +${Math.max(0, Math.min(20, state.money))} Insider Info (net ${profit >= 0 ? '+' : ''}${profit})`;
    } else if (def.type === 16) {
      // Ingratiation (Polychrome x1.5)
      rating = 70;
      reason = 'Permanent ×1.5 Integrity (Delight) on a key scoring card';
    } else if (def.type === 10 || def.type === 11) {
      // Disappearance (Steel x1.5 held) or Offering (Glass x2)
      rating = 55;
      reason = def.type === 11 ? 'High-ceiling ×2 Integrity (Sacrifice) on key card' : 'Repeatable ×1.5 Integrity while held (Lurk)';
    } else if (def.type === 19) {
      // Decay (Destroy 2 cards — deck thinning)
      rating = hasDestroyer ? 75 : 46;
      reason = hasDestroyer ? 'Huge deck thinning + direct Informant scaling!' : 'Thins deck by 2 cards for consistent hands';
    } else if (def.type === 17) {
      // Fission (Duplicate card)
      rating = 52;
      reason = 'Duplicates your strongest enhanced/edition card';
    } else if ([5, 6, 7, 8].includes(def.type)) {
      rating = 36;
      reason = 'Suit converter — great for Flush / Straight Flush consistency';
    }
    if (hasWaxCollector) {
      rating += 20;
      reason += ' · Scales Wax Collector';
    }
    if (hasVampire && [1, 2, 3, 9, 10, 11, 12, 13].includes(def.type)) {
      rating += 15;
      reason += ' · Feeds Devouring Crown';
    }

    const verdict: SGShopAdvice['verdict'] =
      rating >= 65 ? 'MUST BUY' : rating >= 38 ? 'STRONG BUY' : rating >= 20 ? 'SITUATIONAL' : 'SKIP';

    return {
      offer,
      name: def.name,
      icon: def.icon,
      affordable,
      verdict,
      score: rating,
      projectedScoreGain: 0,
      reason,
    };
  });

  return advice.sort((a, b) => b.score - a.score);
}
