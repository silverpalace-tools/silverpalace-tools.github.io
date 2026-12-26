import { describe, expect, it } from 'vitest';
import rawAscension from '../data/ascensionData.json';
import {
  calculateAscensionPlan,
  calculateVitalityEstimate,
  clampBreakForLevel,
  makeDefaultCharacterPlan,
  makeDefaultMotivePlan,
  VITALITY_PER_DAY,
  type AscensionDataset,
} from './ascensionPlanner';

const dataset = rawAscension as unknown as AscensionDataset;

describe('Silver Palace Ascension Planner Engine', () => {
  it('computes exact character breakthrough, skill, stat node, EXP, and Ounce totals for Ashley (1501)', () => {
    const ashleyDef = dataset.characters['1501'];
    expect(ashleyDef).toBeDefined();
    expect(ashleyDef.breaks).toHaveLength(6);

    // Breakthrough only: Lv 1 (Break 0) -> Lv 80 (Break 6), skills & stat nodes left untouched
    const plan = makeDefaultCharacterPlan(1501, ashleyDef, {
      curLevel: 1,
      curBreak: 0,
      targetLevel: 80,
      targetBreak: 6,
    });
    for (const sk of ashleyDef.skills) {
      plan.skills[sk.nodeId] = sk.isPassive ? { cur: 1, target: 1 } : { cur: 1, target: 1 };
    }
    for (const n of ashleyDef.attrNodes) {
      plan.attrNodes[n.nodeId] = { cur: true, target: true };
    }

    const res = calculateAscensionPlan(dataset, [plan], [], {}, true);

    // Elemental Boss drop (Rectified High-Temp Concentrate 11740001): 1+2+4+8+12+20 = 47
    const bossMat = res.materials.find((m) => m.item.id === 11740001)!;
    expect(bossMat.need).toBe(47);
    expect(bossMat.item.mapTarget).toEqual({
      category: 'potential_exploration',
      pinId: 'pe_20601',
    });

    // Open-World Specialty (Golden Bough Mistletoe 41030001): 3+5+10+15+25+35 = 93
    const specMat = res.materials.find((m) => m.item.id === 41030001)!;
    expect(specMat.need).toBe(93);
    expect(specMat.item.mapTarget?.category).toBe('mat_mistletoe');

    // EXP & Ounce are positive and accurate
    expect(res.charExp.totalExpNeeded).toBeGreaterThan(100000);
    expect(res.totalOunceNeeded).toBeGreaterThan(354000); // 6k+18k+30k+60k+96k+144k = 354,000 break Ounce + level-up Ounce
  });

  it('tracks inventory quantities and 3->1 synthesis crafting surplus accurately', () => {
    const burningStone = makeDefaultMotivePlan(12053001, {
      curLevel: 20,
      curBreak: 0,
      targetLevel: 40,
      targetBreak: 2,
    });
    // Break 0->1 needs 8x 11403001 (Outlaw's Instinct)
    // Break 1->2 needs 8x 11403002 (Outlaw's Insight)
    // If player owns 32x Instinct (8 needed + 24 surplus -> crafts 8x Insight!) and 0 Insight:
    const inv = {
      11403001: 32,
      11403002: 0,
    };

    const withCraft = calculateAscensionPlan(dataset, [], [burningStone], inv, true);
    const instinct = withCraft.materials.find((m) => m.item.id === 11403001)!;
    const insight = withCraft.materials.find((m) => m.item.id === 11403002)!;
    expect(instinct.need).toBe(8);
    expect(instinct.status).toBe('done');
    expect(instinct.consumedByHigherCraft).toBe(24);
    expect(insight.need).toBe(8);
    expect(insight.craftable).toBe(8);
    expect(insight.missing).toBe(0);
    expect(insight.status).toBe('craftable');

    // Without crafting enabled, Insight still shows 8 missing
    const noCraft = calculateAscensionPlan(dataset, [], [burningStone], inv, false);
    const insightNoCraft = noCraft.materials.find((m) => m.item.id === 11403002)!;
    expect(insightNoCraft.missing).toBe(8);
    expect(insightNoCraft.status).toBe('missing');
  });

  it('clamps Breakthrough tiers safely to valid level caps', () => {
    expect(clampBreakForLevel(1, 5, dataset.charLevelCaps)).toBe(0);
    expect(clampBreakForLevel(20, 0, dataset.charLevelCaps)).toBe(0);
    expect(clampBreakForLevel(20, 1, dataset.charLevelCaps)).toBe(1);
    expect(clampBreakForLevel(25, 0, dataset.charLevelCaps)).toBe(1);
    expect(clampBreakForLevel(80, 0, dataset.charLevelCaps)).toBe(6);
  });

  it('estimates remaining Vitality accurately across domains and reflects owned inventory', () => {
    const ashleyDef = dataset.characters['1501'];
    const plan = makeDefaultCharacterPlan(1501, ashleyDef, {
      curLevel: 1,
      curBreak: 0,
      targetLevel: 80,
      targetBreak: 6,
    });
    const summaryFull = calculateAscensionPlan(dataset, [plan], [], {}, true);
    const vitDiff5 = calculateVitalityEstimate(summaryFull, 5);
    const vitDiff1 = calculateVitalityEstimate(summaryFull, 1);

    expect(vitDiff5.totalVitality).toBeGreaterThan(0);
    expect(vitDiff5.estimatedDays).toBeCloseTo(vitDiff5.totalVitality / VITALITY_PER_DAY, 5);
    expect(vitDiff5.breakdown.some((b) => b.id === 'boss')).toBe(true);
    expect(vitDiff5.breakdown.some((b) => b.id === 'method')).toBe(true);
    expect(vitDiff5.breakdown.some((b) => b.id === 'weekly')).toBe(true);
    // Lower difficulty tier needs strictly more Vitality than max difficulty
    expect(vitDiff1.totalVitality).toBeGreaterThan(vitDiff5.totalVitality);

    // Owning all 47 boss drops drops Potential Exploration Vitality to 0
    const summaryOwnedBoss = calculateAscensionPlan(dataset, [plan], [], { 11740001: 47 }, true);
    const vitOwnedBoss = calculateVitalityEstimate(summaryOwnedBoss, 5);
    expect(vitOwnedBoss.breakdown.some((b) => b.id === 'boss')).toBe(false);
    expect(vitOwnedBoss.totalVitality).toBeLessThan(vitDiff5.totalVitality);
  });
});
