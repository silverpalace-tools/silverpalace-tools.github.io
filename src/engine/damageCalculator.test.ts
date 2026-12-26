import { describe, it, expect } from 'vitest';
import characters from '../data/characters.json';
import enemies from '../data/enemies.json';
import motives from '../data/motives.json';
import epiphanies from '../data/epiphanies.json';
import enchants from '../data/enchants.json';
import suits from '../data/suits.json';
import catalysts from '../data/catalysts.json';
import meta from '../data/meta.json';
import {
  calculateHitDamage,
  collectSquadTeamCatalystBuffs,
  computeAutoVulnerabilityMult,
  computeCharacterStats,
  getCharacterBasicCombo,
  getCharacterReactorCost,
  getEnemyDefAtLevel,
  getSubEquipmentPieceStats,
  mergeTeamBuffsWithSquadCatalysts,
  STAT_LABELS,
} from './damageCalculator';
import { simulateRotation } from './rotationSimulator';
import type {
  BuildConfig,
  CatalystDef,
  CharacterDef,
  EnchantDef,
  EnemyDef,
  EnemyState,
  EpiphanyDef,
  GameMeta,
  MotiveDef,
  SubSuitDef,
} from '../types';

const defaultBuild: BuildConfig = {
  charLevel: 80,
  charBreak: 6,
  includeTalents: false,
  includePassiveSkill: false,
  constellationLevel: 0,
  includeConstellationStats: false,
  motiveId: null,
  motiveLevel: 80,
  motiveBreak: 7,
  motiveRefine: 1,
  includeMotivePassive: false,
  epiphanyId: null,
  epiphanyRarity: 5,
  epiphanySubRefine: 0,
  includeEpiphanyPassive: false,
  endingEffects: [
    { enchantId: null, pips: 1 },
    { enchantId: null, pips: 1 },
    { enchantId: null, pips: 1 },
    { enchantId: null, pips: 1 },
  ],
  suitId: null,
  includeSuitPassive: false,
  subEquipment: [
    { suitId: null, rarity: 5, level: 60, refine: 0 },
    { suitId: null, rarity: 5, level: 60, refine: 0 },
    { suitId: null, rarity: 5, level: 60, refine: 0 },
    { suitId: null, rarity: 5, level: 60, refine: 0 },
  ],
  subFlatAtk: 0,
  subFlatHp: 0,
  subFlatDef: 0,
  subAtkPct: 0,
  subHpPct: 0,
  subDefPct: 0,
  subCritRate: 0,
  subCritDmg: 0,
  subElemDmg: 0,
  subAllDmg: 0,
  subSkillDmg: 0,
  subIgnoreDef: 0,
  subNonBreakDmg: 0,
  subFinalDmg: 0,
  buffAtkPct: 0,
  buffCritRate: 0,
  buffCritDmg: 0,
  buffDmgBonus: 0,
  buffSkillMvBonus: 0,
  buffFinalDmg: 0,
  overrideAtk: '',
  overrideHp: '',
  overrideDef: '',
  overrideCritRate: '',
  overrideCritDmg: '',
};

