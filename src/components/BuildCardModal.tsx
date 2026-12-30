import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  Move,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type {
  BuildConfig,
  CatalystDef,
  CharacterDef,
  ComputedStats,
  EnchantDef,
  EpiphanyDef,
  GameMeta,
  MotiveDef,
  SubEquipmentSlotConfig,
  SubSuitDef,
  TeamBuffDef,
} from '../types';
import {
  computeCharacterStats,
  formatRawStatValue,
  getCharacterReactorCost,
  makeDefaultCatalystSlots,
  STAT_LABELS,
} from '../engine/damageCalculator';
import { BuildCardMethodsTree, shortStatBadge } from './CharacterMethodsTree';
import { IconDropdown, type IconDropdownOption } from './IconDropdown';
import { NumericLevelInput } from './NumericLevelInput';

interface BuildCardModalProps {
  character: CharacterDef;
  characters?: CharacterDef[];
  onSelectCharacter?: (charId: number) => void;
  build: BuildConfig;
  onChangeBuild?: (patch: Partial<BuildConfig>) => void;
  stats: ComputedStats;
  meta?: GameMeta;
  motive: MotiveDef | null;
  motives?: MotiveDef[];
  epiphany: EpiphanyDef | null;
  epiphanies?: EpiphanyDef[];
  enchants: EnchantDef[];
  suits: SubSuitDef[];
  catalysts: CatalystDef[];
  activeTeamBuffs: TeamBuffDef[];
  skillLevels: Record<number, number>;
  onChangeSkillLevel?: (skillId: number, lv: number) => void;
  inline?: boolean;
  onClose?: () => void;
}

interface CustomArtState {
  url: string;
  fileName: string;
  panX: number; // -100..100 (0 = centered)
  panY: number; // -100..100 (0 = centered / default top bias)
  zoom: number; // 1.0..2.5
}

const CHAR_BREAK_CAPS = [20, 30, 40, 50, 60, 70, 80];
const MOTIVE_BREAK_CAPS = [20, 30, 40, 50, 60, 70, 80, 80];

const DESIGN_ELEMENT_COLORS: Record<string, string> = {
  Fire: '#fb923c',
  Ice: '#38bdf8',
  Thunder: '#facc15',
  Gravity: '#c084fc',
  Radiation: '#4ade80',
  Silver: '#e2e8f0',
  BlackIron: '#f87171',
};

const BRANCH_TREE_CONFIG = [
  { branch: 1, skillType: 1, short: 'STD' },
  { branch: 2, skillType: 2, short: 'SKILL' },
  { branch: 3, skillType: 3, short: 'ULT' },
  { branch: 4, skillType: 4, short: 'TAC' },
  { branch: 5, skillType: 6, short: 'PASSIVE' },
] as const;

const SUB_LEVEL_OPTIONS = [20, 40, 60, 70, 80];
const SUB_SLOT_LABELS = ['I · HP', 'II · ATK', 'III · HP', 'IV · DEF'];

const CARD_W = 1400;
const CARD_H = 820;

function rarityColor(r: number): string {
  if (r >= 5) return '#f3d99d';
  if (r === 4) return '#c4b5fd';
  if (r === 3) return '#7dd3fc';
  if (r === 2) return '#6ee7b7';
  return '#cbd5e1';
}

function rarityBorder(r: number): string {
  if (r >= 5) return 'rgba(230, 200, 138, 0.72)';
  if (r === 4) return 'rgba(167, 139, 250, 0.65)';
  if (r === 3) return 'rgba(56, 189, 248, 0.55)';
  return 'rgba(148, 163, 184, 0.4)';
}

function loadImg(relPath: string | undefined | null): Promise<HTMLImageElement | null> {
  if (!relPath) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    const isBlobOrData =
      relPath.startsWith('blob:') || relPath.startsWith('data:') || relPath.startsWith('http');
    if (!isBlobOrData) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = isBlobOrData ? relPath : `./${relPath.replace(/^\.?\//, '')}`;
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  alignY: number = 0.15,
  panX: number = 0,
  panY: number = 0,
  zoom: number = 1
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const baseScale = Math.max(w / iw, h / ih);
  const effScale = baseScale * Math.max(1, zoom);
  const drawW = iw * effScale;
  const drawH = ih * effScale;
  const baseDx = x + (w - drawW) * 0.5;
  const baseDy = y + (h - drawH) * alignY;
  const shiftX = (panX / 100) * (w * 0.55);
  const shiftY = (panY / 100) * (h * 0.45);
  ctx.drawImage(img, baseDx + shiftX, baseDy + shiftY, drawW, drawH);
}

/** Exact permyriad-scaled Epiphany substat string (matches damageCalculator.ts) */
function formatEpiphanySubStat(
  epiphany: EpiphanyDef,
  rarity: number,
  subRefine: number
): { mainLabel: string; mainVal: string; subLabel: string; subVal: string } {
  const variant =
    epiphany.rarities?.[String(rarity || 5)] ?? epiphany.rarities?.['5'] ?? null;
  const mainStat = variant ? variant.mainStat : epiphany.mainStat;
  const subStat = variant ? variant.subStat : epiphany.subStat;
  const scale =
    subStat.refineScales[String(subRefine ?? 0)] ??
    subStat.refineScales['0'] ??
    10000;
  const subRaw = (subStat.baseValue * scale) / 10000;
  return {
    mainLabel: STAT_LABELS[mainStat.attr] ?? mainStat.attr,
    mainVal: formatRawStatValue(mainStat.attr, mainStat.value),
    subLabel: STAT_LABELS[subStat.attr] ?? subStat.attr,
    subVal: formatRawStatValue(subStat.attr, subRaw),
  };
}

/** Exact 0-indexed Ending Effect label, maxPips, clamped pips & value string (matches damageCalculator.ts) */
function formatEndingEffect(ench: EnchantDef, rawPips: number) {
  const maxPips =
    ench.kind === 'skillLevel'
      ? Math.min(3, Math.max(1, Object.keys(ench.factors || {}).length || 3))
      : Math.max(1, Object.keys(ench.factors || {}).length || 5);
  const pips = Math.max(1, Math.min(maxPips, Math.round(rawPips || 1)));
  const fac = ench.factors[String(pips - 1)] ?? pips * 10000;
  if (ench.kind === 'skillLevel') {
    const lvGain = Math.round((ench.baseValue * fac) / 10000);
    return {
      label: ench.attr,
      maxPips,
      pips,
      valStr: `+${lvGain} Lv`,
    };
  }
  const raw = (ench.baseValue * fac) / 10000;
  return {
    label: STAT_LABELS[ench.attr] ?? ench.attr,
    maxPips,
    pips,
    valStr: formatRawStatValue(ench.attr, raw),
  };
}

