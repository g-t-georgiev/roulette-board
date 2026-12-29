import { describe, expect, it } from 'vite-plus/test';
import {
  drawLuckyNumbers,
  MAX_LUCKY_NUMBERS,
  MULTIPLIERS,
  PLAIN_STRAIGHT_PAYOUT,
} from './luckyNumbers';
import { EUROPEAN_WHEEL_SEQUENCE, RouletteGameEngine } from './rouletteEngine';

function playRound(draws: number[]) {
  const engine = new RouletteGameEngine({
    config: { luckyNumbers: true, turnMode: 'simultaneous' },
    rng: () => draws.shift() ?? 0,
  });
  engine.placeBet({ type: 'straight', coveredNumbers: [32], stake: 10 });
  engine.placeBet({ type: 'split', coveredNumbers: [32, 35], stake: 10 });
  engine.initiateSpin();
  engine.lockBetsAndDrawPocket();
  const { luckyNumbers } = engine;
  engine.beginBallDrop();
  engine.placeDolly();
  const profits = engine.sweepAndPayout().results.map((res) => res.netProfit);
  engine.cleanupRound();
  return { engine, luckyNumbers, profits };
}

describe('lucky numbers', () => {
  it('keeps the house edge of the European wheel', () => {
    expect(MULTIPLIERS.reduce((sum, { weight }) => sum + weight, 0)).toBe(1000);
    const averagePayout =
      MULTIPLIERS.reduce((sum, { multiplier, weight }) => sum + multiplier * weight, 0) / 1000;
    const averageCount = (1 + MAX_LUCKY_NUMBERS) / 2;
    const chance = averageCount / 37;
    const returned = (1 - chance) * (PLAIN_STRAIGHT_PAYOUT + 1) + chance * (averagePayout + 1);
    expect(returned / 37).toBeCloseTo(36 / 37, 10);
  });

  it('draws one to four different numbers with every multiplier in reach', () => {
    let seed = 1;
    const rng = (max: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % max;
    };
    const counts = new Set<number>();
    const multipliers = new Set<number>();
    for (let i = 0; i < 3000; i += 1) {
      const lucky = drawLuckyNumbers(EUROPEAN_WHEEL_SEQUENCE, rng);
      expect(new Set(lucky.map((n) => n.pocket)).size).toBe(lucky.length);
      counts.add(lucky.length);
      for (const { multiplier } of lucky) multipliers.add(multiplier);
    }
    expect(counts).toEqual(new Set([1, 2, 3, 4]));
    expect(multipliers.size).toBe(MULTIPLIERS.length);
  });

  it('pays the multiplier only for a single number', () => {
    // Pocket 32, one lucky number, which is 32, with the weight of 500 to 1
    const { engine, luckyNumbers, profits } = playRound([1, 0, 1, 999]);
    expect(luckyNumbers).toEqual([{ pocket: 32, multiplier: 500 }]);
    expect(profits).toEqual([5000, 170]);
    expect(engine.luckyNumbers).toEqual([]);
  });

  it('pays 29 to 1 when the number is not lucky', () => {
    const { luckyNumbers, profits } = playRound([1, 0, 0, 0]);
    expect(luckyNumbers).toEqual([{ pocket: 0, multiplier: 50 }]);
    expect(profits).toEqual([290, 170]);
  });
});
