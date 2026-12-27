import { describe, expect, it } from 'vitest';
import rawCharacters from './characters.json';
import rawMotives from './motives.json';
import rawEpiphanies from './epiphanies.json';
import rawSuits from './suits.json';
import rawQuests from './quests.json';
import {
  CHARACTER_RECOMMENDATIONS,
  getBestCharsForEpiphany,
  getBestCharsForMotive,
  getBestCharsForSuit,
} from './wikiRecommendations';
import type { CharacterDef, EpiphanyDef, MotiveDef, SubSuitDef } from '../types';

const characters = rawCharacters as unknown as CharacterDef[];
const motives = rawMotives as unknown as MotiveDef[];
const epiphanies = rawEpiphanies as unknown as EpiphanyDef[];
const suits = rawSuits as unknown as SubSuitDef[];

describe('Wiki BiS recommendations integrity', () => {
  const motiveById = new Map(motives.map((m) => [m.id, m]));
  const epiphanyById = new Map(epiphanies.map((e) => [e.id, e]));
  const suitById = new Map(suits.map((s) => [s.id, s]));

  it('covers all 21 playable characters with valid BiS & Alt Motives, Epiphanies, and Suits', () => {
    expect(characters.length).toBe(21);
    for (const c of characters) {
      const rec = CHARACTER_RECOMMENDATIONS[c.id];
      expect(rec, `Missing BiS recommendation for ${c.name} (${c.id})`).toBeDefined();

      // BiS & Alt Motives must exist AND match the character's Identity (role)!
      const bisMotive = motiveById.get(rec.bisMotiveId);
      expect(bisMotive, `Invalid BiS motive ${rec.bisMotiveId} for ${c.name}`).toBeDefined();
      expect(
        bisMotive!.identityId,
        `Motive ${bisMotive!.name} identity mismatch for ${c.name}`
      ).toBe(c.identityId);

      for (const amId of rec.altMotiveIds) {
        const am = motiveById.get(amId);
        expect(am, `Invalid alt motive ${amId} for ${c.name}`).toBeDefined();
        expect(am!.identityId, `Alt motive ${am!.name} identity mismatch for ${c.name}`).toBe(
          c.identityId
        );
      }

      // BiS & Alt Epiphanies must exist
      expect(
        epiphanyById.get(rec.bisEpiphanyId),
        `Invalid BiS epiphany ${rec.bisEpiphanyId} for ${c.name}`
      ).toBeDefined();
      for (const aeId of rec.altEpiphanyIds) {
        expect(epiphanyById.get(aeId), `Invalid alt epiphany ${aeId} for ${c.name}`).toBeDefined();
      }

      // BiS & Alt Suits must exist
      expect(
        suitById.get(rec.bisSuitId),
        `Invalid BiS suit ${rec.bisSuitId} for ${c.name}`
      ).toBeDefined();
      for (const asId of rec.altSuitIds) {
        expect(suitById.get(asId), `Invalid alt suit ${asId} for ${c.name}`).toBeDefined();
      }
    }
  });

  it('returns reverse lookups cleanly for Epiphanies, Motives, and Suits', () => {
    const morgue = getBestCharsForEpiphany(19);
    expect(morgue.map((x) => x.charId)).toEqual([1001, 1002]);
    expect(getBestCharsForMotive(12053001)[0]).toEqual({ charId: 1501, tier: 'BiS' });
    expect(getBestCharsForSuit(13).some((x) => x.charId === 1501 && x.tier === 'BiS')).toBe(true);
  });

  it('validates quests.json integrity (all quests, reward items, icons, and totals)', () => {
    const qData = rawQuests as {
      summary: { totalQuests: number; questsWithRewards: number; totalReactorCrystals: number; totalOunce: number };
      categories: { id: string; count: number }[];
      items: Record<string, { id: number; name: string; rarity: number; icon: string }>;
      quests: { id: number; cat: string; name: string; rewards: { id: number; qty: number }[] }[];
    };
    expect(qData.quests.length).toBeGreaterThanOrEqual(400);
    expect(qData.summary.totalReactorCrystals).toBeGreaterThan(5000);
    expect(qData.summary.totalOunce).toBeGreaterThan(1000000);

    const validCats = new Set(qData.categories.map((c) => c.id));
    for (const q of qData.quests) {
      expect(validCats.has(q.cat)).toBe(true);
      expect(q.name.length).toBeGreaterThan(0);
      for (const rw of q.rewards) {
        const item = qData.items[String(rw.id)];
        expect(item, `Missing reward item ${rw.id} on quest ${q.id}`).toBeDefined();
        expect(item.icon.length, `Missing icon for reward item ${item.name}`).toBeGreaterThan(0);
        expect(rw.qty).toBeGreaterThan(0);
      }
    }
  });
});
