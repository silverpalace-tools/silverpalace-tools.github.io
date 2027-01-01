import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'src', 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');

const SITE_ORIGIN = (process.env.SITE_ORIGIN || 'https://sp-tools.cubethefirst.de').replace(/\/+$/, '');
const SITE_NAME = 'Silver Palace Tools';
const DEFAULT_BANNER = 'assets/og/site-banner.png';
const DEFAULT_ICON = 'assets/ui/Silver_palace.png';

const STAT_LABELS = {
  ATK: 'Base ATK',
  ATK_Add: 'Flat ATK',
  ATK_Multi: 'ATK%',
  MAXHP: 'Base HP',
  MAXHP_Add: 'Flat HP',
  MAXHP_Multi: 'HP%',
  DEF: 'Base DEF',
  DEF_Add: 'Flat DEF',
  DEF_Multi: 'DEF%',
  ATK_CriticalChance: 'CRIT Rate',
  ATK_CriticalDamage: 'CRIT DMG',
  ATK_Abn_CriticalChance: 'Resonance CRIT Rate',
  ATK_Abn_CriticalDamage: 'Resonance CRIT DMG',
  ATK_Damage_Add_Rate: 'All DMG Bonus',
  ATK_ElementDamage_Add_Rate: 'Elemental DMG Bonus',
  ATK_PhysicalDamage_Add_Rate: 'Physical DMG Bonus',
  ATK_FireDamage_Add_Rate: 'Ignis DMG%',
  ATK_IceDamage_Add_Rate: 'Glacies DMG%',
  ATK_ThunderDamage_Add_Rate: 'Fulmen DMG%',
  ATK_GravityDamage_Add_Rate: 'Gravitas DMG%',
  ATK_RadiationDamage_Add_Rate: 'Radiatio DMG%',
  ATK_SilverDamage_Add_Rate: 'Alba DMG%',
  ATK_BlackIronDamage_Add_Rate: 'Ferrugo DMG%',
  ATK_Fire_Spec: 'Ignis DMG%',
  ATK_Ice_Spec: 'Glacies DMG%',
  ATK_Thunder_Spec: 'Fulmen DMG%',
  ATK_Gravity_Spec: 'Gravitas DMG%',
  ATK_Radiation_Spec: 'Radiatio DMG%',
  ATK_Silver_Spec: 'Alba DMG%',
  ATK_BlackIron_Spec: 'Ferrugo DMG%',
  ATK_BasicAttackDamage_Add_Rate: 'Standard Attack DMG',
  ATK_ChargedAttackDamage_Add_Rate: 'Charged Attack DMG',
  ATK_SelfSkillDamage_Add_Rate: 'Skill DMG Bonus',
  ATK_ChainSkillDamage_Add_Rate: 'Tactical Assault DMG',
  ATK_ExecutionDamage_Add_Rate: 'Execute DMG',
  ATK_UltimateDamage_Add_Rate: 'Ultimate DMG',
  ATK_StrafeDamage_Add_Rate: 'Strafe DMG',
  ATK_FinalDamage_Add_Rate: 'Final DMG Bonus',
  ATK_IgnoreTargetDefence: 'Ignore DEF',
  ATK_NonBreakDamage: 'Break DMG',
  ATK_Pursue_BreakDEF: 'Break Exploit',
  ATK_Break_Exploit: 'Break Exploit',
  ATK_Heal_Add_Rate: 'Healing Bonus',
  ATK_ElementDamage_Add: 'All Elem DMG%',
  ATK_SkillDamage_Add: 'Skill DMG%',
  ATK_Energy_Charge: 'Ultimate Charge Efficiency',
  Liquid_AbsorbRate: 'Ultimate Charge Efficiency',
  BloodAbsorptionEfficiency: 'Ultimate Charge Efficiency',
  ATK_AbnElem_Master: 'Resonance Mastery',
};

const RARITY_COLORS = {
  5: '#f59e0b',
  4: '#a855f7',
  3: '#38bdf8',
  2: '#34d399',
  1: '#94a3b8',
};

