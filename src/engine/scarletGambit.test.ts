import { describe, expect, it } from 'vitest';
import {
  evaluatePlay,
  evaluateShopOffers,
  findBestDiscard,
  findBestJokerOrder,
  findBestPlays,
  HAND_TYPE,
  makeDefaultHandLevels,
  recognizeHand,
  type SGCard,
  type SGRunState,
} from './scarletGambit';

function card(
  uid: string,
  suit: 1 | 2 | 3 | 4,
  rank: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13,
  enhancement: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 = 0,
  edition: 0 | 1 | 2 | 3 | 4 = 0
): SGCard {
  return { uid, suit, rank, enhancement, edition };
}

function baseState(overrides: Partial<SGRunState> = {}): SGRunState {
  return {
    characterId: 1,
    hand: [],
    jokers: [],
    handLevels: makeDefaultHandLevels(),
    handsRemaining: 4,
    discardsRemaining: 4,
    money: 15,
    currentScore: 0,
    targetScore: 1000,
    useExpectedLucky: true,
    ...overrides,
  };
}

describe('Scarlet Gambit (Silver Palace Balatro) Engine', () => {
  it('recognizes standard hands and Silver Palace rule-changing Informants (Clemency & Alliance)', () => {
    // 4-card Flush requires Clemency (ID 18) + Alliance (ID 20: Moon=1 & Rose=2 same suit)
    const fourCards = [
      card('c1', 1, 13), // Moon K
      card('c2', 2, 12), // Rose Q
      card('c3', 1, 10), // Moon 10
      card('c4', 2, 7),  // Rose 7
    ];
    const normal = recognizeHand(fourCards, []);
    expect(normal.handType).toBe(HAND_TYPE.HIGH_CARD);

    const withClemencyAlliance = recognizeHand(fourCards, [
      { uid: 'j1', jokerId: 18, edition: 0, stacks: 0 },
      { uid: 'j2', jokerId: 20, edition: 0, stacks: 0 },
    ]);
    expect(withClemencyAlliance.handType).toBe(HAND_TYPE.FLUSH);
    expect(withClemencyAlliance.scoringCards).toHaveLength(4);
  });

  it('calculates exact base score, card chips, enhancements, editions, retriggers, and Informant order', () => {
    // Play Two Kings of Rose (One Pair Lv.2: base 30+15=45 chips, 2+2=4 mult)
    // K of Rose (10 chips) + K of Rose (10 chips)
    // Equipped: Bloodrose Crown (ID 2: +3 Mult per Rose), Coronation (ID 35: x2 Mult per K/Q), Encore (ID 34: retrigger Face x1)
    // Held in hand: 1 Lurk (Steel, enhancement=5) card -> x1.5 Mult
    const played = [card('k1', 2, 13), card('k2', 2, 13)];
    const held = [card('h1', 1, 2, 5)];
    const levels = makeDefaultHandLevels();
    levels[HAND_TYPE.ONE_PAIR] = 2;

    const st = baseState({
      hand: [...played, ...held],
      handLevels: levels,
      jokers: [
        { uid: 'j1', jokerId: 2, edition: 0, stacks: 0 },  // Bloodrose Crown (+3 Mult)
        { uid: 'j2', jokerId: 35, edition: 0, stacks: 0 }, // Coronation (x2 Mult)
        { uid: 'j3', jokerId: 34, edition: 0, stacks: 0 }, // Encore (+1 face retrigger)
      ],
    });

    const res = evaluatePlay(st, played, true);
    // Chips: 45 base + 2 cards * 2 triggers * 10 = 85
    // Mult step-by-step (each of 4 triggers: +3 then x2):
    // start 4 -> (4+3)*2=14 -> (14+3)*2=34 -> (34+3)*2=74 -> (74+3)*2=154
    // Held Lurk steel: 154 * 1.5 = 231
    // Total: 85 * 231 = 19,635
    expect(res.finalChips).toBe(85);
    expect(res.finalMult).toBe(231);
    expect(res.totalScore).toBe(19635);
    expect(res.clearsTarget).toBe(true);
  });

  it('detects optimal Informant ordering (+Integrity left of xIntegrity)', () => {
    // Flush of 5 Roses: Family Ties (ID 19, x2) placed BEFORE Family Crown (ID 9, +10) is suboptimal!
    const flush = [
      card('r1', 2, 1),
      card('r2', 2, 13),
      card('r3', 2, 10),
      card('r4', 2, 7),
      card('r5', 2, 4),
    ];
    const st = baseState({
      hand: flush,
      jokers: [
        { uid: 'xmult', jokerId: 19, edition: 0, stacks: 0 }, // Family Ties x2
        { uid: 'addmult', jokerId: 9, edition: 0, stacks: 0 }, // Family Crown +10
      ],
    });

    const reorder = findBestJokerOrder(st, flush);
    expect(reorder.improved).toBe(true);
    expect(reorder.bestOrderUids).toEqual(['addmult', 'xmult']);
    // Chips = 50 + (11+10+10+7+4) = 92; Wrong order: (6*2+10)=22 -> 2024; Right order: (6+10)*2=32 -> 2944 (+920)
    expect(reorder.currentScore).toBe(2024);
    expect(reorder.bestScore).toBe(2944);
    expect(reorder.gain).toBe(920);
  });

  it('finds best play, discard advice, and shop buy rankings cleanly', () => {
    const hand = [
      card('c1', 2, 13),
      card('c2', 1, 13),
      card('c3', 3, 13),
      card('c4', 2, 9),
      card('c5', 4, 9),
      card('c6', 3, 2),
      card('c7', 4, 3),
    ];
    const st = baseState({ hand, money: 16 });
    const topPlays = findBestPlays(st, 3);
    expect(topPlays[0].handType).toBe(HAND_TYPE.FULL_HOUSE);

    const disc = findBestDiscard(st);
    expect(disc).not.toBeNull();
    expect(disc!.discardCards.length).toBeGreaterThanOrEqual(1);

    const shopAdvice = evaluateShopOffers(st, [
      { uid: 'o1', kind: 'joker', itemId: 6, price: 4 },  // Trio Crown (+12 Mult on 3oaK)
      { uid: 'o2', kind: 'planet', itemId: 3, price: 3 }, // Smokey Lager (Full House)
      { uid: 'o3', kind: 'tarot', itemId: 4, price: 4 },  // Data Leak (Double Insider Info)
    ]);
    expect(shopAdvice).toHaveLength(3);
    expect(shopAdvice[0].score).toBeGreaterThan(0);
  });
});
