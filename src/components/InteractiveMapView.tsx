import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Copy,
  Download,
  Eye,
  EyeOff,
  Filter,
  KeyRound,
  Layers,
  MapPin as MapPinIcon,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import rawMapData from '../data/mapData.json';
import {
  SpatialPinIndex,
  clampCamera,
  computeChestRewardSummary,
  createMapProgressExport,
  filterMapPins,
  getVisibleTiles,
  loadFoundPins,
  mapToScreen,
  mapToWorld,
  matchesDistrictFilter,
  parseMapProgressImport,
  saveFoundPins,
  screenToMap,
  zoomAroundPoint,
  type MapCamera,
  type MapCategory,
  type MapDataset,
  type MapIndoorOverlay,
  type MapPin,
} from '../engine/mapCoords';

const MAP_DATA = rawMapData as unknown as MapDataset;
const MAP_CFG = MAP_DATA.map;
const SEWERS = MAP_DATA.sewers || [];
const INDOORS = MAP_DATA.indoors || [];

const InteractiveMap3D = React.lazy(() => import('./InteractiveMap3D'));

type MapLayerMode = 'surface' | 'sewers' | 'all';

const MIN_ZOOM = 0.14;
const MAX_ZOOM = 3.6;
const HI_RES_TILE_ZOOM_THRESHOLD = 0.28;
const BADGE_SPRITE_SIZE = 72; // Pre-baked HiDPI badge sprite size

function getAssetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || './';
  return `${base}${relPath.replace(/^\/+/, '')}`;
}

export interface MapFocusTarget {
  category?: string;
  pinId?: string;
  label?: string;
  keepFilters?: boolean;
  nonce: number;
}

interface InteractiveMapViewProps {
  focusTarget?: MapFocusTarget | null;
  onClearFocusTarget?: () => void;
}

