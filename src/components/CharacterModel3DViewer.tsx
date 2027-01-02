import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Camera,
  Crown,
  Loader2,
  RotateCcw,
  RotateCw,
  Smile,
  Sparkles,
  User,
} from 'lucide-react';
import { CHAR_3D_MODELS } from '../data/char3dManifest';

interface Props {
  charId: number;
  charName: string;
  elementColor?: string;
}

type CameraPreset = 'full' | 'bust' | 'face';
type ExpressionKey = 'neutral' | 'smile' | 'serious' | 'surprised' | 'sad' | 'angry';

const EXPRESSION_PRESETS: Record<
  ExpressionKey,
  { label: string; targets: Record<string, number> }
> = {
  neutral: { label: 'Neutral', targets: {} },
  smile: {
    label: 'Smile',
    targets: {
      Eye_Smily01_L: 0.65,
      Eye_Smily01_R: 0.65,
      Mouth_Smily01_L: 0.85,
      Mouth_Smily01_R: 0.85,
      Mouth_Smily02: 0.4,
    },
  },
  serious: {
    label: 'Serious',
    targets: {
      Brow_Serious_L: 0.9,
      Brow_Serious_R: 0.9,
    },
  },
  surprised: {
    label: 'Surprised',
    targets: {
      Eye_Surprise_L: 0.85,
      Eye_Surprise_R: 0.85,
      Mouth_Surprise01: 0.8,
    },
  },
  sad: {
    label: 'Sad',
    targets: {
      Brow_Sad_L: 0.9,
      Brow_Sad_R: 0.9,
      Mouth_Sad01: 0.8,
    },
  },
  angry: {
    label: 'Angry',
    targets: {
      Brow_Angry_L: 0.95,
      Brow_Angry_R: 0.95,
      Eye_Angry01_L: 0.6,
      Eye_Angry01_R: 0.6,
      Mouth_Angry01: 0.75,
    },
  },
};

function getAssetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || './';
  return `${base}${relPath.replace(/^\/+/, '')}`;
}

function makeVibrantGlowColor(hex: string): THREE.Color {
  const col = new THREE.Color(hex || '#d4af68');
  const hsl = { h: 0, s: 0, l: 0 };
  col.getHSL(hsl);
  // Lift dark raw game element colors (e.g. dark purple Gravity / dark red Ferrugo) into luminous neon glow
  const nextL = Math.max(0.64, Math.min(0.78, hsl.l < 0.55 ? hsl.l + 0.28 : hsl.l));
  const nextS = hsl.s > 0.08 ? Math.max(0.72, hsl.s) : hsl.s;
  return new THREE.Color().setHSL(hsl.h, nextS, nextL);
}

