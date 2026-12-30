import { describe, expect, it } from 'vitest';
import gachaRaw from '../data/gacha.json';
import gachaI18nRaw from '../data/gachaI18n.json';
import type { GachaCatalog } from './pullTracker';
import {
  assembleScreenshotPages,
  buildExportFromPreview,
  detectRevelationModal,
  inferPullLevel,
  matchItemKind,
  matchItemName,
  matchPoolType,
  parsePageNumber,
  parseTimestamp,
  parseUid,
  type GachaI18nCatalog,
  type ParsedScreenshotPage,
} from './pullScreenshotParser';

const gacha = gachaRaw as unknown as GachaCatalog;
const i18n = gachaI18nRaw as unknown as GachaI18nCatalog;

describe('pullScreenshotParser', () => {
  it('matches English & German items with OCR typos and aliases', () => {
    const coinEn = matchItemName('The Coin Mystery', 'Motive', 'en', i18n);
    expect(coinEn?.item.canonical).toBe('The Coin Mystery');
    expect(coinEn?.item.rarity).toBe(3);

    const coinTypo = matchItemName('The Rich Fragranee Mysterv', 'Motive', 'en', i18n);
    expect(coinTypo?.item.canonical).toBe('The Rich Fragrance Mystery');

    const coinDe = matchItemName('Das Rätsel der Münze', 'Motive', 'de', i18n);
    expect(coinDe?.item.canonical).toBe('The Coin Mystery');

    const ashleyAlias = matchItemName('Cinderella', 'Character', 'en', i18n);
    expect(ashleyAlias?.item.canonical).toBe('Ashley');
    expect(ashleyAlias?.item.rarity).toBe(5);
  });

  it('matches localized banner pool types and item kinds', () => {
    expect(matchPoolType('Limited-Time Repertoire', 'en', i18n)?.poolId).toBe('2001');
    expect(matchPoolType('Zeitlich begrenztes Repertoire', 'de', i18n)?.poolId).toBe('2001');
    expect(matchPoolType('Standard-Monolog', 'de', i18n)?.poolId).toBe('1002');

    expect(matchItemKind('Motive', 'en', i18n)).toBe('Motive');
    expect(matchItemKind('Motiv', 'de', i18n)).toBe('Motive');
    expect(matchItemKind('Charaktere', 'de', i18n)).toBe('Character');
  });

  it('parses timestamps, pagination, and UID cleanly', () => {
    expect(parseTimestamp('2026-12-22 19:10:44')).toBe('2026-12-22 19:10:44');
    expect(parseTimestamp('2O26-12-19 11:16:42')).toBe('2026-12-19 11:16:42');
    expect(parsePageNumber('1 / 18')).toEqual({ page: 1, totalPages: 18 });
    expect(parsePageNumber('I / 18')).toEqual({ page: 1, totalPages: 18 });
    expect(parseUid('UID: 4000044014 | 22ms')).toBe('4000044014');
  });

  it('infers featured vs off-rate level codes accurately', () => {
    // Ashley (1501) on Limited-Time Repertoire (2001) -> featured 5★ (level 4)
    expect(inferPullLevel('2001', 1501, 'Character', 5, gacha)).toBe(4);
    // Standard 5★ (1505) on Limited-Time Repertoire (2001) -> off-rate 5★ (level 3)
    expect(inferPullLevel('2001', 1505, 'Character', 5, gacha)).toBe(3);
    // 3★ Motive -> level 0
    expect(inferPullLevel('2001', 12031001, 'Motive', 3, gacha)).toBe(0);
  });

  it('sorts pages, deduplicates repeats, detects missing pages, and builds RawGachaExport', () => {
    const pages: ParsedScreenshotPage[] = [
      {
        sourceName: 'page3.jpg',
        pageIndex: 3,
        totalPages: 3,
        poolId: '2001',
        poolTypeName: 'Limited-Time Repertoire',
        poolConfidence: 0.98,
        uid: '4000044014',
        avgScore: 0.95,
        rows: [
          {
            rowId: 'r3',
            rawType: 'Motive',
            rawName: 'The Coin Mystery',
            rawPool: 'Limited-Time Repertoire',
            rawTime: '2026-12-18 10:00:00',
            itemName: 'The Coin Mystery',
            itemType: 'Motive',
            itemId: 12031001,
            rarity: 3,
            date: '2026-12-18 10:00:00',
            level: 0,
            matchScore: 1,
            needsReview: false,
          },
        ],
      },
      {
        sourceName: 'page1_dup.jpg',
        pageIndex: 1,
        totalPages: 3,
        poolId: '2001',
        poolTypeName: 'Limited-Time Repertoire',
        poolConfidence: 0.95,
        uid: '4000044014',
        avgScore: 0.8,
        rows: [
          {
            rowId: 'r1_low',
            rawType: 'Character',
            rawName: 'Ashley',
            rawPool: 'Limited-Time Repertoire',
            rawTime: '2026-12-22 19:10:44',
            itemName: 'Ashley',
            itemType: 'Character',
            itemId: 1501,
            rarity: 5,
            date: '2026-12-22 19:10:44',
            level: 4,
            matchScore: 0.8,
            needsReview: false,
          },
        ],
      },
      {
        sourceName: 'page1_best.jpg',
        pageIndex: 1,
        totalPages: 3,
        poolId: '2001',
        poolTypeName: 'Limited-Time Repertoire',
        poolConfidence: 0.99,
        uid: '4000044014',
        avgScore: 1.0,
        rows: [
          {
            rowId: 'r1_best',
            rawType: 'Character',
            rawName: 'Ashley',
            rawPool: 'Limited-Time Repertoire',
            rawTime: '2026-12-22 19:10:44',
            itemName: 'Ashley',
            itemType: 'Character',
            itemId: 1501,
            rarity: 5,
            date: '2026-12-22 19:10:44',
            level: 4,
            matchScore: 1,
            needsReview: false,
          },
        ],
      },
    ];

    const preview = assembleScreenshotPages(pages);
    expect(preview.uid).toBe('4000044014');
    expect(preview.pools).toHaveLength(1);
    expect(preview.pools[0].capturedPages).toEqual([1, 3]);
    expect(preview.pools[0].missingPages).toEqual([2]);
    expect(preview.pools[0].duplicatePagesSkipped).toBe(1);
    // Page 1 comes before Page 3 (newest-first)
    expect(preview.pools[0].rows.map((r) => r.itemName)).toEqual(['Ashley', 'The Coin Mystery']);

    const exp = buildExportFromPreview(preview, '');
    expect(exp.uid).toBe('4000044014');
    expect(exp.pools['2001']).toHaveLength(2);
    expect(exp.pools['2001'][0].level).toBe(4);
  });

  it('detects all 5 table rows in a Revelation Records modal with dark dropdown and header bars', () => {
    // Build a synthetic 1000x460 grayscale screenshot matching the real mobile layout
    const w = 1000;
    const h = 460;
    const gray = new Uint8Array(w * h).fill(28); // dark blurred game background

    const fill = (x0: number, y0: number, x1: number, y1: number, val: number) => {
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          gray[y * w + x] = val;
        }
      }
    };

    // Modal parchment body: x=175..825 (w=650), y=124..390 (h=266)
    fill(175, 124, 825, 390, 224);
    // Dark dropdown bar inside modal (leaving left/right parchment margins bright)
    fill(305, 134, 785, 168, 64);
    // Dark table header bar inside modal
    fill(220, 196, 780, 221, 118);
    // 5 table rows separated by horizontal grid lines + vertical column borders + dark text ink
    const rowYs = [222, 245, 276, 300, 324, 344];
    for (const ry of rowYs) fill(220, ry, 780, ry + 1, 145);
    for (const vx of [220, 315, 470, 624, 780]) fill(vx, 222, vx + 1, 344, 145);
    for (let i = 0; i < 5; i++) {
      // Simulate text ink inside Name & Time cells
      fill(350, rowYs[i] + 7, 440, rowYs[i] + 15, 45);
      fill(650, rowYs[i] + 7, 750, rowYs[i] + 15, 45);
    }

    const layout = detectRevelationModal(gray, w, h);
    expect(layout).not.toBeNull();
    expect(layout!.modal.y).toBeGreaterThanOrEqual(120);
    expect(layout!.modal.y).toBeLessThanOrEqual(128);
    expect(layout!.rows).toHaveLength(5);
  });
});
