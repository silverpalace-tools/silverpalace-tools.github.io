export interface CharacterRecommendation {
  charId: number;
  roleTag: string;
  bisMotiveId: number;
  altMotiveIds: number[];
  bisEpiphanyId: number;
  altEpiphanyIds: number[];
  bisSuitId: number;
  altSuitIds: number[];
  motiveNote: string;
  epiphanyNote: string;
  suitNote: string;
}

/**
 * Verified BiS Motive, Epiphany & 4pc Sub-Equipment recommendations for all 21 characters.
 * Cross-checked against Silver Palace's official c_characterequipmentguidetable.json,
 * signature Motive/Epiphany passive mechanics, and community testing.
 */
export const CHARACTER_RECOMMENDATIONS: Record<number, CharacterRecommendation> = {
  // Munin (5* Gravitas Hero)
  1001: {
    charId: 1001,
    roleTag: 'Gravitas Main DPS',
    bisMotiveId: 12051001, // The Doppelganger Mystery
    altMotiveIds: [12051003, 12041009], // The Peter Pan Mystery, The Hatching Fledgling Mystery
    bisEpiphanyId: 19, // The Murders in Morgue Street
    altEpiphanyIds: [9], // The Last Leaf
    bisSuitId: 1, // Queen's Divine Right
    altSuitIds: [13], // Embers and Flame
    motiveNote: 'Signature 5★: +16% ATK, +10% Gravitas DMG after Tactical Assault, and up to +20% DMG from Skill stacks.',
    epiphanyNote: 'Official BiS: Black Cat (+10% Gravitas DMG), Crimson Mask (+14% Skill DMG), and +15% Ultimate DMG.',
    suitNote: '+15% Skill DMG after Tactical Assault and +12% All DMG above 50% CRIT Rate.',
  },
  // Hugin (5* Gravitas Hero)
  1002: {
    charId: 1002,
    roleTag: 'Gravitas Main DPS',
    bisMotiveId: 12051001, // The Doppelganger Mystery
    altMotiveIds: [12051003, 12041009],
    bisEpiphanyId: 19, // The Murders in Morgue Street
    altEpiphanyIds: [9], // The Last Leaf
    bisSuitId: 1, // Queen's Divine Right
    altSuitIds: [13],
    motiveNote: 'Signature 5★: +16% ATK, +10% Gravitas DMG after Tactical Assault, and up to +20% DMG from Skill stacks.',
    epiphanyNote: 'Official BiS: Black Cat (+10% Gravitas DMG), Crimson Mask (+14% Skill DMG), and +15% Ultimate DMG.',
    suitNote: '+15% Skill DMG after Tactical Assault and +12% All DMG above 50% CRIT Rate.',
  },
  // Firtho (4* Radiatio Guardian)
  1003: {
    charId: 1003,
    roleTag: 'HP Healer / Buffer',
    bisMotiveId: 12042001, // The Heart Rate Mystery
    altMotiveIds: [12052001, 12042003], // The Chivalry Mystery, The Wild Ones Mystery
    bisEpiphanyId: 28, // Return From the Underworld
    altEpiphanyIds: [4, 8], // The Price of Safe Passage, The Hero's Shoulder Blades
    bisSuitId: 5, // Hippocratic Oath
    altSuitIds: [4],
    motiveNote: '4★ Signature: +14% Max HP and team-wide ATK & Ultimate Charge Efficiency whenever healing.',
    epiphanyNote: 'Official BiS: HP% main stat, +15% team Ultimate Charge on Tactical Assault, and +10% ATK to healed allies.',
    suitNote: '+7% Team ATK on heal and +7% Team Ultimate Charge Efficiency after Ultimate.',
  },
  // Alf (4* Ignis Hero)
  1004: {
    charId: 1004,
    roleTag: 'Ignis Skill DPS',
    bisMotiveId: 12041001, // The Curiosity Mystery
    altMotiveIds: [12051003, 12041009], // The Peter Pan Mystery, The Hatching Fledgling Mystery
    bisEpiphanyId: 18, // Till Death Do Us Part
    altEpiphanyIds: [17], // Cinderella
    bisSuitId: 1, // Queen's Divine Right
    altSuitIds: [16], // Flora and Fate
    motiveNote: '4★ Signature: +14% ATK and +18% Ignis DMG for 16s after every Skill use.',
    epiphanyNote: 'Official BiS: Each Skill use stacks +8% Ignis DMG up to +24% for 16s.',
    suitNote: 'Strong Skill DMG & All DMG bonus for Alf’s frequent Skill cycling.',
  },
  // Grimm (4* Fulmen Witness)
  1005: {
    charId: 1005,
    roleTag: 'Fulmen Sub-DPS / Buffer',
    bisMotiveId: 12046002, // The Flashbulb Mystery
    altMotiveIds: [12056001, 12056002], // The Daydream Mystery, The Sleeping Beauty Mystery
    bisEpiphanyId: 27, // Death of a Clerk
    altEpiphanyIds: [3, 7], // The Priest and the Bread Thief, The Tragedy of Man
    bisSuitId: 15, // Born With a Silver Spoon
    altSuitIds: [12, 4], // Séance Whispers, The Pre-Argent Light
    motiveNote: '4★ Signature: +21% Ultimate Charge and +6% Team Fulmen DMG on Skill use.',
    epiphanyNote: 'Official BiS: Ultimate Fulmen DMG grants +12% Team ATK for 50s.',
    suitNote: '+18% Ult Charge and +12% Team ATK on Ultimate (or Séance Whispers in Rex Resonance teams).',
  },
  // Lorin (4* Fulmen Guardian)
  1006: {
    charId: 1006,
    roleTag: 'Fulmen Counter / Break DPS',
    bisMotiveId: 12042002, // The Formalism Mystery
    altMotiveIds: [12052002, 12042006], // The Cinderella Mystery, The Entwined Fates Mystery
    bisEpiphanyId: 22, // Thunderous Strike
    altEpiphanyIds: [21], // The Cursed Hound
    bisSuitId: 10, // Hey, Jack
    altSuitIds: [8], // Elitism
    motiveNote: '4★ Signature: +14% Break DMG and up to +18% Fulmen DMG after Dodges.',
    epiphanyNote: 'Official BiS: Dodge/Parry instantly grants full stacks for +24% Fulmen DMG.',
    suitNote: 'Parries/Dodges instantly grant max All In stacks (+24% Break DMG).',
  },
  // Argos (4* Glacies Witness)
  1007: {
    charId: 1007,
    roleTag: 'Glacies Off-Field Buffer',
    bisMotiveId: 12056002, // The Sleeping Beauty Mystery
    altMotiveIds: [12056001, 12046005], // The Daydream Mystery, The Soulless Mystery
    bisEpiphanyId: 30, // The Barber of Meadow
    altEpiphanyIds: [3], // The Priest and the Bread Thief
    bisSuitId: 4, // The Pre-Argent Light
    altSuitIds: [15],
    motiveNote: '+21% Ult Charge and +8% Team DMG for 50s after Tactical Assault.',
    epiphanyNote: 'Official BiS: Off-field Glacies hits stack up to +12% Team ATK for 50s.',
    suitNote: 'With 125%+ Ult Charge, Tactical Assault grants +20.2% Team CRIT DMG for 50s.',
  },
  // Bentham (4* Glacies Outlaw)
  1008: {
    charId: 1008,
    roleTag: 'Glacies Main DPS',
    bisMotiveId: 12043001, // The Office Mystery
    altMotiveIds: [12053002, 12043003], // The Little Red Riding Hood Mystery, The Undying Flesh Mystery
    bisEpiphanyId: 23, // Killing That Which You Love
    altEpiphanyIds: [1], // White Beast of the Deep
    bisSuitId: 1, // Queen's Divine Right
    altSuitIds: [13],
    motiveNote: '4★ Signature: +14% ATK and up to +18% Glacies DMG on Skill use.',
    epiphanyNote: 'Official BiS: Basic/Skill hits stack +15% Glacies DMG + 8% All DMG at 5 stacks.',
    suitNote: '+15% Skill DMG and +12% All DMG above 50% CRIT Rate.',
  },
  // Captain Kaboom (4* Radiatio Saviour)
  1009: {
    charId: 1009,
    roleTag: 'Radiatio Charged-Attack DPS',
    bisMotiveId: 12045002, // The Would-Be Adult Mystery
    altMotiveIds: [12045007, 12045005], // The Evermore Mystery, The Mind Palace Mystery
    bisEpiphanyId: 20, // The Castaway's Tale
    altEpiphanyIds: [15], // Villainous Crown
    bisSuitId: 6, // Cogs of the City
    altSuitIds: [8, 1],
    motiveNote: '4★ Signature: +14% Break DMG and up to +18% Radiatio DMG from Charged Attack hits.',
    epiphanyNote: 'Official BiS: Tactical Assault debuff grants up to +24% Radiatio Charged Attack DMG.',
    suitNote: '+220 Break Exploit and +8.4% Break DMG for strong Charged-Attack Break windows.',
  },
  // Skink (4* Radiatio Outlaw)
  1010: {
    charId: 1010,
    roleTag: 'Radiatio Sub-DPS / Buffer',
    bisMotiveId: 12043005, // The Scaled Sojourner Mystery
    altMotiveIds: [12043002, 12053002], // The Mechanical Creations Mystery, Little Red Riding Hood
    bisEpiphanyId: 15, // Villainous Crown
    altEpiphanyIds: [20], // The Castaway's Tale
    bisSuitId: 15, // Born With a Silver Spoon
    altSuitIds: [4],
    motiveNote: '4★ Signature: +21% Ult Charge and +6% Team Radiatio DMG for 50s after Ultimate.',
    epiphanyNote: 'Grants +3% Radiatio DMG to Radiatio teammates per Radiatio character in squad.',
    suitNote: '+18% Ult Charge and +12% Team ATK after Ultimate.',
  },
  // Cordelia (4* Ignis Victim)
  1011: {
    charId: 1011,
    roleTag: 'Ignis Stamina / Break DPS',
    bisMotiveId: 12044002, // The Adolescence Mystery
    altMotiveIds: [12044006, 12054001], // The Rite of Awakening Mystery, The Little Mermaid Mystery
    bisEpiphanyId: 13, // Flattery and Honesty
    altEpiphanyIds: [18], // Till Death Do Us Part
    bisSuitId: 10, // Hey, Jack
    altSuitIds: [6, 16],
    motiveNote: '4★ Signature: +14% ATK and up to +18% Ignis DMG whenever expending Stamina.',
    epiphanyNote: 'Only Ignis Epiphany with Break DMG main stat (+14%) + +24% Ignis DMG on Stamina use.',
    suitNote: 'Stacks up to +24% Break DMG via Skill hits and red/yellow counters.',
  },
  // Susan (4* Gravitas Guardian)
  1013: {
    charId: 1013,
    roleTag: 'Gravitas Support / Buffer',
    bisMotiveId: 12042005, // The Silent Rain Mystery
    altMotiveIds: [12042003, 12052001],
    bisEpiphanyId: 11, // Frustrations of Youth
    altEpiphanyIds: [9], // The Last Leaf
    bisSuitId: 15, // Born With a Silver Spoon
    altSuitIds: [4],
    motiveNote: '4★ Signature: +21% Ult Charge and up to +6% Team Gravitas DMG on Skill use.',
    epiphanyNote: 'Ult Charge +21% main stat + up to +12% Team Gravitas DMG scaling with holder ATK gained.',
    suitNote: 'High Ult Charge uptime + +12% Team ATK buff for 50s.',
  },
  // Feys (4* Gravitas Guardian)
  1014: {
    charId: 1014,
    roleTag: 'DEF Shielder / Support',
    bisMotiveId: 12046004, // The Clever Tricks Mystery
    altMotiveIds: [12052001, 12042003],
    bisEpiphanyId: 12, // Diamond Necklace
    altEpiphanyIds: [24, 11], // Farewell Chivalrous Age, Frustrations of Youth
    bisSuitId: 3, // Retainer's Code
    altSuitIds: [15],
    motiveNote: '4★ Signature: +14% DEF, +4% Team Ult Charge on entry, and +3% Team ATK on Shield.',
    epiphanyNote: 'DEF +14% main stat, +10% Team Ult Charge on Tactical Assault, and +10% Team ATK on Shield.',
    suitNote: '+10.5% Team Ult Charge on Tactical Assault and +7% Team ATK when shielded.',
  },
  // Gucia (4* Alba Saviour)
  1016: {
    charId: 1016,
    roleTag: 'Alba Support / Buffer',
    bisMotiveId: 12045001, // The Ivory Tower Mystery
    altMotiveIds: [12055003, 12045004], // The Snow White Mystery, The Empty Armour Mystery
    bisEpiphanyId: 29, // The Metamorphosis
    altEpiphanyIds: [26], // The Sword in Silvernia
    bisSuitId: 4, // The Pre-Argent Light
    altSuitIds: [15],
    motiveNote: '4★ Signature: +21% Ult Charge and up to +6% Team ATK on Tactical Assault/Skill.',
    epiphanyNote: 'Official BiS: Expends Testing Records on Alba hits to grant up to +12% Team ATK for 50s.',
    suitNote: '+20.2% Team CRIT DMG for 50s on Tactical Assault when Ult Charge >= 125%.',
  },
  // Cinderella (5* Ignis Outlaw)
  1501: {
    charId: 1501,
    roleTag: 'Ignis Crit Main DPS',
    bisMotiveId: 12053001, // The Burning Stone Mystery
    altMotiveIds: [12053002, 12043003], // The Little Red Riding Hood Mystery, The Undying Flesh Mystery
    bisEpiphanyId: 17, // Cinderella
    altEpiphanyIds: [18], // Till Death Do Us Part
    bisSuitId: 13, // Embers and Flame
    altSuitIds: [1],
    motiveNote: 'Signature 5★: +24% CRIT Rate, instant 10 stacks (+24% Ignis DMG) on Ult, and +33.6% CRIT DMG.',
    epiphanyNote: 'Official BiS: Ultimate debuff grants +24% Ignis DMG on all CRIT hits for 15s.',
    suitNote: '+48% CRIT DMG for 20s after unleashing Ultimate — pairs seamlessly with Cinderella.',
  },
  // Gratia (5* Glacies Guardian)
  1502: {
    charId: 1502,
    roleTag: 'Glacies Shielder / Buffer',
    bisMotiveId: 12052001, // The Chivalry Mystery
    altMotiveIds: [12042003, 12046004], // The Wild Ones Mystery, The Clever Tricks Mystery
    bisEpiphanyId: 24, // Farewell, Chivalrous Age
    altEpiphanyIds: [12, 23], // Diamond Necklace, Killing That Which You Love (DPS)
    bisSuitId: 14, // City Grime Alliance
    altSuitIds: [3], // Retainer's Code
    motiveNote: 'Signature 5★: +16% Max HP, plus +5% Team ATK and +5% Team Ult Charge on every Shield.',
    epiphanyNote: 'Official BiS: Shield grants +10% Team ATK for 50s and restores 5 Ult Energy on teammate Ult.',
    suitNote: 'Glacies hits stack Floral Clusters, granting up to +10% ATK & +15% Ult Charge when shielding.',
  },
  // Rex (5* Fulmen Hero)
  1503: {
    charId: 1503,
    roleTag: 'Fulmen Resonance DPS',
    bisMotiveId: 12051002, // The Ordinance Mystery
    altMotiveIds: [12041005, 12051001], // The Stolen Silver Mystery, The Doppelganger Mystery
    bisEpiphanyId: 21, // The Cursed Hound
    altEpiphanyIds: [22], // Thunderous Strike
    bisSuitId: 2, // To Serve and Protect
    altSuitIds: [7], // Illusion of Life
    motiveNote: 'Signature 5★: +24% Resonance CRIT and +72% on-field Resonance CRIT Multiplier after Tactical Assault.',
    epiphanyNote: 'Official BiS: +12% permanent ATK + full +12% Thunderclap DMG during Thunderous Fury.',
    suitNote: 'Enables Thunderous Fury (+57.6% total Resonance CRIT Multiplier at >=50% Resonance CRIT).',
  },
  // Red Rose (5* Ignis Saviour)
  1504: {
    charId: 1504,
    roleTag: 'Ignis Team Buffer / Sub-DPS',
    bisMotiveId: 12055001, // The Bloodbath Mystery
    altMotiveIds: [12055003, 12045001], // The Snow White Mystery, The Ivory Tower Mystery
    bisEpiphanyId: 25, // The Red Shoes
    altEpiphanyIds: [18], // Till Death Do Us Part
    bisSuitId: 16, // Flora and Fate
    altSuitIds: [15],
    motiveNote: 'Signature 5★: +22% ATK, +12% self Ignis DMG, and up to +20% Team Ignis DMG for 50s on Skill.',
    epiphanyNote: 'Official BiS: Ultimate Ignis hits grant up to +12% Team Ignis DMG for 50s.',
    suitNote: 'Dealing Ignis DMG grants +12% ATK to all other Ignis teammates for 50s (huge for Cinderella).',
  },
  // Cynthia II (5* Alba Witness)
  1505: {
    charId: 1505,
    roleTag: 'Alba Support / Buffer',
    bisMotiveId: 12056001, // The Daydream Mystery
    altMotiveIds: [12056002, 12046001],
    bisEpiphanyId: 26, // The Sword in Silvernia
    altEpiphanyIds: [29], // The Metamorphosis
    bisSuitId: 4, // The Pre-Argent Light
    altSuitIds: [15],
    motiveNote: 'Signature 5★: +30% Ult Charge, +10% self ATK on Tactical Assault, and +10% Team ATK on Ult.',
    epiphanyNote: 'Official BiS: +21% Ult Charge main stat and +12% Team Alba DMG for 50s on Alba hits.',
    suitNote: 'Easily hits 125%+ Ult Charge for +20.2% Team CRIT DMG on Tactical Assault.',
  },
  // Morgane (5* Ferrugo Victim)
  1507: {
    charId: 1507,
    roleTag: 'Ferrugo Sub-DPS / Buffer',
    bisMotiveId: 12055002, // The Love and Death Mystery
    altMotiveIds: [12054001, 12044001], // The Little Mermaid Mystery, The Prosperity Mystery
    bisEpiphanyId: 10, // The Fall of the House of Rot
    altEpiphanyIds: [3],
    bisSuitId: 15, // Born With a Silver Spoon
    altSuitIds: [4],
    motiveNote: 'Signature 5★: +30% Ult Charge, +10% Ferrugo DMG, and up to +10% Team ATK from Skill hits.',
    epiphanyNote: 'Ferrugo Ultimate hits stack up to +12% Team ATK for 50s.',
    suitNote: '+18% Ult Charge and +12% Team ATK on Ultimate.',
  },
  // Tinsley (5* Alba Guardian)
  1509: {
    charId: 1509,
    roleTag: 'Alba Break / Skill DPS',
    bisMotiveId: 12053003, // The Unrecognised Gear Mystery
    altMotiveIds: [12052002, 12042006], // The Cinderella Mystery, The Entwined Fates Mystery
    bisEpiphanyId: 14, // Song of the Paladin
    altEpiphanyIds: [26],
    bisSuitId: 9, // Centuries of Wisdom
    altSuitIds: [8, 1],
    motiveNote: 'Signature 5★: +30% total Break DMG (with Charged Attack) and up to +27% Alba DMG on Skill hits.',
    epiphanyNote: 'Charged Attack applies debuff; Skill hits stack up to +24% Alba DMG.',
    suitNote: '9 Alba Skill hits trigger +24% Break DMG for 20s — tailor-made for Tinsley’s kit.',
  },
};