function createRingGlowTexture(colorHex: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const col = makeVibrantGlowColor(colorHex);
  const r = Math.round(col.r * 255);
  const g = Math.round(col.g * 255);
  const b = Math.round(col.b * 255);

  // Radial ring bloom centered around r = 0.65 / 1.05 = 0.619 of half-width
  const grad = ctx.createRadialGradient(half, half, half * 0.36, half, half, half * 0.92);
  grad.addColorStop(0.0, `rgba(${r},${g},${b},0.0)`);
  grad.addColorStop(0.26, `rgba(${r},${g},${b},0.12)`);
  grad.addColorStop(0.42, `rgba(${r},${g},${b},0.42)`);
  grad.addColorStop(0.47, `rgba(255,255,255,0.68)`);
  grad.addColorStop(0.51, `rgba(${r},${g},${b},0.48)`);
  grad.addColorStop(0.68, `rgba(${r},${g},${b},0.14)`);
  grad.addColorStop(1.0, `rgba(${r},${g},${b},0.0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const CharacterModel3DViewer: React.FC<Props> = ({
  charId,
  charName,
  elementColor = '#d4af68',
}) => {
  const meta = CHAR_3D_MODELS[charId];
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('full');
  const [autoRotate, setAutoRotate] = useState(false);
  const [expression, setExpression] = useState<ExpressionKey>('neutral');
  const [showHat, setShowHat] = useState(true);
  const [hasHatMesh, setHasHatMesh] = useState(false);
  const [hasMorphs, setHasMorphs] = useState(false);

  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const expressionRef = useRef(expression);
  expressionRef.current = expression;

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const hatObjectsRef = useRef<THREE.Object3D[]>([]);
  const boundsRef = useRef<{ minY: number; maxY: number; height: number }>({
    minY: 0,
    maxY: 1.8,
    height: 1.8,
  });

  const applyCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const { minY, maxY, height } = boundsRef.current;
    if (preset === 'full') {
      ctrl.target.set(0, minY + height * 0.51, 0);
      cam.position.set(0.32, minY + height * 0.58, height * 1.65);
    } else if (preset === 'bust') {
      ctrl.target.set(0, maxY - height * 0.22, 0.04);
      cam.position.set(0.18, maxY - height * 0.19, height * 0.68);
    } else {
      ctrl.target.set(0, maxY - height * 0.14, 0.06);
      cam.position.set(0.06, maxY - height * 0.13, height * 0.36);
    }
    ctrl.update();
  };

  useEffect(() => {
    for (const obj of hatObjectsRef.current) {
      obj.visible = showHat;
    }
  }, [showHat]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !meta) return;

    let disposed = false;
    setLoading(true);
    setLoadError(null);
    setHasHatMesh(false);
    setHasMorphs(false);
    setExpression('neutral');
    setShowHat(true);
    hatObjectsRef.current = [];

    const width = container.clientWidth || 720;
    const height = container.clientHeight || 560;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1018');

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 50);
    camera.position.set(0.32, 1.05, 2.95);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Khronos PBR Neutral preserves true anime skin/pastel saturation (unlike ACES which washes skin gray)
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.02;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Soft studio IBL environment (higher blur prevents harsh white softbox strips on tights/legs)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.09);
    roomEnv.dispose();
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.58;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 0.42;
    controls.maxDistance = 6.5;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.target.set(0, 0.94, 0);
    controls.update();
    controlsRef.current = controls;

    // Warm anime studio lighting (warm peach bounce instead of cool blue so skin never looks ghostly)
    const hemi = new THREE.HemisphereLight('#fffaf4', '#7e5a54', 1.12);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff5ea', 1.32);
    keyLight.position.set(1.6, 2.8, 3.1);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#ffeae0', 0.52);
    fillLight.position.set(-2.2, 1.4, 2.2);
    scene.add(fillLight);

    const ringGlowColor = makeVibrantGlowColor(elementColor || '#d4af68');
    const rimLight = new THREE.DirectionalLight(ringGlowColor, 0.72);
    rimLight.position.set(-1.3, 2.3, -2.8);
    scene.add(rimLight);

    // Subtle Victorian circular stage pedestal with emissive elemental halo ring
    const stageGroup = new THREE.Group();
    const discGeo = new THREE.CylinderGeometry(1.0, 1.1, 0.06, 64);
    const discMat = new THREE.MeshStandardMaterial({
      color: '#151b28',
      roughness: 0.42,
      metalness: 0.35,
    });
    const discMesh = new THREE.Mesh(discGeo, discMat);
    discMesh.position.y = -0.03;
    stageGroup.add(discMesh);

    const ringGeo = new THREE.RingGeometry(0.972, 1.005, 96);
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#d4af68',
      emissive: new THREE.Color('#f3d99d'),
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.7,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.0025;
    stageGroup.add(ringMesh);

    // Soft additive bloom halo around the elemental inner ring
    const ringGlowTex = createRingGlowTexture(elementColor || '#d4af68');
    const haloGeo = new THREE.PlaneGeometry(2.1, 2.1);
    const haloMat = new THREE.MeshBasicMaterial({
      map: ringGlowTex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.rotation.x = -Math.PI / 2;
    haloMesh.position.y = 0.0018;
    stageGroup.add(haloMesh);

    // Bright self-lit emissive elemental ring core
    const innerRingCoreColor = ringGlowColor.clone().lerp(new THREE.Color('#ffffff'), 0.32);
    const innerRingGeo = new THREE.RingGeometry(0.638, 0.662, 96);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: innerRingCoreColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
      toneMapped: false,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.003;
    stageGroup.add(innerRing);

    // Subtle upward glow light from the emissive ring onto boots & lower outfit hem
    const ringBounceLight = new THREE.PointLight(ringGlowColor, 0.65, 2.4, 2);
    ringBounceLight.position.set(0, 0.14, 0);
    stageGroup.add(ringBounceLight);

    scene.add(stageGroup);

    const modelRoot = new THREE.Group();
    scene.add(modelRoot);

    const morphMeshes: THREE.Mesh[] = [];

    const loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(getAssetUrl('draco/'));
    loader.setDRACOLoader(dracoLoader);

    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    let loadedScene: THREE.Group | null = null;

    loader.load(
      getAssetUrl(meta.file),
      (gltf) => {
        if (disposed) return;
        loadedScene = gltf.scene;
        const hats: THREE.Object3D[] = [];
        let foundMorphs = false;
        const patchedMats = new Set<THREE.Material>();

        gltf.scene.traverse((obj) => {
          if (obj.name.toLowerCase().includes('hat')) {
            hats.push(obj);
          }
          if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.frustumCulled = false;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              const sm = m as THREE.MeshStandardMaterial;
              if (!sm || patchedMats.has(sm)) continue;
              patchedMats.add(sm);
              if (sm.map) {
                sm.map.anisotropy = maxAniso;
                sm.map.colorSpace = THREE.SRGBColorSpace;
              }
              if (sm.normalMap) {
                sm.normalMap.anisotropy = maxAniso;
              }
              if (sm.roughnessMap) {
                sm.roughnessMap.anisotropy = maxAniso;
              }
              if (sm.metalnessMap) {
                sm.metalnessMap.anisotropy = maxAniso;
              }
              if (sm.aoMap) {
                sm.aoMap.anisotropy = maxAniso;
              }
              if (sm.emissiveMap) {
                sm.emissiveMap.anisotropy = maxAniso;
                sm.emissiveMap.colorSpace = THREE.SRGBColorSpace;
              }
              const hasPbrMaps = Boolean(sm.roughnessMap || sm.metalnessMap);
              const hasEmissiveMap = Boolean(sm.emissiveMap);
              const lowName = (sm.name || '').toLowerCase();
              if (lowName.includes('pupil')) {
                // Keep vibrant glossy anime eyes
                sm.roughness = 0.18;
                sm.metalness = 0.0;
                sm.emissive.setRGB(0.28, 0.28, 0.28);
                sm.emissiveIntensity = 1.0;
                sm.envMapIntensity = 0.7;
              } else if (lowName.includes('face') || lowName.includes('skin')) {
                // Preserve real emissive marks (e.g. Cinderella glowing ember sigil), otherwise clear emissive
                if (hasEmissiveMap) {
                  sm.emissive.setRGB(1, 1, 1);
                  sm.emissiveIntensity = 1.55;
                } else {
                  sm.emissive.setRGB(0, 0, 0);
                }
                sm.color.setRGB(1.02, 0.95, 0.92);
                if (!hasPbrMaps) {
                  sm.roughness = 0.86;
                  sm.metalness = 0.0;
                }
                sm.envMapIntensity = 0.24;
                sm.customProgramCacheKey = () => 'sp_anime_skin';
                sm.onBeforeCompile = (shader) => {
                  shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <lights_fragment_end>',
                    `#include <lights_fragment_end>
                    // Subtle warm peach subsurface wrap-glow proportional to skin albedo (matches UE5 Substance Color)
                    reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.16, 0.085, 0.072);`
                  );
                };
              } else if (lowName.includes('hair')) {
                sm.emissive.setRGB(0, 0, 0);
                sm.roughness = sm.normalMap ? 0.44 : 0.50;
                sm.metalness = sm.normalMap ? 0.08 : 0.05;
                sm.envMapIntensity = sm.normalMap ? 0.68 : 0.55;
              } else if (lowName.includes('irisring') || lowName.includes('lashshadow')) {
                sm.emissive.setRGB(0, 0, 0);
                sm.roughness = 0.5;
                sm.metalness = 0.0;
                sm.envMapIntensity = 0.2;
              } else {
                // Preserve real baked emissive maps (fire embers, runes, gems, glowing trims)
                if (hasEmissiveMap) {
                  sm.emissive.setRGB(1, 1, 1);
                  sm.emissiveIntensity = 1.55;
                } else {
                  sm.emissive.setRGB(0, 0, 0);
                }
                sm.envMapIntensity = hasPbrMaps ? 0.92 : 0.78;
              }
              sm.needsUpdate = true;
            }
            if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
              morphMeshes.push(mesh);
              foundMorphs = true;
            }
          }
        });

        hatObjectsRef.current = hats;
        setHasHatMesh(hats.length > 0);
        setHasMorphs(foundMorphs);

        // Compute bounds & seat heels cleanly at y = 0 on the pedestal
        const box = new THREE.Box3().setFromObject(gltf.scene);
        if (!box.isEmpty()) {
          gltf.scene.position.y = -box.min.y;
          const h = Math.max(1.2, box.max.y - box.min.y);
          boundsRef.current = { minY: 0, maxY: h, height: h };
        }
        modelRoot.add(gltf.scene);

        // Frame Full Body cleanly
        const { height: ch } = boundsRef.current;
        controls.target.set(0, ch * 0.51, 0);
        camera.position.set(0.32, ch * 0.58, ch * 1.65);
        controls.update();
        setLoading(false);
      },
      undefined,
      (err) => {
        if (disposed) return;
        console.error('Failed to load 3D character model:', err);
        setLoadError('Could not load 3D character model.');
        setLoading(false);
      }
    );

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 560;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Render loop: smooth facial expression blending + natural eye blink + optional 360° spin
    let rafId = 0;
    let simTime = 0;
    let lastNow = performance.now();
    let nextBlinkAt = 2.6 + Math.random() * 2.5;
    let blinkTimer = -1;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      simTime += dt;

      if (morphMeshes.length > 0) {
        let blinkWeight = 0;
        if (blinkTimer < 0 && simTime >= nextBlinkAt) {
          blinkTimer = 0;
        }
        if (blinkTimer >= 0) {
          blinkTimer += dt;
          const dur = 0.22;
          if (blinkTimer >= dur) {
            blinkTimer = -1;
            nextBlinkAt = simTime + 3.0 + Math.random() * 2.8;
          } else {
            blinkWeight = Math.sin((blinkTimer / dur) * Math.PI);
          }
        }

        const exprPreset = EXPRESSION_PRESETS[expressionRef.current]?.targets || {};
        const smileClosesEyes = (exprPreset.Eye_Smily01_L || 0) > 0.4;

        for (const mesh of morphMeshes) {
          const dict = mesh.morphTargetDictionary!;
          const inf = mesh.morphTargetInfluences!;
          for (const [mName, idx] of Object.entries(dict)) {
            let target = exprPreset[mName] ?? 0;
            if (
              !smileClosesEyes &&
              (mName === 'Eye_Close01_L' || mName === 'Eye_Close01_R')
            ) {
              target = Math.max(target, blinkWeight);
            }
            inf[idx] += (target - inf[idx]) * Math.min(1, dt * 14);
          }
        }
      }

      if (autoRotateRef.current) {
        modelRoot.rotation.y += dt * 0.42;
        stageGroup.rotation.y += dt * 0.42;
      }

      // Gentle breathing glow on the emissive elemental stage ring
      const pulse = 0.5 + 0.5 * Math.sin(simTime * 1.8);
      haloMat.opacity = 0.78 + pulse * 0.18;
      ringBounceLight.intensity = 0.55 + pulse * 0.22;

      controls.update();
      renderer.render(scene, camera);
    };
    animate(performance.now());

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      dracoLoader.dispose();
      controls.dispose();
      envRT.dispose();
      pmrem.dispose();
      discGeo.dispose();
      discMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      ringGlowTex.dispose();
      innerRingGeo.dispose();
      innerRingMat.dispose();
      if (loadedScene) {
        loadedScene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry?.dispose();
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mt of mats) {
              const sm = mt as THREE.MeshStandardMaterial;
              sm?.map?.dispose();
              sm?.normalMap?.dispose();
              sm?.roughnessMap?.dispose();
              sm?.metalnessMap?.dispose();
              sm?.aoMap?.dispose();
              sm?.emissiveMap?.dispose();
              sm?.dispose();
            }
          }
        });
      }
      hatObjectsRef.current = [];
      scene.clear();
      THREE.Cache.clear();
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.width = 0;
      renderer.domElement.height = 0;
      renderer.domElement.remove();
      rendererRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, [charId, elementColor, meta]);

  const handleSnapshot = () => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const url = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${charName.toLowerCase().replace(/\s+/g, '_')}_3d.png`;
    a.click();
  };

  if (!meta) {
    return (
      <div className="sp-panel rounded-2xl p-8 text-center text-xs text-slate-400">
        3D Model viewer is not yet exported for {charName}.
      </div>
    );
  }

  return (
    <div className="sp-panel rounded-2xl overflow-hidden border border-white/10">
      {/* Top Control Strip */}
      <div className="p-3 sm:p-3.5 border-b border-white/8 bg-white/[0.02] flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#d4af68]/18 border border-[#d4af68]/45 text-[#f3d99d] font-semibold text-[11px]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>3D Model</span>
            <span className="font-mono text-[10px] text-amber-200/80">({meta.sizeLabel})</span>
          </span>

          {/* Camera Framing Presets */}
          <div className="inline-flex items-center gap-0.5 bg-[#0a0d14] p-0.5 rounded-lg border border-white/10">
            {(
              [
                { id: 'full', label: 'Full Body' },
                { id: 'bust', label: 'Bust' },
                { id: 'face', label: 'Face' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyCameraPreset(p.id)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                  cameraPreset === p.id
                    ? 'bg-[#d4af68]/25 text-[#f3d99d]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            title="Toggle slow 360° turntable spin"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] transition ${
              autoRotate
                ? 'bg-[#d4af68]/20 text-[#f3d99d] border-[#d4af68]/50'
                : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/10'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Spin</span>
          </button>

          {hasHatMesh && (
            <button
              type="button"
              onClick={() => setShowHat((v) => !v)}
              title="Toggle character hat / headpiece"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] transition ${
                showHat
                  ? 'bg-amber-400/20 text-amber-200 border-amber-400/45'
                  : 'bg-white/5 text-slate-400 border-white/10 hover:text-slate-200'
              }`}
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{showHat ? 'Hat On' : 'Hat Off'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => applyCameraPreset(cameraPreset)}
            title="Reset camera view"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-300 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleSnapshot}
            title="Save PNG snapshot"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/18 hover:bg-emerald-500/30 border border-emerald-400/40 text-[11px] text-emerald-200 font-medium transition"
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Snapshot</span>
          </button>
        </div>
      </div>

      {/* Expression Bar */}
      {hasMorphs && (
        <div className="px-3.5 py-2 border-b border-white/8 bg-black/25 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 text-slate-400 font-semibold mr-1">
            <Smile className="w-3.5 h-3.5 text-[#f3d99d]" />
            Expression:
          </span>
          {(Object.keys(EXPRESSION_PRESETS) as ExpressionKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setExpression(key)}
              className={`px-2.5 py-0.5 rounded-full border font-medium transition ${
                expression === key
                  ? 'bg-[#d4af68]/22 text-[#f3d99d] border-[#d4af68]/50'
                  : 'bg-white/[0.04] text-slate-400 border-white/10 hover:text-slate-200'
              }`}
            >
              {EXPRESSION_PRESETS[key].label}
            </button>
          ))}
        </div>
      )}

      {/* 3D WebGL Viewport */}
      <div className="relative w-full h-[540px] sm:h-[620px] bg-[#0c1018] select-none">
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {loading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#0c1018]/90 text-xs text-slate-300">
            <Loader2 className="w-6 h-6 animate-spin text-[#d4af68]" />
            <span>
              Loading {charName} 3D Model ({meta.sizeLabel})...
            </span>
          </div>
        )}

        {loadError && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-rose-300">
            {loadError}
          </div>
        )}

        {/* Bottom Hint Bar */}
        {!loading && !loadError && (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-400">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/60 border border-white/10 backdrop-blur-sm">
              <User className="w-3 h-3 text-[#f3d99d]" />
              <span>Drag to rotate · Scroll to zoom · Right-drag to pan</span>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-black/60 border border-white/10 backdrop-blur-sm font-mono">
              {meta.trisLabel} · WebGL PBR
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
