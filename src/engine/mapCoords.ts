export interface MapTile {
  id: number;
  col: number;
  row: number;
  file: string;
}

export interface MapSewerFloor {
  level: number;
  floorId: number;
  label: string;
  file: string;
}

export interface MapSewerOverlay {
  id: number;
  name: string;
  dist: string;
  cx: number;
  cy: number;
  x: number;
  y: number;
  w: number;
  h: number;
  floors: MapSewerFloor[];
}

export interface MapIndoorFloor {
  floorNum: number;
  floorId: number;
  label: string;
  file: string;
}

export interface MapIndoorOverlay {
  id: number;
  name: string;
  dist: string;
  cx: number;
  cy: number;
  x: number;
  y: number;
  w: number;
  h: number;
  gossipCount: number;
  pinCount: number;
  floors: MapIndoorFloor[];
}

export interface ChestRewardSpec {
  label: string;
  reactorCrystals: number;
  ounce: number;
  expBookName: string;
  expBooks: number;
  bookmarkName: string;
  bookmarks: number;
}

export interface MapConfig {
  name: string;
  tileSize: number;
  fullCols: number;
  fullRows: number;
  minCol: number;
  maxCol: number;
  minRow: number;
  maxRow: number;
  width: number;
  height: number;
  centerWorldX: number;
  centerWorldY: number;
  pixelSizeRate: number;
  overview: string;
  tileBasePath: string;
  sewerBasePath?: string;
  indoorBasePath?: string;
  iconBasePath: string;
  tiles: MapTile[];
}

export interface MapRegion {
  id: number;
  name: string;
  region?: string;
  x: number;
  y: number;
}

export interface MapZone {
  id: number;
  name: string;
  desc: string;
  cat: string;
  color: string;
  icon: string;
  x: number;
  y: number;
  r: number;
}

export interface MapCategory {
  id: string;
  name: string;
  group: string;
  color: string;
  icon: string;
  defaultVisible: boolean;
  trackable: boolean;
  count: number;
}

export interface MapPin {
  id: string;
  cat: string;
  name: string;
  x: number;
  y: number;
  wx: number;
  wy: number;
  wz: number;
  dist: string;
  desc?: string;
  icon?: string;
  ug?: boolean;
  bothLayers?: boolean;
  code?: string;
  bldgId?: number;
  bldg?: string;
  floor?: string;
  /** [x0, y0, x1, y1] map-pixel bounding box for server-streamed gossip cells */
  approxBox?: [number, number, number, number];
  /** [widthMeters, heightMeters] approximate span of the streaming cell */
  approxSizeM?: [number, number];
}

export interface MapDataset {
  map: MapConfig;
  sewers?: MapSewerOverlay[];
  indoors?: MapIndoorOverlay[];
  chestRewards?: Record<string, ChestRewardSpec>;
  regions: MapRegion[];
  subregions: MapRegion[];
  zones: MapZone[];
  categories: MapCategory[];
  pins: MapPin[];
}

export interface MapCamera {
  /** Map-space X coordinate at the center of the viewport */
  cx: number;
  /** Map-space Y coordinate at the center of the viewport */
  cy: number;
  /** Scale factor: screen pixels per map pixel */
  zoom: number;
}

export function worldToMap(wx: number, wy: number, cfg: MapConfig): { x: number; y: number } {
  const originW = cfg.fullCols * cfg.tileSize;
  const originH = cfg.fullRows * cfg.tileSize;
  const origX = originW * 0.5 + (wx - cfg.centerWorldX) / cfg.pixelSizeRate;
  const origY = originH * 0.5 + (wy - cfg.centerWorldY) / cfg.pixelSizeRate;
  return {
    x: origX - cfg.minCol * cfg.tileSize,
    y: origY - cfg.minRow * cfg.tileSize,
  };
}

export function mapToWorld(mx: number, my: number, cfg: MapConfig): { wx: number; wy: number } {
  const originW = cfg.fullCols * cfg.tileSize;
  const originH = cfg.fullRows * cfg.tileSize;
  const origX = mx + cfg.minCol * cfg.tileSize;
  const origY = my + cfg.minRow * cfg.tileSize;
  return {
    wx: cfg.centerWorldX + (origX - originW * 0.5) * cfg.pixelSizeRate,
    wy: cfg.centerWorldY + (origY - originH * 0.5) * cfg.pixelSizeRate,
  };
}

