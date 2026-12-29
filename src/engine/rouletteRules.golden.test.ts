import { describe, expect, it } from 'vite-plus/test';
import {
  AMERICAN_WHEEL_SEQUENCE,
  BLACK_NUMBERS,
  COLUMN_NUMBERS,
  DOZEN_NUMBERS,
  EUROPEAN_WHEEL_SEQUENCE,
  PAYOUT_RATIOS,
  RED_NUMBERS,
  generateAllBetHotspots,
  getPocketColor,
  settleBet,
  type Bet,
  type BetType,
  type PocketValue,
  type TableConfig,
} from './rouletteEngine';
import { buildCanvasHotspots, getPocketCellRect, TABLE_METRICS } from '../canvas/tableGeometry';

/**
 * Golden Specifications locked directly to `.claude/skills/roulette-game-rules/SKILL.md`.
 * Any deviation in wheel sequence, color assignment, grid layout, payout ratio,
 * or mathematical house edge fails these golden invariants.
 */

const GOLDEN_EUROPEAN_WHEEL: readonly PocketValue[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const GOLDEN_AMERICAN_WHEEL: readonly PocketValue[] = [
  0,
  28,
  9,
  26,
  30,
  11,
  7,
  20,
  32,
  17,
  5,
  22,
  34,
  15,
  3,
  24,
  36,
  13,
  1,
  '00',
  27,
  10,
  25,
  29,
  12,
  8,
  19,
  31,
  18,
  6,
  21,
  33,
  16,
  4,
  23,
  35,
  14,
  2,
];

const GOLDEN_POCKET_COLORS: Readonly<Record<string, 'green' | 'red' | 'black'>> = {
  '0': 'green',
  '00': 'green',
  '1': 'red',
  '2': 'black',
  '3': 'red',
  '4': 'black',
  '5': 'red',
  '6': 'black',
  '7': 'red',
  '8': 'black',
  '9': 'red',
  '10': 'black',
  '11': 'black',
  '12': 'red',
  '13': 'black',
  '14': 'red',
  '15': 'black',
  '16': 'red',
  '17': 'black',
  '18': 'red',
  '19': 'red',
  '20': 'black',
  '21': 'red',
  '22': 'black',
  '23': 'red',
  '24': 'black',
  '25': 'red',
  '26': 'black',
  '27': 'red',
  '28': 'black',
  '29': 'black',
  '30': 'red',
  '31': 'black',
  '32': 'red',
  '33': 'black',
  '34': 'red',
  '35': 'black',
  '36': 'red',
};

const GOLDEN_PAYOUT_RATIOS: Readonly<Record<BetType, number>> = {
  straight: 35,
  split: 17,
  street: 11,
  trio: 11,
  first_four: 8,
  corner: 8,
  basket: 6,
  six_line: 5,
  column: 2,
  dozen: 2,
  red: 1,
  black: 1,
  even: 1,
  odd: 1,
  low: 1,
  high: 1,
};

function countHotspotsByType(variant: 'european' | 'american'): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const h of generateAllBetHotspots(variant)) {
    counts[h.type] = (counts[h.type] ?? 0) + 1;
  }
  return counts;
}

