import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { Box, Compass, Cpu, Eye, Flame, Layers, Loader2, Moon, Navigation, Package, Palette, Shield, ShieldOff, Sun, Target } from 'lucide-react';
import rawManifest from '../data/map3dManifest.json';
import { mapToWorld, type MapCategory, type MapConfig, type MapPin } from '../engine/mapCoords';

interface Map3DHlod0Meta {
  file: string;
  sizeBytes: number;
  meshes: number;
  cells: number;
  triangles: number;
  emissiveMeshes: number;
  bounds3d?: { min: [number, number, number]; max: [number, number, number] };
}

interface LanternPropMeta {
  file: string;
  kind: 'street' | 'wall';
  bulbY: number;
  hasGlass: boolean;
  sizeBytes: number;
}

interface LanternDataset {
  variants: string[];
  props: Record<string, LanternPropMeta>;
  /** [x, baseY, z, rotY, scale, varIdx, bulbYWorld] */
  street: [number, number, number, number, number, number, number][];
  wall: [number, number, number, number, number, number, number][];
}

interface ChestPropMeta {
  file: string;
  sizeBytes: number;
  height: number;
}

interface ChestDataset {
  categories: string[];
  props: Record<string, ChestPropMeta>;
  /** [pinId, catIdx, x, y, z, rotY] */
  items: [string, number, number, number, number, number][];
}

interface Map3DChunkMeta {
  id: string;
  file: string;
  sizeBytes: number;
  meshes: number;
  triangles: number;
  vertices: number;
  bounds3d: { min: [number, number, number]; max: [number, number, number] };
  boundsWorld: { wx: [number, number]; wy: [number, number]; wz: [number, number] };
  hlod0?: Map3DHlod0Meta;
}

interface Map3DManifest {
  origin: { wx: number; wy: number; wz: number };
  scale: number;
  chunks: Map3DChunkMeta[];
}

const MANIFEST = rawManifest as unknown as Map3DManifest;

/** Slight downward offset for the 3D city geometry so street-level pins never clip into pavement */
const CITY_Y_OFFSET = -1.6;
/** Height of pin anchor above exact UE world Z coordinate (meters) */
const PIN_Y_LIFT = 1.8;

function getAssetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || './';
  return `${base}${relPath.replace(/^\/+/, '')}`;
}

function worldTo3D(wx: number, wy: number, wz: number): THREE.Vector3 {
  return new THREE.Vector3(
    (wx - MANIFEST.origin.wx) * MANIFEST.scale,
    (wz - MANIFEST.origin.wz) * MANIFEST.scale,
    (wy - MANIFEST.origin.wy) * MANIFEST.scale
  );
}

interface InteractiveMap3DProps {
  mapCfg: MapConfig;
  pins: MapPin[];
  categoryById: Map<string, MapCategory>;
  foundPins: Set<string>;
  selectedPin: MapPin | null;
  onSelectPin: (pin: MapPin | null) => void;
  focusPin?: MapPin | null;
  focusWorld?: { wx: number; wy: number; nonce: number } | null;
  initialLiteMode?: boolean;
}

/**
 * Bake a crisp 2D-map-style circular badge with the real game icon (.webp) + bottom pin pointer
 * onto a CanvasTexture. Sprites use center (0.5, 0) so the bottom tip sits cleanly ON the ground/roof.
 */
