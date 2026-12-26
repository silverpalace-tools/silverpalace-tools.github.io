import { describe, expect, it } from 'vitest';
import rawMapData from '../data/mapData.json';
import {
  SpatialPinIndex,
  computeChestRewardSummary,
  createMapProgressExport,
  filterMapPins,
  getVisibleTiles,
  mapToScreen,
  mapToWorld,
  parseMapProgressImport,
  screenToMap,
  worldToMap,
  zoomAroundPoint,
  type MapDataset,
} from './mapCoords';

const MAP_DATA = rawMapData as unknown as MapDataset;
const CFG = MAP_DATA.map;

describe('Silver Palace Interactive Map engine', () => {
  it('round-trips worldToMap and mapToWorld with sub-unit precision', () => {
    const samples = [
      { wx: CFG.centerWorldX, wy: CFG.centerWorldY },
      { wx: 142917.5, wy: 32612.5 }, // Riverside
      { wx: 84700.7, wy: 106396.2 }, // Central Toroid
      { wx: 164456.3, wy: 36781.3 }, // North Church Quarter
    ];
    for (const s of samples) {
      const m = worldToMap(s.wx, s.wy, CFG);
      const back = mapToWorld(m.x, m.y, CFG);
      expect(back.wx).toBeCloseTo(s.wx, 3);
      expect(back.wy).toBeCloseTo(s.wy, 3);
    }
  });

  it('keeps anchor point fixed during cursor-centered zoomAroundPoint', () => {
    const viewW = 1280;
    const viewH = 720;
    const cam = { cx: 3000, cy: 2000, zoom: 0.4 };
    const anchorSx = 840;
    const anchorSy = 260;

    const mapBefore = screenToMap(anchorSx, anchorSy, cam, viewW, viewH);
    const zoomed = zoomAroundPoint(cam, 1.1, anchorSx, anchorSy, viewW, viewH, 0.14, 2.4, CFG);
    const screenAfter = mapToScreen(mapBefore.mx, mapBefore.my, zoomed, viewW, viewH);

    expect(screenAfter.sx).toBeCloseTo(anchorSx, 3);
    expect(screenAfter.sy).toBeCloseTo(anchorSy, 3);
  });

  it('frustum-culls map tiles strictly to the visible viewport', () => {
    const zoomedIn = { cx: 2500, cy: 1500, zoom: 1.5 };
    const vis = getVisibleTiles(CFG.tiles, CFG.tileSize, zoomedIn, 1200, 800, 0);
    expect(vis.length).toBeGreaterThan(0);
    expect(vis.length).toBeLessThan(CFG.tiles.length);
  });

  it('performs O(1) spatial grid queryRect and hitTest accurately over all 1,500+ pins', () => {
    const index = new SpatialPinIndex(MAP_DATA.pins, 128);
    expect(MAP_DATA.pins.length).toBeGreaterThan(1000);

    const sample = MAP_DATA.pins[Math.floor(MAP_DATA.pins.length / 2)];
    const hit = index.hitTest(sample.x + 2, sample.y - 2, 16);
    expect(hit).not.toBeNull();
    expect(Math.hypot((hit!.x - sample.x), (hit!.y - sample.y))).toBeLessThanOrEqual(20);

    const rectPins = index.queryRect(sample.x - 100, sample.y - 100, sample.x + 100, sample.y + 100);
    expect(rectPins.some((p) => p.id === sample.id)).toBe(true);
  });

  it('validates mapData.json integrity (24 tiles, unique pin IDs, valid categories)', () => {
    expect(CFG.tiles.length).toBe(24);
    const catIds = new Set(MAP_DATA.categories.map((c) => c.id));
    const seen = new Set<string>();
    for (const p of MAP_DATA.pins) {
      expect(seen.has(p.id)).toBe(false);
      seen.add(p.id);
      expect(catIds.has(p.cat)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(-150);
      expect(p.x).toBeLessThanOrEqual(CFG.width + 150);
      expect(p.y).toBeGreaterThanOrEqual(-150);
      expect(p.y).toBeLessThanOrEqual(CFG.height + 150);
    }
  });

  it('exports and re-imports found pin progress cleanly', () => {
    const found = new Set(['tp_11112401', 'wc_101', 'lm_1']);
    const exported = createMapProgressExport(found);
    const parsed = parseMapProgressImport(JSON.stringify(exported));
    expect(parsed).toEqual(['lm_1', 'tp_11112401', 'wc_101']);
    expect(parseMapProgressImport('not json')).toBeNull();
  });

  it('computes total and remaining chest rewards accurately across tiers', () => {
    const full = computeChestRewardSummary(MAP_DATA.pins, new Set(), MAP_DATA.chestRewards);
    expect(full.totalChests).toBeGreaterThan(400);
    expect(full.totalCrystals).toBeGreaterThan(3000);
    expect(full.remainingCrystals).toBe(full.totalCrystals);

    const lux = MAP_DATA.pins.find((p) => p.cat === 'chest_luxury')!;
    const afterOne = computeChestRewardSummary(MAP_DATA.pins, new Set([lux.id]), MAP_DATA.chestRewards);
    expect(afterOne.foundChests).toBe(1);
    expect(afterOne.remainingCrystals).toBe(full.totalCrystals - 20);
    expect(afterOne.remainingOunce).toBe(full.totalOunce - 4000);
  });

  it('includes all 4 sewer overlays, 12 catalyst bosses, and combination vaults with codes', () => {
    expect(MAP_DATA.sewers?.length).toBe(4);
    const fourCrowns = MAP_DATA.sewers?.find((s) => s.id === 116);
    expect(fourCrowns?.floors.length).toBe(4);

    const catalysts = MAP_DATA.pins.filter((p) => p.cat === 'catalyst_boss');
    expect(catalysts.length).toBe(12);

    const vaults = MAP_DATA.pins.filter((p) => p.cat === 'vault_safe');
    expect(vaults.length).toBeGreaterThanOrEqual(30);
    for (const v of vaults) {
      expect(v.code).toMatch(/^\d{4}$/);
    }

    // Optional lore & street pickups must exist and NOT count toward 100% map exploration
    const catById = new Map(MAP_DATA.categories.map((c) => [c.id, c]));
    expect(catById.get('phonograph')?.trackable).toBe(false);
    expect(catById.get('curio')?.trackable).toBe(false);
    expect(catById.get('billboard')?.trackable).toBe(false);
    expect(catById.get('street_pickup')?.trackable).toBe(false);
    expect(catById.get('streetside_gossip')?.trackable).toBe(true);
    expect(catById.get('street_pickup')?.count).toBeGreaterThan(2000);
  });

  it('includes all 12 sewer entrances visible on both surface and sewer layers, and filters cleanly by district/region', () => {
    const entrances = MAP_DATA.pins.filter((p) => p.cat === 'sewer_entrance');
    expect(entrances.length).toBe(12);
    expect(entrances.every((p) => p.bothLayers === true)).toBe(true);

    const allCats = new Set(MAP_DATA.categories.map((c) => c.id));
    const surfaceEntrances = filterMapPins(entrances, {
      enabledCats: allCats,
      foundPins: new Set(),
      hideFound: false,
      layerMode: 'surface',
      selectedDistrict: 'ALL',
    });
    const sewerEntrances = filterMapPins(entrances, {
      enabledCats: allCats,
      foundPins: new Set(),
      hideFound: false,
      layerMode: 'sewers',
      selectedDistrict: 'ALL',
    });
    expect(surfaceEntrances.length).toBe(12);
    expect(sewerEntrances.length).toBe(12);

    // Every subregion carries its parent Major Region
    expect(MAP_DATA.subregions.length).toBe(12);
    expect(MAP_DATA.subregions.every((s) => Boolean(s.region))).toBe(true);

    // Single-district filter strictly scopes pins to that district
    const riversidePins = filterMapPins(MAP_DATA.pins, {
      enabledCats: allCats,
      foundPins: new Set(),
      hideFound: false,
      layerMode: 'all',
      selectedDistrict: 'Riverside',
    });
    expect(riversidePins.length).toBeGreaterThan(50);
    expect(riversidePins.every((p) => p.dist === 'Riverside')).toBe(true);

    // Whole-region filter includes all child districts of Morgue Street
    const regionDistricts = new Map<string, Set<string>>();
    for (const sr of MAP_DATA.subregions) {
      if (!sr.region) continue;
      if (!regionDistricts.has(sr.region)) regionDistricts.set(sr.region, new Set());
      regionDistricts.get(sr.region)!.add(sr.name);
    }
    const morguePins = filterMapPins(MAP_DATA.pins, {
      enabledCats: allCats,
      foundPins: new Set(),
      hideFound: false,
      layerMode: 'all',
      selectedDistrict: 'REGION:Morgue Street',
      regionDistricts,
    });
    const morgueSet = regionDistricts.get('Morgue Street')!;
    expect(morguePins.length).toBeGreaterThan(riversidePins.length);
    expect(morguePins.every((p) => morgueSet.has(p.dist))).toBe(true);
  });
});