export interface GearBestOnEntry {
  charId: number;
  tier: 'BiS' | 'Alt';
}

export function getBestCharsForEpiphany(epiphanyId: number): GearBestOnEntry[] {
  const out: GearBestOnEntry[] = [];
  for (const rec of Object.values(CHARACTER_RECOMMENDATIONS)) {
    if (rec.bisEpiphanyId === epiphanyId) out.push({ charId: rec.charId, tier: 'BiS' });
  }
  for (const rec of Object.values(CHARACTER_RECOMMENDATIONS)) {
    if (rec.altEpiphanyIds.includes(epiphanyId)) out.push({ charId: rec.charId, tier: 'Alt' });
  }
  return out;
}

export function getBestCharsForMotive(motiveId: number): GearBestOnEntry[] {
  const out: GearBestOnEntry[] = [];
  for (const rec of Object.values(CHARACTER_RECOMMENDATIONS)) {
    if (rec.bisMotiveId === motiveId) out.push({ charId: rec.charId, tier: 'BiS' });
  }
  for (const rec of Object.values(CHARACTER_RECOMMENDATIONS)) {
    if (rec.altMotiveIds.includes(motiveId)) out.push({ charId: rec.charId, tier: 'Alt' });
  }
  return out;
}

export function getBestCharsForSuit(suitId: number): GearBestOnEntry[] {
  const out: GearBestOnEntry[] = [];
  for (const rec of Object.values(CHARACTER_RECOMMENDATIONS)) {
    if (rec.bisSuitId === suitId) out.push({ charId: rec.charId, tier: 'BiS' });
  }
  for (const rec of Object.values(CHARACTER_RECOMMENDATIONS)) {
    if (rec.altSuitIds.includes(suitId)) out.push({ charId: rec.charId, tier: 'Alt' });
  }
  return out;
}