function createPinBadgeTexture(
  iconImg: HTMLImageElement | null,
  colorHex: string,
  isFound: boolean,
  isSelected: boolean
): THREE.CanvasTexture {
  const w = 96;
  const h = 112;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const cx = w / 2;
  const cy = 46;
  const r = 34;

  ctx.save();
  if (isFound) ctx.globalAlpha = 0.45;

  // Selected golden halo
  if (isSelected) {
    ctx.beginPath();
    ctx.arc(cx, cy, r + 9, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(243, 217, 157, 0.36)';
    ctx.fill();
  }

  // Subtle bottom pointer triangle (teardrop pin tip touching y = h - 4)
  ctx.beginPath();
  ctx.moveTo(cx - 12, cy + r - 6);
  ctx.lineTo(cx + 12, cy + r - 6);
  ctx.lineTo(cx, h - 4);
  ctx.closePath();
  ctx.fillStyle = isSelected ? '#f3d99d' : colorHex;
  ctx.fill();

  // Dark disc fill (matches 2D map badge look)
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(13, 18, 29, 0.94)';
  ctx.fill();

  // Colored category ring
  ctx.lineWidth = isSelected ? 6 : 4.5;
  ctx.strokeStyle = isSelected ? '#f3d99d' : colorHex;
  ctx.stroke();

  // Draw the actual 2D map icon centered inside the badge
  if (iconImg && iconImg.complete && iconImg.naturalWidth > 0) {
    const iconSize = 46;
    ctx.drawImage(iconImg, cx - iconSize / 2, cy - iconSize / 2, iconSize, iconSize);
  } else {
    // Fallback colored dot while icon image is loading
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = colorHex;
    ctx.fill();
  }

  // Found checkmark badge in bottom-right corner
  if (isFound) {
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(cx + 22, cy + 22, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#064e3b';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#34d399';
    ctx.stroke();

    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 16, cy + 22);
    ctx.lineTo(cx + 20.5, cy + 26.5);
    ctx.lineTo(cx + 28, cy + 17.5);
    ctx.stroke();
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createLanternGlowTexture(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0.0, 'rgba(255, 245, 210, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 198, 108, 0.82)');
  grad.addColorStop(0.55, 'rgba(255, 148, 52, 0.28)');
  grad.addColorStop(1.0, 'rgba(255, 120, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const InteractiveMap3D: React.FC<InteractiveMap3DProps> = ({
  mapCfg,
  pins,
  categoryById,
  foundPins,
  selectedPin,
  onSelectPin,
  focusPin,
  focusWorld,
  initialLiteMode = false,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [loadedCount, setLoadedCount] = useState(0);
  const [activeHlod0Count, setActiveHlod0Count] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [onlyChunkPins, setOnlyChunkPins] = useState(MANIFEST.chunks.length <= 5);
  const [showBaseMap, setShowBaseMap] = useState(true);
  const [liteMode, setLiteMode] = useState(initialLiteMode);
  const [showLanterns, setShowLanterns] = useState(!initialLiteMode);
  const [lanternCount, setLanternCount] = useState(0);
  const [showChests, setShowChests] = useState(true);
  const [chestCount, setChestCount] = useState(0);
  const [lightingMode, setLightingMode] = useState<'day' | 'dusk'>('day');
  const [renderStyle, setRenderStyle] = useState<'textured' | 'miniature'>('textured');
  const [wireframe, setWireframe] = useState(false);
  const [solidBuildings, setSolidBuildings] = useState(true);
  const [navMode, setNavMode] = useState<'orbit' | 'fly'>('orbit');
  const [iconVersion, setIconVersion] = useState(0);

  // Refs shared between effects & animation loop
  const lightingModeRef = useRef(lightingMode);
  lightingModeRef.current = lightingMode;
  const liteModeRef = useRef(liteMode);
  liteModeRef.current = liteMode;
  const showLanternsRef = useRef(showLanterns);
  showLanternsRef.current = showLanterns;
  const showChestsRef = useRef(showChests);
  showChestsRef.current = showChests;
  const renderStyleRef = useRef(renderStyle);
  renderStyleRef.current = renderStyle;
  const wireframeRef = useRef(wireframe);
  wireframeRef.current = wireframe;
  const solidBuildingsRef = useRef(solidBuildings);
  solidBuildingsRef.current = solidBuildings;
  const navModeRef = useRef(navMode);
  navModeRef.current = navMode;
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cityGroupRef = useRef<THREE.Group | null>(null);
  const lanternsGroupRef = useRef<THREE.Group | null>(null);
  const chestsGroupRef = useRef<THREE.Group | null>(null);
  const chestInstancesRef = useRef<
    {
      mesh: THREE.InstancedMesh;
      items: [string, number, number, number, number, number][];
    }[]
  >([]);
  const pinsByIdRef = useRef<Map<string, MapPin>>(new Map());
  const lanternGlowPointsRef = useRef<THREE.Points | null>(null);
  const lanternMaterialsRef = useRef<{
    body: THREE.MeshStandardMaterial[];
    glass: THREE.MeshStandardMaterial[];
  }>({ body: [], glass: [] });
  const baseMapMeshRef = useRef<THREE.Mesh | null>(null);
  const pinsGroupRef = useRef<THREE.Group | null>(null);
  const lightsRef = useRef<{
    hemi: THREE.HemisphereLight;
    sun: THREE.DirectionalLight;
    fill: THREE.DirectionalLight;
  } | null>(null);
  const originalMatsRef = useRef<Map<THREE.Mesh, THREE.Material | THREE.Material[]>>(new Map());
  const miniatureMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const spriteToPinRef = useRef<Map<THREE.Object3D, MapPin>>(new Map());
  const textureCacheRef = useRef<Map<string, THREE.CanvasTexture>>(new Map());
  const iconImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const onSelectPinRef = useRef(onSelectPin);
  onSelectPinRef.current = onSelectPin;

  const hasAnyHlod0 = useMemo(() => MANIFEST.chunks.some((c) => Boolean(c.hlod0)), []);

  // Compute primary focus center from loaded 3D chunks
  const defaultFocus = useMemo(() => {
    if (MANIFEST.chunks.length === 0) {
      return { center: new THREE.Vector3(0, 15, 0), radius: 220 };
    }
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const ch of MANIFEST.chunks) {
      minX = Math.min(minX, ch.bounds3d.min[0]);
      minY = Math.min(minY, ch.bounds3d.min[1]);
      minZ = Math.min(minZ, ch.bounds3d.min[2]);
      maxX = Math.max(maxX, ch.bounds3d.max[0]);
      maxY = Math.max(maxY, ch.bounds3d.max[1]);
      maxZ = Math.max(maxZ, ch.bounds3d.max[2]);
    }
    const center = new THREE.Vector3(
      (minX + maxX) * 0.5,
      (minY + maxY) * 0.5 + CITY_Y_OFFSET,
      (minZ + maxZ) * 0.5
    );
    const span = Math.max(maxX - minX, maxZ - minZ);
    const radius = Math.min(480, Math.max(180, span * 0.62));
    return { center, radius };
  }, []);

  const totalChunkTris = useMemo(
    () => MANIFEST.chunks.reduce((acc, c) => acc + c.triangles, 0),
    []
  );
  const totalChunkMB = useMemo(
    () => MANIFEST.chunks.reduce((acc, c) => acc + c.sizeBytes, 0) / (1024 * 1024),
    []
  );

  // Filter pins to either inside loaded 3D chunks (+margin) or full city
  const displayedPins = useMemo(() => {
    if (!onlyChunkPins || MANIFEST.chunks.length === 0) {
      return pins.slice(0, 2000);
    }
    const margin = 4000; // 40m margin around chunk bounds
    return pins.filter((p) =>
      MANIFEST.chunks.some(
        (ch) =>
          p.wx >= ch.boundsWorld.wx[0] - margin &&
          p.wx <= ch.boundsWorld.wx[1] + margin &&
          p.wy >= ch.boundsWorld.wy[0] - margin &&
          p.wy <= ch.boundsWorld.wy[1] + margin
      )
    );
  }, [pins, onlyChunkPins]);

  // Preload every 2D map icon needed by visible pins
  useEffect(() => {
    const neededIcons = new Set<string>();
    for (const pin of displayedPins) {
      const cat = categoryById.get(pin.cat);
      const iconFile = pin.icon || cat?.icon || 'T_Navigation_LandMark_Obtained.webp';
      neededIcons.add(iconFile);
    }

    let pendingTimer: number | null = null;
    const scheduleRefresh = () => {
      if (pendingTimer !== null) return;
      pendingTimer = window.setTimeout(() => {
        pendingTimer = null;
        // Clear cached sprite textures so newly loaded icons bake in
        for (const tex of textureCacheRef.current.values()) tex.dispose();
        textureCacheRef.current.clear();
        setIconVersion((v) => v + 1);
      }, 60);
    };

    for (const iconFile of neededIcons) {
      if (iconImagesRef.current.has(iconFile)) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = scheduleRefresh;
      img.src = getAssetUrl(`${mapCfg.iconBasePath}${iconFile}`);
      iconImagesRef.current.set(iconFile, img);
    }

    return () => {
      if (pendingTimer !== null) window.clearTimeout(pendingTimer);
    };
  }, [displayedPins, categoryById, mapCfg.iconBasePath]);

  const focusOn3DBlock = () => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const { center, radius } = defaultFocus;
    ctrl.target.copy(center);
    cam.position.set(center.x + radius * 0.85, center.y + radius * 0.72, center.z + radius * 0.95);
    ctrl.update();
  };

  // Initialize Three.js scene, renderer, lights, base 2D reference map, and load GLB chunks
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#19253a');
    scene.fog = new THREE.FogExp2('#19253a', 0.00042);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(48, width / height, 1.0, 7000);
    const { center, radius } = defaultFocus;
    camera.position.set(center.x + radius * 0.85, center.y + radius * 0.75, center.z + radius * 0.95);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !liteModeRef.current,
      powerPreference: liteModeRef.current ? 'default' : 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(liteModeRef.current ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = false;
    // Keep camera in a smooth range (allows closer inspection when HLOD0 is available!)
    controls.maxPolarAngle = Math.PI * 0.455;
    controls.minDistance = hasAnyHlod0 ? 22 : 42;
    controls.maxDistance = 2200;
    controls.target.copy(center);
    controls.update();
    controlsRef.current = controls;

    // Lighting
    const hemi = new THREE.HemisphereLight('#dceaff', '#4b3f33', 1.25);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff3dc', 1.7);
    sun.position.set(420, 680, 320);
    scene.add(sun);
    const fill = new THREE.DirectionalLight('#8bb2e8', 0.6);
    fill.position.set(-400, 260, -300);
    scene.add(fill);
    lightsRef.current = { hemi, sun, fill };

    // Shared architectural clay/miniature material
    const miniMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7f8da6'),
      roughness: 0.86,
      metalness: 0.08,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    miniatureMatRef.current = miniMat;

    // Subtle ground reference grid below street level
    const grid = new THREE.GridHelper(3400, 68, 0xd4af68, 0x26324a);
    grid.position.set(center.x, 1.0, center.z);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.14;
    scene.add(grid);

    // 2D Silvernia overview map plane positioned slightly lowered under the 3D blocks
    const topLeftW = mapToWorld(0, 0, mapCfg);
    const botRightW = mapToWorld(mapCfg.width, mapCfg.height, mapCfg);
    const mapMinX = (topLeftW.wx - MANIFEST.origin.wx) * MANIFEST.scale;
    const mapMaxX = (botRightW.wx - MANIFEST.origin.wx) * MANIFEST.scale;
    const mapMinZ = (topLeftW.wy - MANIFEST.origin.wy) * MANIFEST.scale;
    const mapMaxZ = (botRightW.wy - MANIFEST.origin.wy) * MANIFEST.scale;
    const planeW = Math.abs(mapMaxX - mapMinX);
    const planeH = Math.abs(mapMaxZ - mapMinZ);

    const mapTex = new THREE.TextureLoader().load(getAssetUrl(mapCfg.overview));
    mapTex.colorSpace = THREE.SRGBColorSpace;
    mapTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const baseGeo = new THREE.PlaneGeometry(planeW, planeH);
    baseGeo.rotateX(-Math.PI / 2);
    const baseMat = new THREE.MeshBasicMaterial({
      map: mapTex,
      color: lightingModeRef.current === 'dusk' ? new THREE.Color('#2c3852') : new THREE.Color('#ffffff'),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    // Keep below Silvernia's lowest sunken canals, docks, and riverbanks (down to ~-10m) so it never floods streets!
    baseMesh.position.set((mapMinX + mapMaxX) * 0.5, -14.0, (mapMinZ + mapMaxZ) * 0.5);
    baseMesh.renderOrder = -2;
    scene.add(baseMesh);
    baseMapMeshRef.current = baseMesh;

    // 3D City Group (lowered slightly by CITY_Y_OFFSET so street markers sit cleanly on top)
    const cityGroup = new THREE.Group();
    cityGroup.position.y = CITY_Y_OFFSET;
    scene.add(cityGroup);
    cityGroupRef.current = cityGroup;

    // Real instanced Silver Palace Street & Wall Lanterns (kept outside cityGroup so collision raycasts stay fast)
    const lanternsGroup = new THREE.Group();
    lanternsGroup.position.y = CITY_Y_OFFSET;
    lanternsGroup.visible = showLanternsRef.current;
    scene.add(lanternsGroup);
    lanternsGroupRef.current = lanternsGroup;
    lanternGlowPointsRef.current = null;
    lanternMaterialsRef.current = { body: [], glass: [] };
    let lanternGlowTex: THREE.CanvasTexture | null = null;

    // Real instanced Silver Palace 3D Treasure Chests (Common, Exquisite & Luxury — 3 draw calls total!)
    const chestsGroup = new THREE.Group();
    chestsGroup.position.y = CITY_Y_OFFSET;
    chestsGroup.visible = showChestsRef.current;
    scene.add(chestsGroup);
    chestsGroupRef.current = chestsGroup;
    chestInstancesRef.current = [];

    const pinsGroup = new THREE.Group();
    scene.add(pinsGroup);
    pinsGroupRef.current = pinsGroup;

    // Load GLB chunks (with Draco support ready for compressed full-city builds)
    let disposed = false;
    const loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(getAssetUrl('draco/'));
    dracoLoader.setWorkerLimit(2);
    loader.setDRACOLoader(dracoLoader);

    setLoadedCount(0);
    setActiveHlod0Count(0);
    setLoadError(null);
    originalMatsRef.current.clear();

    // Free CPU-side ImageBitmap RAM immediately once WebGL finishes uploading the texture to GPU
    const releaseCpuBitmapAfterUpload = (tex?: THREE.Texture | null) => {
      if (!tex) return;
      tex.onUpdate = () => {
        const img = tex.image as { close?: () => void } | undefined;
        if (img && typeof img.close === 'function') {
          try {
            img.close();
          } catch {
            // already closed
          }
        }
        tex.onUpdate = null;
      };
    };

    // Helper to prepare loaded GLTF meshes with current style, dusk emissive glow & anisotropy
    const maxAniso = liteModeRef.current ? 2 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const prepareGltfScene = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (mat) {
            if (mat.map) {
              mat.map.anisotropy = maxAniso;
              releaseCpuBitmapAfterUpload(mat.map);
            }
            if (mat.emissiveMap) {
              mat.emissiveMap.anisotropy = maxAniso;
              mat.emissiveIntensity = lightingModeRef.current === 'dusk' ? 1.4 : 0.0;
              releaseCpuBitmapAfterUpload(mat.emissiveMap);
            }
            mat.roughness = 0.9;
            mat.metalness = 0.02;
            mat.wireframe = wireframeRef.current;
          }
          originalMatsRef.current.set(mesh, mesh.material);
          if (renderStyleRef.current === 'miniature' && miniatureMatRef.current) {
            mesh.material = miniatureMatRef.current;
          }
        }
      });
    };

    const disposeTextureFull = (tex?: THREE.Texture | null) => {
      if (!tex) return;
      const img = tex.image as { close?: () => void } | undefined;
      if (img && typeof img.close === 'function') {
        try {
          img.close();
        } catch {
          // already closed
        }
      }
      tex.dispose();
    };

    const disposeObject3D = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const orig = originalMatsRef.current.get(mesh) ?? mesh.material;
          originalMatsRef.current.delete(mesh);
          mesh.geometry.dispose();
          const mats = Array.isArray(orig) ? orig : orig ? [orig] : [];
          for (const m of mats) {
            const sm = m as THREE.MeshStandardMaterial;
            if (sm === miniatureMatRef.current) continue;
            disposeTextureFull(sm.map);
            disposeTextureFull(sm.emissiveMap);
            sm.dispose();
          }
        }
      });
    };

    // Per-tile LOD tracking (HLOD1 base + dynamic on-demand HLOD0 close-up swap!)
    interface TileLodState {
      meta: Map3DChunkMeta;
      box: THREE.Box3;
      hlod1: THREE.Object3D | null;
      hlod0: THREE.Object3D | null;
      hlod0Loading: boolean;
      lastUsed: number;
    }
    const tileStates: TileLodState[] = MANIFEST.chunks.map((meta) => {
      const box = new THREE.Box3(
        new THREE.Vector3(meta.bounds3d.min[0], meta.bounds3d.min[1] + CITY_Y_OFFSET, meta.bounds3d.min[2]),
        new THREE.Vector3(meta.bounds3d.max[0], meta.bounds3d.max[1] + CITY_Y_OFFSET, meta.bounds3d.max[2])
      );
      if (meta.hlod0?.bounds3d) {
        box.expandByPoint(
          new THREE.Vector3(
            meta.hlod0.bounds3d.min[0],
            meta.hlod0.bounds3d.min[1] + CITY_Y_OFFSET,
            meta.hlod0.bounds3d.min[2]
          )
        );
        box.expandByPoint(
          new THREE.Vector3(
            meta.hlod0.bounds3d.max[0],
            meta.hlod0.bounds3d.max[1] + CITY_Y_OFFSET,
            meta.hlod0.bounds3d.max[2]
          )
        );
      }
      return {
        meta,
        box,
        hlod1: null,
        hlod0: null,
        hlod0Loading: false,
        lastUsed: 0,
      };
    });
    const stateById = new Map(tileStates.map((s) => [s.meta.id, s]));

    // Center-out streaming: load downtown Silvernia HLOD1 blocks first, then radiate outward
    const queue = [...MANIFEST.chunks].sort((a, b) => {
      const ax = (a.bounds3d.min[0] + a.bounds3d.max[0]) * 0.5 - center.x;
      const az = (a.bounds3d.min[2] + a.bounds3d.max[2]) * 0.5 - center.z;
      const bx = (b.bounds3d.min[0] + b.bounds3d.max[0]) * 0.5 - center.x;
      const bz = (b.bounds3d.min[2] + b.bounds3d.max[2]) * 0.5 - center.z;
      return ax * ax + az * az - (bx * bx + bz * bz);
    });
    const concurrency = 6;
    const loadNext = () => {
      if (disposed || queue.length === 0) return;
      const ch = queue.shift()!;
      loader.load(
        getAssetUrl(ch.file),
        (gltf) => {
          if (disposed) {
            disposeObject3D(gltf.scene);
            return;
          }
          prepareGltfScene(gltf.scene);
          const st = stateById.get(ch.id);
          if (st) {
            st.hlod1 = gltf.scene;
            if (st.hlod0 && st.hlod0.visible) gltf.scene.visible = false;
          }
          cityGroup.add(gltf.scene);
          setLoadedCount((n) => n + 1);
          loadNext();
        },
        undefined,
        (err) => {
          if (disposed) return;
          console.error('Failed to load 3D map chunk:', ch.file, err);
          setLoadError(`Could not load 3D chunk ${ch.id}`);
          loadNext();
        }
      );
    };
    for (let i = 0; i < Math.min(concurrency, queue.length); i++) {
      loadNext();
    }

    // Stream & instance all ~6,660 real Silver Palace Victorian street & wall lanterns (~9 draw calls total!)
    fetch(getAssetUrl('assets/map3d/lanterns.json'))
      .then((res) => (res.ok ? res.json() : null))
      .then((dataset: LanternDataset | null) => {
        if (disposed || !dataset) return;
        const allItems = [...dataset.street, ...dataset.wall];
        setLanternCount(allItems.length);

        // Group instances by variant name
        const byVariant = new Map<string, [number, number, number, number, number, number, number][]>();
        for (const row of allItems) {
          const vname = dataset.variants[row[5]];
          if (!vname) continue;
          let list = byVariant.get(vname);
          if (!list) {
            list = [];
            byVariant.set(vname, list);
          }
          list.push(row);
        }

        // Warm golden Dusk glow halos at every lantern bulb position (1 single Points draw call!)
        const glowPositions = new Float32Array(allItems.length * 3);
        for (let i = 0; i < allItems.length; i++) {
          const [x, , z, , , , bulbY] = allItems[i];
          glowPositions[i * 3] = x;
          glowPositions[i * 3 + 1] = bulbY;
          glowPositions[i * 3 + 2] = z;
        }
        lanternGlowTex = createLanternGlowTexture();
        const glowGeo = new THREE.BufferGeometry();
        glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPositions, 3));
        const glowMat = new THREE.PointsMaterial({
          map: lanternGlowTex,
          color: 0xffd28a,
          size: 3.4,
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const glowPts = new THREE.Points(glowGeo, glowMat);
        glowPts.visible = lightingModeRef.current === 'dusk';
        glowPts.frustumCulled = false;
        lanternsGroup.add(glowPts);
        lanternGlowPointsRef.current = glowPts;

        // Load each real Silver Palace lamp .glb prop and create InstancedMesh for body + glass
        const dummy = new THREE.Object3D();
        for (const [vname, rows] of byVariant.entries()) {
          const propMeta = dataset.props[vname];
          if (!propMeta || rows.length === 0) continue;
          loader.load(getAssetUrl(propMeta.file), (gltf) => {
            if (disposed) {
              disposeObject3D(gltf.scene);
              return;
            }
            const isDusk = lightingModeRef.current === 'dusk';
            gltf.scene.traverse((obj) => {
              if (!(obj as THREE.Mesh).isMesh) return;
              const srcMesh = obj as THREE.Mesh;
              const isGlass = srcMesh.name.includes('glass') || (srcMesh.material as THREE.MeshStandardMaterial)?.name?.includes('glass');
              // Transfer geometry & material directly (do NOT call disposeObject3D on gltf.scene, which destroys shared Texture maps!)
              const mat = srcMesh.material as THREE.MeshStandardMaterial;
              if (mat.map) mat.map.anisotropy = maxAniso;
              if (isGlass) {
                mat.emissive = new THREE.Color('#ffbe5c');
                mat.emissiveIntensity = isDusk ? 3.2 : 0.14;
                mat.roughness = 0.25;
                mat.metalness = 0.0;
                lanternMaterialsRef.current.glass.push(mat);
              } else {
                if (mat.emissiveMap) {
                  mat.emissiveIntensity = isDusk ? 2.2 : 0.0;
                }
                mat.roughness = 0.58;
                mat.metalness = 0.35;
                lanternMaterialsRef.current.body.push(mat);
              }
              const inst = new THREE.InstancedMesh(srcMesh.geometry, mat, rows.length);
              inst.frustumCulled = false;
              for (let i = 0; i < rows.length; i++) {
                const [x, baseY, z, rotY, sc] = rows[i];
                dummy.position.set(x, baseY, z);
                dummy.rotation.set(0, rotY, 0);
                dummy.scale.set(sc, sc, sc);
                dummy.updateMatrix();
                inst.setMatrixAt(i, dummy.matrix);
              }
              inst.instanceMatrix.needsUpdate = true;
              lanternsGroup.add(inst);
            });
          });
        }
      })
      .catch(() => {
        // Optional lantern prop layer — ignore if missing
      });

    // Stream & instance all 481 real Silver Palace 3D Treasure Chests (Common, Exquisite & Luxury!)
    fetch(getAssetUrl('assets/map3d/chests.json'))
      .then((res) => (res.ok ? res.json() : null))
      .then((dataset: ChestDataset | null) => {
        if (disposed || !dataset || !Array.isArray(dataset.items)) return;

        // Group chests by category (0=common, 1=exquisite, 2=luxury)
        const byCat = new Map<string, [string, number, number, number, number, number][]>();
        for (const row of dataset.items) {
          const cat = dataset.categories[row[1]];
          if (!cat) continue;
          let list = byCat.get(cat);
          if (!list) {
            list = [];
            byCat.set(cat, list);
          }
          list.push(row);
        }

        const dummy = new THREE.Object3D();
        const white = new THREE.Color('#ffffff');
        let loadedChests = 0;

        for (const [cat, rows] of byCat.entries()) {
          const propMeta = dataset.props[cat];
          if (!propMeta || rows.length === 0) continue;
          loader.load(getAssetUrl(propMeta.file), (gltf) => {
            if (disposed) {
              disposeObject3D(gltf.scene);
              return;
            }
            gltf.scene.traverse((obj) => {
              if (!(obj as THREE.Mesh).isMesh) return;
              const srcMesh = obj as THREE.Mesh;
              // Transfer geometry & material directly so the real in-game WebP diffuse texture stays alive!
              const mat = srcMesh.material as THREE.MeshStandardMaterial;
              if (mat.map) {
                mat.map.anisotropy = maxAniso;
                mat.map.colorSpace = THREE.SRGBColorSpace;
                mat.map.needsUpdate = true;
              }
              const inst = new THREE.InstancedMesh(srcMesh.geometry, mat, rows.length);
              inst.frustumCulled = false;
              const baseSc = cat === 'chest_postbox' ? 1.05 : 1.25;
              for (let i = 0; i < rows.length; i++) {
                const [, , x, y, z, rotY] = rows[i];
                dummy.position.set(x, y, z);
                dummy.rotation.set(0, rotY, 0);
                dummy.scale.set(baseSc, baseSc, baseSc);
                dummy.updateMatrix();
                inst.setMatrixAt(i, dummy.matrix);
                inst.setColorAt(i, white);
              }
              inst.instanceMatrix.needsUpdate = true;
              if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
              inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 5000);
              chestsGroup.add(inst);
              chestInstancesRef.current.push({ mesh: inst, items: rows });
            });
            loadedChests += rows.length;
            setChestCount(loadedChests);
          });
        }
      })
      .catch(() => {
        // Optional 3D chest prop layer — ignore if missing
      });

    // Dynamic HLOD1 <-> HLOD0 close-up swapper (runs every ~250ms, tight LRU cache to keep browser RAM lean)
    const HLOD0_ENTER_DIST = 225;
    const HLOD0_EXIT_DIST = 295;
    const MAX_HLOD0_CACHE = 10;
    const MAX_CONCURRENT_HLOD0 = 3;
    let activeHlod0Loads = 0;
    let lastLodCheck = 0;
    let lastReportedHd = -1;

    const updateDynamicLod = (now: number) => {
      if (!hasAnyHlod0 || now - lastLodCheck < 250) return;
      lastLodCheck = now;

      // In Lite (Low-RAM) mode, immediately drop all HLOD0 tiles and render HLOD1 overview only
      if (liteModeRef.current) {
        for (const st of tileStates) {
          if (st.hlod0) {
            cityGroup.remove(st.hlod0);
            disposeObject3D(st.hlod0);
            st.hlod0 = null;
          }
          if (st.hlod1) st.hlod1.visible = true;
        }
        if (lastReportedHd !== 0) {
          lastReportedHd = 0;
          setActiveHlod0Count(0);
        }
        return;
      }

      const camPos = camera.position;
      const targetPos = controls.target;
      let hdVisibleCount = 0;

      // Sort by closest distance to camera/target so nearest block always loads first
      const candidates: { st: TileLodState; dist: number }[] = [];
      for (const st of tileStates) {
        if (!st.meta.hlod0) continue;
        const dCam = st.box.distanceToPoint(camPos);
        const dTgt = st.box.distanceToPoint(targetPos);
        const dist = Math.min(dCam, dTgt * 1.15);
        candidates.push({ st, dist });
      }
      candidates.sort((a, b) => a.dist - b.dist);

      for (const { st, dist } of candidates) {
        if (dist <= HLOD0_ENTER_DIST) {
          st.lastUsed = now;
          if (st.hlod0) {
            st.hlod0.visible = true;
            if (st.hlod1) st.hlod1.visible = false;
            hdVisibleCount++;
          } else if (!st.hlod0Loading && activeHlod0Loads < MAX_CONCURRENT_HLOD0) {
            st.hlod0Loading = true;
            activeHlod0Loads++;
            loader.load(
              getAssetUrl(st.meta.hlod0!.file),
              (gltf) => {
                activeHlod0Loads = Math.max(0, activeHlod0Loads - 1);
                st.hlod0Loading = false;
                if (disposed || liteModeRef.current) {
                  disposeObject3D(gltf.scene);
                  return;
                }
                prepareGltfScene(gltf.scene);
                st.hlod0 = gltf.scene;
                st.lastUsed = performance.now();
                const curDist = Math.min(
                  st.box.distanceToPoint(camera.position),
                  st.box.distanceToPoint(controls.target) * 1.15
                );
                const showHd = curDist <= HLOD0_EXIT_DIST;
                gltf.scene.visible = showHd;
                if (st.hlod1) st.hlod1.visible = !showHd;
                cityGroup.add(gltf.scene);
              },
              undefined,
              () => {
                activeHlod0Loads = Math.max(0, activeHlod0Loads - 1);
                st.hlod0Loading = false;
              }
            );
          }
        } else if (dist >= HLOD0_EXIT_DIST && st.hlod0) {
          st.hlod0.visible = false;
          if (st.hlod1) st.hlod1.visible = true;
        } else if (st.hlod0 && st.hlod0.visible) {
          st.lastUsed = now;
          hdVisibleCount++;
        }
      }

      // Evict oldest hidden HLOD0 tiles beyond LRU cache limit to keep GPU/tab RAM lean
      const cachedHd = tileStates.filter((s) => s.hlod0 !== null);
      if (cachedHd.length > MAX_HLOD0_CACHE) {
        const evictable = cachedHd
          .filter((s) => s.hlod0 && !s.hlod0.visible)
          .sort((a, b) => a.lastUsed - b.lastUsed);
        let toDrop = cachedHd.length - MAX_HLOD0_CACHE;
        for (const s of evictable) {
          if (toDrop <= 0 || !s.hlod0) break;
          cityGroup.remove(s.hlod0);
          disposeObject3D(s.hlod0);
          s.hlod0 = null;
          toDrop--;
        }
      }

      if (hdVisibleCount !== lastReportedHd) {
        lastReportedHd = hdVisibleCount;
        setActiveHlod0Count(hdVisibleCount);
      }
    };

    // Pointer click raycasting for pins, double-click fly, & Free-Fly mouse-look turning
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    let downPos = { x: 0, y: 0 };
    let isFlyLooking = false;
    let lastLookPos = { x: 0, y: 0 };

    const handlePointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
      if (navModeRef.current === 'fly' && (e.button === 0 || e.button === 2)) {
        isFlyLooking = true;
        lastLookPos = { x: e.clientX, y: e.clientY };
        renderer.domElement.setPointerCapture?.(e.pointerId);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!isFlyLooking || navModeRef.current !== 'fly') return;
      const dx = e.clientX - lastLookPos.x;
      const dy = e.clientY - lastLookPos.y;
      lastLookPos = { x: e.clientX, y: e.clientY };

      const sensitivity = 0.0038;
      lookEuler.setFromQuaternion(camera.quaternion, 'YXZ');
      lookEuler.y -= dx * sensitivity;
      lookEuler.x = Math.max(-Math.PI * 0.47, Math.min(Math.PI * 0.47, lookEuler.x - dy * sensitivity));
      lookEuler.z = 0;
      camera.quaternion.setFromEuler(lookEuler);

      // Keep OrbitControls target synced 80m ahead so switching back to Orbit is seamless
      camera.getWorldDirection(forwardVec);
      controls.target.copy(camera.position).addScaledVector(forwardVec, 80);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (isFlyLooking) {
        isFlyLooking = false;
        try {
          renderer.domElement.releasePointerCapture?.(e.pointerId);
        } catch {
          // ignore if not captured
        }
      }
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      if (moved > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);

      const hits = raycaster.intersectObjects(pinsGroup.children, false);
      for (const h of hits) {
        const pin = spriteToPinRef.current.get(h.object);
        if (pin) {
          onSelectPinRef.current(pin);
          return;
        }
      }

      // Also allow clicking directly on any visible 3D Treasure Chest mesh!
      if (showChestsRef.current && chestInstancesRef.current.length > 0) {
        const chestMeshes = chestInstancesRef.current.map((c) => c.mesh);
        const chestHits = raycaster.intersectObjects(chestMeshes, false);
        for (const h of chestHits) {
          if (h.instanceId == null) continue;
          const entry = chestInstancesRef.current.find((c) => c.mesh === h.object);
          const row = entry?.items[h.instanceId];
          if (!row) continue;
          const pin = pinsByIdRef.current.get(row[0]);
          if (pin) {
            onSelectPinRef.current(pin);
            return;
          }
        }
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (navModeRef.current === 'fly') e.preventDefault();
    };

    const handleWheel = (e: WheelEvent) => {
      if (navModeRef.current !== 'fly') return;
      e.preventDefault();
      camera.getWorldDirection(forwardVec);
      const step = -Math.sign(e.deltaY) * Math.max(8, Math.min(45, camera.position.y * 0.22));
      stepDelta.copy(forwardVec).multiplyScalar(step);
      if (solidBuildingsRef.current) {
        applyCollisionToMove(camera.position, stepDelta);
      }
      camera.position.add(stepDelta);
      controls.target.copy(camera.position).addScaledVector(forwardVec, 80);
    };

    const handleDblClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);

      const hits = raycaster.intersectObjects(cityGroup.children, true);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const offset = camera.position.clone().sub(controls.target).clampLength(55, 190);
        controls.target.copy(pt);
        camera.position.copy(pt).add(offset);
        controls.update();
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointercancel', handlePointerUp);
    renderer.domElement.addEventListener('contextmenu', handleContextMenu);
    renderer.domElement.addEventListener('wheel', handleWheel, { passive: false });
    renderer.domElement.addEventListener('dblclick', handleDblClick);

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 600;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Keyboard state for PC WASD + Space (Up) + Shift (Down) flight
    const pressedKeys = new Set<string>();
    const isTypingTarget = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const code = e.code;
      if (code === 'KeyF' && !e.repeat) {
        setNavMode((m) => (m === 'orbit' ? 'fly' : 'orbit'));
        return;
      }
      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'Space' ||
        code === 'ShiftLeft' ||
        code === 'ShiftRight' ||
        code === 'KeyE' ||
        code === 'KeyQ'
      ) {
        if (code === 'Space') e.preventDefault();
        pressedKeys.add(code);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      pressedKeys.delete(e.code);
    };
    const handleWindowBlur = () => {
      pressedKeys.clear();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);

    // Fast tile-culled collision helper (only raycasts visible tiles whose expanded Box3 contains point!)
    const colRaycaster = new THREE.Raycaster();
    const CAMERA_CLEARANCE = 4.2; // meters clearance from walls & roofs
    const MIN_GROUND_Y = 4.0;
    const tmpBox = new THREE.Box3();
    const tmpExpand = new THREE.Vector3(14, 14, 14);
    const nearbyRoots: THREE.Object3D[] = [];
    const getNearbyVisibleRoots = (pt: THREE.Vector3): THREE.Object3D[] => {
      nearbyRoots.length = 0;
      for (const st of tileStates) {
        tmpBox.copy(st.box).expandByVector(tmpExpand);
        if (!tmpBox.containsPoint(pt)) continue;
        if (st.hlod0 && st.hlod0.visible) {
          nearbyRoots.push(st.hlod0);
        } else if (st.hlod1 && st.hlod1.visible) {
          nearbyRoots.push(st.hlod1);
        }
      }
      return nearbyRoots;
    };

    const downVec = new THREE.Vector3(0, -1, 0);
    const upVec = new THREE.Vector3(0, 1, 0);
    const prevCamPos = camera.position.clone();
    const prevTargetPos = controls.target.clone();
    const moveDir = new THREE.Vector3();
    const forwardVec = new THREE.Vector3();
    const rightVec = new THREE.Vector3();
    const stepDelta = new THREE.Vector3();
    const hitNormal = new THREE.Vector3();

    const applyCollisionToMove = (
      fromPos: THREE.Vector3,
      delta: THREE.Vector3
    ): THREE.Vector3 => {
      const len = delta.length();
      if (len < 1e-4) return delta;
      const roots = getNearbyVisibleRoots(fromPos);
      if (roots.length === 0) return delta;

      moveDir.copy(delta).divideScalar(len);
      colRaycaster.set(fromPos, moveDir);
      colRaycaster.near = 0.05;
      colRaycaster.far = len + CAMERA_CLEARANCE;
      const hits = colRaycaster.intersectObjects(roots, true);
      if (hits.length > 0) {
        const hit = hits[0];
        if (hit.face) {
          // Slide smoothly along the building facade / roof instead of hard-stopping
          hitNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize();
          const into = delta.dot(hitNormal);
          if (into < 0) {
            delta.addScaledVector(hitNormal, -into);
          }
          // Re-verify slide direction doesn't penetrate a corner
          const slideLen = delta.length();
          if (slideLen > 1e-4) {
            moveDir.copy(delta).divideScalar(slideLen);
            colRaycaster.set(fromPos, moveDir);
            colRaycaster.far = slideLen + CAMERA_CLEARANCE * 0.85;
            if (colRaycaster.intersectObjects(roots, true).length > 0) {
              delta.set(0, 0, 0);
            }
          }
        } else {
          delta.set(0, 0, 0);
        }
      }
      return delta;
    };

    const enforceVerticalClearance = (pos: THREE.Vector3): number => {
      let pushY = 0;
      if (pos.y < MIN_GROUND_Y) {
        pushY = MIN_GROUND_Y - pos.y;
        pos.y = MIN_GROUND_Y;
      }
      const roots = getNearbyVisibleRoots(pos);
      if (roots.length === 0) return pushY;
      // Cast downward from slightly above camera to keep above rooftops & streets
      colRaycaster.set(new THREE.Vector3(pos.x, pos.y + 3.0, pos.z), downVec);
      colRaycaster.near = 0.1;
      colRaycaster.far = 3.0 + CAMERA_CLEARANCE;
      const downHits = colRaycaster.intersectObjects(roots, true);
      if (downHits.length > 0) {
        const roofY = downHits[0].point.y + CAMERA_CLEARANCE;
        if (pos.y < roofY) {
          pushY += roofY - pos.y;
          pos.y = roofY;
        }
      }
      return pushY;
    };

    // Render loop with WASD/Space/Shift flight, building collision, dynamic LOD & proportional pin sizing
    let rafId = 0;
    let lastFrameTime = performance.now();
    const aspectY = 112 / 96;
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      // 1. Apply WASD + Space (Up) + Shift (Down) keyboard flight
      if (pressedKeys.size > 0) {
        camera.getWorldDirection(forwardVec);
        if (navModeRef.current === 'orbit') {
          forwardVec.y = 0;
        }
        if (forwardVec.lengthSq() < 1e-5) {
          forwardVec.set(0, 0, -1);
        } else {
          forwardVec.normalize();
        }
        rightVec.crossVectors(forwardVec, upVec).normalize();

        stepDelta.set(0, 0, 0);
        if (pressedKeys.has('KeyW')) stepDelta.add(forwardVec);
        if (pressedKeys.has('KeyS')) stepDelta.sub(forwardVec);
        if (pressedKeys.has('KeyD')) stepDelta.add(rightVec);
        if (pressedKeys.has('KeyA')) stepDelta.sub(rightVec);
        if (pressedKeys.has('Space') || pressedKeys.has('KeyE')) stepDelta.y += 1;
        if (pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight') || pressedKeys.has('KeyQ')) {
          stepDelta.y -= 1;
        }

        if (stepDelta.lengthSq() > 0) {
          stepDelta.normalize();
          // Adaptive flight speed: faster when high above city, slower & precise near rooftops
          const alt = Math.max(15, camera.position.y);
          const speed = Math.max(38, Math.min(260, alt * 1.15));
          stepDelta.multiplyScalar(speed * dt);

          if (solidBuildingsRef.current) {
            applyCollisionToMove(camera.position, stepDelta);
          }

          camera.position.add(stepDelta);
          if (navModeRef.current === 'fly') {
            camera.getWorldDirection(forwardVec);
            controls.target.copy(camera.position).addScaledVector(forwardVec, 80);
          } else {
            controls.target.add(stepDelta);
          }
        }
      }

      if (navModeRef.current === 'orbit') {
        controls.update();
      }

      // 2. Enforce solid building collision on OrbitControls zoom/pan/orbit & floor clearance
      if (solidBuildingsRef.current) {
        if (navModeRef.current === 'orbit') {
          const orbitMove = stepDelta.copy(camera.position).sub(prevCamPos);
          const orbitDist = orbitMove.length();
          if (orbitDist > 0.02 && orbitDist < 120) {
            const roots = getNearbyVisibleRoots(camera.position);
            if (roots.length > 0) {
              moveDir.copy(orbitMove).divideScalar(orbitDist);
              colRaycaster.set(prevCamPos, moveDir);
              colRaycaster.near = 0.05;
              colRaycaster.far = orbitDist + CAMERA_CLEARANCE * 0.85;
              const hits = colRaycaster.intersectObjects(roots, true);
              if (hits.length > 0) {
                const safeDist = Math.max(0, hits[0].distance - CAMERA_CLEARANCE);
                camera.position.copy(prevCamPos).addScaledVector(moveDir, safeDist);
                if (controls.target.distanceToSquared(prevTargetPos) > 1e-4) {
                  controls.target.copy(prevTargetPos);
                }
              }
            }
          }
        }
        const pushY = enforceVerticalClearance(camera.position);
        if (pushY > 0) {
          controls.target.y += pushY * (navModeRef.current === 'fly' ? 1.0 : 0.4);
        }
      }

      prevCamPos.copy(camera.position);
      prevTargetPos.copy(controls.target);

      updateDynamicLod(now);

      const camPos = camera.position;
      for (const child of pinsGroup.children) {
        if ((child as THREE.Sprite).isSprite) {
          const dist = camPos.distanceTo(child.position);
          const s = Math.max(4.5, Math.min(20, dist * 0.036));
          child.scale.set(s, s * aspectY, 1);
        }
      }

      renderer.render(scene, camera);
    };
    animate(performance.now());

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      dracoLoader.dispose();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointercancel', handlePointerUp);
      renderer.domElement.removeEventListener('contextmenu', handleContextMenu);
      renderer.domElement.removeEventListener('wheel', handleWheel);
      renderer.domElement.removeEventListener('dblclick', handleDblClick);
      controls.dispose();
      mapTex.dispose();
      baseGeo.dispose();
      baseMat.dispose();
      miniMat.dispose();
      for (const st of tileStates) {
        if (st.hlod0) {
          cityGroup.remove(st.hlod0);
          disposeObject3D(st.hlod0);
          st.hlod0 = null;
        }
        if (st.hlod1) {
          cityGroup.remove(st.hlod1);
          disposeObject3D(st.hlod1);
          st.hlod1 = null;
        }
      }
      if (lanternGlowTex) lanternGlowTex.dispose();
      lanternsGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
          const m = obj as THREE.Mesh | THREE.Points;
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mt of mats) {
            const sm = mt as THREE.MeshStandardMaterial;
            disposeTextureFull(sm?.map);
            disposeTextureFull(sm?.emissiveMap);
            sm?.dispose();
          }
        }
      });
      chestsGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mt of mats) {
            const sm = mt as THREE.MeshStandardMaterial;
            disposeTextureFull(sm?.map);
            disposeTextureFull(sm?.emissiveMap);
            sm?.dispose();
          }
        }
      });
      chestInstancesRef.current = [];
      chestsGroupRef.current = null;
      for (const child of [...pinsGroup.children]) {
        pinsGroup.remove(child);
        if ((child as THREE.Sprite).isSprite) {
          ((child as THREE.Sprite).material as THREE.SpriteMaterial).dispose();
        } else if ((child as THREE.LineSegments).isLineSegments) {
          const ls = child as THREE.LineSegments;
          ls.geometry.dispose();
          (ls.material as THREE.Material).dispose();
        }
      }
      for (const tex of textureCacheRef.current.values()) tex.dispose();
      textureCacheRef.current.clear();
      originalMatsRef.current.clear();
      spriteToPinRef.current.clear();
      lanternMaterialsRef.current = { body: [], glass: [] };
      lanternGlowPointsRef.current = null;
      cityGroupRef.current = null;
      lanternsGroupRef.current = null;
      pinsGroupRef.current = null;
      baseMapMeshRef.current = null;
      miniatureMatRef.current = null;
      lightsRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      sceneRef.current = null;
      scene.clear();
      THREE.Cache.clear();
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.width = 0;
      renderer.domElement.height = 0;
      renderer.domElement.remove();
    };
  }, [defaultFocus, mapCfg]);

  // Sync OrbitControls enabled state when switching between Orbit and Free-Fly (F)
  useEffect(() => {
    const ctrl = controlsRef.current;
    const cam = cameraRef.current;
    if (!ctrl || !cam) return;
    ctrl.enabled = navMode === 'orbit';
    if (navMode === 'orbit') {
      const dir = new THREE.Vector3();
      cam.getWorldDirection(dir);
      ctrl.target.copy(cam.position).addScaledVector(dir, 80);
      ctrl.update();
    }
  }, [navMode]);

  // Toggle 2D base map plane visibility
  useEffect(() => {
    if (baseMapMeshRef.current) {
      baseMapMeshRef.current.visible = showBaseMap;
    }
  }, [showBaseMap]);

  // Toggle 3D Victorian street & wall lanterns visibility
  useEffect(() => {
    if (lanternsGroupRef.current) {
      lanternsGroupRef.current.visible = showLanterns;
    }
  }, [showLanterns]);

  // Toggle 3D Treasure Chests visibility
  useEffect(() => {
    if (chestsGroupRef.current) {
      chestsGroupRef.current.visible = showChests;
    }
  }, [showChests]);

  // Keep 3D Treasure Chest instances synced with sidebar category/district/Hide-Found filters & selection
  useEffect(() => {
    const pinMap = new Map<string, MapPin>();
    for (const p of pins) pinMap.set(p.id, p);
    pinsByIdRef.current = pinMap;

    const entries = chestInstancesRef.current;
    if (entries.length === 0) return;

    const dummy = new THREE.Object3D();
    const colNormal = new THREE.Color('#ffffff');
    const colFound = new THREE.Color('#6b7b92');
    const colSelected = new THREE.Color('#fff2b8');

    for (const { mesh, items } of entries) {
      for (let i = 0; i < items.length; i++) {
        const [pinId, , x, y, z, rotY] = items[i];
        const visible = pinMap.has(pinId);
        if (!visible) {
          dummy.position.set(x, y - 500, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        const isFound = foundPins.has(pinId);
        const isSelected = selectedPin?.id === pinId;
        const isPostbox = items[i][1] === 3;
        const sc = isPostbox
          ? isSelected
            ? 1.18
            : isFound
            ? 0.9
            : 1.05
          : isSelected
          ? 1.48
          : isFound
          ? 0.88
          : 1.25;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, isSelected ? colSelected : isFound ? colFound : colNormal);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }, [pins, foundPins, selectedPin, chestCount]);

  // Toggle lighting mood (Day vs Victorian Dusk + glowing HLOD0 night windows!)
  useEffect(() => {
    const scene = sceneRef.current;
    const lights = lightsRef.current;
    if (!scene || !lights) return;
    if (lightingMode === 'day') {
      scene.background = new THREE.Color('#19253a');
      scene.fog = new THREE.FogExp2('#19253a', 0.00042);
      lights.hemi.intensity = 1.25;
      lights.hemi.color.set('#dceaff');
      lights.sun.intensity = 1.7;
      lights.sun.color.set('#fff3dc');
      lights.fill.intensity = 0.6;
    } else {
      scene.background = new THREE.Color('#090d16');
      scene.fog = new THREE.FogExp2('#090d16', 0.00062);
      lights.hemi.intensity = 0.58;
      lights.hemi.color.set('#6c86ba');
      lights.sun.intensity = 1.1;
      lights.sun.color.set('#ffb46b');
      lights.fill.intensity = 0.35;
    }
    // Toggle warm golden emissive windows on all loaded HLOD0 meshes + real lantern glass/halos
    const isDusk = lightingMode === 'dusk';
    const emiIntensity = isDusk ? 1.4 : 0.0;
    for (const orig of originalMatsRef.current.values()) {
      const mats = Array.isArray(orig) ? orig : [orig];
      for (const m of mats) {
        const sm = m as THREE.MeshStandardMaterial;
        if (sm && sm.emissiveMap) {
          sm.emissiveIntensity = emiIntensity;
        }
      }
    }
    for (const gm of lanternMaterialsRef.current.glass) {
      gm.emissiveIntensity = isDusk ? 3.2 : 0.14;
    }
    for (const bm of lanternMaterialsRef.current.body) {
      if (bm.emissiveMap) {
        bm.emissiveIntensity = isDusk ? 2.2 : 0.0;
      }
    }
    if (lanternGlowPointsRef.current) {
      lanternGlowPointsRef.current.visible = isDusk;
    }
    if (baseMapMeshRef.current) {
      const bmat = baseMapMeshRef.current.material as THREE.MeshBasicMaterial;
      bmat.color.set(isDusk ? '#2c3852' : '#ffffff');
    }
  }, [lightingMode, loadedCount, activeHlod0Count, lanternCount]);

  // Apply Textured vs Miniature Clay style + Wireframe
  useEffect(() => {
    const group = cityGroupRef.current;
    const miniMat = miniatureMatRef.current;
    if (!group || !miniMat) return;
    miniMat.wireframe = wireframe;
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const orig = originalMatsRef.current.get(mesh);
        if (renderStyle === 'miniature') {
          mesh.material = miniMat;
        } else if (orig) {
          mesh.material = orig;
          const m = orig as THREE.MeshStandardMaterial;
          if (m && 'wireframe' in m) m.wireframe = wireframe;
        }
      }
    });
  }, [renderStyle, wireframe, loadedCount]);

  // Sync 3D pin sprites (with real 2D map icons + bottom-center anchor so pins never clip into ground!)
  useEffect(() => {
    const pinsGroup = pinsGroupRef.current;
    if (!pinsGroup) return;

    while (pinsGroup.children.length > 0) {
      const child = pinsGroup.children[0];
      pinsGroup.remove(child);
      if ((child as THREE.LineSegments).isLineSegments) {
        (child as THREE.LineSegments).geometry.dispose();
        ((child as THREE.LineSegments).material as THREE.Material).dispose();
      } else if ((child as THREE.Sprite).isSprite) {
        ((child as THREE.Sprite).material as THREE.SpriteMaterial).dispose();
      }
    }
    spriteToPinRef.current.clear();

    const linePositions: number[] = [];
    const lineColors: number[] = [];
    const tmpColor = new THREE.Color();

    for (const pin of displayedPins) {
      const cat = categoryById.get(pin.cat);
      const colorHex = cat?.color || '#d4af68';
      const iconFile = pin.icon || cat?.icon || 'T_Navigation_LandMark_Obtained.webp';
      const isFound = foundPins.has(pin.id);
      const isSelected = selectedPin?.id === pin.id;

      const cacheKey = `${iconFile}|${colorHex}|${isFound ? 1 : 0}|${isSelected ? 1 : 0}`;
      let tex = textureCacheRef.current.get(cacheKey);
      if (!tex) {
        const iconImg = iconImagesRef.current.get(iconFile) ?? null;
        tex = createPinBadgeTexture(iconImg, colorHex, isFound, isSelected);
        textureCacheRef.current.set(cacheKey, tex);
      }

      const pos = worldTo3D(pin.wx, pin.wy, pin.wz);
      // Anchor sprite by its BOTTOM-CENTER tip (0.5, 0) slightly above exact pin elevation
      const tipY = pos.y + PIN_Y_LIFT;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: !isSelected,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.center.set(0.5, 0);
      sprite.position.set(pos.x, tipY, pos.z);
      sprite.scale.set(8, 8 * (112 / 96), 1);
      if (isSelected) sprite.renderOrder = 25;
      pinsGroup.add(sprite);
      spriteToPinRef.current.set(sprite, pin);

      // Vertical drop-line from pin tip straight down to base level so rooftop vs street height is clear
      const groundY = Math.min(pos.y + CITY_Y_OFFSET, 2.2);
      linePositions.push(pos.x, tipY, pos.z, pos.x, groundY, pos.z);
      tmpColor.set(isSelected ? '#f3d99d' : colorHex);
      const dim = isFound ? 0.3 : 0.85;
      lineColors.push(
        tmpColor.r * dim,
        tmpColor.g * dim,
        tmpColor.b * dim,
        tmpColor.r * 0.2,
        tmpColor.g * 0.2,
        tmpColor.b * 0.2
      );
    }

    if (linePositions.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(lineColors, 3));
      const mat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
      });
      const lines = new THREE.LineSegments(geo, mat);
      pinsGroup.add(lines);
    }
  }, [displayedPins, categoryById, foundPins, selectedPin, iconVersion]);

  // Smoothly jump camera when a specific pin is requested to focus
  useEffect(() => {
    if (!focusPin) return;
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const pos = worldTo3D(focusPin.wx, focusPin.wy, focusPin.wz);
    ctrl.target.set(pos.x, pos.y + PIN_Y_LIFT, pos.z);
    cam.position.set(pos.x + 68, pos.y + 62, pos.z + 78);
    ctrl.update();
  }, [focusPin]);

  // Smoothly fly camera when a district/region is chosen in the sidebar
  useEffect(() => {
    if (!focusWorld) return;
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const pos = worldTo3D(focusWorld.wx, focusWorld.wy, 32500);
    ctrl.target.set(pos.x, pos.y, pos.z);
    cam.position.set(pos.x + 170, pos.y + 150, pos.z + 190);
    ctrl.update();
  }, [focusWorld]);

  const isLoading = loadedCount < MANIFEST.chunks.length && !loadError;

  return (
    <div className="relative w-full h-full bg-[#0c101a] select-none">
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Non-blocking Streaming Progress Pill (lets you orbit immediately while blocks stream in!) */}
      {isLoading && (
        <div
          className={`absolute z-20 flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#0d111a]/92 border border-[#d4af68]/45 text-xs text-[#f3d99d] shadow-2xl backdrop-blur-md transition-all ${
            loadedCount === 0
              ? 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
              : 'bottom-14 left-3'
          }`}
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>
            Streaming 3D Silvernia ({loadedCount}/{MANIFEST.chunks.length} blocks)...
          </span>
        </div>
      )}

      {loadError && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 px-4 py-2.5 rounded-xl bg-rose-950/95 border border-rose-400/50 text-xs text-rose-200 shadow-2xl">
          {loadError}
        </div>
      )}

      {/* Top-right 3D Camera & Inspection Controls */}
      <div className="absolute top-16 right-3 z-20 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={focusOn3DBlock}
          title="Recenter camera on 3D city"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d111a]/90 hover:bg-[#192234] border border-[#d4af68]/40 text-[11px] font-semibold text-[#f3d99d] shadow-lg backdrop-blur-md transition"
        >
          <Target className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Center 3D</span>
        </button>

        <button
          type="button"
          onClick={() => setNavMode((m) => (m === 'orbit' ? 'fly' : 'orbit'))}
          title="Switch between Orbit camera and Free-Fly mouse-look (shortcut: F)"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold shadow-lg backdrop-blur-md transition ${
            navMode === 'fly'
              ? 'bg-amber-400/25 border-amber-400/55 text-amber-200'
              : 'bg-[#0d111a]/90 border-white/15 text-slate-200 hover:bg-[#192234]'
          }`}
        >
          <Navigation className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            {navMode === 'fly' ? 'Free-Fly (F)' : 'Orbit (F)'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setRenderStyle((s) => (s === 'textured' ? 'miniature' : 'textured'))}
          title="Switch between Textured buildings and Clay Miniature architectural view"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg backdrop-blur-md transition ${
            renderStyle === 'miniature'
              ? 'bg-amber-400/20 border-amber-400/45 text-amber-200'
              : 'bg-[#0d111a]/90 border-white/15 text-slate-200 hover:bg-[#192234]'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            {renderStyle === 'textured' ? 'Textured' : 'Clay Model'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setLightingMode((m) => (m === 'day' ? 'dusk' : 'day'))}
          title="Toggle Day / Dusk lighting"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d111a]/90 hover:bg-[#192234] border border-white/15 text-[11px] font-medium text-slate-200 shadow-lg backdrop-blur-md transition"
        >
          {lightingMode === 'day' ? (
            <Sun className="w-3.5 h-3.5 text-amber-300" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-sky-300" />
          )}
          <span className="hidden sm:inline">{lightingMode === 'day' ? 'Daylight' : 'Dusk'}</span>
        </button>

        <button
          type="button"
          onClick={() => setLiteMode((v) => !v)}
          title="Switch between Full HD close-up streaming and Low-RAM Lite mode (HLOD1 overview only)"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg backdrop-blur-md transition ${
            liteMode
              ? 'bg-sky-500/25 border-sky-400/55 text-sky-200'
              : 'bg-[#0d111a]/90 border-white/15 text-slate-200 hover:bg-[#192234]'
          }`}
        >
          <Cpu className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{liteMode ? 'Lite (Low RAM)' : 'HD Close-Up'}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowLanterns((v) => !v)}
          title="Toggle real 3D Silvernia street & wall lanterns"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg backdrop-blur-md transition ${
            showLanterns
              ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
              : 'bg-[#0d111a]/90 border-white/15 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Flame className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            {lanternCount > 0 ? `Lanterns (${lanternCount.toLocaleString()})` : 'Lanterns'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setShowChests((v) => !v)}
          title="Toggle real 3D Silver Palace treasure chests placed at exact world coordinates"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg backdrop-blur-md transition ${
            showChests
              ? 'bg-amber-400/22 border-amber-400/55 text-amber-200'
              : 'bg-[#0d111a]/90 border-white/15 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            {chestCount > 0 ? `3D Chests (${chestCount})` : '3D Chests'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setShowBaseMap((v) => !v)}
          title="Toggle 2D base map underneath 3D buildings"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg backdrop-blur-md transition ${
            showBaseMap
              ? 'bg-sky-500/20 border-sky-400/45 text-sky-200'
              : 'bg-[#0d111a]/90 border-white/15 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">2D Base</span>
        </button>

        <button
          type="button"
          onClick={() => setOnlyChunkPins((v) => !v)}
          title="Show only pins inside loaded 3D blocks, or pins across the whole city"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg backdrop-blur-md transition ${
            onlyChunkPins
              ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
              : 'bg-[#0d111a]/90 border-white/15 text-slate-300 hover:text-white'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            {onlyChunkPins ? `3D Pins (${displayedPins.length})` : `All Pins (${displayedPins.length})`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSolidBuildings((v) => !v)}
          title="Prevent camera from flying inside buildings (toggle No-Clip to inspect interiors/sewers)"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg backdrop-blur-md transition ${
            solidBuildings
              ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
              : 'bg-[#0d111a]/90 border-white/15 text-slate-400 hover:text-slate-200'
          }`}
        >
          {solidBuildings ? (
            <Shield className="w-3.5 h-3.5" />
          ) : (
            <ShieldOff className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">
            {solidBuildings ? 'Solid Buildings' : 'No-Clip'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setWireframe((v) => !v)}
          title="Toggle mesh wireframe overlay"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium shadow-lg backdrop-blur-md transition ${
            wireframe
              ? 'bg-purple-500/25 border-purple-400/55 text-purple-200'
              : 'bg-[#0d111a]/90 border-white/15 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Box className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Wireframe</span>
        </button>
      </div>

      {/* Bottom-left 3D Controls HUD */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex flex-col gap-1.5 max-w-[90%]">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0d111a]/90 border border-[#d4af68]/35 text-[11px] text-slate-200 shadow-lg backdrop-blur-md">
          <Compass className="w-3.5 h-3.5 text-[#d4af68] shrink-0" />
          <span className="truncate">
            <strong className="text-[#f3d99d]">3D Silvernia</strong> · {MANIFEST.chunks.length}{' '}
            {MANIFEST.chunks.length === 1 ? 'block' : 'blocks'} ({totalChunkTris.toLocaleString()} tris,{' '}
            {totalChunkMB.toFixed(1)} MB)
            {hasAnyHlod0 && (
              <span className="text-emerald-300 font-semibold">
                {' '}· HD Close-Up: {activeHlod0Count} active
              </span>
            )}
            {navMode === 'fly'
              ? ' · Free-Fly: Drag to Look · WASD: Fly · Space/Shift: Up/Down · F: Orbit'
              : ' · Orbit: Drag to Rotate · WASD: Move · Space/Shift: Up/Down · F: Free-Fly'}
          </span>
        </div>
      </div>
    </div>
  );
};

export default InteractiveMap3D;
