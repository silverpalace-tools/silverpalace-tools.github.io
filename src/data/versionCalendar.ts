export type CalendarTrackId =
  | 'repertoire'
  | 'monologue'
  | 'partner'
  | 'event'
  | 'story'
  | 'gameplay';

export interface CalendarVersionDef {
  id: string;
  version: string;
  name: string;
  start: string; // ISO UTC date-time (T03:00:00Z = 04:00 CET / 05:00 CEST)
  end: string;
  accent: string;
  /** Optional custom icon relative to public/ */
  customIcon?: string;
  /** Set true to hide even the small sparkle icon on this version header */
  hideIcon?: boolean;
  summary?: string;
}

export interface CalendarEntryDef {
  id: string;
  versionId: string;
  track: CalendarTrackId;
  title: string;
  subtitle?: string;
  start: string; // ISO UTC date-time
  end: string; // Display end on timeline (or real end for limited items)
  /** True for Story Quests & Permanent Gameplay modes that unlock on `start` and stay permanently */
  isPermanentAfterStart?: boolean;
  accent: string;
  /** Optional character lookup (matches name, code, or alias in characters.json) */
  charName?: string;
  charAliases?: string[];
  /** Optional motive lookup (matches name in motives.json) */
  motiveName?: string;
  /** Optional pool ID from gacha.json to pull official banner artwork */
  poolId?: string;
  /** Optional custom icon relative to public/ */
  customIcon?: string;
  /** Set true to force NO icon on this entry even if it matches a character/motive/banner */
  hideIcon?: boolean;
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
  hideIcon?: boolean;
  notes: string;
}

export interface PermanentEventDef {
  id: string;
  title: string;
  subtitle: string;
  accent: string;
  rewards: string[];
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
    label: 'Limited-Time Events',
    shortLabel: 'Events',
    sublabel: 'Sign-In, Banners & Events',
  },
  {
    id: 'story',
    label: 'Story Quests',
    shortLabel: 'Story Quests',
    sublabel: 'Main & Character Stories',
  },
  {
    id: 'gameplay',
    label: 'Permanent Gameplay',
    shortLabel: 'Gameplay',
    sublabel: 'Brainstorm & Endgame Modes',
  },
];

export const CALENDAR_VERSIONS: CalendarVersionDef[] = [
  {
    id: 'v1_0',
    version: '1.0',
    name: 'Burned to Cinders',
    start: '2026-12-14T03:00:00Z',
    end: '2027-01-25T03:00:00Z',
    accent: '#fb923c',
    summary: 'Launch version featuring Ashley (Cinderella) in Phase 1 and Red Rose in Phase 2.',
  },
  {
    id: 'v1_1',
    version: '1.1',
    name: 'Of Bygone Dreams and First Snow',
    start: '2027-01-25T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    accent: '#38bdf8',
    summary: 'Version update kicking off Jan 25 with Bunsen, The Séance Mystery, and Möbius Strip.',
  },
];