export function mapToScreen(
  mx: number,
  my: number,
  cam: MapCamera,
  viewW: number,
  viewH: number
): { sx: number; sy: number } {
  return {
    sx: (mx - cam.cx) * cam.zoom + viewW * 0.5,
    sy: (my - cam.cy) * cam.zoom + viewH * 0.5,
  };
}

export function screenToMap(
  sx: number,
  sy: number,
  cam: MapCamera,
  viewW: number,
  viewH: number
): { mx: number; my: number } {
  return {
    mx: (sx - viewW * 0.5) / cam.zoom + cam.cx,
    my: (sy - viewH * 0.5) / cam.zoom + cam.cy,
  };
}

export function clampCamera(cam: MapCamera, cfg: MapConfig): MapCamera {
  const padX = cfg.width * 0.15;
  const padY = cfg.height * 0.15;
  return {
    cx: Math.max(-padX, Math.min(cfg.width + padX, cam.cx)),
    cy: Math.max(-padY, Math.min(cfg.height + padY, cam.cy)),
    zoom: cam.zoom,
  };
}

export function zoomAroundPoint(
  cam: MapCamera,
  nextZoomRaw: number,
  anchorSx: number,
  anchorSy: number,
  viewW: number,
  viewH: number,
  minZoom: number,
  maxZoom: number,
  cfg: MapConfig
): MapCamera {
  const nextZoom = Math.max(minZoom, Math.min(maxZoom, nextZoomRaw));
  if (Math.abs(nextZoom - cam.zoom) < 1e-6) return cam;
  const before = screenToMap(anchorSx, anchorSy, cam, viewW, viewH);
  const nextCx = before.mx - (anchorSx - viewW * 0.5) / nextZoom;
  const nextCy = before.my - (anchorSy - viewH * 0.5) / nextZoom;
  return clampCamera({ cx: nextCx, cy: nextCy, zoom: nextZoom }, cfg);
}

export function getVisibleTiles(
  tiles: MapTile[],
  tileSize: number,
  cam: MapCamera,
  viewW: number,
  viewH: number,
  marginPx = 128
): MapTile[] {
  const halfW = (viewW * 0.5 + marginPx) / cam.zoom;
  const halfH = (viewH * 0.5 + marginPx) / cam.zoom;
  const minX = cam.cx - halfW;
  const maxX = cam.cx + halfW;
  const minY = cam.cy - halfH;
  const maxY = cam.cy + halfH;

  const visible: MapTile[] = [];
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const x0 = t.col * tileSize;
    const y0 = t.row * tileSize;
    if (x0 + tileSize >= minX && x0 <= maxX && y0 + tileSize >= minY && y0 <= maxY) {
      visible.push(t);
    }
  }
  return visible;
}

/**
 * Lightweight fixed-cell spatial grid for O(1) frustum culling & pointer hit-testing
 * across thousands of map pins without per-frame full-array scans.
 */
export class SpatialPinIndex {
  private readonly cellSize: number;
  private readonly grid = new Map<number, MapPin[]>();

  constructor(pins: MapPin[], cellSize = 128) {
    this.cellSize = cellSize;
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const gx = Math.floor(p.x / cellSize);
      const gy = Math.floor(p.y / cellSize);
      const key = SpatialPinIndex.hash(gx, gy);
      let bucket = this.grid.get(key);
      if (!bucket) {
        bucket = [];
        this.grid.set(key, bucket);
      }
      bucket.push(p);
    }
  }

  private static hash(gx: number, gy: number): number {
    return ((gx + 4096) << 14) | (gy + 4096);
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number, out: MapPin[] = []): MapPin[] {
    out.length = 0;
    const gx0 = Math.floor(minX / this.cellSize);
    const gx1 = Math.floor(maxX / this.cellSize);
    const gy0 = Math.floor(minY / this.cellSize);
    const gy1 = Math.floor(maxY / this.cellSize);

    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const bucket = this.grid.get(SpatialPinIndex.hash(gx, gy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i];
          if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) {
            out.push(p);
          }
        }
      }
    }
    return out;
  }

  hitTest(mx: number, my: number, radiusMapPx: number): MapPin | null {
    const r2 = radiusMapPx * radiusMapPx;
    const gx0 = Math.floor((mx - radiusMapPx) / this.cellSize);
    const gx1 = Math.floor((mx + radiusMapPx) / this.cellSize);
    const gy0 = Math.floor((my - radiusMapPx) / this.cellSize);
    const gy1 = Math.floor((my + radiusMapPx) / this.cellSize);

    let best: MapPin | null = null;
    let bestD2 = r2;

    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const bucket = this.grid.get(SpatialPinIndex.hash(gx, gy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i];
          const dx = p.x - mx;
          const dy = p.y - my;
          const d2 = dx * dx + dy * dy;
          if (d2 <= bestD2) {
            bestD2 = d2;
            best = p;
          }
        }
      }
    }
    return best;
  }
}

