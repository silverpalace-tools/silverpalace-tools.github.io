import { describe, it, expect } from 'vitest';
import characters from '../data/characters.json';
import motives from '../data/motives.json';
import gacha from '../data/gacha.json';
import {
  analyzePullExport,
  buildPersonalChartDataset,
  mergePullExports,
  parsePullExportJson,
  type GachaCatalog,
  type RawGachaExport,
  type RawGachaPull,
} from './pullTracker';
import {
  aggregateSubmissions,
  buildAnonymizedSubmission,
  hashUidAnonymously,
} from './firebaseStats';
import type { CharacterDef, MotiveDef } from '../types';

const typedChars = characters as unknown as CharacterDef[];
const typedMotives = motives as unknown as MotiveDef[];
const typedGacha = gacha as unknown as GachaCatalog;

function makeDummyPull(
  poolTypeName: string,
  itemName: string,
  itemTypeName: string,
  date: string,
  level: number
): RawGachaPull {
  return {
    pool_type_name: poolTypeName,
    item_name: itemName,
    item_type_name: itemTypeName,
    date,
    level,
  };
}

describe('Silver Palace Pull Tracker Engine', () => {
  it('parses sp_pull_tracker.exe JSON exports and rejects malformed input cleanly', () => {
    const valid = parsePullExportJson(
      JSON.stringify({
        uid: '4000044014',
        region: 'eu',
        pools: {
          '2001': [
            makeDummyPull('Limited-Time Repertoire', 'Cinderella', 'Character', '2026-12-18 09:39:52', 4),
          ],
        },
      })
    );
    expect(valid.error).toBeUndefined();
    expect(valid.data?.uid).toBe('4000044014');
    expect(valid.data?.region).toBe('eu');
    expect(valid.data?.pools['2001']).toHaveLength(1);

    expect(parsePullExportJson('{bad json').error).toBeTruthy();
    expect(parsePullExportJson('{"uid":"123"}').error).toBeTruthy();
  });

  it('computes exact pity counters, Cinderella -> Ashley icon resolution, and Limited off-rate non-reset rule', () => {
    // Chronological order (oldest -> newest) for Limited-Time Repertoire (2001):
    // Pull #1..9: 3-star Motives
    // Pull #10: 4-star Featured Bentham (level=2) -> pity4=10 -> resets pity4
    // Pull #11..19: 3-star Motives
    // Pull #20: 5-star Standard OFF-RATE Rex (level=3) -> does NOT reset Limited 100-pity guarantee!
    // Pull #21..29: 3-star Motives
    // Pull #30: 4-star Off-rate Susan (level=1) -> exact 10 pulls after 5-star Rex!
    // Pull #31..34: 3-star Motives
    // Pull #35: 5-star Featured Cinderella (level=4) -> pity5 guarantee = 35 -> resets guarantee to 0!
    // Pull #36..40: 3-star Motives -> current pity5 = 5, pity4 = 5
    const chron2001: RawGachaPull[] = [];
    for (let i = 1; i <= 40; i++) {
      const date = `2026-12-18 10:00:${String(i).padStart(2, '0')}`;
      if (i === 10) {
        chron2001.push(makeDummyPull('Limited-Time Repertoire', 'Bentham', 'Character', date, 2));
      } else if (i === 20) {
        chron2001.push(makeDummyPull('Limited-Time Repertoire', 'Rex', 'Character', date, 3));
      } else if (i === 30) {
        chron2001.push(makeDummyPull('Limited-Time Repertoire', 'Susan', 'Character', date, 1));
      } else if (i === 35) {
        chron2001.push(makeDummyPull('Limited-Time Repertoire', 'Cinderella', 'Character', date, 4));
      } else {
        chron2001.push(makeDummyPull('Limited-Time Repertoire', 'The Coin Mystery', 'Motive', date, 0));
      }
    }

    // Export format is newest-first
    const exp: RawGachaExport = {
      uid: '4000044014',
      region: 'eu',
      pools: {
        '2001': [...chron2001].reverse(),
        '3001': [
          makeDummyPull('Limited-Time Monologue', 'The Burning Stone Mystery', 'Motive', '2026-12-22 00:51:46', 4),
        ],
        '1001': [
          makeDummyPull('Standard Repertoire', 'Rex', 'Character', '2026-12-22 18:07:39', 3),
        ],
        '1002': [],
      },
    };

    const res = analyzePullExport(exp, typedGacha, typedChars, typedMotives);
    expect(res.totalPulls).toBe(42);
    expect(res.total5Stars).toBe(4);
    expect(res.totalFeatured5Stars).toBe(2);
    expect(res.totalOffRate5Stars).toBe(2);

    const b2001 = res.banners.find((b) => b.poolId === '2001')!;
    expect(b2001.hardPity).toBe(100);
    expect(b2001.currentPity5).toBe(5);
    expect(b2001.currentPity4).toBe(5);
    expect(b2001.fiveStarPulls).toHaveLength(2);

    // Newest 5-star is Cinderella -> resolved to Ashley (id=1501) with real icon and guarantee pity 35 (NOT reset by Rex at #20!)
    const cind = b2001.fiveStarPulls[0];
    expect(cind.charId).toBe(1501);
    expect(cind.displayName).toBe('Ashley (Cinderella)');
    expect(cind.icon).toContain('assets/characters/');
    expect(cind.pity5).toBe(35);
    expect(cind.pity5Any).toBe(15);
    expect(cind.isFeatured).toBe(true);

    // Older 5-star is off-rate Rex at #20
    const rex = b2001.fiveStarPulls[1];
    expect(rex.charId).toBe(1503);
    expect(rex.isFeatured).toBe(false);
    expect(rex.pity5).toBe(20);

    // Standard Repertoire exposes 200-pull Opening Act Curation selector target
    const b1001 = res.banners.find((b) => b.poolId === '1001')!;
    expect(b1001.selectorAt).toBe(200);

    // Limited Motive banner resolves The Burning Stone Mystery icon
    const b3001 = res.banners.find((b) => b.poolId === '3001')!;
    expect(b3001.hardPity).toBe(80);
    expect(b3001.fiveStarPulls[0].motiveId).toBe(12053001);
    expect(b3001.fiveStarPulls[0].icon).toContain('assets/motives/');
  });

  it('merges overlapping pull exports cleanly without duplicating identical 10-pull timestamps', () => {
    const p1 = makeDummyPull('Limited-Time Repertoire', 'The Coin Mystery', 'Motive', '2026-12-18 00:01:00', 0);
    const p2 = makeDummyPull('Limited-Time Repertoire', 'Firtho', 'Character', '2026-12-18 00:01:00', 2);
    const p3 = makeDummyPull('Limited-Time Repertoire', 'The Coin Mystery', 'Motive', '2026-12-18 00:01:00', 0);
    const p4 = makeDummyPull('Limited-Time Repertoire', 'Cinderella', 'Character', '2026-12-19 12:00:00', 4);
    const p5 = makeDummyPull('Limited-Time Repertoire', 'Argos', 'Character', '2026-12-20 15:00:00', 2);

    const existing: RawGachaExport = {
      uid: '4000044014',
      region: 'eu',
      pools: { '2001': [p4, p3, p2, p1] }, // newest-first
    };
    const incoming: RawGachaExport = {
      uid: '4000044014',
      region: 'eu',
      pools: { '2001': [p5, p4, p3] }, // overlaps [p4, p3] with existing + adds [p5]
    };

    const { merged, addedCount } = mergePullExports(existing, incoming);
    expect(addedCount).toBe(1);
    expect(merged.pools['2001']).toHaveLength(5);
    expect(merged.pools['2001'][0].item_name).toBe('Argos');
    expect(merged.pools['2001'][1].item_name).toBe('Cinderella');
    expect(merged.pools['2001'][4].date).toBe('2026-12-18 00:01:00');

    // Re-importing the exact same export adds 0 duplicates
    const dupCheck = mergePullExports(merged, incoming);
    expect(dupCheck.addedCount).toBe(0);
    expect(dupCheck.merged.pools['2001']).toHaveLength(5);
  });

  it('anonymizes UIDs with SHA-256 and aggregates multiple community submissions accurately', async () => {
    const h1 = await hashUidAnonymously('4000044014');
    const h2 = await hashUidAnonymously('4000044014');
    const h3 = await hashUidAnonymously('4000099999');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toMatch(/^[a-f0-9]{16,32}$/);

    const expA: RawGachaExport = {
      uid: '4000044014',
      region: 'eu',
      pools: {
        '2001': [
          makeDummyPull('Limited-Time Repertoire', 'Cinderella', 'Character', '2026-12-18 09:39:52', 4),
          ...Array.from({ length: 19 }, (_, i) =>
            makeDummyPull('Limited-Time Repertoire', 'The Coin Mystery', 'Motive', `2026-12-18 09:00:${String(i).padStart(2, '0')}`, 0)
          ),
        ],
      },
    };
    const expB: RawGachaExport = {
      uid: '4000099999',
      region: 'na',
      pools: {
        '2001': [
          makeDummyPull('Limited-Time Repertoire', 'Rex', 'Character', '2026-12-19 10:00:00', 3),
          ...Array.from({ length: 59 }, (_, i) =>
            makeDummyPull('Limited-Time Repertoire', 'The Coin Mystery', 'Motive', `2026-12-19 09:00:${String(i).padStart(2, '0')}`, 0)
          ),
        ],
      },
    };

    const subA = buildAnonymizedSubmission(analyzePullExport(expA, typedGacha, typedChars, typedMotives));
    const subB = buildAnonymizedSubmission(analyzePullExport(expB, typedGacha, typedChars, typedMotives));
    const agg = aggregateSubmissions([subA, subB]);

    expect(agg.contributorCount).toBe(2);
    expect(agg.totalPulls).toBe(80);
    expect(agg.total5Stars).toBe(2);
    expect(agg.totalFeatured5Stars).toBe(1);
    expect(agg.totalOffRate5Stars).toBe(1);
    expect(agg.fiveStarRatePct).toBeCloseTo(2.5, 4);
    expect(agg.avgPity5).toBeCloseTo(40, 4); // (20 + 60) / 2
    expect(agg.topCharacters).toHaveLength(2);
    expect(agg.regions).toEqual({ EU: 1, NA: 1 });
    expect(agg.pity5Exact).toEqual({ 20: 1, 60: 1 });
    expect(agg.dailyTimeline).toEqual([
      { day: '2026-12-18', total: 20, ssr: 1, sr: 0, three: 19 },
      { day: '2026-12-19', total: 60, ssr: 1, sr: 0, three: 59 },
    ]);
  });

  it('computes exact 5★ and 4★ per-pity histograms and per-banner chart datasets', () => {
    const chron2001: RawGachaPull[] = [];
    for (let i = 1; i <= 25; i++) {
      const date = `2026-12-20 12:00:${String(i).padStart(2, '0')}`;
      if (i === 4) {
        chron2001.push(makeDummyPull('Limited-Time Repertoire', 'Bentham', 'Character', date, 2));
      } else if (i === 14) {
        chron2001.push(makeDummyPull('Limited-Time Repertoire', 'Susan', 'Character', date, 1));
      } else if (i === 24) {
        chron2001.push(makeDummyPull('Limited-Time Repertoire', 'Cinderella', 'Character', date, 4));
      } else {
        chron2001.push(makeDummyPull('Limited-Time Repertoire', 'The Coin Mystery', 'Motive', date, 0));
      }
    }

    const exp: RawGachaExport = {
      uid: '4000044014',
      region: 'eu',
      pools: {
        '2001': [...chron2001].reverse(),
        '1001': [
          makeDummyPull('Standard Repertoire', 'Rex', 'Character', '2026-12-21 15:00:00', 3),
          makeDummyPull('Standard Repertoire', 'Firtho', 'Character', '2026-12-21 14:59:59', 1),
        ],
        '3001': [
          makeDummyPull('Limited-Time Monologue', 'The Burning Stone Mystery', 'Motive', '2026-12-21 16:00:00', 4),
          ...Array.from({ length: 14 }, (_, i) =>
            makeDummyPull('Limited-Time Monologue', 'The Coin Mystery', 'Motive', `2026-12-21 15:59:${String(i).padStart(2, '0')}`, 0)
          ),
        ],
      },
    };

    const res = analyzePullExport(exp, typedGacha, typedChars, typedMotives);
    expect(res.pity5Exact).toEqual({ 24: 1, 2: 1, 15: 1 });
    expect(res.pity5CharLimited).toEqual({ 24: 1 });
    expect(res.pity5CharStandard).toEqual({ 2: 1 });
    expect(res.pity5Motive).toEqual({ 15: 1 });
    expect(res.pity4Exact).toEqual({ 4: 1, 10: 1, 1: 1 });
    expect(res.dailyTimeline).toEqual([
      { day: '2026-12-20', total: 25, ssr: 1, sr: 2, three: 22 },
      { day: '2026-12-21', total: 17, ssr: 2, sr: 1, three: 14 },
    ]);

    const allChart = buildPersonalChartDataset(res, 'all');
    expect(allChart.maxPity5).toBe(100);
    expect(allChart.totalPulls).toBe(42);
    expect(allChart.pity5CharLimited).toEqual({ 24: 1 });
    expect(allChart.pity5CharStandard).toEqual({ 2: 1 });
    expect(allChart.pity5Motive).toEqual({ 15: 1 });

    const stdChart = buildPersonalChartDataset(res, '1001');
    expect(stdChart.maxPity5).toBe(80);
    expect(stdChart.totalPulls).toBe(2);
    expect(stdChart.pity5Exact).toEqual({ 2: 1 });
    expect(stdChart.pity4Exact).toEqual({ 1: 1 });

    // Aggregating with a legacy submission missing split 5★ / pity4Counts / dailyCounts should not crash
    const sub = buildAnonymizedSubmission(res);
    expect(sub.pity5CharLimited).toEqual({ '24': 1 });
    expect(sub.pity5CharStandard).toEqual({ '2': 1 });
    expect(sub.pity5Motive).toEqual({ '15': 1 });
    expect(sub.pity4Counts).toEqual({ '1': 1, '4': 1, '10': 1 });
    const legacySub = {
      ...sub,
      pity5CharLimited: undefined,
      pity5CharStandard: undefined,
      pity5Motive: undefined,
      pity4Counts: undefined,
      dailyCounts: undefined,
    };
    const agg = aggregateSubmissions([sub, legacySub]);
    expect(agg.pity5CharLimited).toEqual({ 24: 1 });
    expect(agg.pity5CharStandard).toEqual({ 2: 1 });
    expect(agg.pity5Motive).toEqual({ 15: 1 });
    expect(agg.pity4Exact).toEqual({ 1: 1, 4: 1, 10: 1 });
    expect(agg.pity5Exact).toEqual({ 2: 2, 15: 2, 24: 2 });
  });

  it('tracks pulls-between-5★ (pity5Any) separately from Featured Guarantee (pity5) and averages true pulls per 5★', () => {
    // Reproduces Limited-Time Monologue (80 hard guarantee):
    // Pull #67 = off-banner Standard 5★ (The Daydream Mystery)
    // Pull #80 = featured Rate-Up 5★ (The Burning Stone Mystery) -> 13 pulls apart, hits 80/80 Guarantee
    const chron3001: RawGachaPull[] = [];
    for (let i = 1; i <= 80; i++) {
      const date = `2026-12-20 19:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`;
      if (i === 67) {
        chron3001.push(makeDummyPull('Limited-Time Monologue', 'The Daydream Mystery', 'Motive', date, 3));
      } else if (i === 80) {
        chron3001.push(makeDummyPull('Limited-Time Monologue', 'The Burning Stone Mystery', 'Motive', date, 4));
      } else {
        chron3001.push(makeDummyPull('Limited-Time Monologue', 'The Coin Mystery', 'Motive', date, 0));
      }
    }

    const exp: RawGachaExport = {
      uid: '4000044014',
      region: 'eu',
      pools: { '3001': [...chron3001].reverse() },
    };

    const res = analyzePullExport(exp, typedGacha, typedChars, typedMotives);
    const b3001 = res.banners.find((b) => b.poolId === '3001')!;
    expect(b3001.totalPulls).toBe(80);
    expect(b3001.currentPity5).toBe(0);
    expect(b3001.currentPity5Any).toBe(0);
    // Average pulls per 5★ must be (67 + 13) / 2 = 40.0, NOT (67 + 80) / 2 = 73.5
    expect(b3001.avgPity5).toBeCloseTo(40, 4);
    expect(res.avgPity5Overall).toBeCloseTo(40, 4);
    expect(res.pity5Motive).toEqual({ 67: 1, 13: 1 });

    // Burning Stone Mystery (#80): 13 pulls since last 5★, 80/80 Featured Guarantee
    const featuredPull = b3001.fiveStarPulls[0];
    expect(featuredPull.pity5Any).toBe(13);
    expect(featuredPull.pity5).toBe(80);
    expect(featuredPull.isFeatured).toBe(true);

    // Daydream Mystery (#67): 67 pulls since start, does NOT reset Featured Guarantee
    const offRatePull = b3001.fiveStarPulls[1];
    expect(offRatePull.pity5Any).toBe(67);
    expect(offRatePull.pity5).toBe(67);
    expect(offRatePull.isFeatured).toBe(false);

    // Pull #68 immediately after off-banner 5★: pity5Any resets to 1, while Guarantee continues at 68
    const pull68 = b3001.pulls.find((p) => p.index === 68)!;
    expect(pull68.pity5Any).toBe(1);
    expect(pull68.pity5).toBe(68);

    // Mid-pity check (72 pulls total = 5 pulls after off-banner at #67)
    const expMid: RawGachaExport = {
      uid: '4000044014',
      region: 'eu',
      pools: { '3001': [...chron3001.slice(0, 72)].reverse() },
    };
    const resMid = analyzePullExport(expMid, typedGacha, typedChars, typedMotives);
    const bMid = resMid.banners.find((b) => b.poolId === '3001')!;
    expect(bMid.currentPity5).toBe(72);
    expect(bMid.currentPity5Any).toBe(5);
  });
});