describe('Golden Rules: Official European & American Roulette Invariants', () => {
  it('matches golden European (37) and American (38) clockwise wheel sequences and 0/00 opposition', () => {
    expect(EUROPEAN_WHEEL_SEQUENCE).toEqual(GOLDEN_EUROPEAN_WHEEL);
    expect(AMERICAN_WHEEL_SEQUENCE).toEqual(GOLDEN_AMERICAN_WHEEL);

    // On an official American wheel, 0 and 00 sit directly across from each other (180 degrees apart)
    expect(AMERICAN_WHEEL_SEQUENCE[0]).toBe(0);
    expect(AMERICAN_WHEEL_SEQUENCE[19]).toBe('00');

    // On European wheel, red and black strictly alternate on non-zero adjacent pockets
    for (let i = 1; i < EUROPEAN_WHEEL_SEQUENCE.length - 1; i += 1) {
      const currColor = getPocketColor(EUROPEAN_WHEEL_SEQUENCE[i]);
      const nextColor = getPocketColor(EUROPEAN_WHEEL_SEQUENCE[i + 1]);
      expect(currColor).not.toBe('green');
      expect(nextColor).not.toBe('green');
      expect(currColor).not.toBe(nextColor);
    }

    // On American wheel, adjacent pockets around the entire wheel never share the same color
    for (let i = 0; i < AMERICAN_WHEEL_SEQUENCE.length; i += 1) {
      const curr = AMERICAN_WHEEL_SEQUENCE[i];
      const next = AMERICAN_WHEEL_SEQUENCE[(i + 1) % AMERICAN_WHEEL_SEQUENCE.length];
      expect(getPocketColor(curr)).not.toBe(getPocketColor(next));
    }
  });

  it('matches golden pocket colors for all 38 pockets (0, 00, 1..36)', () => {
    for (const [pocketKey, expectedColor] of Object.entries(GOLDEN_POCKET_COLORS)) {
      const pocket: PocketValue = pocketKey === '00' ? '00' : Number(pocketKey);
      expect(getPocketColor(pocket), `Mismatch color for pocket ${pocketKey}`).toBe(expectedColor);
    }
    expect(RED_NUMBERS.size).toBe(18);
    expect(BLACK_NUMBERS.size).toBe(18);
  });

  it('matches golden payout ratios and horizontal 3x12 grid/outside layout', () => {
    expect(PAYOUT_RATIOS).toEqual(GOLDEN_PAYOUT_RATIOS);

    // Horizontal layout: bottom row (Col 1), middle row (Col 2), top row (Col 3)
    expect(COLUMN_NUMBERS[0]).toEqual([1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34]);
    expect(COLUMN_NUMBERS[1]).toEqual([2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35]);
    expect(COLUMN_NUMBERS[2]).toEqual([3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36]);

    expect(DOZEN_NUMBERS[0]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(DOZEN_NUMBERS[1]).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]);
    expect(DOZEN_NUMBERS[2]).toEqual([25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36]);
  });

  it('produces exact golden hotspot counts per bet type for European (157) and American (161)', () => {
    expect(countHotspotsByType('european')).toEqual({
      straight: 37,
      split: 60, // 3 zero splits + 24 vertical + 33 horizontal
      trio: 2, // [0,1,2] & [0,2,3]
      first_four: 1, // [0,1,2,3]
      street: 12,
      corner: 22,
      six_line: 11,
      column: 3,
      dozen: 3,
      low: 1,
      even: 1,
      red: 1,
      black: 1,
      odd: 1,
      high: 1,
    });

    expect(countHotspotsByType('american')).toEqual({
      straight: 38,
      split: 62, // 1 (0-00) + 4 (0-1, 0-2, 00-2, 00-3) + 24 vertical + 33 horizontal
      trio: 3, // [0,1,2], [0,'00',2] & ['00',2,3]
      basket: 1, // [0,'00',1,2,3]
      street: 12,
      corner: 22,
      six_line: 11,
      column: 3,
      dozen: 3,
      low: 1,
      even: 1,
      red: 1,
      black: 1,
      odd: 1,
      high: 1,
    });
  });

  it('proves exact mathematical house edge across all 37 European and 38 American pockets for every bet', () => {
    const stake = 100;

    const euStandard: TableConfig = {
      variant: 'european',
      zeroRule: 'none',
      luckyNumbers: false,
      tableMin: 1,
      tableMax: 1000,
      turnMode: 'sequential',
    };
    const euLaPartage: TableConfig = { ...euStandard, zeroRule: 'laPartage' };
    const usStandard: TableConfig = { ...euStandard, variant: 'american' };

    const euHotspots = generateAllBetHotspots('european');
    for (const h of euHotspots) {
      const bet: Bet = {
        id: h.id,
        playerId: 'p1',
        type: h.type,
        coveredNumbers: h.coveredNumbers,
        payoutRatio: h.payoutRatio,
        stake,
        label: h.label,
      };

      let totalReturned = 0;
      for (const pocket of EUROPEAN_WHEEL_SEQUENCE) {
        totalReturned += settleBet(bet, pocket, euStandard).payoutReturn;
      }
      // Every European standard bet returns 36 * stake across 37 equally likely pockets (2.70% edge)
      expect(totalReturned, `European EV mismatch for ${h.id}`).toBe(36 * stake);

      if (['red', 'black', 'even', 'odd', 'low', 'high'].includes(h.type)) {
        let lpReturned = 0;
        for (const pocket of EUROPEAN_WHEEL_SEQUENCE) {
          lpReturned += settleBet(bet, pocket, euLaPartage).payoutReturn;
        }
        // La Partage returns 36.5 * stake across 37 pockets (1.35% edge)
        expect(lpReturned, `La Partage EV mismatch for ${h.id}`).toBe(36.5 * stake);
      }
    }

    const usHotspots = generateAllBetHotspots('american');
    for (const h of usHotspots) {
      const bet: Bet = {
        id: h.id,
        playerId: 'p1',
        type: h.type,
        coveredNumbers: h.coveredNumbers,
        payoutRatio: h.payoutRatio,
        stake,
        label: h.label,
      };

      let totalReturned = 0;
      for (const pocket of AMERICAN_WHEEL_SEQUENCE) {
        totalReturned += settleBet(bet, pocket, usStandard).payoutReturn;
      }
      // American Basket pays 6:1 across 5 numbers = 35 * stake (7.89% edge); all other bets return 36 * stake (5.26% edge)
      const expectedTotal = h.type === 'basket' ? 35 * stake : 36 * stake;
      expect(totalReturned, `American EV mismatch for ${h.id}`).toBe(expectedTotal);
    }
  });

  it('preserves golden horizontal canvas grid geometry (top 3..36, mid 2..35, bot 1..34, aligned dozens)', () => {
    const cell1 = getPocketCellRect(1, 'european');
    const cell2 = getPocketCellRect(2, 'european');
    const cell3 = getPocketCellRect(3, 'european');
    const cell4 = getPocketCellRect(4, 'european');
    const zeroEu = getPocketCellRect(0, 'european');

    // Top row is 3, middle is 2, bottom is 1 (smaller Y is higher on canvas)
    expect(cell3.y).toBeLessThan(cell2.y);
    expect(cell2.y).toBeLessThan(cell1.y);
    // 1 and 4 share bottom row, with 4 one column right of 1
    expect(cell4.y).toBe(cell1.y);
    expect(cell4.x).toBe(cell1.x + TABLE_METRICS.cellW);
    // Zero sits directly left of column 1 and spans all 3 rows on European
    expect(zeroEu.x + zeroEu.w).toBe(cell1.x);
    expect(zeroEu.h).toBe(TABLE_METRICS.cellH * 3);

    // American 00 (top) and 0 (bottom) split the zero column cleanly
    const zeroUs = getPocketCellRect(0, 'american');
    const doubleZeroUs = getPocketCellRect('00', 'american');
    expect(doubleZeroUs.y + doubleZeroUs.h).toBe(zeroUs.y);
    expect(zeroUs.h + doubleZeroUs.h).toBe(TABLE_METRICS.cellH * 3);

    // 1st 12 / 2nd 12 / 3rd 12 boxes align with columns 1..4, 5..8, 9..12
    const canvasHotspots = buildCanvasHotspots('european');
    const dozen1 = canvasHotspots.find((h) => h.def.id === 'dozen-1')!;
    const dozen2 = canvasHotspots.find((h) => h.def.id === 'dozen-2')!;
    const dozen3 = canvasHotspots.find((h) => h.def.id === 'dozen-3')!;
    expect(dozen1.hitRect?.x).toBe(cell1.x);
    expect(dozen1.hitRect?.w).toBe(TABLE_METRICS.cellW * 4);
    expect(dozen2.hitRect?.x).toBe(cell1.x + TABLE_METRICS.cellW * 4);
    expect(dozen3.hitRect?.x).toBe(cell1.x + TABLE_METRICS.cellW * 8);
  });
});
