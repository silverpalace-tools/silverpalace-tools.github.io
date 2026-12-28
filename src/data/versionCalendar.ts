export type CalendarTrackId = 'repertoire' | 'monologue' | 'partner' | 'event';

export interface CalendarVersionDef {
  id: string;
  version: string;
  name: string;
  start: string; // ISO UTC date-time
  end: string; // ISO UTC date-time
  accent: string;
  summary?: string;
}

export interface CalendarEntryDef {
  id: string;
  versionId: string;
  track: CalendarTrackId;
  title: string;
  subtitle?: string;
  start: string; // ISO UTC date-time
  end: string; // ISO UTC date-time
  accent: string; // Hex color for bar styling
  /** Optional character lookup (matches name, code, or alias in characters.json) */
  charName?: string;
  charAliases?: string[];
  /** Optional motive lookup (matches name in motives.json) */
  motiveName?: string;
  /** Optional pool ID from gacha.json to pull official banner artwork */
  poolId?: string;
  /** Optional custom icon relative to public/ for upcoming characters not yet in characters.json */
  customIcon?: string;
  elementKey?: 'Fire' | 'Ice' | 'Thunder' | 'Gravity' | 'Radiation' | 'Silver' | 'BlackIron';
  rarity?: 5 | 4;
  tags?: string[];
  rewards?: string[];
  notes?: string;
}

export interface PermanentBannerDef {
  id: string;
  trackLabel: string;
  title: string;
  subtitle: string;
  poolId: string;
  accent: string;
  notes: string;
}

export const CALENDAR_TRACKS: {
  id: CalendarTrackId;
  label: string;
  shortLabel: string;
  sublabel: string;
}[] = [
  {
    id: 'repertoire',
    label: 'Limited-Time Repertoire',
    shortLabel: 'Char Banner',
    sublabel: 'Limited 5★ Characters',
  },
  {
    id: 'monologue',
    label: 'Limited-Time Monologue',
    shortLabel: 'Motive Banner',
    sublabel: 'Limited 5★ Motives',
  },
  {
    id: 'partner',
    label: 'Partner Debut',
    shortLabel: 'Partner Debut',
    sublabel: 'Trial & Debut Rewards',
  },
  {
    id: 'event',
    label: 'Version Events',
    shortLabel: 'Events',
    sublabel: 'Limited Events & Milestones',
  },
];

export const CALENDAR_VERSIONS: CalendarVersionDef[] = [
  {
    id: 'v1_0',
    version: '1.0',
    name: 'Burned to Cinders',
    start: '2026-12-14T00:00:00Z',
    end: '2027-01-25T00:00:00Z',
    accent: '#fb923c',
    summary: 'Launch version featuring Ashley (Cinderella) in Phase 1 and Red Rose in Phase 2.',
  },
  {
    id: 'v1_1',
    version: '1.1',
    name: 'Of Bygone Dreams and First Snow',
    start: '2027-01-25T00:00:00Z',
    end: '2027-03-08T00:00:00Z',
    accent: '#38bdf8',
    summary: 'Next major update kicking off on Jan 25 with Bunsen in Phase 1.',
  },
];