export const MAP_FOUND_STORAGE_KEY = 'sp_map_found_v1';

export function loadFoundPins(): Set<string> {
  try {
    const raw = localStorage.getItem(MAP_FOUND_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

export function saveFoundPins(found: Set<string>): void {
  try {
    localStorage.setItem(MAP_FOUND_STORAGE_KEY, JSON.stringify(Array.from(found)));
  } catch {
    // ignore storage errors
  }
}

export interface MapProgressExport {
  version: 1;
  game: 'Silver Palace';
  exportedAt: string;
  foundPinIds: string[];
}

export function createMapProgressExport(found: Set<string>): MapProgressExport {
  return {
    version: 1,
    game: 'Silver Palace',
    exportedAt: new Date().toISOString(),
    foundPinIds: Array.from(found).sort(),
  };
}

export function parseMapProgressImport(rawText: string): string[] | null {
  try {
    const data = JSON.parse(rawText);
    if (Array.isArray(data)) {
      return data.filter((x): x is string => typeof x === 'string');
    }
    if (data && typeof data === 'object' && Array.isArray(data.foundPinIds)) {
      return data.foundPinIds.filter((x: unknown): x is string => typeof x === 'string');
    }
    return null;
  } catch {
    return null;
  }
}

export interface ChestRewardTierSummary {
  catId: string;
  label: string;
  totalChests: number;
  foundChests: number;
  remainingChests: number;
  perChestCrystals: number;
  perChestOunce: number;
  totalCrystals: number;
  remainingCrystals: number;
  totalOunce: number;
  remainingOunce: number;
  expBookName: string;
  totalExpBooks: number;
  remainingExpBooks: number;
  bookmarkName: string;
  totalBookmarks: number;
  remainingBookmarks: number;
}

export interface ChestRewardSummary {
  totalChests: number;
  foundChests: number;
  remainingChests: number;
  totalCrystals: number;
  foundCrystals: number;
  remainingCrystals: number;
  totalOunce: number;
  foundOunce: number;
  remainingOunce: number;
  totalExpBooks: number;
  foundExpBooks: number;
  remainingExpBooks: number;
  totalBookmarks: number;
  foundBookmarks: number;
  remainingBookmarks: number;
  tiers: ChestRewardTierSummary[];
}

export function computeChestRewardSummary(
  pins: MapPin[],
  foundPins: Set<string>,
  rewardsSpec?: Record<string, ChestRewardSpec>
): ChestRewardSummary {
  const order = ['chest_luxury', 'chest_exquisite', 'chest_common'];
  const counts = new Map<string, { total: number; found: number }>();
  for (const id of order) counts.set(id, { total: 0, found: 0 });

  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    const bucket = counts.get(p.cat);
    if (!bucket) continue;
    bucket.total++;
    if (foundPins.has(p.id)) bucket.found++;
  }

  const tiers: ChestRewardTierSummary[] = [];
  let totalChests = 0;
  let foundChests = 0;
  let totalCrystals = 0;
  let foundCrystals = 0;
  let totalOunce = 0;
  let foundOunce = 0;
  let totalExpBooks = 0;
  let foundExpBooks = 0;
  let remainingExpBooks = 0;
  let totalBookmarks = 0;
  let foundBookmarks = 0;
  let remainingBookmarks = 0;

  for (const catId of order) {
    const spec = rewardsSpec?.[catId];
    const c = counts.get(catId);
    if (!spec || !c) continue;
    const rem = Math.max(0, c.total - c.found);
    const tCrys = c.total * spec.reactorCrystals;
    const fCrys = c.found * spec.reactorCrystals;
    const rCrys = rem * spec.reactorCrystals;
    const tOunce = c.total * spec.ounce;
    const fOunce = c.found * spec.ounce;
    const rOunce = rem * spec.ounce;
    const tExp = c.total * spec.expBooks;
    const fExp = c.found * spec.expBooks;
    const rExp = rem * spec.expBooks;
    const tBm = c.total * spec.bookmarks;
    const fBm = c.found * spec.bookmarks;
    const rBm = rem * spec.bookmarks;

    totalChests += c.total;
    foundChests += c.found;
    totalCrystals += tCrys;
    foundCrystals += fCrys;
    totalOunce += tOunce;
    foundOunce += fOunce;
    totalExpBooks += tExp;
    foundExpBooks += fExp;
    remainingExpBooks += rExp;
    totalBookmarks += tBm;
    foundBookmarks += fBm;
    remainingBookmarks += rBm;

    tiers.push({
      catId,
      label: spec.label,
      totalChests: c.total,
      foundChests: c.found,
      remainingChests: rem,
      perChestCrystals: spec.reactorCrystals,
      perChestOunce: spec.ounce,
      totalCrystals: tCrys,
      remainingCrystals: rCrys,
      totalOunce: tOunce,
      remainingOunce: rOunce,
      expBookName: spec.expBookName,
      totalExpBooks: tExp,
      remainingExpBooks: rExp,
      bookmarkName: spec.bookmarkName,
      totalBookmarks: tBm,
      remainingBookmarks: rBm,
    });
  }

  return {
    totalChests,
    foundChests,
    remainingChests: Math.max(0, totalChests - foundChests),
    totalCrystals,
    foundCrystals,
    remainingCrystals: Math.max(0, totalCrystals - foundCrystals),
    totalOunce,
    foundOunce,
    remainingOunce: Math.max(0, totalOunce - foundOunce),
    totalExpBooks,
    foundExpBooks,
    remainingExpBooks,
    totalBookmarks,
    foundBookmarks,
    remainingBookmarks,
    tiers,
  };
}

export type MapLayerFilter = 'surface' | 'sewers' | 'all';

/**
 * Matches a pin against a district/region filter token:
 * - `'ALL'` -> all pins
 * - `'REGION:<RegionName>'` -> any pin whose district belongs to that Major Region
 * - `'<DistrictName>'` -> exact match on `pin.dist` (including `'Sewer (Underground)'`)
 */
export function matchesDistrictFilter(
  pin: MapPin,
  selectedDistrict: string,
  regionDistricts?: ReadonlyMap<string, ReadonlySet<string>>
): boolean {
  if (!selectedDistrict || selectedDistrict === 'ALL') return true;
  if (selectedDistrict.startsWith('REGION:')) {
    const regionName = selectedDistrict.slice('REGION:'.length);
    const set = regionDistricts?.get(regionName);
    return set ? set.has(pin.dist) : false;
  }
  return pin.dist === selectedDistrict;
}

export function matchesLayerFilter(pin: MapPin, layerMode: MapLayerFilter): boolean {
  if (layerMode === 'all' || pin.bothLayers) return true;
  if (layerMode === 'surface') return !pin.ug;
  return Boolean(pin.ug);
}

export function filterMapPins(
  pins: MapPin[],
  opts: {
    enabledCats: ReadonlySet<string>;
    foundPins: ReadonlySet<string>;
    hideFound: boolean;
    layerMode: MapLayerFilter;
    selectedDistrict: string;
    regionDistricts?: ReadonlyMap<string, ReadonlySet<string>>;
  }
): MapPin[] {
  const out: MapPin[] = [];
  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    if (!opts.enabledCats.has(p.cat)) continue;
    if (opts.hideFound && opts.foundPins.has(p.id)) continue;
    if (!matchesLayerFilter(p, opts.layerMode)) continue;
    if (!matchesDistrictFilter(p, opts.selectedDistrict, opts.regionDistricts)) continue;
    out.push(p);
  }
  return out;
}