export const InteractiveMapView: React.FC<InteractiveMapViewProps> = ({
  focusTarget,
  onClearFocusTarget,
}) => {
  // Categories grouped for Raider King-style sidebar
  const categoryById = useMemo(() => {
    const m = new Map<string, MapCategory>();
    for (const c of MAP_DATA.categories) m.set(c.id, c);
    return m;
  }, []);

  const groupedCategories = useMemo(() => {
    const groups: { group: string; items: MapCategory[] }[] = [];
    const byGroup = new Map<string, MapCategory[]>();
    for (const c of MAP_DATA.categories) {
      let arr = byGroup.get(c.group);
      if (!arr) {
        arr = [];
        byGroup.set(c.group, arr);
        groups.push({ group: c.group, items: arr });
      }
      arr.push(c);
    }
    return groups;
  }, []);

  // Filter & progress state
  const [enabledCats, setEnabledCats] = useState<Set<string>>(() => {
    const s = new Set<string>();
    for (const c of MAP_DATA.categories) {
      if (c.defaultVisible) s.add(c.id);
    }
    return s;
  });
  const [foundPins, setFoundPins] = useState<Set<string>>(() => loadFoundPins());
  const [hideFound, setHideFound] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [showZones, setShowZones] = useState(false);
  const [layerMode, setLayerMode] = useState<MapLayerMode>('surface');
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [show3DMobileWarning, setShow3DMobileWarning] = useState(false);
  const [prefer3DLite, setPrefer3DLite] = useState(false);
  const [focusPin3D, setFocusPin3D] = useState<MapPin | null>(null);
  const [focusWorld3D, setFocusWorld3D] = useState<{ wx: number; wy: number; nonce: number } | null>(null);

  const isLowRamOrMobileDevice = useCallback(() => {
    if (typeof window === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua);
    const isNarrowTouch =
      window.innerWidth < 900 && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    const devMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return isMobileUa || isNarrowTouch || (typeof devMem === 'number' && devMem <= 4);
  }, []);

  const handleToggle3D = useCallback(() => {
    if (viewMode === '3d') {
      setViewMode('2d');
      return;
    }
    if (isLowRamOrMobileDevice()) {
      setShow3DMobileWarning(true);
    } else {
      setPrefer3DLite(false);
      setViewMode('3d');
    }
  }, [viewMode, isLowRamOrMobileDevice]);
  const [sewerLevel, setSewerLevel] = useState<number>(1);
  const [showIndoors, setShowIndoors] = useState<boolean>(false);
  const [activeBuildingId, setActiveBuildingId] = useState<number | null>(null);
  const [buildingFloors, setBuildingFloors] = useState<Record<number, number>>({});
  const [selectedDistrict, setSelectedDistrict] = useState<string>('ALL');
  const [rewardsExpanded, setRewardsExpanded] = useState(false);
  const [revealCodePinId, setRevealCodePinId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [selectedPin, setSelectedPin] = useState<MapPin | null>(null);
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);
  const [cursorWorld, setCursorWorld] = useState<{ wx: number; wy: number } | null>(null);
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [copiedPinLink, setCopiedPinLink] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [activeFocusLabel, setActiveFocusLabel] = useState<{ label: string; count: number } | null>(
    null
  );
  const savedFiltersBeforeFocusRef = useRef<{
    cats: Set<string>;
    district: string;
    layer: MapLayerMode;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Persist found pins
  useEffect(() => {
    saveFoundPins(foundPins);
  }, [foundPins]);

  // Group the 12 districts under their 3 Major Regions for the District Filter dropdown
  const { regionGroups, regionDistricts, hasSewerDistrict } = useMemo(() => {
    const groups: { region: string; districts: { id: number; name: string; x: number; y: number }[] }[] = [];
    const byRegion = new Map<string, { id: number; name: string; x: number; y: number }[]>();
    const regDistSets = new Map<string, Set<string>>();

    for (const rg of MAP_DATA.regions) {
      byRegion.set(rg.name, []);
      regDistSets.set(rg.name, new Set());
      groups.push({ region: rg.name, districts: byRegion.get(rg.name)! });
    }
    for (const sr of MAP_DATA.subregions) {
      const rName = sr.region || 'Silvernia';
      let arr = byRegion.get(rName);
      if (!arr) {
        arr = [];
        byRegion.set(rName, arr);
        groups.push({ region: rName, districts: arr });
      }
      arr.push(sr);
      let dset = regDistSets.get(rName);
      if (!dset) {
        dset = new Set();
        regDistSets.set(rName, dset);
      }
      dset.add(sr.name);
    }
    const hasSewer = MAP_DATA.pins.some((p) => p.dist === 'Sewer (Underground)');
    return { regionGroups: groups, regionDistricts: regDistSets, hasSewerDistrict: hasSewer };
  }, []);

  const districtFilterLabel = useMemo(() => {
    if (selectedDistrict === 'ALL') return '';
    if (selectedDistrict.startsWith('REGION:')) return selectedDistrict.slice('REGION:'.length);
    return selectedDistrict;
  }, [selectedDistrict]);

  // Pins scoped to the selected district/region (or all of Silvernia when 'ALL')
  const scopedPins = useMemo(() => {
    if (selectedDistrict === 'ALL') return MAP_DATA.pins;
    return MAP_DATA.pins.filter((p) =>
      matchesDistrictFilter(p, selectedDistrict, regionDistricts)
    );
  }, [selectedDistrict, regionDistricts]);

  // Visible pins & O(1) spatial index (recomputed only when filter/found/layer/district changes)
  const visiblePins = useMemo(
    () =>
      filterMapPins(MAP_DATA.pins, {
        enabledCats,
        foundPins,
        hideFound,
        layerMode,
        selectedDistrict,
        regionDistricts,
      }),
    [enabledCats, hideFound, foundPins, layerMode, selectedDistrict, regionDistricts]
  );

  const spatialIndex = useMemo(() => new SpatialPinIndex(visiblePins, 128), [visiblePins]);

  const chestRewardSummary = useMemo(
    () => computeChestRewardSummary(scopedPins, foundPins, MAP_DATA.chestRewards),
    [scopedPins, foundPins]
  );

  // Per-category total & found counts + trackable progress (automatically scoped to selected district!)
  const { totalPerCat, foundPerCat, totalTrackable, foundTrackable } = useMemo(() => {
    const totCat = new Map<string, number>();
    const fndCat = new Map<string, number>();
    let totT = 0;
    let fndT = 0;
    for (let i = 0; i < scopedPins.length; i++) {
      const p = scopedPins[i];
      const cat = categoryById.get(p.cat);
      const isFound = foundPins.has(p.id);
      totCat.set(p.cat, (totCat.get(p.cat) || 0) + 1);
      if (isFound) {
        fndCat.set(p.cat, (fndCat.get(p.cat) || 0) + 1);
      }
      if (cat?.trackable) {
        totT++;
        if (isFound) fndT++;
      }
    }
    return {
      totalPerCat: totCat,
      foundPerCat: fndCat,
      totalTrackable: totT,
      foundTrackable: fndT,
    };
  }, [scopedPins, foundPins, categoryById]);

  // Quick search results across ALL pins, indoor buildings & districts
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const matches: {
      kind: 'district' | 'building' | 'pin';
      label: string;
      sub: string;
      x: number;
      y: number;
      pin?: MapPin;
      building?: MapIndoorOverlay;
    }[] = [];
    for (const b of INDOORS) {
      if (
        b.name.toLowerCase().includes(q) ||
        b.dist.toLowerCase().includes(q) ||
        'indoor'.includes(q) ||
        'building'.includes(q)
      ) {
        matches.push({
          kind: 'building',
          label: b.name,
          sub: `Indoor Floorplan · ${b.dist}${b.gossipCount > 0 ? ` · ${b.gossipCount} Gossips` : ''}`,
          x: b.cx,
          y: b.cy,
          building: b,
        });
      }
    }
    for (const s of MAP_DATA.subregions) {
      if (s.name.toLowerCase().includes(q)) {
        matches.push({ kind: 'district', label: s.name, sub: 'District', x: s.x, y: s.y });
      }
    }
    for (let i = 0; i < MAP_DATA.pins.length && matches.length < 30; i++) {
      const p = MAP_DATA.pins[i];
      const cat = categoryById.get(p.cat);
      if (
        p.name.toLowerCase().includes(q) ||
        p.dist.toLowerCase().includes(q) ||
        (p.bldg && p.bldg.toLowerCase().includes(q)) ||
        (cat && cat.name.toLowerCase().includes(q)) ||
        (p.desc && p.desc.toLowerCase().includes(q))
      ) {
        matches.push({
          kind: 'pin',
          label: p.name,
          sub: `${cat?.name ?? p.cat} · ${p.bldg ? `${p.bldg}${p.floor ? ` (${p.floor})` : ''}` : p.dist}`,
          x: p.x,
          y: p.y,
          pin: p,
        });
      }
    }
    return matches.slice(0, 24);
  }, [searchQuery, categoryById]);

  // ======================== CANVAS 60-120FPS RENDERER ========================
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef({ w: 1200, h: 760, dpr: 1 });
  const cameraRef = useRef<MapCamera>({
    cx: MAP_CFG.width * 0.54,
    cy: MAP_CFG.height * 0.48,
    zoom: 0.26,
  });
  const flyAnimRef = useRef<{
    startCx: number;
    startCy: number;
    startZoom: number;
    targetCx: number;
    targetCy: number;
    targetZoom: number;
    startTime: number;
    duration: number;
  } | null>(null);

  // Refs mirrored for zero-re-render canvas reads
  const spatialIndexRef = useRef(spatialIndex);
  spatialIndexRef.current = spatialIndex;
  const foundPinsRef = useRef(foundPins);
  foundPinsRef.current = foundPins;
  const selectedPinRef = useRef(selectedPin);
  selectedPinRef.current = selectedPin;
  const hoveredPinIdRef = useRef(hoveredPinId);
  hoveredPinIdRef.current = hoveredPinId;
  const showLabelsRef = useRef(showLabels);
  showLabelsRef.current = showLabels;
  const showZonesRef = useRef(showZones);
  showZonesRef.current = showZones;
  const layerModeRef = useRef(layerMode);
  layerModeRef.current = layerMode;
  const sewerLevelRef = useRef(sewerLevel);
  sewerLevelRef.current = sewerLevel;
  const showIndoorsRef = useRef(showIndoors);
  showIndoorsRef.current = showIndoors;
  const activeBuildingIdRef = useRef(activeBuildingId);
  activeBuildingIdRef.current = activeBuildingId;
  const buildingFloorsRef = useRef(buildingFloors);
  buildingFloorsRef.current = buildingFloors;
  const selectedDistrictRef = useRef(selectedDistrict);
  selectedDistrictRef.current = selectedDistrict;

  // Image & pre-baked badge sprite caches
  const overviewImgRef = useRef<HTMLImageElement | null>(null);
  const tileCacheRef = useRef<Map<number, HTMLImageElement | 'loading'>>(new Map());
  const sewerCacheRef = useRef<Map<string, HTMLImageElement | 'loading'>>(new Map());
  const indoorCacheRef = useRef<Map<string, HTMLImageElement | 'loading'>>(new Map());
  const iconCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const badgeCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const dirtyRef = useRef(true);
  const rafRef = useRef<number>(0);
  const queryBufRef = useRef<MapPin[]>([]);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
  }, []);

  // Load overview image once
  useEffect(() => {
    const img = new Image();
    img.decoding = 'async';
    img.src = getAssetUrl(MAP_CFG.overview);
    img.onload = () => {
      overviewImgRef.current = img;
      markDirty();
    };
  }, [markDirty]);

  // Preload all referenced navigation icons once (~114 KB total!)
  useEffect(() => {
    const needed = new Set<string>();
    for (const c of MAP_DATA.categories) needed.add(c.icon);
    for (const p of MAP_DATA.pins) {
      if (p.icon) needed.add(p.icon);
    }
    for (const z of MAP_DATA.zones) needed.add(z.icon);

    needed.forEach((file) => {
      if (iconCacheRef.current.has(file)) return;
      const img = new Image();
      img.decoding = 'async';
      img.src = getAssetUrl(`${MAP_CFG.iconBasePath}${file}`);
      img.onload = () => {
        iconCacheRef.current.set(file, img);
        badgeCacheRef.current.clear(); // re-bake sprites with crisp icon loaded
        markDirty();
      };
    });
  }, [markDirty]);

  const getOrBakeBadge = useCallback(
    (iconFile: string, color: string, isFound: boolean, isUnderground: boolean): HTMLCanvasElement => {
      const key = `${iconFile}|${color}|${isFound ? 1 : 0}|${isUnderground ? 1 : 0}`;
      const existing = badgeCacheRef.current.get(key);
      if (existing) return existing;

      const size = BADGE_SPRITE_SIZE;
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const g = off.getContext('2d');
      if (!g) return off;

      const half = size * 0.5;
      const r = size * 0.41;

      g.save();
      if (isFound) g.globalAlpha = 0.42;

      // Drop shadow circle (baked once -> zero runtime shadowBlur!)
      g.beginPath();
      g.arc(half, half + 2, r + 2, 0, Math.PI * 2);
      g.fillStyle = 'rgba(0, 0, 0, 0.52)';
      g.fill();

      // Dark obsidian plate
      g.beginPath();
      g.arc(half, half, r, 0, Math.PI * 2);
      g.fillStyle = isUnderground ? '#171226' : '#111622';
      g.fill();

      // Colored ring border
      g.lineWidth = 3.5;
      g.strokeStyle = isFound ? '#64748b' : color;
      g.stroke();

      // Draw official trimmed WebP icon inside circle (mathematically optimal inscribed fit)
      const iconImg = iconCacheRef.current.get(iconFile);
      if (iconImg && iconImg.complete && iconImg.naturalWidth > 0) {
        const iconPad = r * 1.56;
        g.drawImage(iconImg, half - iconPad * 0.5, half - iconPad * 0.5, iconPad, iconPad);
      } else {
        g.beginPath();
        g.arc(half, half, r * 0.36, 0, Math.PI * 2);
        g.fillStyle = color;
        g.fill();
      }

      // Underground purple pip in bottom-left
      if (isUnderground) {
        g.beginPath();
        g.arc(half - r * 0.65, half + r * 0.65, 7, 0, Math.PI * 2);
        g.fillStyle = '#a855f7';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#0f172a';
        g.stroke();
      }

      // Found green checkmark badge in top-right
      if (isFound) {
        g.globalAlpha = 0.95;
        g.beginPath();
        g.arc(half + r * 0.65, half - r * 0.65, 9, 0, Math.PI * 2);
        g.fillStyle = '#22c55e';
        g.fill();
        g.lineWidth = 2.4;
        g.strokeStyle = '#052e16';
        g.beginPath();
        g.moveTo(half + r * 0.65 - 4, half - r * 0.65);
        g.lineTo(half + r * 0.65 - 1, half - r * 0.65 + 3.2);
        g.lineTo(half + r * 0.65 + 4.5, half - r * 0.65 - 3.2);
        g.stroke();
      }

      g.restore();
      badgeCacheRef.current.set(key, off);
      return off;
    },
    []
  );

  // Lazy-request visible high-res tiles on demand
  const requestTile = useCallback(
    (tileId: number, file: string) => {
      if (tileCacheRef.current.has(tileId)) return;
      tileCacheRef.current.set(tileId, 'loading');
      const img = new Image();
      img.decoding = 'async';
      img.src = getAssetUrl(`${MAP_CFG.tileBasePath}${file}`);
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img
            .decode()
            .catch(() => undefined)
            .finally(() => {
              tileCacheRef.current.set(tileId, img);
              markDirty();
            });
        } else {
          tileCacheRef.current.set(tileId, img);
          markDirty();
        }
      };
      img.onerror = () => {
        tileCacheRef.current.delete(tileId);
      };
    },
    [markDirty]
  );

  const requestSewerImage = useCallback(
    (file: string) => {
      if (sewerCacheRef.current.has(file)) return;
      sewerCacheRef.current.set(file, 'loading');
      const img = new Image();
      img.decoding = 'async';
      img.src = getAssetUrl(`${MAP_CFG.sewerBasePath || 'assets/map/sewers/'}${file}`);
      img.onload = () => {
        sewerCacheRef.current.set(file, img);
        markDirty();
      };
      img.onerror = () => {
        sewerCacheRef.current.delete(file);
      };
    },
    [markDirty]
  );

  const requestIndoorImage = useCallback(
    (file: string) => {
      if (indoorCacheRef.current.has(file)) return;
      indoorCacheRef.current.set(file, 'loading');
      const img = new Image();
      img.decoding = 'async';
      img.src = getAssetUrl(`${MAP_CFG.indoorBasePath || 'assets/map/indoors/'}${file}`);
      img.onload = () => {
        indoorCacheRef.current.set(file, img);
        markDirty();
      };
      img.onerror = () => {
        indoorCacheRef.current.delete(file);
      };
    },
    [markDirty]
  );

  // Fit entire island cleanly into viewport
  const fitMapToViewport = useCallback(
    (animate = false) => {
      const { w, h } = viewportRef.current;
      if (w <= 0 || h <= 0) return;
      const fitZoom = Math.max(
        MIN_ZOOM,
        Math.min(0.65, Math.min((w * 0.94) / MAP_CFG.width, (h * 0.94) / MAP_CFG.height))
      );
      const targetCx = MAP_CFG.width * 0.54;
      const targetCy = MAP_CFG.height * 0.48;
      if (!animate) {
        flyAnimRef.current = null;
        cameraRef.current = { cx: targetCx, cy: targetCy, zoom: fitZoom };
        markDirty();
      } else {
        flyAnimRef.current = {
          startCx: cameraRef.current.cx,
          startCy: cameraRef.current.cy,
          startZoom: cameraRef.current.zoom,
          targetCx,
          targetCy,
          targetZoom: fitZoom,
          startTime: performance.now(),
          duration: 340,
        };
        markDirty();
      }
    },
    [markDirty]
  );

  const flyTo = useCallback(
    (mx: number, my: number, targetZoom?: number) => {
      const cam = cameraRef.current;
      flyAnimRef.current = {
        startCx: cam.cx,
        startCy: cam.cy,
        startZoom: cam.zoom,
        targetCx: mx,
        targetCy: my,
        targetZoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoom ?? Math.max(cam.zoom, 0.85))),
        startTime: performance.now(),
        duration: 360,
      };
      markDirty();
    },
    [markDirty]
  );

  const openBuildingFloorplan = useCallback(
    (buildingId: number, preferredFloorLabel?: string, focusCoord?: { x: number; y: number }) => {
      const b = INDOORS.find((x) => x.id === buildingId);
      if (!b) return;
      if (layerMode === 'sewers') setLayerMode('surface');
      setShowIndoors(true);
      setActiveBuildingId(b.id);
      if (preferredFloorLabel) {
        const low = preferredFloorLabel.toLowerCase();
        const match =
          b.floors.find((f) => f.label.toLowerCase() === low) ||
          b.floors.find((f) => low.includes(f.label.toLowerCase()));
        if (match) {
          setBuildingFloors((prev) => ({ ...prev, [b.id]: match.floorNum }));
        }
      }
      const tx = focusCoord ? focusCoord.x : b.cx;
      const ty = focusCoord ? focusCoord.y : b.cy;
      // Zoom smoothly to inspect architectural rooms clearly
      flyTo(tx, ty, Math.max(cameraRef.current.zoom, b.w > 280 ? 1.75 : 2.35));
    },
    [layerMode, flyTo]
  );

  // ResizeObserver for crisp HiDPI canvas sizing
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let initialized = false;
    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      viewportRef.current = { w, h, dpr };
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (!initialized && w > 100 && h > 100) {
        initialized = true;
        fitMapToViewport(false);
      }
      markDirty();
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [fitMapToViewport, markDirty]);

  // Trigger redraw whenever React visual filter state changes
  useEffect(() => {
    markDirty();
  }, [
    visiblePins,
    selectedPin,
    hoveredPinId,
    showLabels,
    showZones,
    foundPins,
    layerMode,
    sewerLevel,
    showIndoors,
    activeBuildingId,
    buildingFloors,
    selectedDistrict,
    markDirty,
  ]);

  // Main dirty-flag RAF loop (0% idle CPU/GPU)
  useEffect(() => {
    let alive = true;

    const render = (now: number) => {
      if (!alive) return;

      // Advance smooth fly-to animation if active
      const anim = flyAnimRef.current;
      if (anim) {
        const t = Math.min(1, (now - anim.startTime) / anim.duration);
        const ease = 1 - Math.pow(1 - t, 3);
        cameraRef.current = clampCamera(
          {
            cx: anim.startCx + (anim.targetCx - anim.startCx) * ease,
            cy: anim.startCy + (anim.targetCy - anim.startCy) * ease,
            zoom: anim.startZoom + (anim.targetZoom - anim.startZoom) * ease,
          },
          MAP_CFG
        );
        dirtyRef.current = true;
        if (t >= 1) flyAnimRef.current = null;
      }

      if (dirtyRef.current) {
        dirtyRef.current = false;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d', { alpha: false });
        if (canvas && ctx) {
          const { w, h, dpr } = viewportRef.current;
          const cam = cameraRef.current;

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          // Deep ocean background matching map edges
          ctx.fillStyle = '#202833';
          ctx.fillRect(0, 0, w, h);

          // ---- 1. World-space map tiles ----
          ctx.save();
          ctx.translate(w * 0.5 - cam.cx * cam.zoom, h * 0.5 - cam.cy * cam.zoom);
          ctx.scale(cam.zoom, cam.zoom);

          // Always draw stitched low-res overview underneath (zero pop-in!)
          const ov = overviewImgRef.current;
          if (ov) {
            ctx.drawImage(ov, 0, 0, MAP_CFG.width, MAP_CFG.height);
          }

          // Frustum-culled high-res 1024x1024 WebP tiles when zoomed in
          if (cam.zoom >= HI_RES_TILE_ZOOM_THRESHOLD) {
            const visTiles = getVisibleTiles(MAP_CFG.tiles, MAP_CFG.tileSize, cam, w, h, 200);
            for (let i = 0; i < visTiles.length; i++) {
              const tile = visTiles[i];
              const cached = tileCacheRef.current.get(tile.id);
              if (cached instanceof HTMLImageElement) {
                // +0.5px overlap prevents subpixel seam hairlines at fractional zoom
                ctx.drawImage(
                  cached,
                  tile.col * MAP_CFG.tileSize,
                  tile.row * MAP_CFG.tileSize,
                  MAP_CFG.tileSize + 0.5,
                  MAP_CFG.tileSize + 0.5
                );
              } else if (!cached) {
                requestTile(tile.id, tile.file);
              }
            }
          }

          // ---- 1b. Sewer / Underground Floorplan Overlays ----
          const curLayer = layerModeRef.current;
          if (curLayer === 'sewers' || curLayer === 'all') {
            if (curLayer === 'sewers') {
              // Darken surface so white Sewer tunnels & corridors stand out clearly
              ctx.fillStyle = 'rgba(7, 11, 19, 0.72)';
              ctx.fillRect(0, 0, MAP_CFG.width, MAP_CFG.height);
            }
            const curLevel = sewerLevelRef.current;
            for (let i = 0; i < SEWERS.length; i++) {
              const sw = SEWERS[i];
              const floor =
                sw.floors.find((f) => f.level === curLevel) || sw.floors[sw.floors.length - 1];
              if (!floor) continue;
              const cached = sewerCacheRef.current.get(floor.file);
              if (cached instanceof HTMLImageElement) {
                ctx.save();
                ctx.globalAlpha = curLayer === 'sewers' ? 0.96 : 0.78;
                ctx.drawImage(cached, sw.x, sw.y, sw.w, sw.h);
                ctx.restore();
              } else if (!cached) {
                requestSewerImage(floor.file);
              }
            }
          }

          // ---- 1c. Building Interior Floorplan Blueprints ----
          const showInd = showIndoorsRef.current;
          const activeBId = activeBuildingIdRef.current;
          if ((showInd || activeBId !== null) && curLayer !== 'sewers' && INDOORS.length > 0) {
            const flMap = buildingFloorsRef.current;
            for (let i = 0; i < INDOORS.length; i++) {
              const b = INDOORS[i];
              if (!showInd && b.id !== activeBId) continue;
              const desiredNum = flMap[b.id];
              const floor =
                (desiredNum !== undefined
                  ? b.floors.find((f) => f.floorNum === desiredNum)
                  : b.floors.find((f) => f.floorNum === 1)) || b.floors[0];
              if (!floor) continue;
              const cached = indoorCacheRef.current.get(floor.file);
              if (cached instanceof HTMLImageElement) {
                ctx.save();
                ctx.globalAlpha = b.id === activeBId ? 0.97 : 0.9;
                ctx.drawImage(cached, b.x, b.y, b.w, b.h);
                ctx.restore();
              } else if (!cached) {
                requestIndoorImage(floor.file);
              }
            }
          }

          // ---- 2. Optional Gathering Enrichment Zones ----
          if (showZonesRef.current) {
            for (let i = 0; i < MAP_DATA.zones.length; i++) {
              const z = MAP_DATA.zones[i];
              ctx.beginPath();
              ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
              ctx.fillStyle = `${z.color}24`;
              ctx.fill();
              ctx.lineWidth = Math.max(1.5, 2 / cam.zoom);
              ctx.strokeStyle = `${z.color}aa`;
              ctx.stroke();
            }
          }

          // ---- 2b. Approximate Search Area Box for hovered/selected server-streamed Streetside Gossip ----
          const activeApproxPin =
            (selectedPinRef.current?.approxBox ? selectedPinRef.current : null) ||
            (hoveredPinIdRef.current
              ? MAP_DATA.pins.find(
                  (p) => p.id === hoveredPinIdRef.current && Boolean(p.approxBox)
                ) || null
              : null);
          if (activeApproxPin?.approxBox) {
            const [bx0, by0, bx1, by1] = activeApproxPin.approxBox;
            const bw = Math.max(8, bx1 - bx0);
            const bh = Math.max(8, by1 - by0);
            ctx.save();
            ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
            ctx.fillRect(bx0, by0, bw, bh);
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
            ctx.lineWidth = Math.max(1.5, 2.2 / cam.zoom);
            ctx.setLineDash([Math.max(4, 7 / cam.zoom), Math.max(3, 5 / cam.zoom)]);
            ctx.strokeRect(bx0, by0, bw, bh);
            ctx.restore();
          }

          ctx.restore();

          // ---- 3. Screen-space Region & District Labels ----
          if (showLabelsRef.current) {
            ctx.save();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            // Major regions at zoomed-out levels
            if (cam.zoom < 0.45) {
              const alpha = Math.max(0.25, Math.min(0.85, (0.45 - cam.zoom) * 3.5));
              ctx.font = '700 13px "Cinzel", Georgia, serif';
              for (let i = 0; i < MAP_DATA.regions.length; i++) {
                const rg = MAP_DATA.regions[i];
                const { sx, sy } = mapToScreen(rg.x, rg.y, cam, w, h);
                if (sx < -120 || sx > w + 120 || sy < -40 || sy > h + 40) continue;
                const txt = rg.name.toUpperCase();
                ctx.lineWidth = 4;
                ctx.strokeStyle = `rgba(11, 15, 23, ${alpha * 0.9})`;
                ctx.strokeText(txt, sx, sy - 22);
                ctx.fillStyle = `rgba(243, 217, 157, ${alpha})`;
                ctx.fillText(txt, sx, sy - 22);
              }
            }

            // 12 District labels (highlight selected district when filtered)
            const distAlpha = cam.zoom < 0.2 ? 0.55 : cam.zoom > 1.3 ? 0.45 : 0.92;
            const curDist = selectedDistrictRef.current;
            const curRegSet = curDist.startsWith('REGION:')
              ? regionDistricts.get(curDist.slice('REGION:'.length))
              : null;
            for (let i = 0; i < MAP_DATA.subregions.length; i++) {
              const sr = MAP_DATA.subregions[i];
              const { sx, sy } = mapToScreen(sr.x, sr.y, cam, w, h);
              if (sx < -100 || sx > w + 100 || sy < -30 || sy > h + 30) continue;
              const isHighlighted =
                curDist === sr.name || (curRegSet ? curRegSet.has(sr.name) : false);
              const isDimmed = curDist !== 'ALL' && !isHighlighted;
              const a = isDimmed ? distAlpha * 0.35 : isHighlighted ? 1 : distAlpha;
              ctx.font = isHighlighted
                ? '700 12px Inter, system-ui, sans-serif'
                : '600 11px Inter, system-ui, sans-serif';
              ctx.lineWidth = 3.5;
              ctx.strokeStyle = `rgba(10, 14, 22, ${a * 0.92})`;
              ctx.strokeText(sr.name, sx, sy);
              ctx.fillStyle = isHighlighted
                ? `rgba(243, 217, 157, ${a})`
                : `rgba(226, 232, 240, ${a})`;
              ctx.fillText(sr.name, sx, sy);
            }
            ctx.restore();
          }

          // ---- 4. Screen-space Frustum-Culled Pin Badges ----
          const pinSize = Math.max(20, Math.min(34, 18 + cam.zoom * 14));
          const halfPin = pinSize * 0.5;
          const padMap = (pinSize + 20) / cam.zoom;
          const minMapX = cam.cx - (w * 0.5) / cam.zoom - padMap;
          const maxMapX = cam.cx + (w * 0.5) / cam.zoom + padMap;
          const minMapY = cam.cy - (h * 0.5) / cam.zoom - padMap;
          const maxMapY = cam.cy + (h * 0.5) / cam.zoom + padMap;

          const visPins = spatialIndexRef.current.queryRect(
            minMapX,
            minMapY,
            maxMapX,
            maxMapY,
            queryBufRef.current
          );
          const fSet = foundPinsRef.current;
          const sel = selectedPinRef.current;
          const hovId = hoveredPinIdRef.current;

          let hoveredPinObj: MapPin | null = null;
          let selectedPinObj: MapPin | null = null;

          for (let i = 0; i < visPins.length; i++) {
            const p = visPins[i];
            if (sel && p.id === sel.id) {
              selectedPinObj = p;
              continue; // draw on top last
            }
            if (hovId && p.id === hovId) {
              hoveredPinObj = p;
              continue; // draw on top
            }
            const cat = categoryById.get(p.cat);
            const iconFile = p.icon || cat?.icon || 'T_Navigation_LandMark_Obtained.webp';
            const color = cat?.color || '#d4af68';
            const badge = getOrBakeBadge(iconFile, color, fSet.has(p.id), !!p.ug);
            const { sx, sy } = mapToScreen(p.x, p.y, cam, w, h);
            ctx.drawImage(badge, sx - halfPin, sy - halfPin, pinSize, pinSize);
          }

          // Highlighted hovered & selected pins on top
          const drawHighlighted = (p: MapPin, isSelected: boolean) => {
            const cat = categoryById.get(p.cat);
            const iconFile = p.icon || cat?.icon || 'T_Navigation_LandMark_Obtained.webp';
            const color = cat?.color || '#d4af68';
            const badge = getOrBakeBadge(iconFile, color, fSet.has(p.id), !!p.ug);
            const { sx, sy } = mapToScreen(p.x, p.y, cam, w, h);
            const sz = pinSize * (isSelected ? 1.28 : 1.18);

            // Outer glow ring
            ctx.save();
            ctx.beginPath();
            ctx.arc(sx, sy, sz * 0.48, 0, Math.PI * 2);
            ctx.strokeStyle = isSelected ? '#f3d99d' : '#ffffff';
            ctx.lineWidth = isSelected ? 3 : 2;
            ctx.stroke();
            ctx.drawImage(badge, sx - sz * 0.5, sy - sz * 0.5, sz, sz);

            // Crisp hover tooltip pill (only when hovered and not overlapping selected card)
            if (!isSelected) {
              ctx.font = '600 11px Inter, system-ui, sans-serif';
              const text = p.name;
              const tw = ctx.measureText(text).width;
              const bw = tw + 16;
              const bh = 22;
              const bx = Math.max(8, Math.min(w - bw - 8, sx - bw * 0.5));
              const by = Math.max(8, sy - sz * 0.5 - bh - 6);
              ctx.fillStyle = 'rgba(12, 16, 24, 0.94)';
              ctx.strokeStyle = 'rgba(212, 175, 104, 0.55)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.roundRect(bx, by, bw, bh, 6);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = '#f8fafc';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(text, bx + bw * 0.5, by + bh * 0.5);
            }
            ctx.restore();
          };

          if (hoveredPinObj) drawHighlighted(hoveredPinObj, false);
          if (selectedPinObj) drawHighlighted(selectedPinObj, true);
        }
      }

      rafRef.current = requestAnimationFrame(render);
    };

    rafRef.current = requestAnimationFrame(render);
    return () => {
      alive = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [categoryById, getOrBakeBadge, requestIndoorImage, requestSewerImage, requestTile]);

  // ======================== POINTER, WHEEL & TOUCH INTERACTION ========================
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startSx: number;
    startSy: number;
    lastSx: number;
    lastSy: number;
    moved: boolean;
  }>({ active: false, pointerId: -1, startSx: 0, startSy: 0, lastSx: 0, lastSy: 0, moved: false });

  // Multi-touch pinch state
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);

  const togglePinFound = useCallback((pinId: string) => {
    setFoundPins((prev) => {
      const next = new Set(prev);
      if (next.has(pinId)) next.delete(pinId);
      else next.add(pinId);
      return next;
    });
  }, []);

  const hitTestAtScreen = useCallback((sx: number, sy: number): MapPin | null => {
    const { w, h } = viewportRef.current;
    const cam = cameraRef.current;
    const { mx, my } = screenToMap(sx, sy, cam, w, h);
    const pinSize = Math.max(20, Math.min(34, 18 + cam.zoom * 14));
    const hitRadiusMap = (pinSize * 0.55) / cam.zoom;
    return spatialIndexRef.current.hitTest(mx, my, hitRadiusMap);
  }, []);

  // Non-passive wheel listener for smooth cursor-centered zoom without page scroll
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      flyAnimRef.current = null;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const { w, h } = viewportRef.current;
      const factor = Math.exp(-e.deltaY * 0.0014);
      cameraRef.current = zoomAroundPoint(
        cameraRef.current,
        cameraRef.current.zoom * factor,
        sx,
        sy,
        w,
        h,
        MIN_ZOOM,
        MAX_ZOOM,
        MAP_CFG
      );
      markDirty();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [markDirty]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        return;
      }
      if (e.key === 'Escape') {
        setSelectedPin(null);
      } else if ((e.key === 'f' || e.key === 'F') && selectedPinRef.current) {
        togglePinFound(selectedPinRef.current.id);
      } else if (e.key === '+' || e.key === '=') {
        const { w, h } = viewportRef.current;
        cameraRef.current = zoomAroundPoint(
          cameraRef.current,
          cameraRef.current.zoom * 1.25,
          w * 0.5,
          h * 0.5,
          w,
          h,
          MIN_ZOOM,
          MAX_ZOOM,
          MAP_CFG
        );
        markDirty();
      } else if (e.key === '-') {
        const { w, h } = viewportRef.current;
        cameraRef.current = zoomAroundPoint(
          cameraRef.current,
          cameraRef.current.zoom / 1.25,
          w * 0.5,
          h * 0.5,
          w,
          h,
          MIN_ZOOM,
          MAX_ZOOM,
          MAP_CFG
        );
        markDirty();
      } else if (e.key === '0') {
        fitMapToViewport(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fitMapToViewport, markDirty, togglePinFound]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return; // handled by onContextMenu
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    activeTouchesRef.current.set(e.pointerId, { x: sx, y: sy });

    if (activeTouchesRef.current.size === 2) {
      // Begin 2-finger pinch-to-zoom
      const pts = Array.from(activeTouchesRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = {
        dist: Math.max(1, dist),
        midX: (pts[0].x + pts[1].x) * 0.5,
        midY: (pts[0].y + pts[1].y) * 0.5,
      };
      dragRef.current.active = false;
      flyAnimRef.current = null;
      return;
    }

    flyAnimRef.current = null;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startSx: sx,
      startSy: sy,
      lastSx: sx,
      lastSy: sy,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { w, h } = viewportRef.current;

    if (activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: sx, y: sy });
    }

    // Two-finger pinch-zoom + pan
    if (activeTouchesRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(activeTouchesRef.current.values());
      const nextDist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const nextMidX = (pts[0].x + pts[1].x) * 0.5;
      const nextMidY = (pts[0].y + pts[1].y) * 0.5;

      // Apply pan delta
      const cam = cameraRef.current;
      const panned = clampCamera(
        {
          cx: cam.cx - (nextMidX - pinchRef.current.midX) / cam.zoom,
          cy: cam.cy - (nextMidY - pinchRef.current.midY) / cam.zoom,
          zoom: cam.zoom,
        },
        MAP_CFG
      );
      const scaleRatio = nextDist / pinchRef.current.dist;
      cameraRef.current = zoomAroundPoint(
        panned,
        panned.zoom * scaleRatio,
        nextMidX,
        nextMidY,
        w,
        h,
        MIN_ZOOM,
        MAX_ZOOM,
        MAP_CFG
      );
      pinchRef.current = { dist: nextDist, midX: nextMidX, midY: nextMidY };
      markDirty();
      return;
    }

    // Single-pointer drag pan
    if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
      const dx = sx - dragRef.current.lastSx;
      const dy = sy - dragRef.current.lastSy;
      if (Math.hypot(sx - dragRef.current.startSx, sy - dragRef.current.startSy) > 4) {
        dragRef.current.moved = true;
      }
      dragRef.current.lastSx = sx;
      dragRef.current.lastSy = sy;
      const cam = cameraRef.current;
      cameraRef.current = clampCamera(
        {
          cx: cam.cx - dx / cam.zoom,
          cy: cam.cy - dy / cam.zoom,
          zoom: cam.zoom,
        },
        MAP_CFG
      );
      markDirty();
      return;
    }

    // Hover hit-testing (O(1) spatial grid lookup)
    if (e.pointerType === 'mouse') {
      const hit = hitTestAtScreen(sx, sy);
      const nextId = hit ? hit.id : null;
      if (nextId !== hoveredPinIdRef.current) {
        setHoveredPinId(nextId);
      }
      const { mx, my } = screenToMap(sx, sy, cameraRef.current, w, h);
      const { wx, wy } = mapToWorld(mx, my, MAP_CFG);
      setCursorWorld({ wx: Math.round(wx), wy: Math.round(wy) });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    activeTouchesRef.current.delete(e.pointerId);
    if (activeTouchesRef.current.size < 2) {
      pinchRef.current = null;
    }

    if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
      const wasClick = !dragRef.current.moved;
      dragRef.current.active = false;
      if (wasClick && canvas) {
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const hit = hitTestAtScreen(sx, sy);
        setSelectedPin(hit);
        setCopiedCoords(false);
        setRevealCodePinId(null);
        setCopiedCode(false);
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { w, h } = viewportRef.current;
    const { mx, my } = screenToMap(sx, sy, cameraRef.current, w, h);
    flyTo(mx, my, Math.min(MAX_ZOOM, cameraRef.current.zoom * 1.75));
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestAtScreen(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) {
      togglePinFound(hit.id);
    }
  };

  // ======================== SIDEBAR HELPERS ========================
  const toggleCategory = (catId: string) => {
    setEnabledCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  const setGroupVisible = (items: MapCategory[], visible: boolean) => {
    setEnabledCats((prev) => {
      const next = new Set(prev);
      for (const c of items) {
        if (visible) next.add(c.id);
        else next.delete(c.id);
      }
      return next;
    });
  };

  const showAllCategories = () => setEnabledCats(new Set(MAP_DATA.categories.map((c) => c.id)));
  const hideAllCategories = () => setEnabledCats(new Set());

  const restoreFiltersFromFocus = useCallback(() => {
    const prev = savedFiltersBeforeFocusRef.current;
    if (prev) {
      setEnabledCats(new Set(prev.cats));
      setSelectedDistrict(prev.district);
      setLayerMode(prev.layer);
      savedFiltersBeforeFocusRef.current = null;
    }
    setActiveFocusLabel(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('pin')) {
        url.searchParams.delete('pin');
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    }
    onClearFocusTarget?.();
  }, [onClearFocusTarget]);

  // Apply external focusTarget (e.g. "Show on Map" from Ascension Planner OR shared ?pin= URL)
  useEffect(() => {
    if (!focusTarget) return;

    const exactPin = focusTarget.pinId
      ? MAP_DATA.pins.find((p) => p.id === focusTarget.pinId) ?? null
      : null;
    const resolvedCategory = focusTarget.category || exactPin?.cat || '';
    if (!resolvedCategory && !exactPin) return;

    if (!savedFiltersBeforeFocusRef.current) {
      savedFiltersBeforeFocusRef.current = {
        cats: new Set(enabledCats),
        district: selectedDistrict,
        layer: layerMode,
      };
    }

    if (focusTarget.keepFilters) {
      setEnabledCats((prev) => {
        const next = new Set(prev);
        if (resolvedCategory) next.add(resolvedCategory);
        next.add('cognito_pin');
        return next;
      });
    } else {
      const nextCats = new Set<string>(['cognito_pin']);
      if (resolvedCategory) nextCats.add(resolvedCategory);
      setEnabledCats(nextCats);
    }

    setSelectedDistrict('ALL');
    setHideFound(false);

    if (exactPin && exactPin.ug && !exactPin.bothLayers) {
      setLayerMode('sewers');
    } else {
      setLayerMode('surface');
    }

    const catPins = resolvedCategory
      ? MAP_DATA.pins.filter((p) => p.cat === resolvedCategory)
      : [];

    const catMeta = resolvedCategory ? categoryById.get(resolvedCategory) : null;
    setActiveFocusLabel({
      label: focusTarget.label || exactPin?.name || catMeta?.name || resolvedCategory,
      count: exactPin ? 1 : catPins.length,
    });

    const timer = window.setTimeout(() => {
      if (exactPin) {
        setSelectedPin(exactPin);
        if (exactPin.bldgId) {
          setShowIndoors(true);
          setActiveBuildingId(exactPin.bldgId);
          const bldg = INDOORS.find((b) => b.id === exactPin.bldgId);
          if (bldg) {
            const matchedFl = exactPin.floor
              ? bldg.floors.find(
                  (f) => f.label.toLowerCase() === exactPin.floor!.toLowerCase()
                )
              : null;
            if (matchedFl) {
              setBuildingFloors((prev) => ({ ...prev, [bldg.id]: matchedFl.floorId }));
            }
          }
          flyTo(exactPin.x, exactPin.y, 1.55);
        } else {
          flyTo(exactPin.x, exactPin.y, 1.25);
        }
      } else if (catPins.length > 0) {
        let minX = Infinity,
          maxX = -Infinity,
          minY = Infinity,
          maxY = -Infinity;
        for (const p of catPins) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const span = Math.max(maxX - minX, maxY - minY, 600);
        const { w, h } = viewportRef.current;
        const targetZoom = Math.max(0.24, Math.min(0.85, (Math.min(w || 900, h || 600) * 0.68) / span));
        setSelectedPin(catPins.length === 1 ? catPins[0] : null);
        flyTo(cx, cy, targetZoom);
      }
    }, 80);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTarget?.nonce]);

  const handleSelectDistrict = (val: string) => {
    setSelectedDistrict(val);
    setSelectedPin(null);
    if (val === 'ALL') {
      fitMapToViewport(true);
      return;
    }
    if (val === 'Sewer (Underground)') {
      setLayerMode('sewers');
      if (SEWERS.length > 0) {
        flyTo(SEWERS[0].cx, SEWERS[0].cy, 0.68);
      }
      return;
    }
    if (val.startsWith('REGION:')) {
      const rName = val.slice('REGION:'.length);
      const rg = MAP_DATA.regions.find((r) => r.name === rName);
      if (layerMode === 'sewers') setLayerMode('surface');
      if (rg) {
        flyTo(rg.x, rg.y, 0.44);
        const w = mapToWorld(rg.x, rg.y, MAP_CFG);
        setFocusWorld3D({ wx: w.wx, wy: w.wy, nonce: Date.now() });
      }
      return;
    }
    const sr = MAP_DATA.subregions.find((s) => s.name === val);
    if (layerMode === 'sewers') setLayerMode('surface');
    if (sr) {
      flyTo(sr.x, sr.y, 0.72);
      const w = mapToWorld(sr.x, sr.y, MAP_CFG);
      setFocusWorld3D({ wx: w.wx, wy: w.wy, nonce: Date.now() });
    }
  };

  const handleExportProgress = () => {
    const payload = createMapProgressExport(foundPins);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `silver-palace-map-progress.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportProgressFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ids = parseMapProgressImport(String(reader.result || ''));
      if (!ids) {
        setImportFeedback('Invalid map progress JSON file.');
      } else {
        setFoundPins(new Set(ids));
        setImportFeedback(`Imported ${ids.length} found pins.`);
      }
      setTimeout(() => setImportFeedback(null), 3500);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleResetProgress = () => {
    if (foundPins.size === 0) return;
    if (window.confirm(`Reset all ${foundPins.size} marked pins on your Interactive Map?`)) {
      setFoundPins(new Set());
    }
  };

  const handleZoomButton = (mult: number) => {
    const { w, h } = viewportRef.current;
    const cam = cameraRef.current;
    flyAnimRef.current = {
      startCx: cam.cx,
      startCy: cam.cy,
      startZoom: cam.zoom,
      targetCx: cam.cx,
      targetCy: cam.cy,
      targetZoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * mult)),
      startTime: performance.now(),
      duration: 180,
    };
    markDirty();
  };

  const copySelectedCoords = () => {
    if (!selectedPin) return;
    const txt = `X: ${selectedPin.wx}, Y: ${selectedPin.wy}, Z: ${selectedPin.wz}`;
    navigator.clipboard?.writeText(txt).catch(() => undefined);
    setCopiedCoords(true);
    setTimeout(() => setCopiedCoords(false), 1800);
  };

  const copySelectedPinLink = () => {
    if (!selectedPin || typeof window === 'undefined') return;
    const isLocalDev =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    let shareUrl: string;
    if (isLocalDev) {
      const url = new URL(window.location.href);
      url.searchParams.set('pin', selectedPin.id);
      url.hash = '#map';
      shareUrl = url.toString();
    } else {
      const seg = selectedPin.id.replace(/[^a-zA-Z0-9._-]/g, '_');
      shareUrl = `${window.location.origin}/s/map/${seg}/`;
    }
    navigator.clipboard?.writeText(shareUrl).catch(() => undefined);
    setCopiedPinLink(true);
    setTimeout(() => setCopiedPinLink(false), 2000);
  };

  const completionPct = totalTrackable > 0 ? Math.round((foundTrackable / totalTrackable) * 1000) / 10 : 0;
  const selectedCat = selectedPin ? categoryById.get(selectedPin.cat) : null;
  const selectedIsFound = selectedPin ? foundPins.has(selectedPin.id) : false;

  return (
    <div className="relative flex w-full h-[calc(100vh-108px)] xl:h-[calc(100vh-57px)] bg-[#141a24] overflow-hidden select-none">
      {/* Hidden import file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={handleImportProgressFile}
      />

      {/* Mobile backdrop when sidebar drawer is open */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/55 backdrop-blur-[1px] lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* ======================== LEFT FILTER SIDEBAR ======================== */}
      <aside
        className={`fixed lg:relative z-30 top-0 left-0 h-full w-[310px] sm:w-[330px] shrink-0 bg-[#0d111a]/96 backdrop-blur-md border-r border-[#d4af68]/20 flex flex-col transition-transform duration-200 ease-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:-ml-[330px]'
        }`}
      >
        {/* Sidebar Header + Completion */}
        <div className="p-3.5 border-b border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Compass className="w-4 h-4 text-[#d4af68] shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm font-bold tracking-wide text-[#f3d99d] truncate">
                  Silvernia Interactive Map
                </h2>
                <p className="text-[11px] text-slate-400 truncate">
                  {visiblePins.length.toLocaleString()} shown ·{' '}
                  {selectedDistrict === 'ALL'
                    ? `${MAP_DATA.pins.length.toLocaleString()} total pins`
                    : `${scopedPins.length.toLocaleString()} in ${districtFilterLabel}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title="Collapse sidebar"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          {/* Search box */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chests, bosses, landmarks, districts..."
              className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-white/[0.06] border border-white/10 focus:border-[#d4af68]/60 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Instant Search Dropdown */}
          {searchResults.length > 0 && (
            <div className="max-h-56 overflow-y-auto rounded-lg border border-[#d4af68]/30 bg-[#121826] divide-y divide-white/5 shadow-xl">
              {searchResults.map((res, idx) => (
                <button
                  key={`${res.kind}_${res.label}_${idx}`}
                  type="button"
                  onClick={() => {
                    if (res.building) {
                      openBuildingFloorplan(res.building.id);
                    } else if (res.pin) {
                      if (!enabledCats.has(res.pin.cat)) {
                        toggleCategory(res.pin.cat);
                      }
                      if (
                        selectedDistrict !== 'ALL' &&
                        !matchesDistrictFilter(res.pin, selectedDistrict, regionDistricts)
                      ) {
                        setSelectedDistrict('ALL');
                      }
                      if (!res.pin.bothLayers) {
                        if (res.pin.ug && layerMode === 'surface') {
                          setLayerMode('sewers');
                        } else if (!res.pin.ug && layerMode === 'sewers') {
                          setLayerMode('surface');
                        }
                      }
                      setSelectedPin(res.pin);
                      setRevealCodePinId(null);
                      if (viewMode === '3d') {
                        setFocusPin3D(res.pin);
                      } else if (res.pin.bldgId) {
                        openBuildingFloorplan(res.pin.bldgId, res.pin.floor, {
                          x: res.x,
                          y: res.y,
                        });
                      } else {
                        flyTo(res.x, res.y, 1.15);
                      }
                    } else {
                      handleSelectDistrict(res.label);
                    }
                    setSearchQuery('');
                    if (window.innerWidth < 1024) setSidebarOpen(false);
                  }}
                  className="w-full px-2.5 py-2 text-left hover:bg-[#d4af68]/12 transition flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100 truncate">{res.label}</div>
                    <div className="text-[10px] text-slate-400 truncate">{res.sub}</div>
                  </div>
                  <MapPinIcon className="w-3.5 h-3.5 text-[#d4af68] shrink-0" />
                </button>
              ))}
            </div>
          )}

          {/* Single-District / Region Filter */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <MapPinIcon className="w-3.5 h-3.5 text-[#d4af68] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={selectedDistrict}
                onChange={(e) => handleSelectDistrict(e.target.value)}
                aria-label="Filter map pins by district"
                className={`w-full pl-8 pr-6 py-1.5 rounded-lg text-xs outline-none appearance-none cursor-pointer border transition ${
                  selectedDistrict !== 'ALL'
                    ? 'bg-[#d4af68]/15 border-[#d4af68]/55 text-[#f3d99d] font-semibold'
                    : 'bg-white/[0.06] border-white/10 hover:border-white/20 text-slate-200'
                }`}
              >
                <option value="ALL" className="bg-[#121826] text-slate-100">
                  All Districts (Full Silvernia)
                </option>
                {regionGroups.map((rg) => (
                  <optgroup
                    key={rg.region}
                    label={rg.region}
                    className="bg-[#0d111a] text-[#d4af68]"
                  >
                    <option
                      value={`REGION:${rg.region}`}
                      className="bg-[#121826] text-[#f3d99d] font-semibold"
                    >
                      ★ All of {rg.region}
                    </option>
                    {rg.districts.map((d) => (
                      <option
                        key={d.id}
                        value={d.name}
                        className="bg-[#121826] text-slate-100"
                      >
                        {d.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
                {hasSewerDistrict && (
                  <optgroup label="Underground" className="bg-[#0d111a] text-purple-300">
                    <option value="Sewer (Underground)" className="bg-[#121826] text-purple-200">
                      Sewer (Underground)
                    </option>
                  </optgroup>
                )}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            {selectedDistrict !== 'ALL' && (
              <button
                type="button"
                onClick={() => handleSelectDistrict('ALL')}
                title="Show all districts"
                className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-white/[0.06] hover:bg-white/15 text-slate-300 hover:text-white border border-white/10 transition shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Trackable Progress Bar */}
          <div className="rounded-lg bg-white/[0.035] border border-white/10 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] gap-1">
              <span className="text-slate-300 font-medium flex items-center gap-1 truncate">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">
                  {selectedDistrict === 'ALL'
                    ? 'Exploration Progress'
                    : `Progress · ${districtFilterLabel}`}
                </span>
              </span>
              <span className="font-mono text-[#f3d99d] font-semibold shrink-0">
                {foundTrackable}/{totalTrackable} ({completionPct}%)
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#d4af68] to-emerald-400 transition-all duration-300"
                style={{ width: `${Math.min(100, completionPct)}%` }}
              />
            </div>
            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={handleExportProgress}
                className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition"
                title="Export marked pins as JSON"
              >
                <Download className="w-3 h-3" /> Export
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition"
                title="Import marked pins from JSON"
              >
                <Upload className="w-3 h-3" /> Import
              </button>
              <button
                type="button"
                onClick={handleResetProgress}
                disabled={foundPins.size === 0}
                className="px-2 py-1 rounded-md text-[10px] font-medium bg-white/5 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-35 text-slate-400 border border-white/10 transition"
                title="Reset all found pins"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>
            {importFeedback && (
              <div className="text-[10px] text-emerald-300 font-medium pt-0.5">{importFeedback}</div>
            )}
          </div>

          {/* Total Chest Rewards Collected Widget */}
          <div className="rounded-lg bg-gradient-to-br from-[#d4af68]/10 to-white/[0.02] border border-[#d4af68]/25 p-2.5 space-y-2">
            <button
              type="button"
              onClick={() => setRewardsExpanded((v) => !v)}
              className="w-full flex items-center justify-between text-left"
            >
              <span className="text-xs font-semibold text-[#f3d99d] flex items-center gap-2">
                <img
                  src={getAssetUrl(`${MAP_CFG.iconBasePath}T_Navigation_Regional_Box.webp`)}
                  alt=""
                  className="w-6 h-6 object-contain shrink-0 drop-shadow"
                />
                Chest Rewards
              </span>
              <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
                {chestRewardSummary.foundChests}/{chestRewardSummary.totalChests}
                {rewardsExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-lg bg-black/30 border border-white/8 px-2 py-1.5 flex items-center gap-2">
                <img
                  src={getAssetUrl(`${MAP_CFG.iconBasePath}icon_reactor_crystal.webp`)}
                  alt="Reactor Crystals"
                  className="w-7 h-7 object-contain shrink-0 drop-shadow"
                />
                <div className="min-w-0">
                  <div className="text-[9px] uppercase tracking-wider text-slate-400 leading-tight truncate">
                    Crystals
                  </div>
                  <div className="text-xs font-mono font-bold text-amber-300 leading-tight mt-0.5">
                    {chestRewardSummary.foundCrystals.toLocaleString()}
                    <span className="text-[10px] font-normal text-slate-500">
                      /{chestRewardSummary.totalCrystals.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
              <div className="rounded-lg bg-black/30 border border-white/8 px-2 py-1.5 flex items-center gap-2">
                <img
                  src={getAssetUrl(`${MAP_CFG.iconBasePath}icon_ounce.webp`)}
                  alt="Ounce"
                  className="w-7 h-7 object-contain shrink-0 drop-shadow"
                />
                <div className="min-w-0">
                  <div className="text-[9px] uppercase tracking-wider text-slate-400 leading-tight truncate">
                    Ounce
                  </div>
                  <div className="text-xs font-mono font-bold text-slate-100 leading-tight mt-0.5">
                    {chestRewardSummary.foundOunce.toLocaleString()}
                    <span className="text-[10px] font-normal text-slate-500">
                      /{chestRewardSummary.totalOunce.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {rewardsExpanded && (
              <div className="pt-1.5 border-t border-white/10 space-y-1 text-[10px]">
                {chestRewardSummary.tiers.map((t) => (
                  <div
                    key={t.catId}
                    className="flex items-center justify-between text-slate-300"
                  >
                    <span className="truncate">
                      {t.label}{' '}
                      <span className="text-slate-500">
                        ({t.foundChests}/{t.totalChests} × {t.perChestCrystals})
                      </span>
                    </span>
                    <span className="font-mono text-amber-200 shrink-0">
                      {(t.foundChests * t.perChestCrystals).toLocaleString()} / {t.totalCrystals.toLocaleString()} RC
                    </span>
                  </div>
                ))}
                <div className="pt-1 border-t border-white/5 flex items-center justify-between text-slate-400">
                  <span>EXP Volumes (Vol. I–III)</span>
                  <span className="font-mono text-slate-200">
                    {chestRewardSummary.foundExpBooks.toLocaleString()} /{' '}
                    {chestRewardSummary.totalExpBooks.toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>Bookmarks (Paper–Gold)</span>
                  <span className="font-mono text-slate-200">
                    {chestRewardSummary.foundBookmarks.toLocaleString()} /{' '}
                    {chestRewardSummary.totalBookmarks.toLocaleString()}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Quick Display Toggles */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setHideFound((v) => !v)}
              className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition ${
                hideFound
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                  : 'bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/10'
              }`}
              title="Hide pins marked as Found"
            >
              {hideFound ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              <span>Hide Found</span>
            </button>
            <button
              type="button"
              onClick={() => setShowLabels((v) => !v)}
              className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition ${
                showLabels
                  ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/40'
                  : 'bg-white/[0.04] text-slate-400 border-white/10 hover:bg-white/10'
              }`}
              title="Toggle district & region labels"
            >
              <Layers className="w-3 h-3" />
              <span>Districts</span>
            </button>
            <button
              type="button"
              onClick={() => setShowZones((v) => !v)}
              className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition ${
                showZones
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                  : 'bg-white/[0.04] text-slate-400 border-white/10 hover:bg-white/10'
              }`}
              title="Toggle 36 specialty gathering zones"
            >
              <Sparkles className="w-3 h-3" />
              <span>Zones</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] pt-0.5">
            <span className="text-slate-500">Right-click any pin to toggle Found</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={showAllCategories}
                className="text-[#d4af68] hover:text-[#f3d99d] font-medium"
              >
                Show All
              </button>
              <span className="text-slate-600">·</span>
              <button
                type="button"
                onClick={hideAllCategories}
                className="text-slate-400 hover:text-slate-200 font-medium"
              >
                Hide All
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Category Groups */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {groupedCategories.map(({ group, items }) => {
            const allOn = items.every((c) => enabledCats.has(c.id));
            return (
              <div key={group} className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {group}
                  </span>
                  <button
                    type="button"
                    onClick={() => setGroupVisible(items, !allOn)}
                    className="text-[10px] text-[#d4af68]/80 hover:text-[#f3d99d] font-medium"
                  >
                    {allOn ? 'Hide' : 'Show'}
                  </button>
                </div>

                <div className="space-y-1">
                  {items.map((cat) => {
                    const active = enabledCats.has(cat.id);
                    const fCnt = foundPerCat.get(cat.id) || 0;
                    const tCnt = totalPerCat.get(cat.id) || 0;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => toggleCategory(cat.id)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border text-left transition ${
                          active
                            ? 'bg-white/[0.06] border-white/15 text-slate-100'
                            : 'bg-transparent border-transparent text-slate-500 hover:bg-white/[0.03] hover:text-slate-300'
                        } ${tCnt === 0 ? 'opacity-45' : ''}`}
                      >
                        <div
                          className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 border"
                          style={{
                            borderColor: active ? cat.color : 'rgba(148,163,184,0.25)',
                            backgroundColor: active ? '#111622' : 'rgba(17,22,34,0.4)',
                            opacity: active ? 1 : 0.45,
                          }}
                        >
                          <img
                            src={getAssetUrl(`${MAP_CFG.iconBasePath}${cat.icon}`)}
                            alt=""
                            className="w-5 h-5 object-contain"
                            loading="lazy"
                          />
                        </div>
                        <span className="text-xs font-medium flex-1 truncate">{cat.name}</span>
                        <span className="text-[11px] font-mono shrink-0 text-slate-400">
                          {fCnt > 0 ? (
                            <>
                              <span className={cat.trackable ? 'text-emerald-400' : 'text-sky-400'}>
                                {fCnt}
                              </span>
                              /{tCnt}
                            </>
                          ) : (
                            tCnt
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* ======================== CANVAS MAP VIEWPORT ======================== */}
      <div ref={containerRef} className="relative flex-1 h-full overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          onContextMenu={handleContextMenu}
          style={{
            touchAction: 'none',
            cursor: hoveredPinId ? 'pointer' : dragRef.current.active ? 'grabbing' : 'grab',
          }}
          className={viewMode === '3d' ? 'hidden' : 'block w-full h-full'}
        />

        {viewMode === '3d' && (
          <Suspense
            fallback={
              <div className="w-full h-full flex items-center justify-center bg-[#0c101a] text-xs text-[#f3d99d]">
                Initializing 3D WebGL viewer...
              </div>
            }
          >
            <InteractiveMap3D
              mapCfg={MAP_CFG}
              pins={visiblePins}
              categoryById={categoryById}
              foundPins={foundPins}
              selectedPin={selectedPin}
              onSelectPin={setSelectedPin}
              focusPin={focusPin3D}
              focusWorld={focusWorld3D}
              initialLiteMode={prefer3DLite}
            />
          </Suspense>
        )}

        {/* Mobile / Low-RAM 3D Warning Modal (shown BEFORE downloading/mounting WebGL assets) */}
        {show3DMobileWarning && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-2xl bg-[#0e1320] border border-amber-400/45 shadow-2xl p-5 text-slate-200">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-300 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[#f3d99d]">
                    3D Mode Uses High Memory (Desktop Recommended)
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    The 3D Silvernia map streams 49 city blocks, HD close-up textures, and 6,660
                    instanced lanterns. On phones, tablets, or devices with limited RAM, Full 3D
                    can use <strong className="text-amber-200">1.5–4 GB of RAM</strong> and may
                    reload or crash mobile browsers (and download ~46–120 MB of data).
                  </p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    Tip: <strong className="text-slate-200">3D Lite</strong> keeps the full 3D
                    city overview without HD close-up streaming for much lower memory usage.
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-col sm:flex-row gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setShow3DMobileWarning(false)}
                  className="px-3.5 py-2 rounded-xl bg-[#d4af68]/20 hover:bg-[#d4af68]/30 border border-[#d4af68]/50 text-xs font-semibold text-[#f3d99d] transition"
                >
                  Stay in 2D (Recommended)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShow3DMobileWarning(false);
                    setPrefer3DLite(true);
                    setViewMode('3d');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-xs font-semibold text-sky-200 transition"
                >
                  Open 3D Lite
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShow3DMobileWarning(false);
                    setPrefer3DLite(false);
                    setViewMode('3d');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-medium text-slate-300 transition"
                >
                  Full 3D Anyway
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Top-center Material Source Focus Banner (from Ascension Planner) */}
        {activeFocusLabel && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#0d121d]/95 border border-[#d4af68]/60 shadow-2xl backdrop-blur-md text-xs max-w-[92%]">
            <MapPinIcon className="w-4 h-4 text-[#f3d99d] shrink-0" />
            <span className="text-slate-200 truncate">
              Showing <strong className="text-[#f3d99d]">{activeFocusLabel.label}</strong>
              <span className="text-slate-400 font-mono-num ml-1.5">
                ({activeFocusLabel.count} {activeFocusLabel.count === 1 ? 'spot' : 'spots'})
              </span>
            </span>
            <button
              type="button"
              onClick={restoreFiltersFromFocus}
              className="px-2.5 py-1 rounded-lg bg-[#d4af68]/20 hover:bg-[#d4af68]/35 text-[#f3d99d] border border-[#d4af68]/45 font-semibold shrink-0 transition"
            >
              Restore Filters
            </button>
          </div>
        )}

        {/* Top-left floating Filter / Expand Sidebar button when sidebar is collapsed */}
        {!sidebarOpen && (
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="absolute top-3 left-3 z-20 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0d111a]/92 backdrop-blur-md border border-[#d4af68]/40 text-xs font-semibold text-[#f3d99d] shadow-lg hover:bg-[#171e2e] transition"
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filters</span>
            <span className="text-[10px] font-mono text-slate-400 ml-0.5">
              ({visiblePins.length})
            </span>
            <ChevronRight className="w-3.5 h-3.5 hidden sm:inline" />
          </button>
        )}

        {/* Top-center Floating Map Layer Switcher (Surface / Sewers / All)
            On mobile/narrow screens, drops to row 2 (top-14 left-3 right-14) so it NEVER overlaps
            the top-left Filters button or the top-right Zoom controls. */}
        <div
          className={`pointer-events-none absolute z-10 flex flex-col gap-1.5 ${
            !sidebarOpen
              ? 'top-14 left-3 right-14 items-start md:top-3 md:inset-x-40 md:items-center'
              : 'top-3 left-3 right-14 items-start md:inset-x-40 md:items-center'
          }`}
        >
          <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-xl bg-[#0d111a]/92 backdrop-blur-md border border-[#d4af68]/30 shadow-lg max-w-full overflow-x-auto">
            {(
              [
                { id: 'surface', label: 'Surface', shortLabel: 'Surface' },
                { id: 'sewers', label: 'Sewers / Underground', shortLabel: 'Sewers' },
                { id: 'all', label: 'All Layers', shortLabel: 'All' },
              ] as { id: MapLayerMode; label: string; shortLabel: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setLayerMode(m.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition whitespace-nowrap ${
                  layerMode === m.id
                    ? m.id === 'sewers'
                      ? 'bg-purple-500/28 text-purple-200 border border-purple-400/50'
                      : 'bg-[#d4af68]/24 text-[#f3d99d] border border-[#d4af68]/50'
                    : 'text-slate-400 hover:text-slate-100 border border-transparent'
                }`}
              >
                <span className="sm:hidden">{m.shortLabel}</span>
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            ))}
            {INDOORS.length > 0 && (
              <>
                <span className="w-px h-4 bg-white/12 mx-0.5 shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    if (showIndoors) {
                      setShowIndoors(false);
                      setActiveBuildingId(null);
                    } else {
                      if (layerMode === 'sewers') setLayerMode('surface');
                      setShowIndoors(true);
                    }
                  }}
                  title="Overlay official architectural floorplans for all 11 indoor buildings"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition whitespace-nowrap ${
                    showIndoors
                      ? 'bg-sky-500/26 text-sky-200 border border-sky-400/55'
                      : 'text-slate-400 hover:text-slate-100 border border-transparent'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">Indoors</span>
                  <span className="hidden sm:inline">Building Maps</span>
                </button>
              </>
            )}
            <span className="w-px h-4 bg-white/12 mx-0.5 shrink-0" />
            <button
              type="button"
              onClick={handleToggle3D}
              title="Toggle between 2D Interactive Map and 3D Silvernia (Desktop recommended — high RAM usage)"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition whitespace-nowrap ${
                viewMode === '3d'
                  ? 'bg-amber-400/25 text-amber-200 border border-amber-400/55 shadow'
                  : 'text-slate-300 hover:text-[#f3d99d] border border-transparent hover:bg-white/[0.06]'
              }`}
            >
              <Box className="w-3.5 h-3.5 shrink-0" />
              <span>{viewMode === '3d' ? '3D Mode' : '3D'}</span>
            </button>
          </div>

          {viewMode === '2d' && showIndoors && layerMode !== 'sewers' && INDOORS.length > 0 && (() => {
            const activeBldg =
              activeBuildingId !== null
                ? INDOORS.find((b) => b.id === activeBuildingId) ?? null
                : null;
            const currentFloorNum = activeBldg
              ? buildingFloors[activeBldg.id] ??
                (activeBldg.floors.find((f) => f.floorNum === 1)?.floorNum ??
                  activeBldg.floors[0]?.floorNum)
              : undefined;

            return (
              <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0d111a]/92 backdrop-blur-md border border-sky-400/35 shadow-lg text-[10.5px] max-w-full">
                <select
                  value={activeBuildingId ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      setActiveBuildingId(null);
                      return;
                    }
                    openBuildingFloorplan(Number(val));
                  }}
                  aria-label="Jump to indoor building floorplan"
                  className="px-2 py-0.5 rounded-md bg-white/[0.08] border border-sky-400/35 text-sky-100 font-semibold text-[10.5px] outline-none cursor-pointer max-w-[205px]"
                >
                  <option value="" className="bg-[#121826] text-slate-200">
                    All 11 Buildings (Jump to...)
                  </option>
                  {INDOORS.map((b) => (
                    <option key={b.id} value={b.id} className="bg-[#121826] text-slate-100">
                      {b.name}
                      {b.gossipCount > 0 ? ` (${b.gossipCount} gossips)` : ` (${b.pinCount} pins)`}
                    </option>
                  ))}
                </select>

                {activeBldg ? (
                  <>
                    <div className="flex items-center gap-1">
                      {activeBldg.floors.map((fl) => (
                        <button
                          key={fl.floorId}
                          type="button"
                          onClick={() =>
                            setBuildingFloors((prev) => ({
                              ...prev,
                              [activeBldg.id]: fl.floorNum,
                            }))
                          }
                          className={`px-2 py-0.5 rounded-md font-mono font-semibold transition ${
                            currentFloorNum === fl.floorNum
                              ? 'bg-sky-500/35 text-white border border-sky-300/60'
                              : 'bg-white/6 text-slate-300 hover:text-white border border-transparent'
                          }`}
                        >
                          {fl.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => flyTo(activeBldg.cx, activeBldg.cy, activeBldg.w > 280 ? 1.75 : 2.35)}
                      className="px-2 py-0.5 rounded-md bg-[#d4af68]/20 hover:bg-[#d4af68]/35 text-[#f3d99d] border border-[#d4af68]/40 font-semibold transition"
                      title={`Center on ${activeBldg.name}`}
                    >
                      Center
                    </button>
                  </>
                ) : (
                  <div className="hidden md:flex items-center gap-1">
                    {INDOORS.filter((b) => b.gossipCount > 0).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => openBuildingFloorplan(b.id)}
                        className="px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-sky-500/25 text-slate-200 border border-white/10 transition whitespace-nowrap"
                        title={`Open ${b.name} floorplan (${b.gossipCount} indoor gossips)`}
                      >
                        {b.name.replace(' (First Crown Mall)', '')}{' '}
                        <span className="text-sky-300 font-mono">({b.gossipCount})</span>
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShowIndoors(false);
                    setActiveBuildingId(null);
                  }}
                  title="Hide Building Maps"
                  className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-white/10 transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })()}

          {viewMode === '2d' && (layerMode === 'sewers' || layerMode === 'all') && SEWERS.length > 0 && (
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 px-2 py-1 rounded-xl bg-[#0d111a]/90 backdrop-blur-md border border-purple-400/30 shadow-lg text-[10px]">
              <span className="text-purple-300 font-semibold px-1">Sewer Floor:</span>
              {[1, 2, 3, 4].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setSewerLevel(lvl)}
                  className={`px-2 py-0.5 rounded-md font-mono font-semibold transition ${
                    sewerLevel === lvl
                      ? 'bg-purple-500/35 text-white border border-purple-300/60'
                      : 'bg-white/5 text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  L{lvl}
                </button>
              ))}
              <span className="text-slate-600 px-0.5 hidden sm:inline">|</span>
              {SEWERS.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => flyTo(sw.cx, sw.cy, 0.78)}
                  className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-purple-500/25 text-slate-200 border border-white/10 transition"
                  title={`Jump to ${sw.name}`}
                >
                  {sw.name.replace(' Sewer', '')}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Top-right Zoom & Fit Controls (2D mode) */}
        {viewMode === '2d' && (
          <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => handleZoomButton(1.45)}
              title="Zoom in (+)"
              className="w-9 h-9 rounded-xl bg-[#0d111a]/90 backdrop-blur-md border border-white/15 hover:border-[#d4af68]/50 text-slate-200 hover:text-[#f3d99d] flex items-center justify-center shadow-lg transition"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleZoomButton(1 / 1.45)}
              title="Zoom out (-)"
              className="w-9 h-9 rounded-xl bg-[#0d111a]/90 backdrop-blur-md border border-white/15 hover:border-[#d4af68]/50 text-slate-200 hover:text-[#f3d99d] flex items-center justify-center shadow-lg transition"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => fitMapToViewport(true)}
              title="Reset view (0)"
              className="w-9 h-9 rounded-xl bg-[#0d111a]/90 backdrop-blur-md border border-white/15 hover:border-[#d4af68]/50 text-slate-200 hover:text-[#f3d99d] flex items-center justify-center shadow-lg transition"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Bottom-right live Silvernia world coordinate pill (2D mode) */}
        {viewMode === '2d' && cursorWorld && (
          <div className="hidden sm:flex absolute bottom-3 right-3 z-10 items-center gap-2 px-2.5 py-1 rounded-lg bg-[#0d111a]/85 backdrop-blur-md border border-white/10 text-[11px] font-mono text-slate-400 pointer-events-none">
            <span className="text-[#d4af68] font-semibold">Silvernia</span>
            <span>X: {cursorWorld.wx}</span>
            <span>Y: {cursorWorld.wy}</span>
          </div>
        )}

        {/* ======================== SELECTED PIN POPUP CARD ======================== */}
        {selectedPin && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 sm:bottom-5 z-20 flex justify-center">
          <div className="pointer-events-auto w-full max-w-[400px] rounded-2xl bg-[#0d111a]/96 backdrop-blur-md border border-[#d4af68]/45 shadow-2xl p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border-2 bg-[#111622]"
                style={{ borderColor: selectedCat?.color || '#d4af68' }}
              >
                <img
                  src={getAssetUrl(
                    `${MAP_CFG.iconBasePath}${selectedPin.icon || selectedCat?.icon || 'T_Navigation_LandMark_Obtained.webp'}`
                  )}
                  alt=""
                  className="w-8 h-8 object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: `${selectedCat?.color || '#d4af68'}22`,
                      color: selectedCat?.color || '#f3d99d',
                    }}
                  >
                    {selectedCat?.name || selectedPin.cat}
                  </span>
                  {selectedPin.bothLayers ? (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 border border-purple-400/35">
                      Surface ↔ Sewer Access
                    </span>
                  ) : selectedPin.ug ? (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-400/30">
                      Underground / Sewer
                    </span>
                  ) : null}
                  {selectedPin.bldg && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-400/40">
                      <Building2 className="w-3 h-3" />
                      Indoor · {selectedPin.bldg}
                      {selectedPin.floor ? ` (${selectedPin.floor})` : ''}
                    </span>
                  )}
                  {selectedPin.approxBox && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/18 text-amber-200 border border-amber-400/40">
                      Approx. Area
                      {selectedPin.approxSizeM
                        ? ` (${selectedPin.approxSizeM[0]}m × ${selectedPin.approxSizeM[1]}m)`
                        : ''}
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-bold text-slate-100 mt-1 leading-snug">
                  {selectedPin.name}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  District: {selectedPin.dist}
                  {selectedPin.bldg ? ` · Inside ${selectedPin.bldg}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPin(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedPin.bldgId && selectedPin.bldg && (
              <button
                type="button"
                onClick={() =>
                  openBuildingFloorplan(selectedPin.bldgId!, selectedPin.floor, {
                    x: selectedPin.x,
                    y: selectedPin.y,
                  })
                }
                className="w-full flex items-center justify-between gap-2 rounded-xl bg-sky-500/14 hover:bg-sky-500/24 border border-sky-400/45 px-3 py-2 text-xs text-sky-100 font-semibold transition"
              >
                <span className="flex items-center gap-2 min-w-0 truncate">
                  <Building2 className="w-4 h-4 text-sky-300 shrink-0" />
                  <span className="truncate">
                    View {selectedPin.bldg} Floorplan
                    {selectedPin.floor ? ` (${selectedPin.floor})` : ''}
                  </span>
                </span>
                <span className="text-[10.5px] px-2 py-0.5 rounded bg-sky-400/20 text-sky-200 border border-sky-300/35 shrink-0">
                  Open Map
                </span>
              </button>
            )}

            {selectedPin.cat === 'catalyst_boss' && (
              <div className="flex items-start gap-2 rounded-xl bg-rose-500/14 border border-rose-400/45 px-3 py-2 text-xs">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="leading-snug">
                  <div className="font-bold text-rose-200 uppercase tracking-wider text-[10.5px]">
                    Boss Enemy Warning · Perilous Personage
                  </div>
                  <p className="text-[11px] text-rose-100/85 mt-0.5">
                    Guarded by a high-difficulty overworld Boss enemy. Defeat it to claim this
                    Reactor Catalyst.
                  </p>
                </div>
              </div>
            )}

            {selectedPin.desc && (
              <p className="text-xs text-slate-300 leading-relaxed bg-white/[0.03] border border-white/8 rounded-lg px-2.5 py-2 whitespace-pre-line break-words">
                {selectedPin.desc}
              </p>
            )}

            {selectedPin.approxBox && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-100/90 leading-snug">
                <Compass className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-amber-200">Server-Streamed Area Pin:</strong> Exact
                  coordinates for this gossip are sent by the game server at runtime, not stored
                  in offline client files. The <strong>dashed blue box</strong> on the map shows
                  the exact streaming cell where it spawns.
                </div>
              </div>
            )}

            {selectedPin.code && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-500/10 border border-amber-400/35 px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound className="w-4 h-4 text-amber-300 shrink-0" />
                  <span className="text-xs text-slate-300 font-medium">Passcode:</span>
                  <span className="font-mono text-sm font-bold tracking-[0.22em] text-amber-200">
                    {revealCodePinId === selectedPin.id ? selectedPin.code : '••••'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setRevealCodePinId((cur) => (cur === selectedPin.id ? null : selectedPin.id))
                    }
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-400/20 hover:bg-amber-400/35 text-amber-200 border border-amber-400/40 transition"
                  >
                    {revealCodePinId === selectedPin.id ? 'Hide' : 'Reveal'}
                  </button>
                  {revealCodePinId === selectedPin.id && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(selectedPin.code || '').catch(() => undefined);
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 1500);
                      }}
                      className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 transition"
                      title="Copy passcode"
                    >
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={copySelectedCoords}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-mono text-slate-300 transition"
                  title="Copy exact world coordinates"
                >
                  {copiedCoords ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>
                    {copiedCoords
                      ? 'Copied!'
                      : `${selectedPin.wx}, ${selectedPin.wy}`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={copySelectedPinLink}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/14 hover:bg-sky-500/25 border border-sky-400/40 text-[11px] font-semibold text-sky-200 transition"
                  title="Copy a direct link to this pin on the Interactive Map"
                >
                  {copiedPinLink ? (
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5 text-sky-300" />
                  )}
                  <span>{copiedPinLink ? 'Link Copied!' : 'Share'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => togglePinFound(selectedPin.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  selectedIsFound
                    ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border-emerald-400/50'
                    : 'bg-[#d4af68]/22 hover:bg-[#d4af68]/35 text-[#f3d99d] border-[#d4af68]/50'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{selectedIsFound ? 'Found ✓' : 'Mark Found'}</span>
              </button>
            </div>
          </div>
          </div>
        )}
      </div>
    </div>
  );
};