describe('Silver Palace Damage Calculator Engine', () => {
  const typedMeta = meta as unknown as GameMeta;
  const munin = (characters as unknown as CharacterDef[]).find((c) => c.id === 1001)!;
  const dummy = (enemies as unknown as EnemyDef[]).find((e) => e.id === 0)!;
  const doppelganger = (motives as unknown as MotiveDef[]).find((m) => m.id === 12051001)!;

  it('has all 21 playable characters with skills and hits', () => {
    expect(characters.length).toBe(21);
    for (const c of characters as unknown as CharacterDef[]) {
      expect(c.skills.length).toBeGreaterThanOrEqual(4);
      const totalHits = c.skills.reduce((acc, s) => acc + s.hits.length, 0);
      expect(totalHits).toBeGreaterThan(0);
    }
  });

  it('computes exact Lv.80 character + Motive base stats matching game tables', () => {
    const stats = computeCharacterStats(
      munin,
      { ...defaultBuild, motiveId: doppelganger.id },
      typedMeta,
      doppelganger,
      null,
      [],
      []
    );
    // Munin Lv80 Break6: floor(428 * 12500 / 10000) = 535
    expect(stats.charBaseAtk).toBe(535);
    // Doppelganger Lv80 Break7: floor(441 * 12500 / 10000) = 551
    expect(stats.motiveBaseAtk).toBe(551);
    expect(stats.totalBaseAtk).toBe(1086);
    // Substat ATK_Multi = 1600 (16%); OutsideAttributeData.lua floors ExtraValue_NoRatio
    expect(stats.atkPct).toBeCloseTo(0.16, 4);
    expect(stats.finalAtk).toBe(1086 + Math.floor(1086.25 * 0.16));
  });

  it('computes Lv.80 enemy DEF and damage formula accurately', () => {
    const enemyDef = getEnemyDefAtLevel(typedMeta, dummy, 80);
    expect(enemyDef).toBeCloseTo(500, 2);

    const stats = computeCharacterStats(
      munin,
      { ...defaultBuild, overrideAtk: '2000', overrideCritRate: '50', overrideCritDmg: '100' },
      typedMeta,
      null,
      null,
      [],
      []
    );

    const firstMove = munin.skills[0].methods[0]; // 1st-strike DMG (19.92% at Lv.1)
    const enemyState: EnemyState = {
      enemyId: 0,
      level: 80,
      isStunned: true,
      defShredPct: 0,
      resShredPct: 0,
      customDefOverride: '',
      customResOverride: '',
      customUnstunDrOverride: '',
      customHp: 0,
    };

    const res = calculateHitDamage(firstMove, 1, stats, dummy, enemyState, typedMeta, {
      defK: 1000,
      defFormulaMode: 'fixed',
      halveNegativeRes: true,
    });

    // BaseHit = 2000 * 0.1992 = 398.4; DefMult = 1000 / 1500 = 0.666667; ResMult = 1.0
    const expectedNonCrit = 2000 * firstMove.scales[0] * (1000 / 1500);
    expect(res.nonCrit).toBeCloseTo(expectedNonCrit, 2);
    expect(res.crit).toBeCloseTo(expectedNonCrit * 2, 2);
    expect(res.avg).toBeCloseTo(expectedNonCrit * 1.5, 2);
  });

  it('applies Unstunned DR when enemy is unstunned and removes it when stunned', () => {
    const unstunEnemy = (enemies as unknown as EnemyDef[]).find((e) => e.unstunDr > 0)!;
    expect(unstunEnemy).toBeTruthy();

    const stats = computeCharacterStats(
      munin,
      { ...defaultBuild, overrideAtk: '2000' },
      typedMeta,
      null,
      null,
      [],
      []
    );
    const move = munin.skills[0].methods[0];

    const unstunRes = calculateHitDamage(
      move,
      10,
      stats,
      unstunEnemy,
      {
        enemyId: unstunEnemy.id,
        level: 80,
        isStunned: false,
        defShredPct: 0,
        resShredPct: 0,
        customDefOverride: '',
        customResOverride: '',
        customUnstunDrOverride: '',
        customHp: 0,
      },
      typedMeta,
      { defK: 1000, halveNegativeRes: true }
    );

    const stunRes = calculateHitDamage(
      move,
      10,
      stats,
      unstunEnemy,
      {
        enemyId: unstunEnemy.id,
        level: 80,
        isStunned: true,
        defShredPct: 0,
        resShredPct: 0,
        customDefOverride: '',
        customResOverride: '',
        customUnstunDrOverride: '',
        customHp: 0,
      },
      typedMeta,
      { defK: 1000, halveNegativeRes: true }
    );

    expect(unstunRes.nonCrit / stunRes.nonCrit).toBeCloseTo(1 - unstunEnemy.unstunDr, 4);
  });

  it('produces valid finite numbers for all 21 characters, all 360 moves, and all 742 engine hits', () => {
    const allChars = characters as unknown as CharacterDef[];
    const allEnemies = enemies as unknown as EnemyDef[];
    const boss = allEnemies.find((e) => e.tier === 'Boss')!;
    const enemyState: EnemyState = {
      enemyId: boss.id,
      level: 80,
      isStunned: false,
      defShredPct: 10,
      resShredPct: 10,
      customDefOverride: '',
      customResOverride: '',
      customUnstunDrOverride: '',
      customHp: 0,
    };

    let moveCount = 0;
    let hitCount = 0;

    for (const c of allChars) {
      const stats = computeCharacterStats(
        c,
        { ...defaultBuild, includeTalents: true, constellationLevel: 6, includeConstellationStats: true },
        typedMeta,
        null,
        null,
        [],
        []
      );
      expect(Number.isFinite(stats.finalAtk)).toBe(true);
      expect(stats.finalAtk).toBeGreaterThan(0);

      for (const sk of c.skills) {
        for (const m of sk.methods) {
          const r = calculateHitDamage(m, 10, stats, boss, enemyState, typedMeta, {
            defK: 1000,
            halveNegativeRes: true,
          });
          expect(Number.isFinite(r.nonCrit)).toBe(true);
          expect(Number.isFinite(r.crit)).toBe(true);
          expect(Number.isFinite(r.avg)).toBe(true);
          expect(r.avg).toBeGreaterThanOrEqual(0);
          moveCount++;
        }
        for (const h of sk.hits) {
          const r = calculateHitDamage(h, 10, stats, boss, enemyState, typedMeta, {
            defK: 1000,
            halveNegativeRes: true,
          });
          expect(Number.isFinite(r.nonCrit)).toBe(true);
          expect(Number.isFinite(r.crit)).toBe(true);
          expect(Number.isFinite(r.avg)).toBe(true);
          expect(r.avg).toBeGreaterThanOrEqual(0);
          hitCount++;
        }
      }
    }

    expect(moveCount).toBe(360);
    expect(hitCount).toBe(742);
  });

  it('applies universal and element-specific team buffs properly', () => {
    const ashley = (characters as unknown as CharacterDef[]).find((c) => c.id === 1501)!; // Ignis (Fire)
    const teamBuffsList = [
      {
        id: 't1',
        category: 'Character' as const,
        name: 'Team ATK',
        source: 'Test',
        desc: '',
        icon: '',
        effects: { atkPct: 20, critDmg: 25 },
      },
      {
        id: 't2',
        category: 'Character' as const,
        name: 'Ignis Only',
        source: 'Test',
        desc: '',
        icon: '',
        element: 'Fire' as const,
        effects: { elemDmg: 15 },
      },
    ];

    const muninBase = computeCharacterStats(munin, defaultBuild, typedMeta, null, null, [], [], []);
    const muninBuffed = computeCharacterStats(munin, defaultBuild, typedMeta, null, null, [], [], teamBuffsList);
    const ashleyBuffed = computeCharacterStats(ashley, defaultBuild, typedMeta, null, null, [], [], teamBuffsList);

    // Universal buffs apply to both Munin (Gravity) and Ashley (Fire)
    expect(muninBuffed.atkPct - muninBase.atkPct).toBeCloseTo(0.20, 4);
    expect(muninBuffed.critDmg - muninBase.critDmg).toBeCloseTo(0.25, 4);
    // Element-specific Fire buff applies ONLY to Ashley, not Munin
    expect(muninBuffed.elementDmg.Gravity).toBeCloseTo(0, 4);
    expect(ashleyBuffed.elementDmg.Fire).toBeCloseTo(0.15, 4);
  });

  it('detects numbered Basic Attack Combo (1-N) for every single playable character', () => {
    for (const c of characters as unknown as CharacterDef[]) {
      const combo = getCharacterBasicCombo(c);
      expect(combo, `Missing basic combo for ${c.name}`).not.toBeNull();
      expect(combo!.methodIds.length).toBeGreaterThanOrEqual(3);
      expect(combo!.methodIds.length).toBeLessThanOrEqual(6);
    }
  });

  it('matches live Epiphany main stat, refine-scaling flower substat, and 4 Ending Effects (Cinderella 5★ +5 & Bloodline Feud 4★ +0)', () => {
    const typedEpiphanies = epiphanies as unknown as EpiphanyDef[];
    const typedEnchants = enchants as unknown as EnchantDef[];
    const cinderella = typedEpiphanies.find((e) => e.id === 17)!;
    const bloodline = typedEpiphanies.find((e) => e.id === 6)!;

    // Live Screenshot 1: Cinderella 5★ +5 refine
    // Main: ATK % 14.00% (fixed)
    // Substat (flower): Ignis DMG Bonus 4.00% -> 16.00% at +5 refine
    // Ending Effects: Skill DMG Bonus +38.08% (4 pips), CRIT Rate +16.32% (2 pips),
    //                 CRIT DMG +16.32% (1 pip), ATK % +13.60% (2 pips)
    const cindStats = computeCharacterStats(
      munin,
      {
        ...defaultBuild,
        epiphanyId: cinderella.id,
        epiphanyRarity: 5,
        epiphanySubRefine: 5,
        includeEpiphanyPassive: false,
        endingEffects: [
          { enchantId: 11, pips: 4 }, // Skill DMG Bonus
          { enchantId: 7, pips: 2 },  // CRIT Rate
          { enchantId: 8, pips: 1 },  // CRIT DMG
          { enchantId: 5, pips: 2 },  // ATK %
        ],
      },
      typedMeta,
      null,
      cinderella,
      typedEnchants,
      []
    );

    expect(cindStats.atkPct).toBeCloseTo(0.14 + 0.136, 5);
    expect(cindStats.elementDmg.Fire).toBeCloseTo(0.16, 5);
    expect(cindStats.selfSkillDmg).toBeCloseTo(0.3808, 5);
    expect(cindStats.critRate).toBeCloseTo(0.05 + 0.1632, 5);
    expect(cindStats.critDmg).toBeCloseTo(0.5 + 0.1632, 5);

    // Live Screenshot 2: Cinderella 5★ +0 refine (Main stays 14.00%, Substat is 4.00%)
    const cindUnrefined = computeCharacterStats(
      munin,
      {
        ...defaultBuild,
        epiphanyId: cinderella.id,
        epiphanyRarity: 5,
        epiphanySubRefine: 0,
        includeEpiphanyPassive: false,
      },
      typedMeta,
      null,
      cinderella,
      typedEnchants,
      []
    );
    expect(cindUnrefined.atkPct).toBeCloseTo(0.14, 5);
    expect(cindUnrefined.elementDmg.Fire).toBeCloseTo(0.04, 5);

    // Live Screenshot 6: Bloodline Feud 4★ +0 refine (ATK % 8.92%, Ultimate Charge Efficiency 3.24%)
    const bfStats = computeCharacterStats(
      munin,
      {
        ...defaultBuild,
        epiphanyId: bloodline.id,
        epiphanyRarity: 4,
        epiphanySubRefine: 0,
        includeEpiphanyPassive: false,
      },
      typedMeta,
      null,
      bloodline,
      typedEnchants,
      []
    );
    expect(bfStats.atkPct).toBeCloseTo(0.0892, 5);
    expect(bfStats.liquidAbsorbRate).toBeCloseTo(1.0 + 0.0324, 5);

    // Skill-level Ending Effect (+3 All Skills Lv at 3 pips)
    const skLvStats = computeCharacterStats(
      munin,
      {
        ...defaultBuild,
        epiphanyId: cinderella.id,
        epiphanyRarity: 5,
        endingEffects: [
          { enchantId: 22, pips: 3 }, // All Skills Lv +3
          { enchantId: 19, pips: 2 }, // Skill Lv +2
          { enchantId: null, pips: 1 },
          { enchantId: null, pips: 1 },
        ],
      },
      typedMeta,
      null,
      cinderella,
      typedEnchants,
      []
    );
    expect(skLvStats.bonusSkillLevels[1]).toBe(3);
    expect(skLvStats.bonusSkillLevels[2]).toBe(5);
    expect(skLvStats.bonusSkillLevels[3]).toBe(3);
    expect(skLvStats.bonusSkillLevels[4]).toBe(3);
  });

  it('matches live 4-slot Sub-Equipment stats & 4/4 Set Effect (Embers and Flame Lv.60 screenshots)', () => {
    const typedSuits = suits as unknown as SubSuitDef[];
    const embers = typedSuits.find((s) => s.id === 13)!;
    expect(embers.name).toBe('Embers and Flame');
    expect(embers.pieces.length).toBe(4);

    // Verify exact individual pieces against user's 4 live screenshots:
    // Slot 1 Head: 4★ Lv.60 +0 -> HP 882, ATK 130
    const p1 = getSubEquipmentPieceStats(
      embers.pieces[0],
      { suitId: 13, rarity: 4, level: 60, refine: 0 },
      typedMeta
    );
    expect(p1.mainAttr).toBe('MAXHP_Add');
    expect(p1.mainValue).toBe(882);
    expect(p1.subAttr).toBe('ATK_Add');
    expect(p1.subValue).toBe(130);

    // Slot 2 Neck: 4★ Lv.60 +0 -> ATK 162, ATK % 12.00%
    const p2 = getSubEquipmentPieceStats(
      embers.pieces[1],
      { suitId: 13, rarity: 4, level: 60, refine: 0 },
      typedMeta
    );
    expect(p2.mainAttr).toBe('ATK_Add');
    expect(p2.mainValue).toBe(162);
    expect(p2.subAttr).toBe('ATK_Multi');
    expect(p2.subValue).toBe(1200);

    // Slot 3 Secondary Weapon: 1★ Lv.60 +0 -> HP 529, Ignis DMG Bonus 4.50%
    const p3 = getSubEquipmentPieceStats(
      embers.pieces[2],
      { suitId: 13, rarity: 1, level: 60, refine: 0 },
      typedMeta
    );
    expect(p3.mainAttr).toBe('MAXHP_Add');
    expect(p3.mainValue).toBe(529);
    expect(p3.subAttr).toBe('ATK_FireDamage_Add_Rate');
    expect(p3.subValue).toBe(450);

    // Slot 4 Accessory: 4★ Lv.60 +0 -> DEF 124, CRIT Rate 9.60%
    const p4 = getSubEquipmentPieceStats(
      embers.pieces[3],
      { suitId: 13, rarity: 4, level: 60, refine: 0 },
      typedMeta
    );
    expect(p4.mainAttr).toBe('DEF_Add');
    expect(p4.mainValue).toBe(124);
    expect(p4.subAttr).toBe('ATK_CriticalChance');
    expect(p4.subValue).toBe(960);

    // Equip all 4 pieces + enable 4/4 Set Effect (+48% CRIT DMG) and verify totals in computeCharacterStats
    const fullStats = computeCharacterStats(
      munin,
      {
        ...defaultBuild,
        suitId: 13,
        includeSuitPassive: true,
        subEquipment: [
          { suitId: 13, rarity: 4, level: 60, refine: 0 },
          { suitId: 13, rarity: 4, level: 60, refine: 0 },
          { suitId: 13, rarity: 1, level: 60, refine: 0 },
          { suitId: 13, rarity: 4, level: 60, refine: 0 },
        ],
      },
      typedMeta,
      null,
      null,
      [],
      typedSuits
    );

    expect(fullStats.flatHp).toBeCloseTo(882 + 529.2, 2);
    expect(fullStats.flatAtk).toBeCloseTo(162.75 + 130, 2);
    expect(fullStats.flatDef).toBe(124);
    expect(fullStats.atkPct).toBeCloseTo(0.12, 5);
    expect(fullStats.elementDmg.Fire).toBeCloseTo(0.045, 5);
    expect(fullStats.critRate).toBeCloseTo(0.05 + 0.096, 5);
    expect(fullStats.critDmg).toBeCloseTo(0.5 + 0.48, 5);

    // Verify +5 Perfection doubles the substat (RefineID 12010: 1.0x -> 2.0x)
    const p4Max = getSubEquipmentPieceStats(
      embers.pieces[3],
      { suitId: 13, rarity: 4, level: 60, refine: 5 },
      typedMeta
    );
    expect(p4Max.subValue).toBe(1920); // 19.20% CRIT Rate
  });

  it('reproduces live in-game Lv.60 Ashley Character Sheet to the EXACT integer (and combat buffs toggle)', () => {
    const ashley = (characters as unknown as CharacterDef[]).find((c) => c.id === 1501)!;
    const burningStone = (motives as unknown as MotiveDef[]).find((m) => m.id === 12053001)!;
    const cinderella = (epiphanies as unknown as EpiphanyDef[]).find((e) => e.id === 17)!;
    const typedEnchants = enchants as unknown as EnchantDef[];
    const typedSuits = suits as unknown as SubSuitDef[];

    // Exact in-game setup from user's Ashley Lv.60/60 screenshots:
    // - Ashley Lv.60 Break 4 (60/60) + 8 unlocked Character Methods nodes (Nodes 6..13)
    // - The Burning Stone Mystery Lv.60 Break 4 (60/60)
    // - Cinderella 5★ +5 refine + 4 Ending Effects (Skill DMG 4p, CR 2p, CD 1p, ATK% 2p)
    // - Embers and Flame 4/4 (Head 4★ Lv60 +0, Neck 4★ Lv60 +0, SecWpn 1★ Lv60 +0, Acc 4★ Lv60 +0)
    const ashBuild: BuildConfig = {
      ...defaultBuild,
      charLevel: 60,
      charBreak: 4,
      includeTalents: true,
      enabledTalentNodes: [6, 7, 8, 9, 10, 11, 12, 13],
      includePassiveSkill: false,
      motiveId: burningStone.id,
      motiveLevel: 60,
      motiveBreak: 4,
      motiveRefine: 1,
      includeMotivePassive: false,
      epiphanyId: cinderella.id,
      epiphanyRarity: 5,
      epiphanySubRefine: 5,
      includeEpiphanyPassive: false,
      endingEffects: [
        { enchantId: 11, pips: 4 },
        { enchantId: 7, pips: 2 },
        { enchantId: 8, pips: 1 },
        { enchantId: 5, pips: 2 },
      ],
      suitId: 13,
      includeSuitPassive: false,
      subEquipment: [
        { suitId: 13, rarity: 4, level: 60, refine: 0 },
        { suitId: 13, rarity: 4, level: 60, refine: 0 },
        { suitId: 13, rarity: 1, level: 60, refine: 0 },
        { suitId: 13, rarity: 4, level: 60, refine: 0 },
      ],
    };

    // 1. Out-of-Combat Character Sheet — must match every single in-game number to the digit!
    const sheet = computeCharacterStats(
      ashley,
      ashBuild,
      typedMeta,
      burningStone,
      cinderella,
      typedEnchants,
      typedSuits
    );
    expect(sheet.totalBaseHp).toBe(7263);
    expect(sheet.finalHp).toBe(8674);       // 7263 + 1411
    expect(sheet.totalBaseAtk).toBe(788);
    expect(sheet.finalAtk).toBe(1456);      // 788 + 668
    expect(sheet.totalBaseDef).toBe(583);
    expect(sheet.finalDef).toBe(707);       // 583 + 124
    expect(sheet.critRate).toBeCloseTo(0.5492, 5);
    expect(sheet.critDmg).toBeCloseTo(0.6632, 5);
    expect(sheet.elementDmg.Fire).toBeCloseTo(0.265, 5);
    expect(sheet.selfSkillDmg).toBeCloseTo(0.3808, 5);

    // 2. Enable all in-combat buffs (Thermal Rampage +12% ATK, Burning Stone +24% Ignis/+33.6% CD,
    //    Cinderella +24% Ignis, Embers and Flame 4/4 +48% CD)
    const combat = computeCharacterStats(
      ashley,
      {
        ...ashBuild,
        includePassiveSkill: true,
        includeMotivePassive: true,
        includeEpiphanyPassive: true,
        includeSuitPassive: true,
      },
      typedMeta,
      burningStone,
      cinderella,
      typedEnchants,
      typedSuits
    );
    expect(combat.atkPct - sheet.atkPct).toBeCloseTo(0.12, 5);
    expect(combat.elementDmg.Fire).toBeCloseTo(0.265 + 0.24 + 0.24, 5);
    expect(combat.critDmg).toBeCloseTo(0.6632 + 0.336 + 0.48, 5);

    // 3. Verify Casual Mode Assist damage penalties (-4% Parry Assist, -8% Both Assists)
    const move1 = ashley.skills[0].methods[0];
    const target = (enemies as unknown as EnemyDef[]).find((e) => e.id === 9001)!;
    const eState: EnemyState = {
      enemyId: 9001,
      level: 80,
      isStunned: false,
      defShredPct: 0,
      resShredPct: 0,
      customDefOverride: '',
      customResOverride: '',
      customUnstunDrOverride: '',
      customHp: 0,
    };
    const classicRes = calculateHitDamage(move1, 5, sheet, target, eState, typedMeta, {
      defK: 1000,
      halveNegativeRes: true,
    });
    const parryRes = calculateHitDamage(move1, 5, sheet, target, eState, typedMeta, {
      defK: 1000,
      halveNegativeRes: true,
      parryAssist: true,
    });
    const bothRes = calculateHitDamage(move1, 5, sheet, target, eState, typedMeta, {
      defK: 1000,
      halveNegativeRes: true,
      parryAssist: true,
      attackAssist: true,
    });
    expect(parryRes.nonCrit / classicRes.nonCrit).toBeCloseTo(0.96, 5);
    expect(bothRes.nonCrit / classicRes.nonCrit).toBeCloseTo(0.92, 5);

    // 4. Verify all 7 Elemental Resonances (top-of-HP-bar gauge) use Resonance CRIT stats
    expect(typedMeta.resonances.length).toBe(7);
    const extremeHeat = typedMeta.resonances.find((r) => r.elementKey === 'Fire')!;
    expect(extremeHeat.name).toBe('Extreme Heat');
    expect(extremeHeat.hits[0].mv).toBeCloseTo(3.9, 4); // DamageID #4542
    const resHit = calculateHitDamage(
      {
        calType: 'AbnElement_Damage',
        attackType: 'AbnAttack',
        element: 'Fire',
        sourceAttr: 'Causer_ATK',
        scales: [extremeHeat.hits[0].mv],
        adds: [0],
      },
      1,
      sheet,
      target,
      eState,
      typedMeta,
      { defK: 1000, halveNegativeRes: true }
    );
    expect(resHit.isAbn).toBe(true);
    expect(resHit.usedCritRate).toBeCloseTo(0.05, 4);
    expect(resHit.usedCritDmg).toBeCloseTo(0.5, 4);
    expect(resHit.nonCrit).toBeGreaterThan(0);

    // 5. Verify calibrated K = 100 + 5 * CharLv against live Punk Boss Lv.41 hits
    //    (Ashley Lv.60 -> K=400, Punk Boss Lv.41 DEF=305 -> DefMult=400/705=56.74%, 10% Fire RES, Parry Assist -4%)
    const punkBoss = (enemies as unknown as EnemyDef[]).find((e) => e.id === 32003)!;
    const pbState: EnemyState = {
      enemyId: 32003,
      level: 41,
      isStunned: false,
      defShredPct: 0,
      resShredPct: 0,
      customDefOverride: '',
      customResOverride: '',
      customUnstunDrOverride: '',
      customHp: 0,
    };
    const pbFormula = {
      defK: 400,
      defFormulaMode: 'level' as const,
      halveNegativeRes: true,
      parryAssist: true,
      attackAssist: false,
    };
    // 1 stack Burning Stone (+2.4% Ignis on Basic Attack cast) -> Crit ~515 (live: 515)
    const sheet1Stack = computeCharacterStats(
      ashley,
      { ...ashBuild, subElemDmg: 2.4 },
      typedMeta,
      burningStone,
      cinderella,
      typedEnchants,
      typedSuits
    );
    const hit1Stk = calculateHitDamage(move1, 5, sheet1Stack, punkBoss, pbState, typedMeta, pbFormula);
    expect(hit1Stk.usedDefK).toBe(400);
    expect(Math.round(hit1Stk.crit)).toBeGreaterThanOrEqual(514);
    expect(Math.round(hit1Stk.crit)).toBeLessThanOrEqual(516);

    // 2 stacks Burning Stone (+4.8% Ignis) -> Non-Crit ~315 (live: 316), Extreme Heat ~3655-3722 (live: 3693)
    const sheet2Stack = computeCharacterStats(
      ashley,
      { ...ashBuild, subElemDmg: 4.8 },
      typedMeta,
      burningStone,
      cinderella,
      typedEnchants,
      typedSuits
    );
    const hit2Stk = calculateHitDamage(move1, 5, sheet2Stack, punkBoss, pbState, typedMeta, pbFormula);
    expect(Math.round(hit2Stk.nonCrit)).toBe(315);

    const exp2Stk = calculateHitDamage(
      {
        calType: 'AbnElement_Damage',
        attackType: 'AbnAttack',
        element: 'Fire',
        sourceAttr: 'Causer_ATK',
        scales: [3.9],
        adds: [0],
      },
      1,
      sheet2Stack,
      punkBoss,
      pbState,
      typedMeta,
      pbFormula
    );
    expect(exp2Stk.nonCrit).toBeGreaterThan(3640);
    expect(exp2Stk.nonCrit).toBeLessThan(3750);

    // 6. Verify stateful step-by-step Rotation Simulator on Ashley Lv.60 vs Punk Boss Lv.41
    const ultSkill = ashley.skills.find((s) => s.type === 3)!;
    const allToAshes = ultSkill.methods.find((m) => /all to ashes/i.test(m.name))!;
    const quenchedBa1 = ashley.skills[0].methods.find((m) => /quenched ba1/i.test(m.name))!;
    const simOut = simulateRotation({
      character: ashley,
      build: ashBuild,
      meta: typedMeta,
      motive: burningStone,
      epiphany: cinderella,
      enchants: typedEnchants,
      suits: typedSuits,
      activeTeamBuffs: [],
      skillLevels: { 15011: 5, 15012: 5, 15013: 5, 15014: 5, 15015: 5 },
      enemy: punkBoss,
      enemyState: pbState,
      formula: pbFormula,
      rotation: [
        { uid: '1', skillId: 15011, skillName: 'Basic', label: move1.name, isRawHit: false, itemId: move1.id, count: 1 },
        { uid: '2', skillId: 15011, skillName: 'Basic', label: move1.name, isRawHit: false, itemId: move1.id, count: 1 },
        { uid: '3', skillId: 15013, skillName: 'Ultimate', label: allToAshes.name, isRawHit: false, itemId: allToAshes.id, count: 1 },
        { uid: '4', skillId: 15011, skillName: 'Basic', label: quenchedBa1.name, isRawHit: false, itemId: quenchedBa1.id, count: 1 },
      ],
    });
    // Step 1: 1 stack Burning Stone -> ~515 crit
    expect(simOut.entries[0].activeBuffs.some((b) => b.includes('Burning Stone 1/10'))).toBe(true);
    expect(Math.round(simOut.entries[0].subCrit)).toBeGreaterThanOrEqual(514);
    expect(Math.round(simOut.entries[0].subCrit)).toBeLessThanOrEqual(516);
    // Step 2: 2 stacks Burning Stone -> ~315 non-crit
    expect(simOut.entries[1].activeBuffs.some((b) => b.includes('Burning Stone 2/10'))).toBe(true);
    expect(Math.round(simOut.entries[1].subNonCrit)).toBe(315);
    // Step 3 (Ult): Immediately jumps Burning Stone to 10/10 + Embers 4/4 +48% CD + Thermal Rampage +12% ATK
    expect(simOut.entries[2].activeBuffs.some((b) => b.includes('Burning Stone 10/10'))).toBe(true);
    expect(simOut.entries[2].activeBuffs.some((b) => b.includes('Embers and Flame 4/4'))).toBe(true);
    expect(simOut.entries[2].activeBuffs.some((b) => b.includes('Thermal Rampage'))).toBe(true);
    // Step 4 (Quenched BA1 after Ult): Cinderella Miracle Fade (+24% Ignis on CRIT ONLY) is now active!
    expect(simOut.entries[3].activeBuffs.some((b) => b.includes('Miracle Fade'))).toBe(true);
    // Verify CRIT-only Miracle Fade boosts Crit ratio above standard (1 + 1.4792 = 2.4792)
    expect(simOut.entries[3].subCrit / simOut.entries[3].subNonCrit).toBeGreaterThan(2.5);

    // 7. Verify all 5 strikes of Ashley Basic Attack 1-5 against 60fps OBS live recordings
    //    (Burning Stone stacks 1->2->3->4->5 on cast; zero RNG variance; Math.ceil per floating hit)
    const basic1to5 = ashley.skills[0].methods.slice(0, 5);
    const b15Sim = simulateRotation({
      character: ashley,
      build: ashBuild,
      meta: typedMeta,
      motive: burningStone,
      epiphany: cinderella,
      enchants: typedEnchants,
      suits: typedSuits,
      activeTeamBuffs: [],
      skillLevels: { 15011: 5 },
      enemy: punkBoss,
      enemyState: pbState,
      formula: pbFormula,
      rotation: basic1to5.map((m, idx) => ({
        uid: `b${idx + 1}`,
        skillId: 15011,
        skillName: 'Basic',
        label: m.name,
        isRawHit: false,
        itemId: m.id,
        count: 1,
      })),
    });
    // Strike 1 (1 hit, 1 stack): live 310 non-crit / 515 crit
    expect(Math.ceil(b15Sim.entries[0].subNonCrit)).toBe(310);
    expect(Math.ceil(b15Sim.entries[0].subCrit)).toBe(515);
    // Strike 2 (2 equal hits, 2 stacks): live 353*2 = 706 crit
    expect(Math.ceil(b15Sim.entries[1].subCrit / 2)).toBe(353);
    // Strike 3 (2 small + 1 big hit, 3 stacks): live 112+112+223=447 NC / 185+185+370=740 CR
    expect(Math.ceil(b15Sim.entries[2].subCrit / 4)).toBe(185);
    expect(Math.ceil(b15Sim.entries[2].subCrit / 2)).toBe(370);
    // Strike 4 (2 equal hits, 4 stacks): live 258*2 NC / 429*2 CR
    expect(Math.ceil(b15Sim.entries[3].subNonCrit / 2)).toBe(258);
    expect(Math.ceil(b15Sim.entries[3].subCrit / 2)).toBe(429);
    // Strike 5 (1 big 45.9% + 2 small 22.95%, 5 stacks): live big hit 454 NC / 756 CR (calc 454 / 755)
    expect(Math.ceil(b15Sim.entries[4].subNonCrit / 2)).toBe(454);
    expect(Math.ceil(b15Sim.entries[4].subCrit / 2)).toBeGreaterThanOrEqual(755);
    expect(Math.ceil(b15Sim.entries[4].subCrit / 2)).toBeLessThanOrEqual(756);

    // Verify per-sub-hit breakdowns emitted directly by simulateRotation
    expect(b15Sim.entries[0].subHits.length).toBe(0); // 1-hit move
    expect(b15Sim.entries[1].subHits).toHaveLength(1); // 22.63% * 2
    expect(b15Sim.entries[1].subHits[0].count).toBe(2);
    expect(Math.ceil(b15Sim.entries[1].subHits[0].crit)).toBe(353);
    expect(b15Sim.entries[2].subHits).toHaveLength(2); // 11.64% * 2 + 23.27% * 1
    expect(Math.ceil(b15Sim.entries[2].subHits[0].nonCrit)).toBe(112);
    expect(Math.ceil(b15Sim.entries[2].subHits[0].crit)).toBe(185);
    expect(Math.ceil(b15Sim.entries[2].subHits[1].nonCrit)).toBe(223);
    expect(Math.ceil(b15Sim.entries[2].subHits[1].crit)).toBe(370);
    expect(b15Sim.entries[3].subHits[0].count).toBe(2);
    expect(Math.ceil(b15Sim.entries[3].subHits[0].nonCrit)).toBe(258);
    expect(Math.ceil(b15Sim.entries[3].subHits[0].crit)).toBe(429);
    expect(b15Sim.entries[4].subHits).toHaveLength(2); // 45.90% * 1 + 22.95% * 2
    expect(Math.ceil(b15Sim.entries[4].subHits[0].nonCrit)).toBe(454);
  });

  it('auto-calculates Vulnerability / Execution Multiplier (100% -> 150% cap) and Break Exploit passives', () => {
    const lorin = (characters as unknown as CharacterDef[]).find((c) => c.id === 1006)!;
    const ashley = (characters as unknown as CharacterDef[]).find((c) => c.id === 1501)!;
    const typedSuits = suits as unknown as SubSuitDef[];
    const typedEpiphanies = epiphanies as unknown as EpiphanyDef[];
    const cogs = typedSuits.find((s) => s.id === 6)!; // Cogs of the City (+220 BE; >=500 -> +8.4% Break DMG (Unstunned))
    const bloodline = typedEpiphanies.find((e) => e.id === 6)!; // Bloodline Feud (+200 BE; >300 -> Res CD up to +19.2%)
    const monstrosity = typedEpiphanies.find((e) => e.id === 2)!; // Resurrected Monstrosity (+200 BE; >180 -> CR up to +9.6%)

    // 1. UI label renamed to Break DMG (Unstunned)
    expect(STAT_LABELS.ATK_NonBreakDamage).toBe('Break DMG (Unstunned)');

    // 2. Auto Vulnerability scaling curve: 100 BE -> 1.00x, 300 BE -> 1.25x, >=500 BE -> 1.50x hard cap
    expect(computeAutoVulnerabilityMult(100)).toBeCloseTo(1.0, 5);
    expect(computeAutoVulnerabilityMult(300)).toBeCloseTo(1.25, 5);
    expect(computeAutoVulnerabilityMult(500)).toBeCloseTo(1.5, 5);
    expect(computeAutoVulnerabilityMult(900)).toBeCloseTo(1.5, 5);
    expect(computeAutoVulnerabilityMult(500, 0.5)).toBeCloseTo(1.25, 5);

    // 3. Every playable character's Execute DMG method is cleanly typed as Execution / Pursue_Damage
    for (const c of characters as unknown as CharacterDef[]) {
      const execMethod = c.skills[0].methods.find((m) => /execute\s+dmg/i.test(m.name));
      expect(execMethod, `Missing Execute DMG for ${c.name}`).toBeTruthy();
      expect(execMethod!.attackType).toBe('Execution');
      expect(execMethod!.calType).toBe('Pursue_Damage');
    }

    // 4. Static Execute DMG auto-applies Vulnerability Mult when enemy is Stunned (1.50x for Lorin w/ Talents, 1.00x for base Ashley)
    const lorinStats = computeCharacterStats(
      lorin,
      { ...defaultBuild, includeTalents: true },
      typedMeta,
      null,
      null,
      [],
      []
    );
    expect(lorinStats.pursueBreakDef).toBe(550); // 300 base + 250 talents -> hits 1.50x cap

    const lorinExec = lorin.skills[0].methods.find((m) => /execute\s+dmg/i.test(m.name))!;
    const unstunState: EnemyState = {
      enemyId: 0,
      level: 80,
      isStunned: false,
      defShredPct: 0,
      resShredPct: 0,
      customDefOverride: '',
      customResOverride: '',
      customUnstunDrOverride: '',
      customHp: 0,
    };
    const stunState: EnemyState = { ...unstunState, isStunned: true };

    const execUnstun = calculateHitDamage(lorinExec, 10, lorinStats, dummy, unstunState, typedMeta, {
      defK: 400,
      halveNegativeRes: true,
    });
    const execStun = calculateHitDamage(lorinExec, 10, lorinStats, dummy, stunState, typedMeta, {
      defK: 400,
      halveNegativeRes: true,
    });
    expect(execUnstun.isExecution).toBe(true);
    expect(execUnstun.vulnMult).toBeCloseTo(1.0, 5);
    expect(execUnstun.autoStunVulnMult).toBeCloseTo(1.5, 5);
    expect(execStun.vulnMult).toBeCloseTo(1.5, 5);
    // Notice Unstunned includes Lorin's +14% Break DMG (Unstunned) talent, Stunned replaces it with 1.50x Vulnerability!
    expect(execStun.nonCrit).toBeGreaterThan(execUnstun.nonCrit);

    // 5. Break Exploit conditional gear passives auto-evaluate cleanly
    // Ashley (100 BE) + Cogs of the City (+220 = 320 < 500) -> NO +8.4% Break DMG
    const ashCogs = computeCharacterStats(
      ashley,
      { ...defaultBuild, suitId: cogs.id, includeSuitPassive: true },
      typedMeta,
      null,
      null,
      [],
      typedSuits
    );
    expect(ashCogs.pursueBreakDef).toBe(320);
    expect(ashCogs.nonBreakDmg).toBeCloseTo(0, 5);

    // Ashley (100 BE) + Cogs (+220) + Bloodline Feud (+200) = 520 >= 500 -> BOTH +8.4% Break DMG AND +19.2% Res CD!
    const ashCogsBf = computeCharacterStats(
      ashley,
      {
        ...defaultBuild,
        suitId: cogs.id,
        includeSuitPassive: true,
        epiphanyId: bloodline.id,
        includeEpiphanyPassive: true,
      },
      typedMeta,
      null,
      bloodline,
      [],
      typedSuits
    );
    expect(ashCogsBf.pursueBreakDef).toBe(520);
    expect(ashCogsBf.nonBreakDmg).toBeCloseTo(0.084, 5);
    expect(ashCogsBf.abnCritDmg).toBeCloseTo(0.5 + 0.192, 5);

    // Resurrected Monstrosity on Lorin (300 + 200 = 500 > 180) -> max +9.6% CRIT Rate
    const lorinMonst = computeCharacterStats(
      lorin,
      { ...defaultBuild, epiphanyId: monstrosity.id, includeEpiphanyPassive: true },
      typedMeta,
      null,
      monstrosity,
      [],
      []
    );
    expect(lorinMonst.pursueBreakDef).toBe(500);
    expect(lorinMonst.critRate).toBeCloseTo(0.05 + 0.096, 5);

    // 6. Rotation Simulator auto-accumulates Break progress & applies ×150% Vulnerability on Execute DMG
    const lorinUlt = lorin.skills.find((s) => s.type === 3)!.methods[0];
    const punkBoss = (enemies as unknown as EnemyDef[]).find((e) => e.id === 32003)!;
    const rotSim = simulateRotation({
      character: lorin,
      build: { ...defaultBuild, includeTalents: true },
      meta: typedMeta,
      motive: null,
      epiphany: null,
      enchants: [],
      suits: [],
      activeTeamBuffs: [],
      skillLevels: { 10061: 10, 10063: 10 },
      enemy: punkBoss,
      enemyState: { ...unstunState, enemyId: punkBoss.id, level: 41 },
      formula: { defK: 400, defFormulaMode: 'level', halveNegativeRes: true },
      rotation: [
        { uid: 'u1', skillId: 10063, skillName: 'Ult', label: lorinUlt.name, isRawHit: false, itemId: lorinUlt.id, count: 1 },
        { uid: 'e1', skillId: 10061, skillName: 'Basic', label: lorinExec.name, isRawHit: false, itemId: lorinExec.id, count: 1 },
      ],
    });
    // Lorin Ult builds 12,500 Purse_Rate >= Punk Boss threshold (10,000) -> 100% Break -> ×150% MAX Vulnerability!
    expect(rotSim.breakProgressPct).toBe(100);
    expect(rotSim.simulatedVulnMult).toBeCloseTo(1.5, 5);
    expect(rotSim.entries[1].lastHitResult?.vulnMult).toBeCloseTo(1.5, 5);
    expect(rotSim.entries[1].activeBuffs.some((b) => b.includes('Vulnerability ×150%'))).toBe(true);
  });

  it('auto-tracks BloodDamageElement buildup and triggers Elemental Resonance explosions in Rotation Simulator', () => {
    const ashley = (characters as unknown as CharacterDef[]).find((c) => c.id === 1501)!;
    const burningStone = (motives as unknown as MotiveDef[]).find((m) => m.id === 12053001)!;
    const cinderella = (epiphanies as unknown as EpiphanyDef[]).find((e) => e.id === 17)!;
    const typedEnchants = enchants as unknown as EnchantDef[];
    const typedSuits = suits as unknown as SubSuitDef[];
    const punkBoss = (enemies as unknown as EnemyDef[]).find((e) => e.id === 32003)!;
    const pbState: EnemyState = {
      enemyId: 32003,
      level: 41,
      isStunned: false,
      defShredPct: 0,
      resShredPct: 0,
      customDefOverride: '',
      customResOverride: '',
      customUnstunDrOverride: '',
      customHp: 0,
    };
    const pbFormula = {
      defK: 400,
      defFormulaMode: 'level' as const,
      halveNegativeRes: true,
      parryAssist: true,
      attackAssist: false,
    };
    const ashBuild: BuildConfig = {
      ...defaultBuild,
      charLevel: 60,
      charBreak: 4,
      includeTalents: true,
      enabledTalentNodes: [6, 7, 8, 9, 10, 11, 12, 13],
      motiveId: burningStone.id,
      motiveLevel: 60,
      motiveBreak: 4,
      motiveRefine: 1,
      epiphanyId: cinderella.id,
      epiphanyRarity: 5,
      epiphanySubRefine: 5,
      endingEffects: [
        { enchantId: 11, pips: 4 },
        { enchantId: 7, pips: 2 },
        { enchantId: 8, pips: 1 },
        { enchantId: 5, pips: 2 },
      ],
      suitId: 13,
      subEquipment: [
        { suitId: 13, rarity: 4, level: 60, refine: 0 },
        { suitId: 13, rarity: 4, level: 60, refine: 0 },
        { suitId: 13, rarity: 1, level: 60, refine: 0 },
        { suitId: 13, rarity: 4, level: 60, refine: 0 },
      ],
    };

    const basic1to5 = ashley.skills[0].methods.slice(0, 5);

    // 1. Single Ashley Lv.5 Basic 1-5 builds 928 / 1,000 gauge (92.8%) -> matches live 60fps clip (no proc yet!)
    const oneCombo = simulateRotation({
      character: ashley,
      build: ashBuild,
      meta: typedMeta,
      motive: burningStone,
      epiphany: cinderella,
      enchants: typedEnchants,
      suits: typedSuits,
      activeTeamBuffs: [],
      skillLevels: { 15011: 5 },
      enemy: punkBoss,
      enemyState: pbState,
      formula: pbFormula,
      rotation: basic1to5.map((m, idx) => ({
        uid: `c1-${idx}`,
        skillId: 15011,
        skillName: 'Basic',
        label: m.name,
        isRawHit: false,
        itemId: m.id,
        count: 1,
      })),
    });
    expect(oneCombo.autoResonanceCount).toBe(0);
    expect(oneCombo.resGaugeEndPct).toBeCloseTo(92.8, 1);

    // 2. Adding a 6th basic strike (Basic 1-5 + Strike 1) pushes gauge to 1,043 >= 1,000 -> Auto-triggers Extreme Heat!
    const sixStrikes = simulateRotation({
      character: ashley,
      build: ashBuild,
      meta: typedMeta,
      motive: burningStone,
      epiphany: cinderella,
      enchants: typedEnchants,
      suits: typedSuits,
      activeTeamBuffs: [],
      skillLevels: { 15011: 5 },
      enemy: punkBoss,
      enemyState: pbState,
      formula: pbFormula,
      rotation: [...basic1to5, basic1to5[0]].map((m, idx) => ({
        uid: `c2-${idx}`,
        skillId: 15011,
        skillName: 'Basic',
        label: m.name,
        isRawHit: false,
        itemId: m.id,
        count: 1,
      })),
    });
    expect(sixStrikes.autoResonanceCount).toBe(1);
    expect(sixStrikes.autoResonanceName).toBe('Extreme Heat');
    expect(sixStrikes.entries[5].autoResonanceProc).not.toBeNull();
    expect(sixStrikes.entries[5].autoResonanceProc!.nonCrit).toBeGreaterThan(3600);
    expect(sixStrikes.resGaugeEndPct).toBeCloseTo(4.3, 1);
    // Total damage includes the auto-triggered explosion!
    expect(sixStrikes.totalNonCrit).toBeGreaterThan(oneCombo.totalNonCrit + 3600);
  });

  it('calculates Reactor Catalyst costs, personal/mode/stack effects, and squad-wide sharing without double-counting', () => {
    const typedCatalysts = catalysts as unknown as CatalystDef[];
    const boss = (enemies as unknown as EnemyDef[])[0];
    expect(typedCatalysts.length).toBe(21);
    for (const c of typedCatalysts) {
      expect(c.icon).toMatch(/^assets\/catalysts\/icon_gem_\d+\.png$/);
      expect(c.desc.length).toBeGreaterThan(10);
    }

    // Slot costs 1 | 2 | 4 -> 0, 1, 3, 7 (matches user's in-game 7/14 screenshot: 2 + 1 + 2 = 3 + 1 + 3 = 7)
    expect(getCharacterReactorCost([])).toBe(0);
    expect(
      getCharacterReactorCost([
        { catalystId: 21501031, active: true },
        { catalystId: null, active: true },
        { catalystId: null, active: true },
      ])
    ).toBe(1);
    expect(
      getCharacterReactorCost([
        { catalystId: 21501034, active: true },
        { catalystId: 21501035, active: true },
        { catalystId: null, active: true },
      ])
    ).toBe(3);
    expect(
      getCharacterReactorCost([
        { catalystId: 21501034, active: true },
        { catalystId: 21501035, active: true },
        { catalystId: 21501036, active: true },
      ])
    ).toBe(7);

    // 1. Limestone (21501020) Dual Mode: Compression vs Internal Combustion
    const baseStats = computeCharacterStats(munin, defaultBuild, typedMeta, null, null, [], [], [], typedCatalysts);
    const limeSkill = computeCharacterStats(
      munin,
      {
        ...defaultBuild,
        catalysts: [
          { catalystId: 21501020, active: true, mode: 'primary' },
          { catalystId: null, active: true },
          { catalystId: null, active: true },
        ],
      },
      typedMeta,
      null,
      null,
      [],
      [],
      [],
      typedCatalysts
    );
    expect(limeSkill.atkPct - baseStats.atkPct).toBeCloseTo(-0.10, 5);
    expect(limeSkill.selfSkillDmg - baseStats.selfSkillDmg).toBeCloseTo(0.172, 5);
    expect(limeSkill.ultDmg - baseStats.ultDmg).toBeCloseTo(0, 5);

    const limeUlt = computeCharacterStats(
      munin,
      {
        ...defaultBuild,
        catalysts: [
          { catalystId: 21501020, active: true, mode: 'alt' },
          { catalystId: null, active: true },
          { catalystId: null, active: true },
        ],
      },
      typedMeta,
      null,
      null,
      [],
      [],
      [],
      typedCatalysts
    );
    expect(limeUlt.atkPct - baseStats.atkPct).toBeCloseTo(-0.10, 5);
    expect(limeUlt.selfSkillDmg - baseStats.selfSkillDmg).toBeCloseTo(0, 5);
    expect(limeUlt.ultDmg - baseStats.ultDmg).toBeCloseTo(0.172, 5);

    // 2. Tiger's Eye (21501018): +0.72% * 20 = +14.4% CRIT DMG on ChargeAttack ONLY
    const tigerStats = computeCharacterStats(
      munin,
      {
        ...defaultBuild,
        catalysts: [
          { catalystId: 21501018, active: true, stacks: 20 },
          { catalystId: null, active: true },
          { catalystId: null, active: true },
        ],
      },
      typedMeta,
      null,
      null,
      [],
      [],
      [],
      typedCatalysts
    );
    expect(tigerStats.chargeCritDmgBonus).toBeCloseTo(0.144, 5);
    const basicHit = { calType: 'Normal_Damage', attackType: 'BasicAttack', element: 'Gravity' as const, sourceAttr: 'Causer_ATK', scales: [1.0], adds: [0] };
    const chargeHit = { ...basicHit, attackType: 'ChargeAttack' };
    const eState: EnemyState = {
      enemyId: boss.id,
      level: 80,
      isStunned: true,
      defShredPct: 0,
      resShredPct: 0,
      customDefOverride: '',
      customResOverride: '',
      customUnstunDrOverride: '',
      customHp: 0,
    };
    const rBasic = calculateHitDamage(basicHit, 1, tigerStats, boss, eState, typedMeta, { defK: 400, halveNegativeRes: true });
    const rCharge = calculateHitDamage(chargeHit, 1, tigerStats, boss, eState, typedMeta, { defK: 400, halveNegativeRes: true });
    expect(rBasic.usedCritDmg).toBeCloseTo(0.50, 5);
    expect(rCharge.usedCritDmg).toBeCloseTo(0.644, 5);

    // 3. Blaze Salts (21501034, +12% Ignis) + Squad Asphaltnium (21501037, +3% Enemy DMG Taken) on teammate
    const teammateBuild: BuildConfig = {
      ...defaultBuild,
      catalysts: [
        { catalystId: 21501037, active: true }, // Asphaltnium Trauma (+3% enemy DMG taken)
        { catalystId: 21501038, active: true }, // Fluorescent Uranium (50s duration)
        { catalystId: null, active: true },
      ],
    };
    const dpsBuild: BuildConfig = {
      ...defaultBuild,
      catalysts: [
        { catalystId: 21501034, active: true }, // Blaze Salts (+12% Ignis)
        { catalystId: 21501035, active: true }, // Galmei (Synergy)
        { catalystId: null, active: true },
      ],
    };
    const squadBuffs = collectSquadTeamCatalystBuffs([teammateBuild, dpsBuild], typedCatalysts);
    expect(squadBuffs.length).toBe(1);
    expect(squadBuffs[0].catalystId).toBe(21501037);
    expect(squadBuffs[0].effects.enemyDmgTaken).toBe(3);

    // Deduplication: even if manual Team Buffs also include Asphaltnium, merging keeps only 1
    const merged = mergeTeamBuffsWithSquadCatalysts(
      [
        {
          id: 'cat_asphaltnium',
          category: 'Catalyst',
          name: 'Asphaltnium',
          source: 'Manual',
          desc: '',
          icon: '',
          catalystId: 21501037,
          effects: { enemyDmgTaken: 3 },
        },
      ],
      squadBuffs
    );
    expect(merged.length).toBe(1);

    const dpsWithoutTrauma = computeCharacterStats(munin, dpsBuild, typedMeta, null, null, [], [], [], typedCatalysts);
    const dpsWithTrauma = computeCharacterStats(munin, dpsBuild, typedMeta, null, null, [], [], merged, typedCatalysts);
    expect(dpsWithoutTrauma.elementDmg.Fire).toBeCloseTo(0.12, 5);
    expect(dpsWithTrauma.enemyDmgTakenBonus).toBeCloseTo(0.03, 5);

    const dmgNoTrauma = calculateHitDamage(basicHit, 1, dpsWithoutTrauma, boss, eState, typedMeta, { defK: 400, halveNegativeRes: true });
    const dmgWithTrauma = calculateHitDamage(basicHit, 1, dpsWithTrauma, boss, eState, typedMeta, { defK: 400, halveNegativeRes: true });
    expect(dmgWithTrauma.enemyDmgTakenMult).toBeCloseTo(1.03, 5);
    expect(dmgWithTrauma.nonCrit / dmgNoTrauma.nonCrit).toBeCloseTo(1.03, 5);

    // 4. Wolframite + Green Vitriol + Lotus Agate synergy auto-stacks (10 -> 30 Devotion = +9.0% Team ATK)
    const wolfBuild: BuildConfig = {
      ...defaultBuild,
      catalysts: [
        { catalystId: 21501025, active: true }, // Wolframite
        { catalystId: 21501026, active: true }, // Green Vitriol (+10)
        { catalystId: 21501027, active: true }, // Lotus Agate (+10)
      ],
    };
    const wolfBuffs = collectSquadTeamCatalystBuffs([wolfBuild], typedCatalysts);
    expect(wolfBuffs[0].effects.atkPct).toBeCloseTo(9.0, 5);

    // 5. Inactive toggle cleanly disables catalyst stats
    const inactiveStats = computeCharacterStats(
      munin,
      {
        ...defaultBuild,
        catalysts: [
          { catalystId: 21501021, active: false, mode: 'primary' }, // Hexogen OFF
          { catalystId: null, active: true },
          { catalystId: null, active: true },
        ],
      },
      typedMeta,
      null,
      null,
      [],
      [],
      [],
      typedCatalysts
    );
    expect(inactiveStats.critRate).toBeCloseTo(baseStats.critRate, 5);
  });
});