export const CALENDAR_ENTRIES: CalendarEntryDef[] = [
  // =========================================================================
  // LIMITED-TIME REPERTOIRE (CHARACTER BANNERS)
  // =========================================================================
  {
    id: 'rep_ants_revenge',
    versionId: 'v1_0',
    track: 'repertoire',
    title: "The Ant's Revenge",
    subtitle: 'Featured 5★: Ashley (Cinderella)',
    start: '2026-12-14T03:00:00Z',
    end: '2027-01-04T11:00:00Z', // Unix 1799060400
    accent: '#f59e0b',
    charName: 'Ashley',
    charAliases: ['Cinderella'],
    poolId: '2001',
    elementKey: 'Fire',
    rarity: 5,
    tags: ['Phase 1', '100 Guarantee'],
    notes:
      'Limited-Time Repertoire featuring Ashley (Cinderella). Off-rate 5★ drops do not reset the Featured Guarantee counter.',
  },
  {
    id: 'rep_rose_rood',
    versionId: 'v1_0',
    track: 'repertoire',
    title: 'The Rose Upon the Rood of Blood',
    subtitle: 'Featured 5★: Red Rose',
    start: '2027-01-04T11:00:00Z',
    end: '2027-01-25T03:00:00Z',
    accent: '#e11d48',
    charName: 'Red Rose',
    charAliases: ['Rose', 'RedRose'],
    poolId: '2002',
    rarity: 5,
    tags: ['Phase 2', '100 Guarantee'],
    notes: 'Limited-Time Repertoire featuring Red Rose.',
  },
  {
    id: 'rep_twilight_morningstar',
    versionId: 'v1_1',
    track: 'repertoire',
    title: 'Twilight Morningstar',
    subtitle: 'Featured 5★: Bunsen',
    start: '2027-01-25T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    accent: '#38bdf8',
    charName: 'Bunsen',
    elementKey: 'Ice',
    rarity: 5,
    tags: ['v1.1 Phase 1', '100 Guarantee'],
    notes: 'Limited-Time Repertoire featuring Bunsen in "Of Bygone Dreams and First Snow".',
  },

  // =========================================================================
  // LIMITED-TIME MONOLOGUE (MOTIVE BANNERS)
  // =========================================================================
  {
    id: 'mono_her_heart',
    versionId: 'v1_0',
    track: 'monologue',
    title: 'Her Heart, the Flames Within',
    subtitle: 'Signature 5★ Motive Banner',
    start: '2026-12-14T03:00:00Z',
    end: '2027-01-04T11:00:00Z', // Unix 1799060400
    accent: '#d4af68',
    charName: 'Ashley',
    motiveName: 'The Burning Stone Mystery',
    poolId: '3001',
    elementKey: 'Fire',
    rarity: 5,
    tags: ['Phase 1', '80 Guarantee'],
    notes: "Limited-Time Monologue featuring Ashley (Cinderella)'s signature 5★ Motive.",
  },
  {
    id: 'mono_wars_roses',
    versionId: 'v1_0',
    track: 'monologue',
    title: 'Wars of the Roses',
    subtitle: 'Signature 5★ Motive Banner',
    start: '2027-01-04T11:00:00Z',
    end: '2027-01-25T03:00:00Z',
    accent: '#f43f5e',
    charName: 'Red Rose',
    poolId: '3002',
    customIcon: 'assets/motives/T_Icon_CharacterWeapon_12055001.png',
    rarity: 5,
    tags: ['Phase 2', '80 Guarantee'],
    notes: "Limited-Time Monologue featuring Red Rose's signature 5★ Motive.",
  },
  {
    id: 'mono_neither_longing',
    versionId: 'v1_1',
    track: 'monologue',
    title: 'Neither Longing nor Belonging',
    subtitle: 'Signature 5★ Motive Banner',
    start: '2027-01-25T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    accent: '#60a5fa',
    charName: 'Bunsen',
    elementKey: 'Ice',
    rarity: 5,
    tags: ['v1.1 Phase 1', '80 Guarantee'],
    notes: "Limited-Time Monologue featuring Bunsen's signature 5★ Motive.",
  },

  // =========================================================================
  // PARTNER DEBUT (CHARACTER TRIALS)
  // =========================================================================
  {
    id: 'partner_cinderella',
    versionId: 'v1_0',
    track: 'partner',
    title: 'Cinderella',
    subtitle: 'Partner Debut Trial',
    start: '2026-12-14T03:00:00Z',
    end: '2027-01-04T11:00:00Z',
    accent: '#fb923c',
    charName: 'Ashley',
    charAliases: ['Cinderella'],
    elementKey: 'Fire',
    tags: ['Trial Event'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'Test Ashley (Cinderella) in combat and claim Partner Debut rewards.',
  },
  {
    id: 'partner_red_rose',
    versionId: 'v1_0',
    track: 'partner',
    title: 'Red Rose',
    subtitle: 'Partner Debut Trial',
    start: '2027-01-04T11:00:00Z',
    end: '2027-01-25T03:00:00Z',
    accent: '#fb7185',
    charName: 'Red Rose',
    tags: ['Trial Event'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'Test Red Rose in combat and claim Partner Debut rewards.',
  },
  {
    id: 'partner_bunsen',
    versionId: 'v1_1',
    track: 'partner',
    title: 'Bunsen',
    subtitle: 'Partner Debut Trial',
    start: '2027-01-25T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    accent: '#7dd3fc',
    charName: 'Bunsen',
    elementKey: 'Ice',
    tags: ['Trial Event'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'Test Bunsen in combat and claim Partner Debut rewards.',
  },

  // =========================================================================
  // LIMITED-TIME EVENTS (FROM PAGE 2 OF VERSION CALENDAR)
  // =========================================================================
  {
    id: 'evt_opening_signin',
    versionId: 'v1_0',
    track: 'event',
    title: 'Opening Sign In',
    subtitle: 'Sign In to claim Judgement Shot ×10',
    start: '2026-12-14T03:00:00Z',
    end: '2027-01-23T02:59:59Z', // Unix 1800673199
    accent: '#818cf8',
    customIcon: 'assets/events/T_Activity_GenericSignIn.png',
    tags: ['Login Event', 'Free Pulls'],
    rewards: ['Judgement Shot ×10'],
    notes: 'Log in during Version 1.0 (Burned to Cinders) to claim 10 Judgement Shots.',
  },
  {
    id: 'evt_starlight_gleaning',
    versionId: 'v1_0',
    track: 'event',
    title: 'Starlight Gleaning',
    subtitle: 'Limited-edition steed & outfit event banner',
    start: '2026-12-14T03:00:00Z',
    end: '2027-01-24T21:59:59Z', // Unix 1800827999
    accent: '#60a5fa',
    customIcon: 'assets/characters/bust/T_Character_Bust_15011_Skin_1.png',
    tags: ['Cosmetic Banner', 'Limited'],
    rewards: ['Limited-Edition Steed', 'Limited-Edition Outfit'],
    notes: 'Limited-edition steed and outfit available in the Starlight Gleaning event banner.',
  },
  {
    id: 'evt_handbook_short_jaunts',
    versionId: 'v1_0',
    track: 'event',
    title: 'Handbook to Short Jaunts',
    subtitle: 'Limited Exploration Event',
    start: '2026-12-31T03:00:00Z',
    end: '2027-01-14T03:00:00Z',
    accent: '#a78bfa',
    tags: ['Starts 12/31', 'Event'],
    rewards: ['Reactor Crystals'],
    notes: 'Starts Dec 31 — complete short jaunts around Silvernia for Reactor Crystal rewards.',
  },
  {
    id: 'evt_daily_procurement_v10',
    versionId: 'v1_0',
    track: 'event',
    title: 'Daily Procurement',
    subtitle: 'Double Drops / Daily Supply Event',
    start: '2027-01-17T03:00:00Z',
    end: '2027-01-25T03:00:00Z',
    accent: '#c084fc',
    tags: ['Starts 01/17', 'Supply Event'],
    notes: 'Runs during the final week of Version 1.0 (Jan 17 – Jan 25).',
  },
  {
    id: 'evt_night_full_bloom',
    versionId: 'v1_1',
    track: 'event',
    title: 'A Night in Full Bloom',
    subtitle: 'Version 1.1 Flagship Event',
    start: '2027-01-25T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    accent: '#f472b6',
    tags: ['v1.1 Event'],
    rewards: ['Reactor Crystals', 'Event Keepsake / Card'],
    notes: 'Launches with "Of Bygone Dreams and First Snow" on Jan 25.',
  },
  {
    id: 'evt_anipop_adventures',
    versionId: 'v1_1',
    track: 'event',
    title: "Anipop's Adventures Between the Pages",
    subtitle: 'Mini-Game & Event Shop',
    start: '2027-01-30T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    accent: '#fbbf24',
    tags: ['Starts 01/30', 'Mini-Game'],
    rewards: ['Reactor Crystals', 'Collectibles'],
    notes: 'Starts Jan 30 during "Of Bygone Dreams and First Snow".',
  },
  {
    id: 'evt_daily_procurement_v11',
    versionId: 'v1_1',
    track: 'event',
    title: 'Daily Procurement',
    subtitle: 'Double Drops / Daily Supply Event',
    start: '2027-02-10T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    accent: '#c084fc',
    tags: ['Starts 02/10', 'Supply Event'],
    notes: 'Starts Feb 10 during "Of Bygone Dreams and First Snow".',
  },

  // =========================================================================
  // STORY QUESTS (PERMANENT ONCE UNLOCKED)
  // =========================================================================
  {
    id: 'story_burned_cinders',
    versionId: 'v1_0',
    track: 'story',
    title: 'Burned to Cinders',
    subtitle: 'Main Story Chapter',
    start: '2026-12-14T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    isPermanentAfterStart: true,
    accent: '#6366f1',
    customIcon: 'assets/events/T_Icon_CharacterWeapon_BG_12044008.png',
    tags: ['Main Story', 'Permanent'],
    rewards: ['Reactor Crystals', 'EXP Volumes', 'Ounce'],
    notes: 'Available permanently starting Dec 14.',
  },
  {
    id: 'story_resurrection_mystery',
    versionId: 'v1_0',
    track: 'story',
    title: 'The Resurrection Mystery',
    subtitle: 'Side / Mystery Story Quest',
    start: '2026-12-14T03:00:00Z',
    end: '2027-01-25T03:00:00Z',
    isPermanentAfterStart: true,
    accent: '#8b5cf6',
    customIcon: 'assets/events/T_ResurrectionPuzzle_Bg_Block_Glass_01.png',
    tags: ['Mystery Quest', 'Permanent'],
    rewards: ['Reactor Crystals', 'Bookmarks', 'Ounce'],
    notes: 'Available permanently starting Dec 14.',
  },
  {
    id: 'story_where_love_withers',
    versionId: 'v1_0',
    track: 'story',
    title: 'Where Love Withers',
    subtitle: 'Red Rose Story Quest',
    start: '2027-01-04T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    isPermanentAfterStart: true,
    accent: '#e11d48',
    charName: 'Red Rose',
    tags: ['Character Story', 'Permanent'],
    rewards: ['Reactor Crystals', 'EXP Volumes', 'Ounce'],
    notes: 'Unlocks permanently with Phase 2 on Jan 4.',
  },
  {
    id: 'story_seance_mystery',
    versionId: 'v1_1',
    track: 'story',
    title: 'The Séance Mystery',
    subtitle: 'Version 1.1 Mystery Story Quest',
    start: '2027-01-25T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    isPermanentAfterStart: true,
    accent: '#38bdf8',
    tags: ['Mystery Quest', 'Permanent'],
    rewards: ['Reactor Crystals', 'Bookmarks', 'Ounce'],
    notes: 'Unlocks permanently with "Of Bygone Dreams and First Snow" on Jan 25.',
  },

  // =========================================================================
  // PERMANENT GAMEPLAY & BRAINSTORM CYCLES
  // =========================================================================
  {
    id: 'gp_brainstorm_p1',
    versionId: 'v1_0',
    track: 'gameplay',
    title: 'Brainstorm: Phase 1',
    subtitle: 'Endgame Cycle (12/14 – 01/11)',
    start: '2026-12-14T03:00:00Z',
    end: '2027-01-11T03:00:00Z',
    accent: '#3b82f6',
    tags: ['Brainstorm', '4 Weeks'],
    rewards: ['Reactor Crystals', 'EXP Volumes', 'Bookmarks', 'Ounce'],
    notes: 'First Brainstorm cycle running from Dec 14 until Jan 11.',
  },
  {
    id: 'gp_brainstorm_p2',
    versionId: 'v1_0',
    track: 'gameplay',
    title: 'Brainstorm: Phase 2',
    subtitle: 'Endgame Cycle (01/11 – 01/25)',
    start: '2027-01-11T03:00:00Z',
    end: '2027-01-25T03:00:00Z',
    accent: '#6366f1',
    tags: ['Brainstorm', 'Starts 01/11'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'Second Brainstorm cycle running Jan 11 – Jan 25.',
  },
  {
    id: 'gp_brainstorm_cognitive',
    versionId: 'v1_1',
    track: 'gameplay',
    title: 'Brainstorm: Cognitive Cleansing',
    subtitle: 'Endgame Cycle (01/25 – 02/06)',
    start: '2027-01-25T03:00:00Z',
    end: '2027-02-06T03:00:00Z',
    accent: '#0ea5e9',
    tags: ['Brainstorm', 'Starts 01/25'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'Version 1.1 Brainstorm cycle running Jan 25 – Feb 6.',
  },
  {
    id: 'gp_brainstorm_tidal',
    versionId: 'v1_1',
    track: 'gameplay',
    title: 'Brainstorm: Tidal Effect',
    subtitle: 'Endgame Cycle (Starts 02/06)',
    start: '2027-02-06T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    accent: '#06b6d4',
    tags: ['Brainstorm', 'Starts 02/06'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'Brainstorm: Tidal Effect begins Feb 6.',
  },
  {
    id: 'gp_hilberts_hotel',
    versionId: 'v1_0',
    track: 'gameplay',
    title: "Hilbert's Hotel",
    subtitle: 'Permanent Roguelike / Challenge Mode',
    start: '2026-12-14T03:00:00Z',
    end: '2027-02-15T03:00:00Z',
    isPermanentAfterStart: true,
    accent: '#94a3b8',
    tags: ['Permanent Mode'],
    rewards: ['Reactor Crystals', 'Shots', 'Avatar Frame', 'Keepsake'],
    notes: 'Permanent gameplay mode available from launch (Dec 14).',
  },
  {
    id: 'gp_mobius_strip',
    versionId: 'v1_1',
    track: 'gameplay',
    title: 'Möbius Strip',
    subtitle: 'New Permanent Endgame Mode',
    start: '2027-01-25T03:00:01Z',
    end: '2027-02-15T03:00:00Z',
    isPermanentAfterStart: true,
    accent: '#a855f7',
    tags: ['Permanent Mode', 'New in v1.1'],
    rewards: ['Reactor Crystals', 'Upgrade Materials'],
    notes: 'New permanent endgame gameplay mode launching Jan 25 in Version 1.1.',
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
    notes:
      'Always available. Includes Opening Act Curation free 5★ selector after 200 total revelations.',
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

export const PERMANENT_EVENTS: PermanentEventDef[] = [
  {
    id: 'pe_fortnight',
    title: 'Fortnight of Deduction',
    subtitle: '14-Day Starter Milestone Event · Free Characters, Motive & Pulls',
    accent: '#6366f1',
    rewards: ['Free Cynthia', 'Free Cynthia Motive', 'Revelation Shots'],
    notes: 'Permanent starter check-in & deduction event for all accounts.',
  },
  {
    id: 'pe_tale_growth',
    title: 'A Tale of Growth',
    subtitle: 'Account & Character Leveling Milestones',
    accent: '#f3d99d',
    rewards: ['Revelation Shots', 'Reactor Crystals', 'Upgrade Materials'],
    notes: 'Claim milestone rewards as you level up your account and squad.',
  },
  {
    id: 'pe_city_wanderer',
    title: "City Wanderer's Guide",
    subtitle: 'Silvernia Exploration Guide & Milestones',
    accent: '#38bdf8',
    rewards: ['Reactor Crystals', 'EXP Volumes', 'Revelation Shots'],
    notes: 'Complete Silvernia exploration tasks for permanent progression rewards.',
  },
];