const TIER_COLORS = {
  Boss: '#f43f5e',
  Elite: '#f59e0b',
  Normal: '#94a3b8',
  Dummy: '#38bdf8',
};

const ELEM_DISPLAY = {
  Fire: 'Ignis',
  Ice: 'Glacies',
  Thunder: 'Fulmen',
  Gravity: 'Gravitas',
  Radiation: 'Radiatio',
  Silver: 'Alba',
  BlackIron: 'Ferrugo',
};

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, relPath), 'utf8'));
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanText(s, maxLen = 190) {
  const flat = String(s ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= maxLen) return flat;
  return `${flat.slice(0, maxLen - 1).trimEnd()}…`;
}

function absAssetUrl(rel) {
  const clean = String(rel || DEFAULT_ICON).replace(/^\.?\//, '');
  return `${SITE_ORIGIN}/${clean}`;
}

function sanitizeSegment(seg) {
  return String(seg).replace(/[^a-zA-Z0-9._-]/g, '_');
}

function writeStub(relDir, opts) {
  const outDir = path.join(DIST_DIR, relDir);
  fs.mkdirSync(outDir, { recursive: true });

  const canonicalUrl = `${SITE_ORIGIN}/${relDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')}/`;
  const title = escapeHtml(opts.title);
  const desc = escapeHtml(cleanText(opts.description, 220));
  const imageUrl = escapeHtml(absAssetUrl(opts.image));
  const color = escapeHtml(opts.color || '#d4af68');
  const card = opts.card === 'summary_large_image' ? 'summary_large_image' : 'summary';
  const oembedUrl = escapeHtml(`${SITE_ORIGIN}/oembed/${opts.oembed || 'tools'}.json`);
  const targetRel = opts.redirectTo.startsWith('/') ? opts.redirectTo : `/${opts.redirectTo}`;
  const targetEsc = escapeHtml(targetRel);

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><meta name="description" content="${desc}"><meta name="theme-color" content="${color}"><meta property="og:type" content="website"><meta property="og:site_name" content="${SITE_NAME}"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${imageUrl}"><meta property="og:url" content="${escapeHtml(canonicalUrl)}"><meta name="twitter:card" content="${card}"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${desc}"><meta name="twitter:image" content="${imageUrl}"><link rel="alternate" type="application/json+oembed" href="${oembedUrl}" title="${title}"><meta http-equiv="refresh" content="0;url=${targetEsc}"><script>window.location.replace(${JSON.stringify(targetRel)});</script></head><body style="background:#090b10;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px"><p>Redirecting to <a style="color:#f3d99d" href="${targetEsc}">${title}</a>…</p></body></html>`;

  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
}

function getLevelScale(curve, level, field) {
  if (!Array.isArray(curve) || curve.length === 0) return 10000;
  let row = curve.find((r) => r.level === level);
  if (!row) row = curve[curve.length - 1];
  return Number(row?.[field] ?? 10000);
}

function main() {
  const t0 = Date.now();
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ does not exist. Run vite build before generate-embeds.mjs.');
  }

  const characters = readJson('characters.json');
  const motives = readJson('motives.json');
  const epiphanies = readJson('epiphanies.json');
  const suits = readJson('suits.json');
  const enemies = readJson('enemies.json');
  const questsData = readJson('quests.json');
  const itemsData = readJson('items.json');
  const mapData = readJson('mapData.json');
  const meta = readJson('meta.json');
  const storyDialoguesPath = path.join(PUBLIC_DIR, 'data', 'questDialogues.json');
  const storyDialogues = fs.existsSync(storyDialoguesPath)
    ? JSON.parse(fs.readFileSync(storyDialoguesPath, 'utf8'))
    : { stats: { quests: 0, scenes: 0, lines: 0, speakers: 0 }, quests: [] };

  // 1. Write oEmbed JSON provider/category descriptors (dist/oembed/*.json)
  const oembedDir = path.join(DIST_DIR, 'oembed');
  fs.mkdirSync(oembedDir, { recursive: true });
  const oembedDefs = {
    tools: { author: null, url: SITE_ORIGIN },
    calculator: { author: 'Damage Calculator', url: `${SITE_ORIGIN}/#calculator` },
    buildcard: { author: 'Build Card Generator', url: `${SITE_ORIGIN}/#buildcard` },
    planner: { author: 'Ascension Planner', url: `${SITE_ORIGIN}/#planner` },
    pulls: { author: 'Pull Tracker', url: `${SITE_ORIGIN}/#pulls` },
    gambit: { author: 'Scarlet Gambit Advisor', url: `${SITE_ORIGIN}/#gambit` },
    calendar: { author: 'Version Calendar', url: `${SITE_ORIGIN}/#calendar` },
    codes: { author: 'Redeem Codes', url: `${SITE_ORIGIN}/#codes` },
    map: { author: 'Interactive Map (Silvernia)', url: `${SITE_ORIGIN}/#map` },
    wiki: { author: 'Wiki', url: `${SITE_ORIGIN}/#wiki` },
    characters: { author: 'Wiki · Characters', url: `${SITE_ORIGIN}/?wiki=characters#wiki` },
    motives: { author: 'Wiki · Motives', url: `${SITE_ORIGIN}/?wiki=motives#wiki` },
    epiphanies: { author: 'Wiki · Epiphanies', url: `${SITE_ORIGIN}/?wiki=epiphanies#wiki` },
    suits: { author: 'Wiki · Sub-Equipment', url: `${SITE_ORIGIN}/?wiki=suits#wiki` },
    enemies: { author: 'Wiki · Enemies & Bosses', url: `${SITE_ORIGIN}/?wiki=enemies#wiki` },
    quests: { author: 'Wiki · Quests & Rewards', url: `${SITE_ORIGIN}/?wiki=quests#wiki` },
    story: { author: 'Wiki · Story & Dialogue', url: `${SITE_ORIGIN}/?wiki=story#wiki` },
    items: { author: 'Wiki · Items Database', url: `${SITE_ORIGIN}/?wiki=items#wiki` },
  };
  for (const [key, def] of Object.entries(oembedDefs)) {
    const payload = {
      version: '1.0',
      type: 'link',
      provider_name: SITE_NAME,
      provider_url: SITE_ORIGIN,
      ...(def.author ? { author_name: def.author, author_url: def.url } : {}),
    };
    fs.writeFileSync(path.join(oembedDir, `${key}.json`), JSON.stringify(payload), 'utf8');
  }

  let count = 0;

  // 2. Main Tool Pages (9)
  const toolPages = [
    {
      slug: 'calculator',
      title: 'Damage Calculator — Silver Palace Tools',
      description:
        'Silver Palace combat damage calculator with full skill multipliers, Catalysts, Epiphanies, Sub-Equipment, Team Buffs & rotations.',
      color: '#d4af68',
      card: 'summary_large_image',
      image: DEFAULT_BANNER,
      oembed: 'calculator',
      redirectTo: '/#calculator',
    },
    {
      slug: 'buildcard',
      title: 'Build Card Generator — Silver Palace Tools',
      description:
        'Create and export shareable Silver Palace character build cards with stats, constellations, skills, Motives, Epiphanies, Catalysts & custom art.',
      color: '#f3d99d',
      card: 'summary_large_image',
      image: DEFAULT_BANNER,
      oembed: 'buildcard',
      redirectTo: '/#buildcard',
    },
    {
      slug: 'planner',
      title: 'Ascension Planner — Silver Palace Tools',
      description:
        'Plan character, Motive, skill & method upgrades — calculate exact materials, remaining Vitality cost, and jump directly to map farm spots.',
      color: '#34d399',
      card: 'summary_large_image',
      image: DEFAULT_BANNER,
      oembed: 'planner',
      redirectTo: '/#planner',
    },
    {
      slug: 'pulls',
      title: 'Revelation Pull Tracker — Silver Palace Tools',
      description:
        'Track Silver Palace gacha history, pity counters, 50/50 rates & Global Community Stats. Supports Windows PowerShell + Mobile/Linux Screenshots & Video OCR.',
      color: '#c084fc',
      card: 'summary',
      image: 'assets/gacha/T_GachaUI_TabPortrait_LimitedCharacter_Ashley.png',
      oembed: 'pulls',
      redirectTo: '/#pulls',
    },
    {
      slug: 'gambit',
      title: 'Scarlet Gambit Advisor — Silver Palace Tools',
      description:
        'Optimal hand solver, discard EV calculator, Table Service shop evaluator & standalone Windows click-through overlay for Scarlet Gambit.',
      color: '#f43f5e',
      card: 'summary',
      image: 'assets/balatro/players/1.webp',
      oembed: 'gambit',
      redirectTo: '/#gambit',
    },
    {
      slug: 'calendar',
      title: 'Version Calendar — Silver Palace Tools',
      description:
        'Silver Palace banner schedules, event timelines, and live countdown timers for current and upcoming patches.',
      color: '#38bdf8',
      card: 'summary_large_image',
      image: DEFAULT_BANNER,
      oembed: 'calendar',
      redirectTo: '/#calendar',
    },
    {
      slug: 'codes',
      title: 'Redeem Codes — Silver Palace Tools',
      description:
        'Active Silver Palace redemption codes with full reward lists and one-click copy.',
      color: '#f59e0b',
      card: 'summary',
      image: DEFAULT_ICON,
      oembed: 'codes',
      redirectTo: '/#codes',
    },
    {
      slug: 'map',
      title: 'Interactive Map (Silvernia) — Silver Palace Tools',
      description: `Full Silvernia surface & sewer maps with ${mapData.pins.length.toLocaleString('en-US')}+ tracked chests, combination vaults, Catalyst bosses, enigmas, lore collectibles & progress sync.`,
      color: '#d4af68',
      card: 'summary_large_image',
      image: 'assets/map/overview.webp',
      oembed: 'map',
      redirectTo: '/#map',
    },
    {
      slug: 'wiki',
      title: 'Silver Palace Compendium (Wiki)',
      description: `Game-verified database of all ${characters.length} Characters, BiS loadouts, ${motives.length} Motives, ${epiphanies.length} Epiphanies, ${suits.length} Sub-Equipment suits, ${enemies.length} Enemies, ${questsData.quests.length} Quests & ${itemsData.items.length.toLocaleString('en-US')} Items.`,
      color: '#d4af68',
      card: 'summary_large_image',
      image: DEFAULT_BANNER,
      oembed: 'wiki',
      redirectTo: '/#wiki',
    },
  ];

  for (const p of toolPages) {
    writeStub(`s/${p.slug}`, p);
    count++;
  }

  // 3. Wiki Section Pages (6)
  const wikiSections = [
    {
      sec: 'characters',
      title: 'Characters — Silver Palace Wiki',
      description: `All ${characters.length} playable Characters with Lv. 1–80 stats, BiS loadouts, full skill multipliers, Character Methods & Constellations.`,
      color: '#d4af68',
      card: 'summary',
      image: 'assets/characters/bust/T_Character_Bust_1501.png',
    },
    {
      sec: 'motives',
      title: 'Motives (Weapons) — Silver Palace Wiki',
      description: `All ${motives.length} Motives with base ATK/HP scaling, R1–R5 passive effects, substats & Best-on-Character recommendations.`,
      color: '#a855f7',
      card: 'summary_large_image',
      image: 'assets/og/motives/12053001.webp',
    },
    {
      sec: 'epiphanies',
      title: 'Epiphanies — Silver Palace Wiki',
      description: `All ${epiphanies.length} Epiphanies (Main Equipment) with +0 to +5 Flower Refine scaling, main/sub stats & BiS character pairings.`,
      color: '#38bdf8',
      card: 'summary',
      image: epiphanies[0]?.icon || DEFAULT_ICON,
    },
    {
      sec: 'suits',
      title: 'Sub-Equipment Suits — Silver Palace Wiki',
      description: `All ${suits.length} Sub-Equipment 4-piece sets with slot stats (HP/ATK/DEF), set bonuses & Best-on-Character pairings.`,
      color: '#fb923c',
      card: 'summary',
      image: suits[0]?.icon || DEFAULT_ICON,
    },
    {
      sec: 'enemies',
      title: 'Enemies & Bosses — Silver Palace Wiki',
      description: `All ${enemies.length} Enemies & Bosses with level-scaled HP/DEF and complete 7-element Resistance tables.`,
      color: '#f43f5e',
      card: 'summary',
      image: enemies.find((e) => e.icon)?.icon || DEFAULT_ICON,
    },
    {
      sec: 'quests',
      title: 'Quests & Rewards — Silver Palace Wiki',
      description: `All ${questsData.quests.length} Quests & World Exploration tasks with objectives, locations, total Reactor Crystals, Ounce & EXP rewards.`,
      color: '#34d399',
      card: 'summary',
      image: DEFAULT_ICON,
    },
    {
      sec: 'story',
      title: 'Story & Quest Dialogue Reader — Silver Palace Wiki',
      description: `Complete spoiler-protected archive of ${storyDialogues.stats?.quests || storyDialogues.quests.length} quests, ${(storyDialogues.stats?.scenes || 0).toLocaleString('en-US')} scenes & ${(storyDialogues.stats?.lines || 0).toLocaleString('en-US')} spoken dialogue lines with full-text & speaker search.`,
      color: '#d4af68',
      card: 'summary',
      image: DEFAULT_ICON,
    },
    {
      sec: 'items',
      title: 'Items Database — Silver Palace Wiki',
      description: `Complete catalog of all ${itemsData.items.length.toLocaleString('en-US')} Silver Palace items with icons, lore, crafting recipes, drop sources, quest rewards & map links.`,
      color: '#f3d99d',
      card: 'summary',
      image: 'assets/materials/770002.webp',
    },
  ];
  for (const s of wikiSections) {
    writeStub(`s/wiki/${s.sec}`, {
      ...s,
      oembed: s.sec,
      redirectTo: `/?wiki=${s.sec}#wiki`,
    });
    count++;
  }

  // 4. Individual Characters (21 + sub-tabs)
  const lv80CharCurve =
    (meta.charLevelCurve || []).find((r) => r.level === 80 && r.breakLevel === 6) ||
    (meta.charLevelCurve || []).filter((r) => r.level === 80).slice(-1)[0] || {
      hp: 10000,
      atk: 10000,
      def: 10000,
    };

  for (const c of characters) {
    const bs = c.baseStats || {};
    const hp80 = Math.floor(((bs.MAXHP || 0) * (lv80CharCurve.hp || 10000)) / 10000);
    const atk80 = Math.floor(((bs.ATK || 0) * (lv80CharCurve.atk || 10000)) / 10000);
    const def80 = Math.floor(((bs.DEF || 0) * (lv80CharCurve.def || 10000)) / 10000);
    const baseDesc = `${c.rarity}★ ${c.elementName} · ${c.identityName} · Lv.80 Base: ${hp80.toLocaleString('en-US')} HP · ${atk80.toLocaleString('en-US')} ATK · ${def80.toLocaleString('en-US')} DEF. View BiS loadouts, skill multipliers, Character Methods & Constellations.`;
    const img = c.bustIcon || c.headIcon || DEFAULT_ICON;
    const color = c.elementColor || RARITY_COLORS[c.rarity] || '#d4af68';

    writeStub(`s/wiki/characters/${c.id}`, {
      title: `${c.name} (${c.rarity}★ ${c.elementName} · ${c.identityName}) — Silver Palace Wiki`,
      description: baseDesc,
      color,
      card: 'summary',
      image: img,
      oembed: 'characters',
      redirectTo: `/?wiki=characters&id=${c.id}#wiki`,
    });
    count++;

    const subTabs = [
      { tab: 'skills', label: 'Skills & Multipliers', hint: 'Full Lv.1–10 skill scaling tables, hit counts, and combat descriptions.' },
      { tab: 'methods', label: 'Character Methods', hint: 'All 5-branch Character Method stat nodes and unlock levels.' },
      { tab: 'constellations', label: 'Constellations (C1–C6)', hint: 'All 6 Constellation upgrades, passive effects, and stat bonuses.' },
      ...(fs.existsSync(path.join(PUBLIC_DIR, 'assets', 'char3d', `${c.id}.glb`))
        ? [{ tab: 'model3d', label: '3D Model Viewer', hint: 'Interactive 3D character model viewer with facial expressions & auto-blink.' }]
        : []),
    ];
    for (const st of subTabs) {
      writeStub(`s/wiki/characters/${c.id}/${st.tab}`, {
        title: `${c.name} — ${st.label} | Silver Palace Wiki`,
        description: `${c.rarity}★ ${c.elementName} · ${c.identityName}. ${st.hint}`,
        color,
        card: 'summary',
        image: img,
        oembed: 'characters',
        redirectTo: `/?wiki=characters&id=${c.id}&tab=${st.tab}#wiki`,
      });
      count++;
    }
  }

  // 5. Individual Motives (72 — uses wide CharacterWeapon_Middle banners!)
  const lv80MotiveCurve =
    (meta.motiveLevelCurve || []).find((r) => r.level === 80 && r.breakLevel === 7) ||
    (meta.motiveLevelCurve || []).filter((r) => r.level === 80).slice(-1)[0] || {
      atk: 10000,
      hp: 10000,
    };
  for (const m of motives) {
    const midWebp = `assets/og/motives/${m.id}.webp`;
    const hasWideArt = fs.existsSync(path.join(PUBLIC_DIR, midWebp));
    const atk80 = Math.floor(((m.rawATK || 0) * (lv80MotiveCurve.atk || 10000)) / 10000);
    const hp80 = Math.floor(((m.rawHP || 0) * (lv80MotiveCurve.hp || 10000)) / 10000);
    const subLabel = STAT_LABELS[m.subStatType] || m.subStatType || '';
    const r1 = m.refines?.[0];
    const parts = [
      `Lv.80: ${atk80} ATK${hp80 > 0 ? ` · ${hp80} HP` : ''}`,
      subLabel ? `Substat: ${subLabel}` : '',
      r1?.desc ? `${r1.name ? `${r1.name}: ` : ''}${r1.desc}` : '',
    ].filter(Boolean);

    writeStub(`s/wiki/motives/${m.id}`, {
      title: `${m.name} (${m.rarity}★ ${m.identityName} Motive) — Silver Palace Wiki`,
      description: parts.join(' · '),
      color: RARITY_COLORS[m.rarity] || '#d4af68',
      card: hasWideArt ? 'summary_large_image' : 'summary',
      image: hasWideArt ? midWebp : m.icon || DEFAULT_ICON,
      oembed: 'motives',
      redirectTo: `/?wiki=motives&id=${m.id}#wiki`,
    });
    count++;
  }

  // 6. Individual Epiphanies (29)
  for (const ep of epiphanies) {
    const mainLabel = STAT_LABELS[ep.mainStat?.attr] || ep.mainStat?.attr || '';
    const subLabel = STAT_LABELS[ep.subStat?.attr] || ep.subStat?.attr || '';
    const parts = [
      mainLabel ? `Main: ${mainLabel}` : '',
      subLabel ? `Sub: ${subLabel}` : '',
      ep.desc || '',
    ].filter(Boolean);

    writeStub(`s/wiki/epiphanies/${ep.id}`, {
      title: `${ep.name} (Epiphany) — Silver Palace Wiki`,
      description: parts.join(' · '),
      color: '#d4af68',
      card: 'summary',
      image: ep.icon || DEFAULT_ICON,
      oembed: 'epiphanies',
      redirectTo: `/?wiki=epiphanies&id=${ep.id}#wiki`,
    });
    count++;
  }

  // 7. Individual Sub-Equipment Suits (16)
  for (const suit of suits) {
    writeStub(`s/wiki/suits/${suit.id}`, {
      title: `${suit.name} (Sub-Equipment Set) — Silver Palace Wiki`,
      description: suit.desc ? `4-Piece Bonus: ${suit.desc}` : `4-piece Sub-Equipment set stats & Best-on-Character recommendations.`,
      color: '#d4af68',
      card: 'summary',
      image: suit.icon || DEFAULT_ICON,
      oembed: 'suits',
      redirectTo: `/?wiki=suits&id=${suit.id}#wiki`,
    });
    count++;
  }

  // 8. Individual Enemies & Bosses (87)
  const lv80MonCurve = (meta.monsterLevelCurve || []).find((r) => r.level === 80) || { hp: 10000, def: 10000 };
  for (const en of enemies) {
    const def80 = Math.round(((en.baseDef || 100) * (lv80MonCurve.def || 10000) * (en.defScale || 1)) / 10000);
    const resObj = en.resistances || {};
    const weakElems = [];
    const resistElems = [];
    for (const [k, label] of Object.entries(ELEM_DISPLAY)) {
      const pct = Math.round((resObj[k] ?? 0) * 100);
      if (pct < 0) weakElems.push(`${label} ${pct}%`);
      else if (pct >= 20) resistElems.push(`${label} +${pct}%`);
    }
    const baseResVals = Object.keys(ELEM_DISPLAY).map((k) => Math.round((resObj[k] ?? 0) * 100));
    const allSame = baseResVals.every((v) => v === baseResVals[0]);

    const resSummary =
      weakElems.length > 0 || resistElems.length > 0
        ? [
            weakElems.length ? `Weak: ${weakElems.join(', ')}` : '',
            resistElems.length ? `High RES: ${resistElems.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : allSame
        ? `All Elem RES: ${baseResVals[0] > 0 ? `+${baseResVals[0]}%` : `${baseResVals[0]}%`}`
        : '7-Element RES Profile';

    const parts = [
      `Tier: ${en.tier}`,
      `Lv.80 DEF: ${def80}`,
      en.unstunDr > 0 ? `Unstun DR: ${Math.round(en.unstunDr * 100)}%` : '',
      resSummary,
    ].filter(Boolean);

    writeStub(`s/wiki/enemies/${en.id}`, {
      title: `${en.name} (${en.tier}) — Silver Palace Wiki`,
      description: parts.join(' · '),
      color: TIER_COLORS[en.tier] || '#f43f5e',
      card: 'summary',
      image: en.icon || DEFAULT_ICON,
      oembed: 'enemies',
      redirectTo: `/?wiki=enemies&id=${en.id}#wiki`,
    });
    count++;
  }

  // 9. Individual Quests & Rewards (413)
  const questCatById = new Map((questsData.categories || []).map((c) => [c.id, c]));
  const questItems = questsData.items || {};
  for (const qu of questsData.quests || []) {
    const cat = questCatById.get(qu.cat);
    const rewardStr = (qu.rewards || [])
      .slice(0, 4)
      .map((rw) => {
        const it = questItems[String(rw.id)];
        return `${Number(rw.qty).toLocaleString('en-US')}× ${it?.name || `Item #${rw.id}`}`;
      })
      .join(', ');
    const parts = [
      qu.area ? `Location: ${qu.area}` : '',
      rewardStr ? `Rewards: ${rewardStr}` : '',
      qu.desc || '',
    ].filter(Boolean);

    writeStub(`s/wiki/quests/${qu.id}`, {
      title: `${qu.name} (${cat?.name || qu.cat}) — Silver Palace Wiki`,
      description: parts.join(' · ') || 'Silver Palace quest details, objectives & rewards.',
      color: cat?.color || '#34d399',
      card: 'summary',
      image: DEFAULT_ICON,
      oembed: 'quests',
      redirectTo: `/?wiki=quests&id=${qu.id}#wiki`,
    });
    count++;
  }

  // 9A. Individual Story & Dialogue Quest Transcripts (174 — spoiler-safe embeds)
  const STORY_TYPE_COLORS = {
    'Major Cases': '#d4af68',
    'Private Requests': '#a855f7',
    'Rendezvous Invitation': '#f43f5e',
    'Curious Deduction': '#38bdf8',
    'Collective Nightmares': '#d946ef',
    'Anecdote Quest': '#34d399',
    'Business Expansion': '#f59e0b',
    'Advancement Test': '#818cf8',
  };
  for (const sq of storyDialogues.quests || []) {
    const scCount = Array.isArray(sq.scenes) ? sq.scenes.length : 0;
    const spCount = Array.isArray(sq.speakers) ? sq.speakers.length : 0;
    writeStub(`s/wiki/story/${sq.id}`, {
      title: `${sq.title} (${sq.type}) — Silver Palace Story & Dialogue`,
      description: `${scCount} scenes · ${Number(sq.lineCount || 0).toLocaleString('en-US')} spoken lines · ${spCount} speakers. Full chronological quest transcript with player choices & live Detective pronouns.`,
      color: STORY_TYPE_COLORS[sq.type] || '#d4af68',
      card: 'summary',
      image: DEFAULT_ICON,
      oembed: 'story',
      redirectTo: `/?wiki=story&id=${sq.id}#wiki`,
    });
    count++;
  }

  // 9B. Individual Items (1,334)
  const itemCatById = new Map((itemsData.categories || []).map((c) => [c.id, c]));
  for (const it of itemsData.items || []) {
    const cat = itemCatById.get(it.cat);
    const rareLabel =
      Array.isArray(it.rarities) && it.rarities.length > 1
        ? `${it.rarities[0]}★–${it.rarities[it.rarities.length - 1]}★`
        : `${it.rarity}★`;
    const parts = [
      `${rareLabel} ${it.subType || cat?.name || 'Item'}`,
      it.sources && it.sources.length > 0 ? `Obtain: ${it.sources.slice(0, 2).join(', ')}` : '',
      it.desc || it.lore || '',
    ].filter(Boolean);

    writeStub(`s/wiki/items/${it.id}`, {
      title: `${it.name} (${rareLabel}) — Silver Palace Wiki`,
      description: parts.join(' · '),
      color: RARITY_COLORS[it.rarity] || cat?.color || '#d4af68',
      card: 'summary',
      image: it.icon || DEFAULT_ICON,
      oembed: 'items',
      redirectTo: `/?wiki=items&id=${it.id}#wiki`,
    });
    count++;
  }

  // 10. Individual Map Pins (4,568)
  const catById = new Map((mapData.categories || []).map((c) => [c.id, c]));
  const districtById = new Map((mapData.districts || []).map((d) => [d.id, d.name]));
  const layerNames = {
    surface: 'Surface',
    sewer: 'Sewers (Underground)',
    interior: 'Interior',
  };

  for (const pin of mapData.pins || []) {
    const cat = catById.get(pin.cat);
    const seg = sanitizeSegment(pin.id);
    const catName = cat?.name || pin.cat || 'Map Pin';
    const districtName = pin.district ? districtById.get(pin.district) || pin.district : '';
    const layerLabel = layerNames[pin.layer] || (pin.layer ? String(pin.layer) : 'Surface');
    const locLabel = districtName ? `${districtName} (${layerLabel})` : layerLabel;
    const coords =
      pin.wx != null && pin.wy != null
        ? `Coords (${Math.round(pin.wx)}, ${Math.round(pin.wy)}${pin.wz != null ? `, ${Math.round(pin.wz)}` : ''})`
        : '';

    const parts = [locLabel, coords, pin.desc || ''].filter(Boolean);
    const iconRel = cat?.icon ? `assets/map/icons/${cat.icon}` : 'assets/map/overview.webp';

    writeStub(`s/map/${seg}`, {
      title: `${pin.name || catName} (${catName}) — Silvernia Map`,
      description: parts.join(' · '),
      color: cat?.color || '#d4af68',
      card: 'summary',
      image: iconRel,
      oembed: 'map',
      redirectTo: `/?pin=${encodeURIComponent(pin.id)}#map`,
    });
    count++;
  }

  console.log(
    `Generated ${count.toLocaleString()} static oEmbed/OpenGraph stubs + ${Object.keys(oembedDefs).length} oEmbed JSONs in ${Date.now() - t0}ms`
  );
}

main();
