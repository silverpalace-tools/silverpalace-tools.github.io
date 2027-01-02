import { describe, expect, it } from 'vitest';
import {
  ENCHANT_POOLS,
  simulateEpiphanyForecast,
} from './epiphanyForecaster';

describe('epiphanyForecaster', () => {
  it('returns zero resources and zero days when all targets are already satisfied', () => {
    const res = simulateEpiphanyForecast({
      pityPoolId: 201,
      targets: [
        { enchantId: 7, currentPips: 3, targetPips: 3 },
        { enchantId: 8, currentPips: 5, targetPips: 4 },
      ],
      initialPity: 0,
      ownedSurplusMaterials: 0,
      ownedOunce: 0,
      difficultyTier: 5,
      disassembleFiveStars: true,
      includeOunceFarming: true,
    });

    expect(res.totalRemainingPips).toBe(0);
    expect(res.mean.rolls).toBe(0);
    expect(res.mean.totalVitality).toBe(0);
    expect(res.mean.estimatedDays).toBe(0);
  });

  it('matches exact analytical blended expectation for a single target on Pool 201', () => {
    // All Skills Lv (ID 22) in Pool 201 has blended rate ~5.2343% -> 3 pips = ~57.31 expected rolls
    const pool201 = ENCHANT_POOLS.pools.find((p) => p.id === 201)!;
    const allSkillsRate = pool201.blendedRates.find((b) => b.enchantId === 22)!.blendedPct / 100;
    const analyticalExpected = 3 / allSkillsRate;

    const res = simulateEpiphanyForecast({
      pityPoolId: 201,
      targets: [{ enchantId: 22, currentPips: 0, targetPips: 3 }],
      initialPity: 0,
      ownedSurplusMaterials: 0,
      ownedOunce: 0,
      difficultyTier: 5,
      disassembleFiveStars: true,
      includeOunceFarming: true,
      trials: 8000,
    });

    expect(res.mean.rolls).toBeGreaterThan(analyticalExpected * 0.94);
    expect(res.mean.rolls).toBeLessThan(analyticalExpected * 1.06);
    expect(res.p10.rolls).toBeLessThanOrEqual(res.p25.rolls);
    expect(res.p25.rolls).toBeLessThanOrEqual(res.p50.rolls);
    expect(res.p50.rolls).toBeLessThanOrEqual(res.p75.rolls);
    expect(res.p75.rolls).toBeLessThanOrEqual(res.p90.rolls);
  });

  it('correctly deducts owned Surplus Materials & Ounce and respects keep-5★ setting', () => {
    const base = simulateEpiphanyForecast({
      pityPoolId: 201,
      targets: [
        { enchantId: 7, currentPips: 0, targetPips: 2 },
        { enchantId: 8, currentPips: 0, targetPips: 2 },
      ],
      initialPity: 0,
      ownedSurplusMaterials: 0,
      ownedOunce: 0,
      difficultyTier: 5,
      disassembleFiveStars: true,
      includeOunceFarming: true,
      trials: 3000,
    });

    const keepFive = simulateEpiphanyForecast({
      pityPoolId: 201,
      targets: [
        { enchantId: 7, currentPips: 0, targetPips: 2 },
        { enchantId: 8, currentPips: 0, targetPips: 2 },
      ],
      initialPity: 0,
      ownedSurplusMaterials: 0,
      ownedOunce: 0,
      difficultyTier: 5,
      disassembleFiveStars: false,
      includeOunceFarming: true,
      trials: 3000,
    });

    const withStock = simulateEpiphanyForecast({
      pityPoolId: 201,
      targets: [
        { enchantId: 7, currentPips: 0, targetPips: 2 },
        { enchantId: 8, currentPips: 0, targetPips: 2 },
      ],
      initialPity: 0,
      ownedSurplusMaterials: 500,
      ownedOunce: 1_000_000,
      difficultyTier: 5,
      disassembleFiveStars: true,
      includeOunceFarming: true,
      trials: 3000,
    });

    // Deterministic PRNG -> identical rolls
    expect(keepFive.p50.rolls).toBe(base.p50.rolls);
    expect(keepFive.p50.implementRuns).toBeGreaterThan(base.p50.implementRuns);
    expect(keepFive.p50.estimatedDays).toBeGreaterThan(base.p50.estimatedDays);

    expect(withStock.p50.surplusMaterialsMissing).toBeLessThan(base.p50.surplusMaterialsMissing);
    expect(withStock.p50.ounceMissing).toBeLessThan(base.p50.ounceMissing);
    expect(withStock.p50.estimatedDays).toBeLessThan(base.p50.estimatedDays);
  });

  it('shows Pool 201 is significantly faster than Pool 501 for CRIT Rate + CRIT DMG', () => {
    const critOn201 = simulateEpiphanyForecast({
      pityPoolId: 201,
      targets: [
        { enchantId: 7, currentPips: 0, targetPips: 3 },
        { enchantId: 8, currentPips: 0, targetPips: 3 },
      ],
      initialPity: 0,
      ownedSurplusMaterials: 0,
      ownedOunce: 0,
      difficultyTier: 5,
      disassembleFiveStars: true,
      includeOunceFarming: false,
      trials: 4000,
    });

    const critOn501 = simulateEpiphanyForecast({
      pityPoolId: 501,
      targets: [
        { enchantId: 7, currentPips: 0, targetPips: 3 },
        { enchantId: 8, currentPips: 0, targetPips: 3 },
      ],
      initialPity: 0,
      ownedSurplusMaterials: 0,
      ownedOunce: 0,
      difficultyTier: 5,
      disassembleFiveStars: true,
      includeOunceFarming: false,
      trials: 4000,
    });

    expect(critOn201.mean.rolls).toBeLessThan(critOn501.mean.rolls * 0.72);
  });

  it('supports Hilbert\'s Hotel 60-Vitality Epiphany salvage mode with exact SM yields', () => {
    const res = simulateEpiphanyForecast({
      pityPoolId: 201,
      targets: [{ enchantId: 7, currentPips: 0, targetPips: 2 }],
      initialPity: 0,
      ownedSurplusMaterials: 0,
      ownedOunce: 0,
      difficultyTier: 5,
      farmingSource: 'hilbert',
      disassembleFiveStars: true,
      hilbertSalvage: { rare3PerClaim: 0, rare4PerClaim: 4, rare5PerClaim: 1 }, // 4*6 + 1*10 = 34 SM per 60 Vit
      includeOunceFarming: false,
      trials: 2000,
    });

    expect(res.farmingSource).toBe('hilbert');
    expect(res.smRunVitalityCost).toBe(60);
    expect(res.smPerRun).toBe(34);
    expect(res.p50.smVitality).toBe(res.p50.smRuns * 60);
    expect(res.p50.smRuns).toBe(Math.ceil(res.p50.surplusMaterialsMissing / 34));
  });
});
