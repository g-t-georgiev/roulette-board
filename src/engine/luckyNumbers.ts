import { type PocketValue } from './rouletteEngine';

export interface LuckyNumber {
  pocket: PocketValue;
  /** What a bet on this one number pays, to 1. */
  multiplier: number;
}

/** What a bet on one number pays when it is not lucky. The multipliers make up for the rest. */
export const PLAIN_STRAIGHT_PAYOUT = 29;
export const MAX_LUCKY_NUMBERS = 4;

/**
 * Multipliers with their weights out of 1000. With 1 to 4 lucky numbers in each round, a bet on
 * one number returns 97.30% on the European wheel, exactly as with the normal payout of 35 to 1.
 * On the American wheel it returns 94.32% instead of 94.74%.
 */
export const MULTIPLIERS: readonly { multiplier: number; weight: number }[] = [
  { multiplier: 50, weight: 436 },
  { multiplier: 100, weight: 264 },
  { multiplier: 150, weight: 120 },
  { multiplier: 200, weight: 80 },
  { multiplier: 300, weight: 60 },
  { multiplier: 400, weight: 24 },
  { multiplier: 500, weight: 16 },
];
const TOTAL_WEIGHT = 1000;

function drawMultiplier(rng: (maxExclusive: number) => number): number {
  let rest = rng(TOTAL_WEIGHT);
  for (const { multiplier, weight } of MULTIPLIERS) {
    if (rest < weight) return multiplier;
    rest -= weight;
  }
  return MULTIPLIERS[0].multiplier;
}

/** Draws 1 to 4 different numbers. They do not depend on the winning number. */
export function drawLuckyNumbers(
  pockets: readonly PocketValue[],
  rng: (maxExclusive: number) => number
): LuckyNumber[] {
  const pool = [...pockets];
  return Array.from({ length: rng(MAX_LUCKY_NUMBERS) + 1 }, () => {
    const [pocket] = pool.splice(rng(pool.length), 1);
    return { pocket, multiplier: drawMultiplier(rng) };
  });
}
