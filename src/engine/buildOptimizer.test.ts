import { describe, expect, it } from 'vitest';
import rawCharacters from '../data/characters.json';
import rawMotives from '../data/motives.json';
import rawEpiphanies from '../data/epiphanies.json';
import rawEnchants from '../data/enchants.json';
import rawSuits from '../data/suits.json';
import rawCatalysts from '../data/catalysts.json';
import rawEnemies from '../data/enemies.json';
import rawMeta from '../data/meta.json';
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
import { makeDefaultCatalystSlots } from './damageCalculator';
import {
  buildAutoFullBurstRotation,
  compareBuilds,
  rankGearCategory,
  type OptimizerContext,
} from './buildOptimizer';

const characters = rawCharacters as unknown as CharacterDef[];
const motives = rawMotives as unknown as MotiveDef[];
const epiphanies = rawEpiphanies as unknown as EpiphanyDef[];
const enchants = rawEnchants as unknown as EnchantDef[];
const suits = rawSuits as unknown as SubSuitDef[];
const catalysts = rawCatalysts as unknown as CatalystDef[];
const enemies = rawEnemies as unknown as EnemyDef[];
const meta = rawMeta as unknown as GameMeta;

function makeCtx(): OptimizerContext {
  const char = characters.find((c) => c.rarity === 5 && c.skills.length > 0) ?? characters[0];
  const compatMotive = motives.find((m) => m.identityId === char.identityId) ?? motives[0];
  const defaultSuit = suits[0];
  const build: BuildConfig = {
    charLevel: 80,
    charBreak: 6,
    includeTalents: true,
    includePassiveSkill: false,
    constellationLevel: 0,
    includeConstellationStats: true,
    motiveId: compatMotive.id,
    motiveLevel: 80,
    motiveBreak: 6,
    motiveRefine: 1,
    includeMotivePassive: true,
    epiphanyId: epiphanies[0].id,
    epiphanyRarity: 5,
    epiphanySubRefine: 5,
    includeEpiphanyPassive: true,
    endingEffects: [
      { enchantId: null, pips: 1 },
      { enchantId: null, pips: 1 },
      { enchantId: null, pips: 1 },
      { enchantId: null, pips: 1 },
    ],
    suitId: defaultSuit.id,
    includeSuitPassive: true,
    subEquipment: [
      { suitId: defaultSuit.id, rarity: 5, level: 80, refine: 5 },
      { suitId: defaultSuit.id, rarity: 5, level: 80, refine: 5 },
      { suitId: defaultSuit.id, rarity: 5, level: 80, refine: 5 },
      { suitId: defaultSuit.id, rarity: 5, level: 80, refine: 5 },
    ],
    catalysts: makeDefaultCatalystSlots(),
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

  const enemy = enemies.find((e) => e.tier === 'Dummy') ?? enemies[0];
  const enemyState: EnemyState = {
    enemyId: enemy.id,
    level: 80,
    isStunned: false,
    defShredPct: 0,
    resShredPct: 0,
    customDefOverride: '',
    customResOverride: '',
    customUnstunDrOverride: '',
    customHp: 0,
  };

  return {
    character: char,
    build,
    motives,
    epiphanies,
    enchants,
    suits,
    catalysts,
    activeTeamBuffs: [],
    enemy,
    enemyState,
    meta,
    formula: { defK: 400, defFormulaMode: 'level', halveNegativeRes: true },
    skillLevels: {},
    rotation: [],
    target: { kind: 'fullBurst' },
  };
}

describe('buildOptimizer', () => {
  it('builds a non-empty auto full-burst rotation for a 5★ character', () => {
    const ctx = makeCtx();
    const rot = buildAutoFullBurstRotation(ctx.character);
    expect(rot.length).toBeGreaterThan(0);
  });

  it('ranks compatible motives in descending average damage order with exact 0% delta on equipped', () => {
    const ctx = makeCtx();
    const { baseline, ranked } = rankGearCategory(ctx, 'motive');
    expect(baseline.avg).toBeGreaterThan(0);
    expect(ranked.length).toBeGreaterThan(1);
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i - 1].avg).toBeGreaterThanOrEqual(ranked[i].avg);
    }
    const eq = ranked.find((r) => r.isEquipped);
    expect(eq).toBeDefined();
    expect(Math.abs(eq!.deltaPct)).toBeLessThan(1e-9);
  });

  it('ranks 4-piece suits, epiphanies, and catalysts cleanly', () => {
    const ctx = makeCtx();
    const suitRes = rankGearCategory(ctx, 'suit');
    expect(suitRes.ranked.length).toBe(suits.length);
    expect(suitRes.ranked.some((r) => r.isEquipped)).toBe(true);

    const epiRes = rankGearCategory(ctx, 'epiphany');
    expect(epiRes.ranked.length).toBe(epiphanies.length);

    const catRes = rankGearCategory(ctx, 'catalyst', { catalystSlotIndex: 0 });
    expect(catRes.ranked.length).toBe(catalysts.length);
    expect(catRes.ranked[0].avg).toBeGreaterThanOrEqual(catRes.baseline.avg);
  });

  it('compares Build A vs Build B with positive gain when upgrading Motive refinement & CRIT stats', () => {
    const ctx = makeCtx();
    const buildA = ctx.build;
    const buildB: BuildConfig = {
      ...buildA,
      motiveRefine: 5,
      subCritRate: 20,
      subCritDmg: 40,
    };
    const cmp = compareBuilds(ctx, buildA, buildB);
    expect(cmp.deltaAvg).toBeGreaterThan(0);
    expect(cmp.deltaPct).toBeGreaterThan(0);
    expect(cmp.evalA.durationSec).toBeGreaterThan(0);
    expect(cmp.evalA.dps).toBeCloseTo(cmp.evalA.avg / cmp.evalA.durationSec, 2);
    expect(cmp.evalB.dps).toBeGreaterThan(cmp.evalA.dps);
    expect(cmp.statDiffs.find((s) => s.key === 'critRate')?.delta).toBeCloseTo(0.2, 4);
    expect(cmp.skillDiffs.length).toBeGreaterThan(0);
    expect(cmp.changes.some((c) => c.includes('Motive'))).toBe(true);
  });
});