export const BuildCardModal: React.FC<BuildCardModalProps> = ({
  character,
  characters,
  onSelectCharacter,
  build,
  onChangeBuild,
  stats: _calcStats,
  meta,
  motive,
  motives = [],
  epiphany,
  epiphanies = [],
  enchants,
  suits,
  catalysts,
  activeTeamBuffs: _activeTeamBuffs,
  skillLevels,
  onChangeSkillLevel,
  inline = false,
  onClose,
}) => {
  void _calcStats;
  void _activeTeamBuffs;

  // Always compute non-combat Character Sheet stats for the Build Card so unlocking
  // the Passive Skill (1/1), Constellations, or Gear/Catalyst combat passives never
  // inflates the displayed sheet attributes above the in-game Character Screen.
  const stats = useMemo<ComputedStats>(() => {
    if (!meta) return _calcStats;
    const nonCombatBuild: BuildConfig = {
      ...build,
      includePassiveSkill: false,
      includeConstellationStats: false,
      includeMotivePassive: false,
      includeEpiphanyPassive: false,
      includeSuitPassive: false,
      catalysts: makeDefaultCatalystSlots(),
      buffAtkPct: 0,
      buffCritRate: 0,
      buffCritDmg: 0,
      buffAbnCritRate: 0,
      buffAbnCritDmg: 0,
      buffDmgBonus: 0,
      buffSkillMvBonus: 0,
      buffFinalDmg: 0,
    };
    return computeCharacterStats(
      character,
      nonCombatBuild,
      meta,
      motive,
      epiphany,
      enchants,
      suits,
      [],
      []
    );
  }, [character, build, meta, motive, epiphany, enchants, suits, _calcStats]);
  const [playerLabel, setPlayerLabel] = useState('');
  const [gearTab, setGearTab] = useState<'motive' | 'epiphany' | 'sub' | 'catalysts'>('motive');
  const [showAllMotives, setShowAllMotives] = useState(false);
  const [rendering, setRendering] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [customArtByChar, setCustomArtByChar] = useState<Record<number, CustomArtState>>({});
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      for (const u of blobUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
    };
  }, []);

  const customArt = customArtByChar[character.id] ?? null;

  const availableCharBreaks = useMemo(() => {
    if (meta?.charLevelCurve?.length) {
      const brs = Array.from(
        new Set(
          meta.charLevelCurve
            .filter((r) => r.level === build.charLevel)
            .map((r) => r.breakLevel)
        )
      ).sort((a, b) => a - b);
      if (brs.length > 0) return brs;
    }
    // Fallback derivation from level caps
    const lv = build.charLevel;
    let minB = 0;
    for (let b = 0; b < CHAR_BREAK_CAPS.length; b++) {
      if (lv <= CHAR_BREAK_CAPS[b]) {
        minB = b;
        break;
      }
    }
    return lv === CHAR_BREAK_CAPS[minB] && minB < 6 ? [minB, minB + 1] : [minB];
  }, [meta, build.charLevel]);

  const effectiveCharBreak = availableCharBreaks.includes(build.charBreak)
    ? build.charBreak
    : availableCharBreaks[availableCharBreaks.length - 1] ?? 0;

  const charLevelCap =
    effectiveCharBreak >= 6
      ? 80
      : Math.max(build.charLevel, CHAR_BREAK_CAPS[effectiveCharBreak] ?? 80);

  const availableMotiveBreaks = useMemo(() => {
    if (meta?.motiveLevelCurve?.length) {
      const brs = Array.from(
        new Set(
          meta.motiveLevelCurve
            .filter((r) => r.level === build.motiveLevel)
            .map((r) => r.breakLevel)
        )
      ).sort((a, b) => a - b);
      if (brs.length > 0) return brs;
    }
    const lv = build.motiveLevel;
    let minB = 0;
    for (let b = 0; b < MOTIVE_BREAK_CAPS.length; b++) {
      if (lv <= MOTIVE_BREAK_CAPS[b]) {
        minB = b;
        break;
      }
    }
    return lv === MOTIVE_BREAK_CAPS[minB] && minB < 6 ? [minB, minB + 1] : [minB];
  }, [meta, build.motiveLevel]);

  const handleUploadCustomArt = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const prev = customArtByChar[character.id];
    if (prev?.url?.startsWith('blob:')) {
      URL.revokeObjectURL(prev.url);
    }
    const url = URL.createObjectURL(file);
    blobUrlsRef.current.push(url);
    setCustomArtByChar((map) => ({
      ...map,
      [character.id]: {
        url,
        fileName: file.name,
        panX: 0,
        panY: 0,
        zoom: 1,
      },
    }));
    e.target.value = '';
  };

  const handleResetCustomArt = () => {
    const prev = customArtByChar[character.id];
    if (prev?.url?.startsWith('blob:')) {
      URL.revokeObjectURL(prev.url);
    }
    setCustomArtByChar((map) => {
      const next = { ...map };
      delete next[character.id];
      return next;
    });
  };

  const updateCustomArtTransform = (patch: Partial<Pick<CustomArtState, 'panX' | 'panY' | 'zoom'>>) => {
    setCustomArtByChar((map) => {
      const cur = map[character.id];
      if (!cur) return map;
      return { ...map, [character.id]: { ...cur, ...patch } };
    });
  };

  const enabledNodeIds = useMemo(() => {
    if (!build.includeTalents) return [];
    if (build.enabledTalentNodes) return build.enabledTalentNodes;
    return (character.talentNodes || []).map((n) => n.nodeId);
  }, [build.includeTalents, build.enabledTalentNodes, character.talentNodes]);

  const filteredMotives = useMemo(() => {
    const sorted = [...motives].sort(
      (a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name)
    );
    if (showAllMotives) return sorted;
    return sorted.filter(
      (m) => m.identityId === character.identityId || m.id === build.motiveId
    );
  }, [motives, character.identityId, build.motiveId, showAllMotives]);

  const sortedEpiphanies = useMemo(
    () => [...epiphanies].sort((a, b) => a.name.localeCompare(b.name)),
    [epiphanies]
  );

  // IconDropdown option lists (with official game textures)
  const motiveOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      filteredMotives.map((m) => ({
        value: m.id,
        label: m.name,
        sublabel: `${m.identityName}${
          m.subStatType
            ? ` · ${STAT_LABELS[m.subStatType] || m.subStatType} ${formatRawStatValue(
                m.subStatType,
                m.subStatValue
              )}`
            : ''
        }`,
        icon: m.icon,
        badge: `${m.rarity}★`,
        badgeTone: m.rarity >= 5 ? 'gold' : m.rarity === 4 ? 'violet' : 'sky',
        keywords: `${m.identityName} ${m.rarity}*`,
      })),
    [filteredMotives]
  );

  const epiphanyOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      sortedEpiphanies.map((ep) => {
        const v = ep.rarities?.[String(build.epiphanyRarity || 5)] ?? ep;
        const mLbl = STAT_LABELS[v.mainStat.attr] ?? v.mainStat.attr;
        const sLbl = STAT_LABELS[v.subStat.attr] ?? v.subStat.attr;
        return {
          value: ep.id,
          label: ep.name,
          sublabel: `${mLbl} · ✿ ${sLbl}`,
          icon: ep.icon,
          keywords: `${mLbl} ${sLbl}`,
        };
      }),
    [sortedEpiphanies, build.epiphanyRarity]
  );

  const suitOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      suits.map((s) => ({
        value: s.id,
        label: s.name,
        sublabel: s.desc ? s.desc.slice(0, 64) : '4-Piece Set',
        icon: s.icon,
      })),
    [suits]
  );

  const pieceOptionsBySlot = useMemo(() => {
    const bySlot: Record<number, IconDropdownOption<number>[]> = { 1: [], 2: [], 3: [], 4: [] };
    for (const s of suits) {
      for (const p of s.pieces || []) {
        if (!bySlot[p.slot]) continue;
        bySlot[p.slot].push({
          value: s.id,
          label: p.name || s.name,
          sublabel: `${s.name} · ✿ ${STAT_LABELS[p.subAttr] || p.subAttr}`,
          icon: p.icon || s.icon,
          keywords: `${s.name} ${p.name} ${STAT_LABELS[p.subAttr] || ''}`,
        });
      }
    }
    return bySlot;
  }, [suits]);

  const catalystOptions = useMemo<IconDropdownOption<number>[]>(
    () =>
      catalysts.map((c) => ({
        value: c.id,
        label: c.name,
        sublabel: c.summary || c.effectTag,
        icon: c.icon,
        badge: c.effectTag,
        badgeTone:
          c.scope === 'team'
            ? 'emerald'
            : c.scope === 'enemy'
            ? 'rose'
            : c.scope === 'synergy'
            ? 'sky'
            : 'gold',
        keywords: `${c.effectTag} ${c.summary} ${c.scope}`,
      })),
    [catalysts]
  );

  const activeFourPcSuitId = useMemo(() => {
    const first = build.subEquipment[0]?.suitId ?? null;
    if (first === null) return null;
    return build.subEquipment.every((s) => s.suitId === first) ? first : null;
  }, [build.subEquipment]);

  // Build editor mutation helpers
  const handleToggleTalentNode = (nodeId: number) => {
    if (!onChangeBuild) return;
    const set = new Set(enabledNodeIds);
    if (set.has(nodeId)) set.delete(nodeId);
    else set.add(nodeId);
    const next = Array.from(set);
    onChangeBuild({
      includeTalents: next.length > 0,
      enabledTalentNodes: next,
    });
  };

  const handleSetAllTalentNodes = (allOn: boolean) => {
    if (!onChangeBuild) return;
    const next = allOn ? (character.talentNodes || []).map((n) => n.nodeId) : [];
    onChangeBuild({
      includeTalents: allOn,
      enabledTalentNodes: next,
    });
  };

  const handleUpdateEndingEffect = (idx: number, enchantId: number | null, pips?: number) => {
    if (!onChangeBuild) return;
    const next = [0, 1, 2, 3].map((i) => build.endingEffects?.[i] ?? { enchantId: null, pips: 1 });
    const ench = enchantId ? enchants.find((e) => e.id === enchantId) : null;
    const maxPips = ench
      ? ench.kind === 'skillLevel'
        ? 3
        : Math.max(1, Object.keys(ench.factors || {}).length || 5)
      : 5;
    const targetPips = Math.max(1, Math.min(maxPips, pips ?? next[idx].pips ?? 1));
    next[idx] = { enchantId, pips: targetPips };
    onChangeBuild({ endingEffects: next });
  };

  const handleUpdateSubSlot = (idx: number, patch: Partial<SubEquipmentSlotConfig>) => {
    if (!onChangeBuild) return;
    const next = [...build.subEquipment] as BuildConfig['subEquipment'];
    next[idx] = { ...next[idx], ...patch };
    const firstSuit = next[0]?.suitId ?? null;
    const allSame = firstSuit !== null && next.every((s) => s.suitId === firstSuit);
    onChangeBuild({
      subEquipment: next,
      suitId: allSame ? firstSuit : build.suitId,
    });
  };

  const handleSetAllSubSuit = (suitId: number | null) => {
    if (!onChangeBuild) return;
    const next = build.subEquipment.map((s) => ({
      ...s,
      suitId,
    })) as BuildConfig['subEquipment'];
    onChangeBuild({ subEquipment: next, suitId });
  };

  const handleUpdateCatalystSlot = (
    idx: number,
    patch: Partial<{ catalystId: number | null; active: boolean }>
  ) => {
    if (!onChangeBuild) return;
    const base: [
      NonNullable<BuildConfig['catalysts']>[0],
      NonNullable<BuildConfig['catalysts']>[1],
      NonNullable<BuildConfig['catalysts']>[2]
    ] = [
      build.catalysts?.[0] ?? { catalystId: null, active: true },
      build.catalysts?.[1] ?? { catalystId: null, active: true },
      build.catalysts?.[2] ?? { catalystId: null, active: true },
    ];
    base[idx] = { ...base[idx], ...patch };
    onChangeBuild({ catalysts: base });
  };

  // Render high-res 1400×820 PNG onto offscreen canvas whenever inputs change
  useEffect(() => {
    let cancelled = false;
    const renderCard = async () => {
      setRendering(true);
      const canvas = canvasRef.current || document.createElement('canvas');
      canvasRef.current = canvas;
      canvas.width = CARD_W;
      canvas.height = CARD_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const suitMap = new Map(suits.map((s) => [s.id, s]));
      const enchantMap = new Map(enchants.map((e) => [e.id, e]));
      const catMap = new Map(catalysts.map((c) => [c.id, c]));
      const activeCats = (build.catalysts || [])
        .map((sl) => (sl.catalystId ? { slot: sl, def: catMap.get(sl.catalystId) ?? null } : null))
        .filter(
          (x): x is { slot: NonNullable<BuildConfig['catalysts']>[number]; def: CatalystDef } =>
            !!x?.def
        );

      const branchSkills = BRANCH_TREE_CONFIG.map((bc) =>
        character.skills.find((s) => s.type === bc.skillType) ?? null
      );

      // Preload all images in parallel
      const [portraitImg, elemImg, motiveImg, epiphanyImg, ...extraImgs] = await Promise.all([
        loadImg(customArt?.url || character.illustration || character.bustIcon || character.headIcon),
        loadImg(character.elementIcon),
        loadImg(motive?.icon),
        loadImg(epiphany?.icon),
        ...branchSkills.map((sk) => loadImg(sk?.icon)),
        ...build.subEquipment.map((slot) => {
          const s = slot.suitId ? suitMap.get(slot.suitId) : null;
          return loadImg(s?.icon);
        }),
        ...activeCats.map((c) => loadImg(c.def.icon)),
      ]);
      if (cancelled) return;

      const skillImgs = extraImgs.slice(0, 5);
      const subImgs = extraImgs.slice(5, 9);
      const catImgs = extraImgs.slice(9);

      const accent =
        DESIGN_ELEMENT_COLORS[character.elementKey] || character.elementColor || '#e6c88a';

      // ---- 1. BACKGROUND ----
      const bgGrad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
      bgGrad.addColorStop(0, '#090b11');
      bgGrad.addColorStop(0.55, '#0e1320');
      bgGrad.addColorStop(1, '#080a10');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, CARD_W, CARD_H);

      // Element radial glow behind left portrait
      const glow = ctx.createRadialGradient(220, 320, 40, 220, 360, 420);
      glow.addColorStop(0, `${accent}30`);
      glow.addColorStop(0.55, `${accent}0e`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 700, CARD_H);

      // Subtle top-right gold accent glow
      const goldGlow = ctx.createRadialGradient(CARD_W - 160, 100, 10, CARD_W - 160, 120, 380);
      goldGlow.addColorStop(0, 'rgba(212, 175, 104, 0.14)');
      goldGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = goldGlow;
      ctx.fillRect(700, 0, 700, 450);

      // Outer sleek frame (STRICTLY NO FOOTER / NO WATERMARK!)
      ctx.strokeStyle = 'rgba(212, 175, 104, 0.35)';
      ctx.lineWidth = 2;
      roundRect(ctx, 10, 10, CARD_W - 20, CARD_H - 20, 22);
      ctx.stroke();

      const drawCardBox = (
        x: number,
        y: number,
        w: number,
        h: number,
        border = 'rgba(255,255,255,0.10)'
      ) => {
        roundRect(ctx, x, y, w, h, 16);
        ctx.fillStyle = 'rgba(13, 17, 28, 0.86)';
        ctx.fill();
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      };

      // ---- 2. LEFT COLUMN: PORTRAIT & CLEAN CHARACTER IDENTITY (x=28..412, y=28..792) ----
      const L_X = 28,
        L_Y = 28,
        L_W = 384,
        L_H = CARD_H - 56;
      drawCardBox(L_X, L_Y, L_W, L_H, rarityBorder(character.rarity));

      ctx.save();
      roundRect(ctx, L_X + 1, L_Y + 1, L_W - 2, L_H - 2, 15);
      ctx.clip();

      if (portraitImg) {
        if (customArt) {
          drawCoverImage(
            ctx,
            portraitImg,
            L_X,
            L_Y,
            L_W,
            L_H,
            0.35,
            customArt.panX,
            customArt.panY,
            customArt.zoom
          );
        } else {
          drawCoverImage(ctx, portraitImg, L_X, L_Y, L_W, L_H - 90, 0.12);
        }
      }

      // Smooth dark gradient over lower portion of portrait for crisp text readability
      const fade = ctx.createLinearGradient(0, L_Y + 370, 0, L_Y + L_H);
      fade.addColorStop(0, 'rgba(9, 11, 17, 0)');
      fade.addColorStop(0.42, 'rgba(9, 11, 17, 0.86)');
      fade.addColorStop(0.68, 'rgba(9, 11, 17, 0.97)');
      fade.addColorStop(1, '#090b11');
      ctx.fillStyle = fade;
      ctx.fillRect(L_X, L_Y + 360, L_W, L_H - 360);

      // Optional user label chip (top-left, ONLY if provided — no Element pill cluttering portrait!)
      ctx.textBaseline = 'middle';
      if (playerLabel.trim()) {
        const lbl = fitText(ctx, playerLabel.trim(), 220);
        ctx.font = '600 12px "JetBrains Mono", monospace';
        const tw = ctx.measureText(lbl).width + 22;
        roundRect(ctx, L_X + 16, L_Y + 16, tw, 30, 9);
        ctx.fillStyle = 'rgba(9, 11, 17, 0.78)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(lbl, L_X + 27, L_Y + 31);
      }

      // Top-right Constellation badge (C0..C6)
      roundRect(ctx, L_X + L_W - 76, L_Y + 16, 60, 34, 10);
      ctx.fillStyle =
        build.constellationLevel > 0 ? 'rgba(212, 175, 104, 0.28)' : 'rgba(9, 11, 17, 0.78)';
      ctx.fill();
      ctx.strokeStyle = build.constellationLevel > 0 ? '#e6c88a' : 'rgba(255,255,255,0.20)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.font = '700 15px "JetBrains Mono", monospace';
      ctx.fillStyle = build.constellationLevel > 0 ? '#f3d99d' : '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.fillText(`C${build.constellationLevel}`, L_X + L_W - 46, L_Y + 33);
      ctx.textAlign = 'left';

      // Bottom Identity Stack: Stars -> Name -> Element Icon + Element Name BELOW Name -> Role/Title -> Chips
      const infoTop = L_Y + L_H - 188;
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.fillStyle = rarityColor(character.rarity);
      ctx.fillText('★'.repeat(character.rarity), L_X + 22, infoTop);

      ctx.font = '700 34px Georgia, "Times New Roman", serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(fitText(ctx, character.name, L_W - 44), L_X + 22, infoTop + 34);

      // Element icon + Element Name cleanly BELOW Character Name
      const elemRowY = infoTop + 66;
      if (elemImg) {
        ctx.drawImage(elemImg, L_X + 22, elemRowY - 10, 20, 20);
      }
      ctx.font = '700 14px Inter, system-ui, sans-serif';
      ctx.fillStyle = accent;
      const elemTextX = L_X + (elemImg ? 48 : 22);
      ctx.fillText(character.elementName, elemTextX, elemRowY);
      const elemTextW = ctx.measureText(character.elementName).width;

      ctx.font = '500 13px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      const roleSuffix = `  ·  ${character.identityName}${
        character.title ? ` · ${character.title}` : ''
      }`;
      ctx.fillText(
        fitText(ctx, roleSuffix, L_X + L_W - 22 - (elemTextX + elemTextW)),
        elemTextX + elemTextW,
        elemRowY
      );

      // Subtle divider line above chips
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(L_X + 22, infoTop + 92);
      ctx.lineTo(L_X + L_W - 22, infoTop + 92);
      ctx.stroke();

      // Level / Break / Method Nodes chips
      const unlockedNodes = enabledNodeIds.length;
      const metaChips = [
        { k: 'LEVEL', v: `${build.charLevel} / ${charLevelCap}`, c: '#f3d99d' },
        { k: 'BREAK', v: `B${effectiveCharBreak}`, c: '#e2e8f0' },
        { k: 'METHODS', v: `${unlockedNodes}/${character.talentNodeCount}`, c: '#7dd3fc' },
      ];
      const chipW = (L_W - 60) / 3;
      metaChips.forEach((ch, idx) => {
        const cx = L_X + 22 + idx * (chipW + 8);
        const cy = infoTop + 108;
        roundRect(ctx, cx, cy, chipW, 56, 10);
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.stroke();
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(ch.k, cx + 12, cy + 19);
        ctx.font = '700 16px "JetBrains Mono", monospace';
        ctx.fillStyle = ch.c;
        ctx.fillText(ch.v, cx + 12, cy + 40);
      });

      ctx.restore();

      // ---- 3. CENTER COLUMN: CALCULATED ATTRIBUTES + 5-BRANCH CHARACTER METHODS TREE ----
      const C_X = 432,
        C_W = 452;
      const STATS_H = 382;
      drawCardBox(C_X, 28, C_W, STATS_H, 'rgba(212, 175, 104, 0.30)');

      ctx.textBaseline = 'middle';
      ctx.font = '700 12.5px Georgia, serif';
      ctx.fillStyle = '#e6c88a';
      ctx.fillText('CALCULATED ATTRIBUTES', C_X + 22, 56);
      ctx.textAlign = 'right';
      ctx.font = '600 10.5px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#64748b';
      ctx.fillText('Character Sheet (Out-of-Combat)', C_X + C_W - 22, 56);
      ctx.textAlign = 'left';

      const elemDmgTotal = (stats.elementDmg[character.elementKey] ?? 0) + stats.allElemDmg;
      const statRows: {
        label: string;
        value: string;
        sub?: string;
        color: string;
        icon?: HTMLImageElement | null;
      }[] = [
        {
          label: 'HP',
          value: Math.round(stats.finalHp).toLocaleString(),
          sub: `${Math.round(stats.totalBaseHp).toLocaleString()} + ${Math.round(
            stats.finalHp - stats.totalBaseHp
          ).toLocaleString()}`,
          color: '#34d399',
        },
        {
          label: 'ATK',
          value: Math.round(stats.finalAtk).toLocaleString(),
          sub: `${Math.round(stats.totalBaseAtk).toLocaleString()} + ${Math.round(
            stats.finalAtk - stats.totalBaseAtk
          ).toLocaleString()}`,
          color: '#f3d99d',
        },
        {
          label: 'DEF',
          value: Math.round(stats.finalDef).toLocaleString(),
          sub: `${Math.round(stats.totalBaseDef).toLocaleString()} + ${Math.round(
            stats.finalDef - stats.totalBaseDef
          ).toLocaleString()}`,
          color: '#93c5fd',
        },
        {
          label: 'CRIT Rate',
          value: `${(stats.critRate * 100).toFixed(1)}%`,
          color: '#fbbf24',
        },
        {
          label: 'CRIT DMG',
          value: `${(stats.critDmg * 100).toFixed(1)}%`,
          color: '#f472b6',
        },
        {
          label: 'Resonance CRIT',
          value: `${(stats.abnCritRate * 100).toFixed(1)}%`,
          color: '#c084fc',
        },
        {
          label: 'Resonance CRIT DMG',
          value: `${(stats.abnCritDmg * 100).toFixed(1)}%`,
          color: '#a78bfa',
        },
        {
          label: `${character.elementName} DMG Bonus`,
          value: `${(elemDmgTotal * 100).toFixed(1)}%`,
          color: accent,
          icon: elemImg,
        },
      ];

      const rowStep = 41;
      statRows.forEach((row, i) => {
        const ry = 74 + i * rowStep;
        if (i % 2 === 0) {
          roundRect(ctx, C_X + 14, ry - 2, C_W - 28, rowStep - 5, 8);
          ctx.fillStyle = 'rgba(255,255,255,0.038)';
          ctx.fill();
        }
        const textCenterY = ry + (rowStep - 5) * 0.48;
        if (row.icon) {
          ctx.drawImage(row.icon, C_X + 24, textCenterY - 8, 16, 16);
        }
        ctx.font = '600 13.5px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(row.label, C_X + (row.icon ? 46 : 24), textCenterY);

        ctx.textAlign = 'right';
        ctx.font = '700 16px "JetBrains Mono", monospace';
        ctx.fillStyle = row.color;
        ctx.fillText(
          row.value,
          C_X + C_W - 24,
          row.sub ? ry + (rowStep - 5) * 0.34 : textCenterY
        );

        if (row.sub) {
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#64748b';
          ctx.fillText(row.sub, C_X + C_W - 24, ry + (rowStep - 5) * 0.78);
        }
        ctx.textAlign = 'left';
      });

      // ---- 3B. BOTTOM CENTER: VISUAL 5-BRANCH CHARACTER METHODS TREE (y=426..792, H=366) ----
      const MT_Y = 426,
        MT_H = CARD_H - 28 - MT_Y;
      drawCardBox(C_X, MT_Y, C_W, MT_H, 'rgba(212, 175, 104, 0.32)');

      ctx.font = '700 12px Georgia, serif';
      ctx.fillStyle = '#e6c88a';
      ctx.fillText('CHARACTER METHODS & SKILLS', C_X + 20, MT_Y + 26);
      ctx.textAlign = 'right';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(
        `${enabledNodeIds.length}/${character.talentNodeCount} Nodes · Passive ${
          build.includePassiveSkill ? '1/1' : '0/1'
        }`,
        C_X + C_W - 20,
        MT_Y + 26
      );
      ctx.textAlign = 'left';

      // Subtle decorative arc behind the 5 skill circles (echoing the in-game astrolabe dial)
      ctx.save();
      roundRect(ctx, C_X + 1, MT_Y + 1, C_W - 2, MT_H - 2, 15);
      ctx.clip();
      ctx.strokeStyle = 'rgba(212, 175, 104, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(C_X + C_W / 2, MT_Y + MT_H + 220, 320, Math.PI * 1.18, Math.PI * 1.82);
      ctx.stroke();
      ctx.restore();

      const enabledSet = new Set(enabledNodeIds);
      const colStep = (C_W - 36) / 5;
      const skillCircleY = MT_Y + MT_H - 72;
      const nodeGapY = 62;

      BRANCH_TREE_CONFIG.forEach((bc, bIdx) => {
        const cx = C_X + 18 + colStep * (bIdx + 0.5);
        const skill = branchSkills[bIdx];
        const skImg = skillImgs[bIdx];
        const isPassive = bc.branch === 5;
        const nodes = (character.talentNodes || [])
          .filter((n) => n.branch === bc.branch)
          .sort((a, b) => a.tier - b.tier); // Tier 1 (bottom) -> Tier 3 (top)

        // Draw connecting stem segments first (behind circles)
        nodes.forEach((node, nIdx) => {
          const ny = skillCircleY - 64 - nIdx * nodeGapY;
          const prevY = nIdx === 0 ? skillCircleY - 26 : ny + nodeGapY;
          const active = enabledSet.has(node.nodeId);
          ctx.beginPath();
          ctx.moveTo(cx, prevY);
          ctx.lineTo(cx, ny + 19);
          ctx.strokeStyle = active ? 'rgba(243, 217, 157, 0.85)' : 'rgba(100, 116, 139, 0.35)';
          ctx.lineWidth = active ? 2.5 : 1.5;
          ctx.stroke();
        });

        // Draw stat nodes (Tier 1..3)
        nodes.forEach((node, nIdx) => {
          const ny = skillCircleY - 64 - nIdx * nodeGapY;
          const active = enabledSet.has(node.nodeId);
          const nr = 20;

          if (active) {
            const aura = ctx.createRadialGradient(cx, ny, 4, cx, ny, nr + 9);
            aura.addColorStop(0, 'rgba(243, 217, 157, 0.38)');
            aura.addColorStop(1, 'rgba(243, 217, 157, 0)');
            ctx.fillStyle = aura;
            ctx.beginPath();
            ctx.arc(cx, ny, nr + 9, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.beginPath();
          ctx.arc(cx, ny, nr, 0, Math.PI * 2);
          ctx.fillStyle = active ? '#1b2030' : '#0b0f18';
          ctx.fill();
          ctx.strokeStyle = active ? '#f3d99d' : 'rgba(100, 116, 139, 0.45)';
          ctx.lineWidth = active ? 2 : 1.25;
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.font = '700 9.5px "JetBrains Mono", monospace';
          ctx.fillStyle = active ? '#f8fafc' : '#64748b';
          ctx.fillText(shortStatBadge(node.attr), cx, ny - 4.5);

          ctx.font = '600 8.5px "JetBrains Mono", monospace';
          ctx.fillStyle = active ? '#f3d99d' : '#475569';
          const pctStr = `+${(node.value / 100).toFixed(1).replace(/\.0$/, '')}%`;
          ctx.fillText(pctStr, cx, ny + 8);
        });

        // Draw bottom Skill Icon Circle
        const sr = 26;
        const skillActive = isPassive ? build.includePassiveSkill : true;
        const baseLv = skill ? skillLevels[skill.id] ?? 1 : 1;
        const bonusLv = isPassive ? 0 : stats.bonusSkillLevels?.[bc.skillType] ?? 0;
        const effLv = baseLv + bonusLv;
        const maxCap = 10 + bonusLv;

        if (skillActive) {
          const skAura = ctx.createRadialGradient(cx, skillCircleY, 6, cx, skillCircleY, sr + 8);
          skAura.addColorStop(0, 'rgba(230, 200, 138, 0.30)');
          skAura.addColorStop(1, 'rgba(230, 200, 138, 0)');
          ctx.fillStyle = skAura;
          ctx.beginPath();
          ctx.arc(cx, skillCircleY, sr + 8, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(cx, skillCircleY, sr, 0, Math.PI * 2);
        ctx.fillStyle = skillActive ? '#151b2b' : '#0b0e16';
        ctx.fill();
        ctx.strokeStyle = skillActive
          ? bonusLv > 0
            ? '#f3d99d'
            : 'rgba(212, 175, 104, 0.78)'
          : 'rgba(100, 116, 139, 0.40)';
        ctx.lineWidth = skillActive ? 2 : 1.25;
        ctx.stroke();

        if (skImg) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, skillCircleY, sr - 3, 0, Math.PI * 2);
          ctx.clip();
          if (!skillActive) ctx.globalAlpha = 0.35;
          ctx.drawImage(skImg, cx - (sr - 4), skillCircleY - (sr - 4), (sr - 4) * 2, (sr - 4) * 2);
          ctx.restore();
        } else {
          ctx.textAlign = 'center';
          ctx.font = '700 10px Inter, system-ui, sans-serif';
          ctx.fillStyle = skillActive ? '#f3d99d' : '#64748b';
          ctx.fillText(bc.short.slice(0, 3), cx, skillCircleY);
        }

        // Level pill below skill circle (e.g. 8/13, 7/12, 1/1)
        const pillW = 54,
          pillH = 19;
        const pillX = cx - pillW / 2;
        const pillY = skillCircleY + sr + 6;
        roundRect(ctx, pillX, pillY, pillW, pillH, 9);
        ctx.fillStyle = skillActive
          ? bonusLv > 0
            ? 'rgba(212, 175, 104, 0.25)'
            : 'rgba(255, 255, 255, 0.08)'
          : 'rgba(255, 255, 255, 0.03)';
        ctx.fill();
        ctx.strokeStyle = skillActive
          ? bonusLv > 0
            ? 'rgba(243, 217, 157, 0.72)'
            : 'rgba(255, 255, 255, 0.18)'
          : 'rgba(100, 116, 139, 0.28)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.font = '700 10.5px "JetBrains Mono", monospace';
        ctx.fillStyle = !skillActive ? '#64748b' : bonusLv > 0 ? '#f3d99d' : '#f8fafc';
        ctx.fillText(isPassive ? (build.includePassiveSkill ? '1/1' : '0/1') : `${effLv}/${maxCap}`, cx, pillY + pillH / 2);

        // Tiny branch label
        ctx.font = '600 8.5px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(bc.short, cx, pillY + pillH + 10);
      });
      ctx.textAlign = 'left';

      // ---- 4. RIGHT COLUMN: MOTIVE, EPIPHANY, SUB-EQUIPMENT & CATALYSTS (x=904..1372) ----
      const R_X = 904,
        R_W = CARD_W - 28 - R_X;

      // 4A. MOTIVE (Weapon)
      drawCardBox(
        R_X,
        28,
        R_W,
        134,
        motive ? rarityBorder(motive.rarity) : 'rgba(255,255,255,0.10)'
      );
      ctx.font = '700 11px Georgia, serif';
      ctx.fillStyle = '#e6c88a';
      ctx.fillText('MOTIVE', R_X + 18, 50);

      if (motive) {
        roundRect(ctx, R_X + 18, 64, 78, 78, 12);
        ctx.fillStyle = '#090b10';
        ctx.fill();
        ctx.strokeStyle = rarityBorder(motive.rarity);
        ctx.stroke();
        if (motiveImg) {
          ctx.save();
          roundRect(ctx, R_X + 19, 65, 76, 76, 11);
          ctx.clip();
          drawCoverImage(ctx, motiveImg, R_X + 19, 65, 76, 76, 0.5);
          ctx.restore();
        }
        ctx.font = '700 17px Inter, system-ui, sans-serif';
        ctx.fillStyle = rarityColor(motive.rarity);
        ctx.fillText(fitText(ctx, motive.name, R_W - 128), R_X + 110, 82);

        ctx.font = '600 12px "JetBrains Mono", monospace';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(
          `${'★'.repeat(motive.rarity)}  ·  Lv.${build.motiveLevel} (B${build.motiveBreak})  ·  R${build.motiveRefine}`,
          R_X + 110,
          106
        );

        const subLabel = STAT_LABELS[motive.subStatType] ?? motive.subStatType;
        ctx.font = '600 12px "JetBrains Mono", monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(
          `Base ATK +${Math.round(stats.motiveBaseAtk)}  ·  ${subLabel} ${formatRawStatValue(
            motive.subStatType,
            motive.subStatValue
          )}`,
          R_X + 110,
          130
        );
      } else {
        ctx.font = '500 13px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#64748b';
        ctx.fillText('No Motive Equipped', R_X + 18, 98);
      }

      // 4B. EPIPHANY + ENDING EFFECTS (FIXED PERMYRIAD & 0-INDEXED FACTORS!)
      const EP_Y = 178,
        EP_H = 258;
      drawCardBox(
        R_X,
        EP_Y,
        R_W,
        EP_H,
        epiphany ? rarityBorder(build.epiphanyRarity) : 'rgba(255,255,255,0.10)'
      );
      ctx.font = '700 11px Georgia, serif';
      ctx.fillStyle = '#e6c88a';
      ctx.fillText('EPIPHANY & ENDING EFFECTS', R_X + 18, EP_Y + 22);

      if (epiphany) {
        roundRect(ctx, R_X + 18, EP_Y + 38, 66, 66, 12);
        ctx.fillStyle = '#090b10';
        ctx.fill();
        ctx.strokeStyle = rarityBorder(build.epiphanyRarity);
        ctx.stroke();
        if (epiphanyImg) {
          ctx.save();
          roundRect(ctx, R_X + 19, EP_Y + 39, 64, 64, 11);
          ctx.clip();
          drawCoverImage(ctx, epiphanyImg, R_X + 19, EP_Y + 39, 64, 64, 0.5);
          ctx.restore();
        }
        ctx.font = '700 16px Inter, system-ui, sans-serif';
        ctx.fillStyle = rarityColor(build.epiphanyRarity);
        ctx.fillText(fitText(ctx, epiphany.name, R_W - 116), R_X + 98, EP_Y + 56);

        const epStats = formatEpiphanySubStat(
          epiphany,
          build.epiphanyRarity,
          build.epiphanySubRefine
        );
        ctx.font = '600 11.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(
          `${'★'.repeat(build.epiphanyRarity)}  ·  Refinement R${build.epiphanySubRefine}`,
          R_X + 98,
          EP_Y + 78
        );
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(
          fitText(
            ctx,
            `${epStats.mainLabel} ${epStats.mainVal} · ${epStats.subLabel} ${epStats.subVal}`,
            R_W - 116
          ),
          R_X + 98,
          EP_Y + 98
        );

        // 4 Ending Effect rows
        const eeSlots = build.endingEffects || [];
        for (let i = 0; i < 4; i++) {
          const sl = eeSlots[i];
          const ey = EP_Y + 118 + i * 31;
          roundRect(ctx, R_X + 18, ey, R_W - 36, 26, 7);
          ctx.fillStyle = 'rgba(255,255,255,0.035)';
          ctx.fill();

          const ench = sl?.enchantId ? enchantMap.get(sl.enchantId) : null;
          if (!ench) {
            ctx.font = '500 11px Inter, system-ui, sans-serif';
            ctx.fillStyle = '#475569';
            ctx.fillText(`Ending Slot ${i + 1} — Empty`, R_X + 28, ey + 13);
          } else {
            const eff = formatEndingEffect(ench, sl.pips);

            ctx.font = '600 11.5px Inter, system-ui, sans-serif';
            ctx.fillStyle = '#e2e8f0';
            ctx.fillText(fitText(ctx, eff.label, 215), R_X + 28, ey + 13);

            // Draw pips (3 for Skill Lv, 5 for Stat)
            const pipStartX = R_X + R_W - 172;
            for (let p = 0; p < eff.maxPips; p++) {
              const px = pipStartX + p * 14;
              roundRect(ctx, px, ey + 7, 10, 12, 3);
              ctx.fillStyle = p < eff.pips ? '#f3d99d' : 'rgba(255,255,255,0.10)';
              ctx.fill();
            }

            ctx.textAlign = 'right';
            ctx.font = '700 11.5px "JetBrains Mono", monospace';
            ctx.fillStyle = '#34d399';
            ctx.fillText(eff.valStr, R_X + R_W - 28, ey + 13);
            ctx.textAlign = 'left';
          }
        }
      } else {
        ctx.font = '500 13px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#64748b';
        ctx.fillText('No Epiphany Equipped', R_X + 18, EP_Y + 72);
      }

      // 4C. SUB-EQUIPMENT (4-Piece Suit Grid)
      const SE_Y = 452,
        SE_H = 196;
      drawCardBox(R_X, SE_Y, R_W, SE_H, 'rgba(167, 139, 250, 0.28)');
      ctx.font = '700 11px Georgia, serif';
      ctx.fillStyle = '#e6c88a';
      ctx.fillText('SUB-EQUIPMENT SUIT', R_X + 18, SE_Y + 22);

      const suitCounts = new Map<number, number>();
      build.subEquipment.forEach((sl) => {
        if (sl.suitId) suitCounts.set(sl.suitId, (suitCounts.get(sl.suitId) ?? 0) + 1);
      });
      const activeSetBadges: string[] = [];
      suitCounts.forEach((cnt, sid) => {
        if (cnt >= 2) {
          const s = suitMap.get(sid);
          if (s) activeSetBadges.push(`${cnt}pc ${s.name}`);
        }
      });
      if (activeSetBadges.length > 0) {
        ctx.textAlign = 'right';
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#c4b5fd';
        ctx.fillText(fitText(ctx, activeSetBadges.join(' · '), 260), R_X + R_W - 18, SE_Y + 22);
        ctx.textAlign = 'left';
      }

      const cellW = (R_W - 46) / 2;
      build.subEquipment.forEach((sl, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const sx = R_X + 18 + col * (cellW + 10);
        const sy = SE_Y + 38 + row * 74;
        const suit = sl.suitId ? suitMap.get(sl.suitId) : null;
        roundRect(ctx, sx, sy, cellW, 66, 10);
        ctx.fillStyle = 'rgba(255,255,255,0.035)';
        ctx.fill();
        ctx.strokeStyle = suit ? rarityBorder(sl.rarity) : 'rgba(255,255,255,0.08)';
        ctx.stroke();

        const simg = subImgs[idx];
        if (simg) {
          ctx.drawImage(simg, sx + 8, sy + 9, 48, 48);
        } else {
          roundRect(ctx, sx + 8, sy + 9, 48, 48, 8);
          ctx.fillStyle = 'rgba(255,255,255,0.04)';
          ctx.fill();
        }

        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(SUB_SLOT_LABELS[idx], sx + 64, sy + 18);

        ctx.font = '700 12px Inter, system-ui, sans-serif';
        ctx.fillStyle = suit ? rarityColor(sl.rarity) : '#475569';
        ctx.fillText(fitText(ctx, suit ? suit.name : 'Empty', cellW - 74), sx + 64, sy + 36);

        if (suit) {
          ctx.font = '600 11px "JetBrains Mono", monospace';
          ctx.fillStyle = '#cbd5e1';
          ctx.fillText(`${sl.rarity}★ · Lv.${sl.level} · R${sl.refine}`, sx + 64, sy + 54);
        }
      });

      // 4D. REACTOR CATALYSTS (Bottom Right — Ends cleanly at y=792, NO footer!)
      const CT_Y = 664,
        CT_H = CARD_H - 28 - CT_Y;
      drawCardBox(R_X, CT_Y, R_W, CT_H, 'rgba(212, 175, 104, 0.25)');
      const rCost = getCharacterReactorCost(build.catalysts);
      ctx.font = '700 11px Georgia, serif';
      ctx.fillStyle = '#e6c88a';
      ctx.fillText('REACTOR CATALYSTS', R_X + 18, CT_Y + 22);
      ctx.textAlign = 'right';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`Cost ${rCost} / 14`, R_X + R_W - 18, CT_Y + 22);
      ctx.textAlign = 'left';

      const catW = (R_W - 52) / 3;
      for (let i = 0; i < 3; i++) {
        const cx = R_X + 18 + i * (catW + 8);
        const cy = CT_Y + 38;
        const sl = build.catalysts?.[i];
        const def = sl?.catalystId ? catMap.get(sl.catalystId) ?? null : null;
        roundRect(ctx, cx, cy, catW, 74, 10);
        ctx.fillStyle = def ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.02)';
        ctx.fill();
        ctx.strokeStyle = def ? `${def.color}77` : 'rgba(255,255,255,0.07)';
        ctx.stroke();

        if (def) {
          const imgIdx = activeCats.findIndex((x) => x.def.id === def.id);
          const cimg = imgIdx >= 0 ? catImgs[imgIdx] : null;
          if (cimg) {
            ctx.drawImage(cimg, cx + 8, cy + 17, 40, 40);
          }
          ctx.font = '700 11.5px Inter, system-ui, sans-serif';
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(fitText(ctx, def.name, catW - 56), cx + 54, cy + 30);
          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.fillStyle = sl?.active ? '#34d399' : '#64748b';
          ctx.fillText(sl?.active ? 'Active' : 'Inactive', cx + 54, cy + 50);
        } else {
          ctx.textAlign = 'center';
          ctx.font = '500 11px Inter, system-ui, sans-serif';
          ctx.fillStyle = '#475569';
          ctx.fillText(`Slot ${i + 1} · Empty`, cx + catW / 2, cy + 39);
          ctx.textAlign = 'left';
        }
      }

      setPreviewUrl(canvas.toDataURL('image/png'));
      setRendering(false);
    };

    void renderCard();
    return () => {
      cancelled = true;
    };
  }, [
    character,
    build,
    effectiveCharBreak,
    charLevelCap,
    enabledNodeIds,
    stats,
    motive,
    epiphany,
    enchants,
    suits,
    catalysts,
    skillLevels,
    playerLabel,
    customArt,
  ]);

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement('a');
    a.href = previewUrl;
    const slug = character.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `sp-build-${slug}-lv${build.charLevel}.png`;
    a.click();
  };

  const handleCopyImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      handleDownload();
    }
  };

  const rCost = getCharacterReactorCost(build.catalysts);

  const content = (
    <div
      className={
        inline
          ? 'space-y-4'
          : 'sp-panel rounded-2xl border border-[#d4af68]/45 max-w-6xl w-full max-h-[92vh] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-2xl'
      }
      onClick={(e) => e.stopPropagation()}
    >
      {/* Inline Character Switcher Strip */}
      {inline && characters && onSelectCharacter && (
        <section className="sp-panel rounded-2xl p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-[11px] font-display font-bold uppercase tracking-wider text-[#e6c88a]">
              Build Card Studio — Pick Character &amp; Customize Live
            </span>
            <span className="text-[11px] text-slate-400">
              Active: <strong className="text-white">{character.name}</strong> (Lv.{build.charLevel} · C{build.constellationLevel})
            </span>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {characters.map((c) => {
              const active = c.id === character.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectCharacter(c.id)}
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border shrink-0 transition ${
                    active
                      ? c.rarity === 5
                        ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                        : 'bg-purple-500/22 border-purple-400/60 text-purple-200'
                      : 'bg-[#0a0d14] border-white/10 text-slate-300 hover:bg-white/8'
                  }`}
                >
                  <img
                    src={`./${c.headIcon}`}
                    alt={c.name}
                    className="w-7 h-7 rounded-lg object-cover object-top bg-[#090b10] border border-white/15"
                  />
                  <div className="text-left">
                    <div className="text-xs font-semibold leading-tight">{c.name}</div>
                    <div className="text-[9.5px] font-mono-num flex items-center gap-1">
                      <span className={c.rarity === 5 ? 'text-amber-300' : 'text-purple-300'}>
                        {c.rarity}★
                      </span>
                      {c.elementIcon && (
                        <img
                          src={`./${c.elementIcon}`}
                          alt={c.elementName}
                          className="w-3 h-3 object-contain"
                        />
                      )}
                      <span style={{ color: DESIGN_ELEMENT_COLORS[c.elementKey] || c.elementColor }}>
                        {c.elementName}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Main 2-Column Studio Grid: Editor Menu (Left) + Sticky Live PNG Preview (Right) */}
      <div className={inline && onChangeBuild ? 'grid grid-cols-1 xl:grid-cols-12 gap-4 items-start' : 'space-y-4'}>
        {/* LEFT COLUMN: SEPARATE BUILD CARD EDITOR MENU */}
        {inline && onChangeBuild && (
          <div className="xl:col-span-5 space-y-3">
            {/* 1. Core Level, Break, Manual Constellation & Optional Label */}
            <section className="sp-panel rounded-2xl p-3.5 space-y-3 border border-white/10">
              <div className="flex items-center justify-between">
                <h4 className="text-[11px] font-display font-bold uppercase tracking-wider text-[#e6c88a]">
                  Character &amp; Constellation
                </h4>
                <span className="text-[10.5px] text-slate-400">Synced with Calculator</span>
              </div>

              {/* Level + Valid Breakthrough Tier */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Level</span>
                    <span className="font-mono-num text-[#f3d99d] font-bold">
                      {build.charLevel} / {charLevelCap}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <NumericLevelInput
                      value={build.charLevel}
                      min={1}
                      max={80}
                      ariaLabel="Character level"
                      onCommit={(lv) => {
                        const brs = meta?.charLevelCurve
                          ? Array.from(
                              new Set(
                                meta.charLevelCurve
                                  .filter((r) => r.level === lv)
                                  .map((r) => r.breakLevel)
                              )
                            ).sort((a, b) => a - b)
                          : [];
                        onChangeBuild({
                          charLevel: lv,
                          charBreak: brs[0] ?? 0,
                        });
                      }}
                      className="sp-input w-16 px-2 py-1 text-xs font-mono-num text-center"
                    />
                    <div className="flex items-center gap-1 flex-wrap">
                      {[40, 60, 70, 80].map((lv) => (
                        <button
                          key={lv}
                          type="button"
                          onClick={() => {
                            const brs = meta?.charLevelCurve
                              ? Array.from(
                                  new Set(
                                    meta.charLevelCurve
                                      .filter((r) => r.level === lv)
                                      .map((r) => r.breakLevel)
                                  )
                                ).sort((a, b) => a - b)
                              : [];
                            onChangeBuild({
                              charLevel: lv,
                              charBreak: brs[0] ?? (lv >= 80 ? 6 : lv >= 70 ? 5 : lv >= 60 ? 4 : 2),
                            });
                          }}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num border transition ${
                            build.charLevel === lv
                              ? 'bg-[#d4af68]/25 border-[#d4af68]/60 text-[#f3d99d]'
                              : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                          }`}
                        >
                          {lv}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className="text-slate-400"
                      title="Breakthrough (diamonds above Level in-game). At cap levels like 60, choose 60/60 (before break) or 60/70 (after break)."
                    >
                      Breakthrough
                    </span>
                    <span className="font-mono-num text-white font-bold">
                      B{effectiveCharBreak} ({build.charLevel}/{charLevelCap})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {availableCharBreaks.map((b) => {
                      const cap = b >= 6 ? 80 : Math.max(build.charLevel, CHAR_BREAK_CAPS[b] ?? 80);
                      const isSel = effectiveCharBreak === b;
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => onChangeBuild({ charBreak: b })}
                          className={`flex-1 py-1 px-2 rounded-lg text-[10.5px] font-mono-num font-bold border transition ${
                            isSel
                              ? 'bg-[#d4af68]/25 border-[#d4af68]/65 text-[#f3d99d]'
                              : 'bg-[#0a0d14] border-white/10 text-slate-400 hover:text-white'
                          }`}
                        >
                          B{b} ({build.charLevel}/{cap})
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Manual Constellation C0 - C6 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Constellation (Manual)</span>
                  <span className="text-[10px] text-slate-500">
                    Sheet stats exclude in-combat procs
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {[0, 1, 2, 3, 4, 5, 6].map((cLv) => (
                    <button
                      key={cLv}
                      type="button"
                      onClick={() => onChangeBuild({ constellationLevel: cLv })}
                      className={`py-1.5 rounded-lg text-xs font-mono-num font-bold border transition ${
                        build.constellationLevel === cLv
                          ? 'bg-[#d4af68]/25 border-[#f3d99d] text-[#f3d99d] shadow-[0_0_10px_rgba(243,217,157,0.22)]'
                          : 'bg-[#0a0d14] border-white/10 text-slate-400 hover:text-white hover:border-white/25'
                      }`}
                    >
                      C{cLv}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Label / UID */}
              <div className="flex items-center gap-2 pt-0.5">
                <span className="text-[11px] text-slate-400 shrink-0">Optional Label / UID:</span>
                <input
                  type="text"
                  maxLength={24}
                  value={playerLabel}
                  onChange={(e) => setPlayerLabel(e.target.value)}
                  placeholder="Leave blank to hide on card"
                  className="sp-input px-2.5 py-1 text-xs flex-1"
                />
              </div>

              {/* Custom Character Art Upload (Local Only — defaults to standard art) */}
              <div className="pt-2 border-t border-white/8 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-[#e6c88a]" />
                      Custom Character Art
                      <span className="text-[9.5px] font-normal text-slate-400">(Local only)</span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Recommended: <span className="font-mono-num text-slate-300">768×1400 px</span> (~1:2 vertical portrait, min 600×1000 px, PNG/JPG/WebP).
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleUploadCustomArt}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-lg bg-[#d4af68]/20 hover:bg-[#d4af68]/32 text-[#f3d99d] border border-[#d4af68]/45 text-[11px] font-semibold transition"
                    >
                      {customArt ? 'Replace Image' : 'Upload Art'}
                    </button>
                    {customArt && (
                      <button
                        type="button"
                        onClick={handleResetCustomArt}
                        className="px-2 py-1 rounded-lg bg-white/6 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-white/10 text-[11px] transition"
                        title="Revert to default in-game character art"
                      >
                        Default Art
                      </button>
                    )}
                  </div>
                </div>

                {customArt && (
                  <div className="rounded-xl bg-[#090c14] border border-white/10 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="text-slate-300 flex items-center gap-1.5 truncate">
                        <Move className="w-3 h-3 text-[#e6c88a] shrink-0" />
                        <span className="truncate">{customArt.fileName}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCustomArtTransform({ panX: 0, panY: 0, zoom: 1 })}
                        className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-white shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset Fit
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[10px]">
                      <label className="space-y-0.5">
                        <div className="flex justify-between text-slate-400">
                          <span>Move X</span>
                          <span className="font-mono-num text-slate-200">{customArt.panX}%</span>
                        </div>
                        <input
                          type="range"
                          min={-100}
                          max={100}
                          value={customArt.panX}
                          onChange={(e) =>
                            updateCustomArtTransform({ panX: Number(e.target.value) })
                          }
                          className="w-full accent-[#d4af68]"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <div className="flex justify-between text-slate-400">
                          <span>Move Y</span>
                          <span className="font-mono-num text-slate-200">{customArt.panY}%</span>
                        </div>
                        <input
                          type="range"
                          min={-100}
                          max={100}
                          value={customArt.panY}
                          onChange={(e) =>
                            updateCustomArtTransform({ panY: Number(e.target.value) })
                          }
                          className="w-full accent-[#d4af68]"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <div className="flex justify-between text-slate-400">
                          <span>Zoom</span>
                          <span className="font-mono-num text-slate-200">
                            {Math.round(customArt.zoom * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={100}
                          max={250}
                          value={Math.round(customArt.zoom * 100)}
                          onChange={(e) =>
                            updateCustomArtTransform({ zoom: Number(e.target.value) / 100 })
                          }
                          className="w-full accent-[#d4af68]"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 2. Interactive 5-Branch Character Methods Tree */}
            <BuildCardMethodsTree
              character={character}
              enabledNodeIds={enabledNodeIds}
              skillLevels={skillLevels}
              bonusSkillLevels={stats.bonusSkillLevels}
              includePassive={build.includePassiveSkill}
              onToggleNode={handleToggleTalentNode}
              onSetAllNodes={handleSetAllTalentNodes}
              onChangeSkillLevel={(skId, lv) => onChangeSkillLevel?.(skId, lv)}
              onTogglePassive={() =>
                onChangeBuild({ includePassiveSkill: !build.includePassiveSkill })
              }
            />

            {/* 3. Tabbed Gear & Catalysts Editor */}
            <section className="sp-panel rounded-2xl p-3.5 space-y-3 border border-white/10">
              <div className="grid grid-cols-4 gap-1 bg-[#090c14] p-1 rounded-xl border border-white/10">
                {(
                  [
                    { id: 'motive', label: 'Motive', icon: Swords },
                    { id: 'epiphany', label: 'Epiphany', icon: Sparkles },
                    { id: 'sub', label: 'Sub-Equip', icon: Shield },
                    { id: 'catalysts', label: 'Catalysts', icon: Zap },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setGearTab(t.id)}
                      className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-semibold transition ${
                        gearTab === t.id
                          ? 'bg-[#d4af68]/22 text-[#f3d99d] border border-[#d4af68]/45'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* TAB: MOTIVE */}
              {gearTab === 'motive' && (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-400">
                      Equipped Motive ({character.identityName})
                    </span>
                    <label className="flex items-center gap-1.5 text-[10.5px] text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showAllMotives}
                        onChange={(e) => setShowAllMotives(e.target.checked)}
                        className="accent-[#d4af68]"
                      />
                      All roles
                    </label>
                  </div>

                  <IconDropdown
                    options={motiveOptions}
                    value={build.motiveId}
                    onChange={(val) => onChangeBuild({ motiveId: val })}
                    allowEmpty
                    emptyLabel="— No Motive Equipped —"
                    placeholder="Select Motive (Weapon)..."
                    searchPlaceholder="Search Motives by name, role, or stat..."
                    fallbackIcon={<Swords className="w-4 h-4 text-slate-500" />}
                  />

                  {motive && (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">Level</label>
                        <NumericLevelInput
                          value={build.motiveLevel}
                          min={1}
                          max={80}
                          ariaLabel="Motive level"
                          onCommit={(lv) => {
                            const brs = meta?.motiveLevelCurve
                              ? Array.from(
                                  new Set(
                                    meta.motiveLevelCurve
                                      .filter((r) => r.level === lv)
                                      .map((r) => r.breakLevel)
                                  )
                                ).sort((a, b) => a - b)
                              : [];
                            onChangeBuild({
                              motiveLevel: lv,
                              motiveBreak: brs[0] ?? 0,
                            });
                          }}
                          className="sp-input w-full px-2 py-1 text-xs font-mono-num text-center"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">Break</label>
                        <select
                          value={
                            availableMotiveBreaks.includes(build.motiveBreak)
                              ? build.motiveBreak
                              : availableMotiveBreaks[availableMotiveBreaks.length - 1] ?? 0
                          }
                          onChange={(e) => onChangeBuild({ motiveBreak: Number(e.target.value) })}
                          className="sp-input w-full px-2 py-1 text-xs font-mono-num"
                        >
                          {availableMotiveBreaks.map((b) => (
                            <option key={b} value={b}>
                              B{b} ({build.motiveLevel}/{Math.max(build.motiveLevel, MOTIVE_BREAK_CAPS[b] ?? 80)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-0.5">Refine</label>
                        <select
                          value={build.motiveRefine}
                          onChange={(e) => onChangeBuild({ motiveRefine: Number(e.target.value) })}
                          className="sp-input w-full px-2 py-1 text-xs font-mono-num"
                        >
                          {[1, 2, 3, 4, 5].map((r) => (
                            <option key={r} value={r}>
                              R{r}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB: EPIPHANY & ENDING EFFECTS */}
              {gearTab === 'epiphany' && (
                <div className="space-y-2.5 text-xs">
                  <IconDropdown
                    options={epiphanyOptions}
                    value={build.epiphanyId}
                    onChange={(val) => onChangeBuild({ epiphanyId: val })}
                    allowEmpty
                    emptyLabel="— No Epiphany Equipped —"
                    placeholder="Select Epiphany (Main Equipment)..."
                    searchPlaceholder="Search Epiphanies by name or stat..."
                    fallbackIcon={<Sparkles className="w-4 h-4 text-slate-500" />}
                  />

                  {epiphany && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-0.5">Rarity</label>
                          <div className="grid grid-cols-5 gap-1">
                            {[1, 2, 3, 4, 5].map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => onChangeBuild({ epiphanyRarity: r })}
                                className={`py-1 rounded text-[10.5px] font-mono-num font-bold border ${
                                  build.epiphanyRarity === r
                                    ? 'bg-[#d4af68]/25 border-[#d4af68] text-[#f3d99d]'
                                    : 'bg-[#0a0d14] border-white/10 text-slate-400'
                                }`}
                              >
                                {r}★
                              </button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-0.5">
                            Refinement
                          </label>
                          <div className="grid grid-cols-6 gap-1">
                            {[0, 1, 2, 3, 4, 5].map((rf) => (
                              <button
                                key={rf}
                                type="button"
                                onClick={() => onChangeBuild({ epiphanySubRefine: rf })}
                                className={`py-1 rounded text-[10.5px] font-mono-num font-bold border ${
                                  build.epiphanySubRefine === rf
                                    ? 'bg-[#d4af68]/25 border-[#d4af68] text-[#f3d99d]'
                                    : 'bg-[#0a0d14] border-white/10 text-slate-400'
                                }`}
                              >
                                R{rf}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* 4 Ending Effects with clickable pips */}
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                          Ending Effects (4 Slots)
                        </div>
                        {[0, 1, 2, 3].map((idx) => {
                          const sl = build.endingEffects?.[idx] ?? { enchantId: null, pips: 1 };
                          const ench = sl.enchantId
                            ? enchants.find((e) => e.id === sl.enchantId) ?? null
                            : null;
                          const eff = ench ? formatEndingEffect(ench, sl.pips) : null;
                          return (
                            <div
                              key={idx}
                              className="flex items-center gap-1.5 bg-[#090c14] border border-white/8 rounded-lg px-2 py-1.5"
                            >
                              <select
                                value={sl.enchantId ?? ''}
                                onChange={(e) =>
                                  handleUpdateEndingEffect(
                                    idx,
                                    e.target.value ? Number(e.target.value) : null
                                  )
                                }
                                className="bg-transparent text-[11px] text-slate-200 outline-none flex-1 min-w-0"
                              >
                                <option value="" className="bg-[#0d111a]">
                                  Slot {idx + 1} — Empty
                                </option>
                                {enchants.map((en) => (
                                  <option key={en.id} value={en.id} className="bg-[#0d111a]">
                                    {en.kind === 'skillLevel'
                                      ? en.attr
                                      : STAT_LABELS[en.attr] ?? en.attr}
                                  </option>
                                ))}
                              </select>
                              {ench && eff && (
                                <>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    {Array.from({ length: eff.maxPips }, (_, p) => p + 1).map(
                                      (pipVal) => (
                                        <button
                                          key={pipVal}
                                          type="button"
                                          onClick={() =>
                                            handleUpdateEndingEffect(idx, ench.id, pipVal)
                                          }
                                          title={`Set to ${pipVal}/${eff.maxPips} pips`}
                                          className={`w-3.5 h-4 rounded-sm transition ${
                                            pipVal <= eff.pips
                                              ? 'bg-[#f3d99d]'
                                              : 'bg-white/12 hover:bg-white/25'
                                          }`}
                                        />
                                      )
                                    )}
                                  </div>
                                  <span className="font-mono-num text-[10.5px] font-bold text-emerald-300 w-14 text-right shrink-0">
                                    {eff.valStr}
                                  </span>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB: SUB-EQUIPMENT */}
              {gearTab === 'sub' && (
                <div className="space-y-2.5 text-xs">
                  <div className="space-y-1">
                    <span className="text-[10.5px] text-slate-400 block">
                      Quick-Equip Full 4pc Suit
                    </span>
                    <IconDropdown
                      options={suitOptions}
                      value={activeFourPcSuitId}
                      onChange={(val) => handleSetAllSubSuit(val)}
                      allowEmpty
                      emptyLabel="— Clear All 4 Slots —"
                      placeholder="Apply Suit to All 4 Slots…"
                      searchPlaceholder="Search 4pc suits..."
                      fallbackIcon={<Shield className="w-4 h-4 text-slate-500" />}
                    />
                  </div>

                  <div className="space-y-2">
                    {build.subEquipment.map((sl, idx) => {
                      const slotId = idx + 1;
                      return (
                        <div
                          key={idx}
                          className="bg-[#090c14] border border-white/8 rounded-xl p-2 space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-[10.5px]">
                            <span className="font-mono-num font-semibold text-slate-300">
                              {SUB_SLOT_LABELS[idx]}
                            </span>
                            {sl.suitId && (
                              <span className="font-mono-num text-[10px] text-slate-400">
                                {sl.rarity}★ · Lv.{sl.level} · R{sl.refine}
                              </span>
                            )}
                          </div>

                          <IconDropdown
                            options={pieceOptionsBySlot[slotId] || suitOptions}
                            value={sl.suitId}
                            onChange={(val) => handleUpdateSubSlot(idx, { suitId: val })}
                            allowEmpty
                            emptyLabel={`— Empty Slot ${slotId} —`}
                            placeholder={`Select ${SUB_SLOT_LABELS[idx]} piece...`}
                            searchPlaceholder="Search piece by name, suit, or substat..."
                            fallbackIcon={<Shield className="w-4 h-4 text-slate-500" />}
                          />

                          {sl.suitId && (
                            <div className="grid grid-cols-3 gap-1.5">
                              <select
                                value={sl.rarity}
                                onChange={(e) =>
                                  handleUpdateSubSlot(idx, { rarity: Number(e.target.value) })
                                }
                                className="sp-input px-1.5 py-1 text-[10.5px] font-mono-num"
                              >
                                {[1, 2, 3, 4, 5].map((r) => (
                                  <option key={r} value={r}>
                                    {r}★
                                  </option>
                                ))}
                              </select>
                              <select
                                value={sl.level}
                                onChange={(e) =>
                                  handleUpdateSubSlot(idx, { level: Number(e.target.value) })
                                }
                                className="sp-input px-1.5 py-1 text-[10.5px] font-mono-num"
                              >
                                {SUB_LEVEL_OPTIONS.map((lv) => (
                                  <option key={lv} value={lv}>
                                    Lv.{lv}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={sl.refine}
                                onChange={(e) =>
                                  handleUpdateSubSlot(idx, { refine: Number(e.target.value) })
                                }
                                className="sp-input px-1.5 py-1 text-[10.5px] font-mono-num"
                              >
                                {[0, 1, 2, 3, 4, 5].map((rf) => (
                                  <option key={rf} value={rf}>
                                    R{rf}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB: REACTOR CATALYSTS */}
              {gearTab === 'catalysts' && (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Reactor Catalysts (3 Slots)</span>
                    <span className="font-mono-num text-[#f3d99d]">Cost {rCost} / 14</span>
                  </div>
                  {[0, 1, 2].map((idx) => {
                    const sl = build.catalysts?.[idx] ?? { catalystId: null, active: true };
                    return (
                      <div
                        key={idx}
                        className="bg-[#090c14] border border-white/8 rounded-xl p-2 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="font-mono-num font-semibold text-slate-300">
                            Catalyst Slot {idx + 1}
                          </span>
                          {sl.catalystId && (
                            <label className="flex items-center gap-1.5 text-[10.5px] text-emerald-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={sl.active}
                                onChange={(e) =>
                                  handleUpdateCatalystSlot(idx, { active: e.target.checked })
                                }
                                className="accent-emerald-400"
                              />
                              Active
                            </label>
                          )}
                        </div>

                        <IconDropdown
                          options={catalystOptions}
                          value={sl.catalystId}
                          onChange={(val) => handleUpdateCatalystSlot(idx, { catalystId: val })}
                          allowEmpty
                          emptyLabel="— Empty Reactor Slot —"
                          placeholder={`Select Catalyst ${idx + 1}...`}
                          searchPlaceholder="Search Catalysts by name, tag, or effect..."
                          fallbackIcon={<Zap className="w-4 h-4 text-slate-500" />}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* RIGHT COLUMN: STICKY LIVE PNG PREVIEW & EXPORT */}
        <div
          className={
            inline && onChangeBuild
              ? 'xl:col-span-7 xl:sticky xl:top-20 sp-panel rounded-2xl p-4 space-y-3.5 border border-[#d4af68]/35'
              : 'sp-panel rounded-2xl p-4 sm:p-5 space-y-4 border border-[#d4af68]/35'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <ImageIcon className="w-5 h-5 text-[#f3d99d]" />
              <div>
                <h3 className="font-display text-base font-bold text-[#f3d99d]">
                  Live Build Card — {character.name}
                </h3>
                <p className="text-[11.5px] text-slate-400">
                  1400×820 PNG showcase card with Character Methods &amp; exact stats (no footer).
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={rendering || !previewUrl}
                onClick={() => void handleCopyImage()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-100 border border-white/15 text-xs font-semibold disabled:opacity-40 transition"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copied ? 'Copied PNG!' : 'Copy Image'}
              </button>
              <button
                type="button"
                disabled={rendering || !previewUrl}
                onClick={handleDownload}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#d4af68]/25 hover:bg-[#d4af68]/40 text-[#f3d99d] border border-[#d4af68]/55 text-xs font-semibold disabled:opacity-40 transition"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG
              </button>
              {!inline && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-300 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Live PNG Canvas Preview */}
          <div className="rounded-xl overflow-hidden border border-white/10 bg-[#06080d] flex items-center justify-center min-h-[260px] relative">
            {rendering && !previewUrl ? (
              <div className="flex items-center gap-2 text-xs text-slate-400 py-16">
                <Loader2 className="w-4 h-4 animate-spin text-[#e6c88a]" />
                Rendering build card...
              </div>
            ) : previewUrl ? (
              <img
                src={previewUrl}
                alt={`${character.name} Build Card`}
                className="w-full h-auto block"
              />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );

  if (inline) return content;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      {content}
    </div>
  );
};