export const CALENDAR_ENTRIES: CalendarEntryDef[] = [
  // ---- VERSION 1.0: BURNED TO CINDERS (Phase 1: 12/14 -> 01/04) ----
  {
    id: 'rep_ants_revenge',
    versionId: 'v1_0',
    track: 'repertoire',
    title: "The Ant's Revenge",
    subtitle: 'Featured 5★: Ashley (Cinderella)',
    start: '2026-12-14T00:00:00Z',
    end: '2027-01-04T00:00:00Z',
    accent: '#f59e0b',
    charName: 'Ashley',
    charAliases: ['Cinderella'],
    poolId: '2001',
    elementKey: 'Fire',
    rarity: 5,
    tags: ['Phase 1', '100 Guarantee'],
    notes: 'Limited-Time Repertoire featuring Ashley (Cinderella). Off-rate 5★ drops do not reset the Featured Guarantee counter.',
  },
  {
    id: 'mono_her_heart',
    versionId: 'v1_0',
    track: 'monologue',
    title: 'Her Heart, the Flames Within',
    subtitle: 'Signature 5★ Motive Banner',
    start: '2026-12-14T00:00:00Z',
    end: '2027-01-04T00:00:00Z',
    accent: '#d4af68',
    charName: 'Ashley',
    motiveName: 'The Burning Stone Mystery',
    poolId: '3001',
    elementKey: 'Fire',
    rarity: 5,
    tags: ['Phase 1', '80 Guarantee'],
    notes: 'Limited-Time Monologue featuring Ashley (Cinderella)\'s signature 5★ Motive.',
  },
  {
    id: 'partner_cinderella',
    versionId: 'v1_0',
    track: 'partner',
    title: 'Cinderella',
    subtitle: 'Partner Debut Trial',
    start: '2026-12-14T00:00:00Z',
    end: '2027-01-04T00:00:00Z',
    accent: '#fb923c',
    charName: 'Ashley',
    charAliases: ['Cinderella'],
    elementKey: 'Fire',
    tags: ['Trial Event'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'Test Ashley (Cinderella) in combat and claim Partner Debut rewards.',
  },

  // ---- VERSION 1.0: BURNED TO CINDERS (Phase 2: 01/04 -> 01/25) ----
  {
    id: 'rep_rose_rood',
    versionId: 'v1_0',
    track: 'repertoire',
    title: 'The Rose Upon the Rood of Blood',
    subtitle: 'Featured 5★: Red Rose',
    start: '2027-01-04T00:00:00Z',
    end: '2027-01-25T00:00:00Z',
    accent: '#e11d48',
    charName: 'Red Rose',
    charAliases: ['Rose', 'RedRose'],
    poolId: '2002',
    rarity: 5,
    tags: ['Phase 2', '100 Guarantee'],
    notes: 'Limited-Time Repertoire featuring Red Rose.',
  },
  {
    id: 'mono_wars_roses',
    versionId: 'v1_0',
    track: 'monologue',
    title: 'Wars of the Roses',
    subtitle: 'Signature 5★ Motive Banner',
    start: '2027-01-04T00:00:00Z',
    end: '2027-01-25T00:00:00Z',
    accent: '#f43f5e',
    charName: 'Red Rose',
    poolId: '3002',
    rarity: 5,
    tags: ['Phase 2', '80 Guarantee'],
    notes: 'Limited-Time Monologue featuring Red Rose\'s signature 5★ Motive.',
  },
  {
    id: 'partner_red_rose',
    versionId: 'v1_0',
    track: 'partner',
    title: 'Red Rose',
    subtitle: 'Partner Debut Trial',
    start: '2027-01-04T00:00:00Z',
    end: '2027-01-25T00:00:00Z',
    accent: '#fb7185',
    charName: 'Red Rose',
    tags: ['Trial Event'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'Test Red Rose in combat and claim Partner Debut rewards.',
  },

  // ---- VERSION 1.1: OF BYGONE DREAMS AND FIRST SNOW (Phase 1: 01/25 -> 02/15) ----
  {
    id: 'rep_twilight_morningstar',
    versionId: 'v1_1',
    track: 'repertoire',
    title: 'Twilight Morningstar',
    subtitle: 'Featured 5★: Bunsen',
    start: '2027-01-25T00:00:00Z',
    end: '2027-02-15T00:00:00Z',
    accent: '#38bdf8',
    charName: 'Bunsen',
    elementKey: 'Ice',
    rarity: 5,
    tags: ['v1.1 Phase 1', '100 Guarantee'],
    notes: 'Limited-Time Repertoire featuring Bunsen in "Of Bygone Dreams and First Snow".',
  },
  {
    id: 'mono_neither_longing',
    versionId: 'v1_1',
    track: 'monologue',
    title: 'Neither Longing nor Belonging',
    subtitle: 'Signature 5★ Motive Banner',
    start: '2027-01-25T00:00:00Z',
    end: '2027-02-15T00:00:00Z',
    accent: '#60a5fa',
    charName: 'Bunsen',
    elementKey: 'Ice',
    rarity: 5,
    tags: ['v1.1 Phase 1', '80 Guarantee'],
    notes: 'Limited-Time Monologue featuring Bunsen\'s signature 5★ Motive.',
  },
  {
    id: 'partner_bunsen',
    versionId: 'v1_1',
    track: 'partner',
    title: 'Bunsen',
    subtitle: 'Partner Debut Trial',
    start: '2027-01-25T00:00:00Z',
    end: '2027-02-15T00:00:00Z',
    accent: '#7dd3fc',
    charName: 'Bunsen',
    elementKey: 'Ice',
    tags: ['Trial Event'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'Test Bunsen in combat and claim Partner Debut rewards.',
  },
];

export const PERMANENT_BANNERS: PermanentBannerDef[] = [
  {
    id: 'perm_std_char',
    trackLabel: 'Standard Repertoire',
    title: 'Beyond the Curtain',
    subtitle: 'Permanent 5★ Character Pool · 80 Pity · Free 5★ Selector at 200 Pulls',
    poolId: '1001',
    accent: '#a78bfa',
    notes: 'Always available. Includes Opening Act Curation free 5★ selector after 200 total revelations.',
  },
  {
    id: 'perm_std_motive',
    trackLabel: 'Standard Monologue',
    title: 'Hidden Pages',
    subtitle: 'Permanent 5★ Motive Pool · 80 Pity',
    poolId: '1002',
    accent: '#c084fc',
    notes: 'Always available standard Motive revelation banner.',
  },
  {
    id: 'perm_debut',
    trackLabel: 'Debut Performance',
    title: 'A New Curtain Rises',
    subtitle: 'Beginner Discount Banner · Guaranteed 5★ within 50 Pulls',
    poolId: '4001',
    accent: '#f3d99d',
    notes: 'One-time beginner banner with discounted 10-pulls and 50-pull 5★ guarantee.',
  },
];