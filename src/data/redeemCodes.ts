export interface RedeemCodeDef {
  code: string;
  rewards: string[];
  /** ISO date-time when the code went live */
  addedAt: string;
  /** Optional ISO date-time with timezone (e.g. '2026-12-21T23:59:59+08:00'). Omit if no expiry announced. */
  expiresAt?: string;
  /** Set true if a code without an expiry date has stopped working */
  manualExpired?: boolean;
  /** Highlight big codes (e.g. Livestream / Reactor Crystal codes) in gold */
  highlight?: boolean;
  note?: string;
}

export interface RedeemItemVisual {
  icon: string; // relative to public/
  bg: string; // relative to public/
  shortName: string;
  rarity: 1 | 2 | 3 | 4 | 5;
}

/**
 * Exact in-game item icons + painted diamond backdrops (relative to public/).
 * Keyed by lowercase item name (the part before "×...").
 */
export const REDEEM_ITEM_VISUALS: Record<string, RedeemItemVisual> = {
  ounce: {
    icon: 'assets/map/icons/icon_ounce.webp',
    bg: 'assets/item_bg/bg_propbox_big_03.png',
    shortName: 'Ounce',
    rarity: 3,
  },
  'reactor crystal': {
    icon: 'assets/map/icons/icon_reactor_crystal.webp',
    bg: 'assets/item_bg/bg_propbox_big_05.png',
    shortName: 'Reactor Crystal',
    rarity: 5,
  },
  'the science of all things: vol. i': {
    icon: 'assets/materials/11201001.webp',
    bg: 'assets/item_bg/bg_propbox_big_02.png',
    shortName: 'EXP Vol. I',
    rarity: 2,
  },
  'the science of all things: vol. iii': {
    icon: 'assets/items/T_ItemLarge_GeneralBook_11201003.webp',
    bg: 'assets/item_bg/bg_propbox_big_04.png',
    shortName: 'EXP Vol. III',
    rarity: 4,
  },
  'paper bookmark of conspiracy': {
    icon: 'assets/materials/12220001.webp',
    bg: 'assets/item_bg/bg_propbox_big_02.png',
    shortName: 'Paper Bookmark',
    rarity: 2,
  },
  'gold bookmark of simulation': {
    icon: 'assets/items/T_ItemLarge_GeneralBookmark_12240001.webp',
    bg: 'assets/item_bg/bg_propbox_big_04.png',
    shortName: 'Gold Bookmark',
    rarity: 4,
  },
  'standard polymerised concentrate': {
    icon: 'assets/items/T_ItemLarge_General_14300001.png',
    bg: 'assets/item_bg/bg_propbox_big_04.png',
    shortName: 'Polymerised Conc.',
    rarity: 4,
  },
  'everburning chainsword': {
    icon: 'assets/materials/11300001.webp',
    bg: 'assets/item_bg/bg_propbox_big_05.png',
    shortName: 'Everburning Chainsword',
    rarity: 5,
  },
  'twin argent strands': {
    icon: 'assets/materials/11300000.webp',
    bg: 'assets/item_bg/bg_propbox_big_05.png',
    shortName: 'Twin Argent Strands',
    rarity: 5,
  },
  'embryo in a bottle': {
    icon: 'assets/materials/11300002.webp',
    bg: 'assets/item_bg/bg_propbox_big_05.png',
    shortName: 'Embryo in a Bottle',
    rarity: 5,
  },
};

export function parseRewardLabel(raw: string): {
  name: string;
  qty: string;
  visual: RedeemItemVisual | null;
} {
  const m = raw.trim().match(/^(.*?)\s*([×x][\d,]+)$/i);
  const name = (m ? m[1] : raw).trim();
  const qty = m ? m[2].replace(/^x/i, '×') : '';
  const visual = REDEEM_ITEM_VISUALS[name.toLowerCase()] ?? null;
  return { name, qty, visual };
}

export const OFFICIAL_REDEEM_BASE_URL = 'https://silverpalace.elementagames.com/special/gift/';

/** Uses the official site's native `?code=` parameter to pre-fill the code automatically */
export function buildOfficialRedeemUrl(code: string): string {
  const clean = code.replace(/\s+/g, '').toUpperCase().slice(0, 32);
  return `${OFFICIAL_REDEEM_BASE_URL}?code=${encodeURIComponent(clean)}`;
}

export const REDEEM_CODES: RedeemCodeDef[] = [
  // ---- ACTIVE CODES ----
  {
    code: 'SILVERPALACESPB',
    rewards: [
      'Ounce ×20,000',
      'The Science of All Things: Vol. III ×3',
      'Gold Bookmark of Simulation ×3',
    ],
    addedAt: '2026-12-14T03:00:00Z',
    highlight: true,
  },
  {
    code: 'SP1214',
    rewards: [
      'Ounce ×20,000',
      'The Science of All Things: Vol. III ×2',
      'Gold Bookmark of Simulation ×2',
    ],
    addedAt: '2026-12-14T03:00:00Z',
  },
  {
    code: 'SP777',
    rewards: [
      'Ounce ×20,000',
      'The Science of All Things: Vol. III ×2',
      'Gold Bookmark of Simulation ×2',
    ],
    addedAt: '2026-12-14T03:00:00Z',
  },
  {
    code: 'SP888',
    rewards: [
      'Ounce ×20,000',
      'The Science of All Things: Vol. III ×2',
      'Gold Bookmark of Simulation ×2',
    ],
    addedAt: '2026-12-14T03:00:00Z',
  },
  {
    code: 'SILVERGIFT',
    rewards: [
      'Ounce ×20,000',
      'The Science of All Things: Vol. III ×2',
      'Gold Bookmark of Simulation ×2',
    ],
    addedAt: '2026-12-14T03:00:00Z',
  },
  {
    code: 'JPOOH',
    rewards: [
      'Ounce ×20,000',
      'The Science of All Things: Vol. III ×2',
      'Gold Bookmark of Simulation ×2',
    ],
    addedAt: '2026-12-15T03:00:00Z',
  },
  {
    code: 'SHIBUYA',
    rewards: [
      'Ounce ×20,000',
      'The Science of All Things: Vol. III ×2',
      'Gold Bookmark of Simulation ×2',
    ],
    addedAt: '2026-12-20T03:00:00Z',
  },

  // ---- EXPIRED CODES (kept for archive/reference) ----
  {
    code: 'SILVERPALACE1214',
    rewards: [
      'Reactor Crystal ×1,600',
      'Ounce ×30,000',
      'The Science of All Things: Vol. I ×40',
      'Paper Bookmark of Conspiracy ×40',
      'Instinct Cache Crate ×10',
      'Standard Polymerised Concentrate ×4',
      'Twin Argent Strands ×1',
      'Everburning Chainsword ×1',
      'Embryo in a Bottle ×1',
    ],
    addedAt: '2026-12-14T03:00:00Z',
    expiresAt: '2026-12-21T23:59:59+08:00',
    highlight: true,
    note: 'Launch week 10-pull gift code (expired Dec 21, 2026 23:59 UTC+8).',
  },
];