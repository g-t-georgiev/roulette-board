import { drawLuckyNumbers, PLAIN_STRAIGHT_PAYOUT, type LuckyNumber } from './luckyNumbers';

/**
 * Pure, framework-agnostic Roulette Rules & State Engine.
 * Zero DOM or UI dependencies.
 */

export type WheelVariant = 'european' | 'american';
export type PocketValue = number | '00';
export type PocketColor = 'green' | 'red' | 'black';

export type BetType =
  | 'straight'
  | 'split'
  | 'street'
  | 'corner'
  | 'trio'
  | 'first_four'
  | 'basket'
  | 'six_line'
  | 'column'
  | 'dozen'
  | 'red'
  | 'black'
  | 'even'
  | 'odd'
  | 'low'
  | 'high';

export type RoundState =
  | 'BETTING_OPEN'
  | 'SPIN_INITIATED'
  | 'NO_MORE_BETS'
  | 'BALL_DROP_AND_SETTLE'
  | 'DOLLY_PLACEMENT'
  | 'SWEEP_AND_PAYOUT'
  | 'ROUND_CLEANUP';

export type TurnMode = 'sequential' | 'simultaneous';

export interface Bet {
  id: string;
  playerId: string;
  type: BetType;
  coveredNumbers: PocketValue[];
  payoutRatio: number;
  stake: number;
  label: string;
  hotspotId?: string;
  /** Chips of one announced bet have the same number, and are undone together. */
  group?: number;
  /** Waits for the next spin under the en prison rule. The player cannot change it. */
  imprisoned?: boolean;
}

export interface BetHotspotDefinition {
  id: string;
  type: BetType;
  coveredNumbers: PocketValue[];
  payoutRatio: number;
  label: string;
}

export interface BetSettlementResult {
  bet: Bet;
  won: boolean;
  laPartageRefund: boolean;
  /** The stake is neither won nor lost yet. It stays on the table for the next spin. */
  imprisoned: boolean;
  payoutReturn: number; // total returned to player (stake + profit, or 0.5*stake for La Partage, or 0)
  netProfit: number; // payoutReturn - stake
}

/** How a bot bets. */
export type BotStyle = 'casual' | 'cautious' | 'highRoller' | 'martingale' | 'hotNumbers';

export interface Player {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  botStyle?: BotStyle;
  balance: number;
  confirmed: boolean;
  lastRoundBets: Bet[];
}

/** A seat in the table setup. Without a balance, the player keeps the current one. */
export interface PlayerSetup {
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  botStyle?: BotStyle;
  balance?: number;
}

export interface BetInput {
  type: BetType;
  coveredNumbers: readonly PocketValue[];
  stake: number;
  label?: string;
  hotspotId?: string;
}

/** What happens to even-money bets when the ball lands on the single zero. */
export type ZeroRule = 'none' | 'laPartage' | 'enPrison';

export interface TableConfig {
  variant: WheelVariant;
  zeroRule: ZeroRule;
  /** Some numbers pay more in each round, and all others pay less. */
  luckyNumbers: boolean;
  tableMin: number;
  tableMax: number;
  turnMode: TurnMode;
}

export interface RoundHistoryEntry {
  roundNumber: number;
  pocket: PocketValue;
  color: PocketColor;
  totalWagered: number;
  totalReturned: number;
}

export interface RoundSettlementSummary {
  winningPocket: PocketValue;
  winningColor: PocketColor;
  results: BetSettlementResult[];
  playerTotals: Record<string, { wagered: number; returned: number; net: number }>;
}

export const EUROPEAN_WHEEL_SEQUENCE: readonly PocketValue[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;

export const AMERICAN_WHEEL_SEQUENCE: readonly PocketValue[] = [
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
] as const;

export const RED_NUMBERS = new Set<number>([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export const BLACK_NUMBERS = new Set<number>([
  2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35,
]);

export const PAYOUT_RATIOS: Readonly<Record<BetType, number>> = {
  straight: 35,
  split: 17,
  street: 11,
  corner: 8,
  trio: 11,
  first_four: 8,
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

export const EVEN_MONEY_BET_TYPES = new Set<BetType>([
  'red',
  'black',
  'even',
  'odd',
  'low',
  'high',
]);

export const COLUMN_NUMBERS: readonly (readonly number[])[] = [
  [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34], // Column 1 (Bottom row in horizontal layout)
  [2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35], // Column 2 (Middle row)
  [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36], // Column 3 (Top row)
] as const;

export const DOZEN_NUMBERS: readonly (readonly number[])[] = [
  Array.from({ length: 12 }, (_, i) => i + 1),
  Array.from({ length: 12 }, (_, i) => i + 13),
  Array.from({ length: 12 }, (_, i) => i + 25),
] as const;

export const CHIP_DENOMINATIONS = [1, 5, 25, 100, 500] as const;

export const STARTING_BALANCE = 1000;

const HISTORY_LIMIT = 200;

/** Trio bets per wheel. Each covers cells that meet at one point of the zero column. */
const TRIOS: Readonly<Record<WheelVariant, readonly (readonly PocketValue[])[]>> = {
  european: [
    [0, 1, 2],
    [0, 2, 3],
  ],
  american: [
    [0, 1, 2],
    [0, '00', 2],
    ['00', 2, 3],
  ],
};

export function getWheelSequence(variant: WheelVariant): readonly PocketValue[] {
  return variant === 'american' ? AMERICAN_WHEEL_SEQUENCE : EUROPEAN_WHEEL_SEQUENCE;
}

export function isValidPocket(pocket: PocketValue, variant: WheelVariant): boolean {
  if (pocket === '00') {
    return variant === 'american';
  }
  return Number.isInteger(pocket) && pocket >= 0 && pocket <= 36;
}

export function getPocketColor(pocket: PocketValue): PocketColor {
  if (pocket === 0 || pocket === '00') {
    return 'green';
  }
  if (RED_NUMBERS.has(pocket)) {
    return 'red';
  }
  if (BLACK_NUMBERS.has(pocket)) {
    return 'black';
  }
  throw new Error(`Invalid pocket value: ${String(pocket)}`);
}

/**
 * Maps number 1..36 to 3x12 grid coordinates:
 * - streetIndex: 0..11 (columns left-to-right on horizontal casino felt)
 * - rowIndex: 0 (bottom: 1,4..34), 1 (middle: 2,5..35), 2 (top: 3,6..36)
 */
export function getGridPosition(n: number): { streetIndex: number; rowIndex: number } {
  if (!Number.isInteger(n) || n < 1 || n > 36) {
    throw new Error(`Number ${n} is outside 1..36 grid`);
  }
  return {
    streetIndex: Math.floor((n - 1) / 3),
    rowIndex: (n - 1) % 3,
  };
}

function normalizePocketKey(p: PocketValue): string {
  return p === '00' ? '00' : String(p);
}

function extractSortedGridNumbers(pockets: readonly PocketValue[]): number[] | null {
  const nums: number[] = [];
  for (const p of pockets) {
    if (typeof p !== 'number' || p === 0) return null;
    nums.push(p);
  }
  return nums.toSorted((x, y) => x - y);
}

function samePocketSet(a: readonly PocketValue[], b: readonly PocketValue[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a.map(normalizePocketKey));
  if (setA.size !== a.length) return false;
  return b.every((item) => setA.has(normalizePocketKey(item)));
}

/**
 * Checks strict orthogonal adjacency on the 3x12 roulette betting felt.
 */
export function areGridNumbersAdjacent(
  a: PocketValue,
  b: PocketValue,
  variant: WheelVariant
): boolean {
  if (a === b) return false;
  if (!isValidPocket(a, variant) || !isValidPocket(b, variant)) return false;

  // Handle Zero / Double-Zero adjacencies
  if (a === 0 || a === '00' || b === 0 || b === '00') {
    const pair = new Set([a, b]);
    const has0 = pair.has(0);
    const has00 = pair.has('00');

    if (variant === 'european') {
      if (!has0) return false;
      const other = a === 0 ? b : a;
      return other === 1 || other === 2 || other === 3;
    }

    // American: 0 is at the bottom next to 1 and 2, 00 is on top next to 2 and 3
    if (has0 && has00) return true;
    if (has0) {
      const other = a === 0 ? b : a;
      return other === 1 || other === 2;
    }
    const other = a === '00' ? b : a;
    return other === 2 || other === 3;
  }

  // Both are 1..36
  const posA = getGridPosition(a);
  const posB = getGridPosition(b);
  const manhattan =
    Math.abs(posA.streetIndex - posB.streetIndex) + Math.abs(posA.rowIndex - posB.rowIndex);
  return manhattan === 1;
}

export function validateBetDefinition(
  type: BetType,
  coveredNumbers: readonly PocketValue[],
  variant: WheelVariant
): { valid: boolean; reason?: string; payoutRatio: number } {
  const payoutRatio = PAYOUT_RATIOS[type];
  const uniqueKeys = new Set(coveredNumbers.map(normalizePocketKey));
  if (uniqueKeys.size !== coveredNumbers.length) {
    return { valid: false, reason: 'Duplicate numbers in bet', payoutRatio };
  }
  for (const p of coveredNumbers) {
    if (!isValidPocket(p, variant)) {
      return { valid: false, reason: `Pocket ${String(p)} invalid for ${variant}`, payoutRatio };
    }
  }

  switch (type) {
    case 'straight':
      return coveredNumbers.length === 1
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Straight up requires exactly 1 number', payoutRatio };

    case 'split':
      if (coveredNumbers.length !== 2) {
        return { valid: false, reason: 'Split requires exactly 2 numbers', payoutRatio };
      }
      return areGridNumbersAdjacent(coveredNumbers[0], coveredNumbers[1], variant)
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Split numbers must be orthogonally adjacent', payoutRatio };

    case 'street': {
      if (coveredNumbers.length !== 3) {
        return { valid: false, reason: 'Street requires 3 numbers', payoutRatio };
      }
      const nums = extractSortedGridNumbers(coveredNumbers);
      if (!nums) {
        return { valid: false, reason: 'Street cannot include 0 or 00 (use Trio)', payoutRatio };
      }
      const pos0 = getGridPosition(nums[0]);
      const validStreet =
        nums[0] === pos0.streetIndex * 3 + 1 &&
        nums[1] === pos0.streetIndex * 3 + 2 &&
        nums[2] === pos0.streetIndex * 3 + 3;
      return validStreet
        ? { valid: true, payoutRatio }
        : {
            valid: false,
            reason: 'Street must be 3 consecutive numbers in one row/column',
            payoutRatio,
          };
    }

    case 'corner': {
      if (coveredNumbers.length !== 4) {
        return { valid: false, reason: 'Corner requires 4 numbers', payoutRatio };
      }
      const nums = extractSortedGridNumbers(coveredNumbers);
      if (!nums) {
        return { valid: false, reason: 'Corner must be 4 numbers on the 1-36 grid', payoutRatio };
      }
      const pos0 = getGridPosition(nums[0]);
      if (pos0.rowIndex > 1 || pos0.streetIndex > 10) {
        return { valid: false, reason: 'Invalid corner anchor position', payoutRatio };
      }
      const expected = [nums[0], nums[0] + 1, nums[0] + 3, nums[0] + 4];
      return samePocketSet(nums, expected)
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Corner numbers must form a 2x2 intersection', payoutRatio };
    }

    case 'trio':
      return TRIOS[variant].some((trio) => samePocketSet(coveredNumbers, trio))
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Trio must cover 3 cells that meet at a zero', payoutRatio };

    case 'first_four': {
      if (variant !== 'european') {
        return { valid: false, reason: 'First Four is European only', payoutRatio };
      }
      return samePocketSet(coveredNumbers, [0, 1, 2, 3])
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'First Four must cover [0, 1, 2, 3]', payoutRatio };
    }

    case 'basket': {
      if (variant !== 'american') {
        return { valid: false, reason: 'Top Line / Basket is American only', payoutRatio };
      }
      return samePocketSet(coveredNumbers, [0, '00', 1, 2, 3])
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Basket must cover [0, 00, 1, 2, 3]', payoutRatio };
    }

    case 'six_line': {
      if (coveredNumbers.length !== 6) {
        return { valid: false, reason: 'Six Line requires 6 numbers', payoutRatio };
      }
      const nums = extractSortedGridNumbers(coveredNumbers);
      if (!nums) {
        return { valid: false, reason: 'Six Line cannot include 0 or 00', payoutRatio };
      }
      const pos0 = getGridPosition(nums[0]);
      if (pos0.rowIndex !== 0 || pos0.streetIndex > 10) {
        return { valid: false, reason: 'Six Line must span two adjacent streets', payoutRatio };
      }
      const expected = [nums[0], nums[0] + 1, nums[0] + 2, nums[0] + 3, nums[0] + 4, nums[0] + 5];
      return samePocketSet(nums, expected)
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Six Line must cover 2 adjacent streets', payoutRatio };
    }

    case 'column':
      return COLUMN_NUMBERS.some((col) => samePocketSet(coveredNumbers, col))
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Column bet must cover one of the 3 columns', payoutRatio };

    case 'dozen':
      return DOZEN_NUMBERS.some((doz) => samePocketSet(coveredNumbers, doz))
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Dozen bet must cover 1-12, 13-24, or 25-36', payoutRatio };

    case 'red':
      return samePocketSet(coveredNumbers, Array.from(RED_NUMBERS))
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Red bet must cover all 18 red numbers', payoutRatio };

    case 'black':
      return samePocketSet(coveredNumbers, Array.from(BLACK_NUMBERS))
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Black bet must cover all 18 black numbers', payoutRatio };

    case 'even':
      return samePocketSet(
        coveredNumbers,
        Array.from({ length: 18 }, (_, i) => (i + 1) * 2)
      )
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Even bet must cover 2..36 even numbers', payoutRatio };

    case 'odd':
      return samePocketSet(
        coveredNumbers,
        Array.from({ length: 18 }, (_, i) => i * 2 + 1)
      )
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Odd bet must cover 1..35 odd numbers', payoutRatio };

    case 'low':
      return samePocketSet(
        coveredNumbers,
        Array.from({ length: 18 }, (_, i) => i + 1)
      )
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'Low bet must cover 1..18', payoutRatio };

    case 'high':
      return samePocketSet(
        coveredNumbers,
        Array.from({ length: 18 }, (_, i) => i + 19)
      )
        ? { valid: true, payoutRatio }
        : { valid: false, reason: 'High bet must cover 19..36', payoutRatio };

    default:
      return { valid: false, reason: 'Unsupported bet type', payoutRatio };
  }
}

/**
 * Generates every legal inside and outside bet hotspot for the given wheel variant.
 */
export function generateAllBetHotspots(variant: WheelVariant): BetHotspotDefinition[] {
  const hotspots: BetHotspotDefinition[] = [];

  // 1. Straight Up: 0, (00), 1..36
  hotspots.push({
    id: 'straight-0',
    type: 'straight',
    coveredNumbers: [0],
    payoutRatio: PAYOUT_RATIOS.straight,
    label: 'Straight Up 0',
  });
  if (variant === 'american') {
    hotspots.push({
      id: 'straight-00',
      type: 'straight',
      coveredNumbers: ['00'],
      payoutRatio: PAYOUT_RATIOS.straight,
      label: 'Straight Up 00',
    });
  }
  for (let n = 1; n <= 36; n++) {
    hotspots.push({
      id: `straight-${n}`,
      type: 'straight',
      coveredNumbers: [n],
      payoutRatio: PAYOUT_RATIOS.straight,
      label: `Straight Up ${n}`,
    });
  }

  // 2. Zero / Double-Zero Splits, Trios, First Four, and Basket
  const zeroSplits: readonly (readonly [PocketValue, PocketValue])[] =
    variant === 'european'
      ? [
          [0, 1],
          [0, 2],
          [0, 3],
        ]
      : [
          [0, '00'],
          [0, 1],
          [0, 2],
          ['00', 2],
          ['00', 3],
        ];
  for (const [a, b] of zeroSplits) {
    hotspots.push({
      id: `split-${a}-${b}`,
      type: 'split',
      coveredNumbers: [a, b],
      payoutRatio: PAYOUT_RATIOS.split,
      label: `Split ${a} / ${b}`,
    });
  }
  for (const trio of TRIOS[variant]) {
    hotspots.push({
      id: `trio-${trio.join('-')}`,
      type: 'trio',
      coveredNumbers: [...trio],
      payoutRatio: PAYOUT_RATIOS.trio,
      label: `Trio ${trio.join(' / ')}`,
    });
  }
  if (variant === 'european') {
    hotspots.push({
      id: 'first-four-0-1-2-3',
      type: 'first_four',
      coveredNumbers: [0, 1, 2, 3],
      payoutRatio: PAYOUT_RATIOS.first_four,
      label: 'First Four (0, 1, 2, 3)',
    });
  } else {
    hotspots.push({
      id: 'basket-0-00-1-2-3',
      type: 'basket',
      coveredNumbers: [0, '00', 1, 2, 3],
      payoutRatio: PAYOUT_RATIOS.basket,
      label: 'Top Line (0, 00, 1, 2, 3)',
    });
  }

  // 3. Splits on 3x12 Grid
  for (let s = 0; s < 12; s++) {
    const base = s * 3 + 1;
    // Vertical splits inside the street (1-2, 2-3, etc.)
    hotspots.push({
      id: `split-${base}-${base + 1}`,
      type: 'split',
      coveredNumbers: [base, base + 1],
      payoutRatio: PAYOUT_RATIOS.split,
      label: `Split ${base} / ${base + 1}`,
    });
    hotspots.push({
      id: `split-${base + 1}-${base + 2}`,
      type: 'split',
      coveredNumbers: [base + 1, base + 2],
      payoutRatio: PAYOUT_RATIOS.split,
      label: `Split ${base + 1} / ${base + 2}`,
    });

    // Horizontal splits to next street (1-4, 2-5, 3-6, ...)
    if (s < 11) {
      for (let r = 0; r < 3; r++) {
        const a = base + r;
        const b = a + 3;
        hotspots.push({
          id: `split-${a}-${b}`,
          type: 'split',
          coveredNumbers: [a, b],
          payoutRatio: PAYOUT_RATIOS.split,
          label: `Split ${a} / ${b}`,
        });
      }
    }
  }

  // 4. Streets (12 streets)
  for (let s = 0; s < 12; s++) {
    const a = s * 3 + 1;
    hotspots.push({
      id: `street-${a}-${a + 1}-${a + 2}`,
      type: 'street',
      coveredNumbers: [a, a + 1, a + 2],
      payoutRatio: PAYOUT_RATIOS.street,
      label: `Street ${a}-${a + 2}`,
    });
  }

  // 5. Corners (22 corners: 11 street transitions x 2 row intersections)
  for (let s = 0; s < 11; s++) {
    for (let r = 0; r < 2; r++) {
      const a = s * 3 + 1 + r;
      const b = a + 1;
      const c = a + 3;
      const d = a + 4;
      hotspots.push({
        id: `corner-${a}-${b}-${c}-${d}`,
        type: 'corner',
        coveredNumbers: [a, b, c, d],
        payoutRatio: PAYOUT_RATIOS.corner,
        label: `Corner ${a}, ${b}, ${c}, ${d}`,
      });
    }
  }

  // 6. Six Lines (11 double streets)
  for (let s = 0; s < 11; s++) {
    const a = s * 3 + 1;
    hotspots.push({
      id: `sixline-${a}-${a + 5}`,
      type: 'six_line',
      coveredNumbers: [a, a + 1, a + 2, a + 3, a + 4, a + 5],
      payoutRatio: PAYOUT_RATIOS.six_line,
      label: `Six Line ${a}-${a + 5}`,
    });
  }

  // 7. Outside Bets: Columns
  COLUMN_NUMBERS.forEach((nums, idx) => {
    hotspots.push({
      id: `column-${idx + 1}`,
      type: 'column',
      coveredNumbers: [...nums],
      payoutRatio: PAYOUT_RATIOS.column,
      label: `Column ${idx + 1} (2:1)`,
    });
  });

  // 8. Dozens
  const dozenLabels = ['1st 12 (1-12)', '2nd 12 (13-24)', '3rd 12 (25-36)'];
  DOZEN_NUMBERS.forEach((nums, idx) => {
    hotspots.push({
      id: `dozen-${idx + 1}`,
      type: 'dozen',
      coveredNumbers: [...nums],
      payoutRatio: PAYOUT_RATIOS.dozen,
      label: dozenLabels[idx],
    });
  });

  // 9. Even-Money Outside Bets
  hotspots.push({
    id: 'low-1-18',
    type: 'low',
    coveredNumbers: Array.from({ length: 18 }, (_, i) => i + 1),
    payoutRatio: PAYOUT_RATIOS.low,
    label: '1 to 18 (Low)',
  });
  hotspots.push({
    id: 'even',
    type: 'even',
    coveredNumbers: Array.from({ length: 18 }, (_, i) => (i + 1) * 2),
    payoutRatio: PAYOUT_RATIOS.even,
    label: 'Even',
  });
  hotspots.push({
    id: 'red',
    type: 'red',
    coveredNumbers: Array.from(RED_NUMBERS),
    payoutRatio: PAYOUT_RATIOS.red,
    label: 'Red',
  });
  hotspots.push({
    id: 'black',
    type: 'black',
    coveredNumbers: Array.from(BLACK_NUMBERS),
    payoutRatio: PAYOUT_RATIOS.black,
    label: 'Black',
  });
  hotspots.push({
    id: 'odd',
    type: 'odd',
    coveredNumbers: Array.from({ length: 18 }, (_, i) => i * 2 + 1),
    payoutRatio: PAYOUT_RATIOS.odd,
    label: 'Odd',
  });
  hotspots.push({
    id: 'high-19-36',
    type: 'high',
    coveredNumbers: Array.from({ length: 18 }, (_, i) => i + 19),
    payoutRatio: PAYOUT_RATIOS.high,
    label: '19 to 36 (High)',
  });

  return hotspots;
}

/**
 * Pure data-driven bet settlement: evaluates bet strictly via bet.coveredNumbers.includes(winningPocket).
 */
/** The payout of a bet spot at this table, without the lucky numbers of the round. */
export function getPayoutRatio(
  type: BetType,
  normalRatio: number,
  { luckyNumbers }: Pick<TableConfig, 'luckyNumbers'>
): number {
  return luckyNumbers && type === 'straight' ? PLAIN_STRAIGHT_PAYOUT : normalRatio;
}

export function settleBet(
  bet: Bet,
  winningPocket: PocketValue,
  config: TableConfig,
  luckyNumbers: readonly LuckyNumber[] = []
): BetSettlementResult {
  const won = bet.coveredNumbers.includes(winningPocket);
  if (won) {
    // A bet that comes out of prison only gets its stake back
    const lucky = bet.type === 'straight' && luckyNumbers.find((n) => n.pocket === winningPocket);
    const ratio = lucky ? lucky.multiplier : bet.payoutRatio;
    const payoutReturn = bet.imprisoned ? bet.stake : bet.stake + bet.stake * ratio;
    return {
      bet,
      won: true,
      laPartageRefund: false,
      imprisoned: false,
      payoutReturn,
      netProfit: payoutReturn - bet.stake,
    };
  }

  const isSavedByZero =
    config.variant === 'european' && winningPocket === 0 && EVEN_MONEY_BET_TYPES.has(bet.type);
  if (isSavedByZero && config.zeroRule === 'enPrison') {
    return {
      bet,
      won: false,
      laPartageRefund: false,
      imprisoned: true,
      payoutReturn: 0,
      netProfit: 0,
    };
  }
  if (isSavedByZero && config.zeroRule === 'laPartage') {
    const payoutReturn = bet.stake * 0.5;
    return {
      bet,
      won: false,
      laPartageRefund: true,
      imprisoned: false,
      payoutReturn,
      netProfit: payoutReturn - bet.stake,
    };
  }

  return {
    bet,
    won: false,
    laPartageRefund: false,
    imprisoned: false,
    payoutReturn: 0,
    netProfit: -bet.stake,
  };
}

/**
 * Cryptographically secure uniform random integer in [0, maxExclusive).
 */
export function cryptoRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error('maxExclusive must be a positive integer');
  }
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Web Crypto API crypto.getRandomValues is required');
  }
  const range = 0x100000000;
  const limit = range - (range % maxExclusive);
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    cryptoObj.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % maxExclusive;
}

/** Bets on the same numbers share one table maximum, with or without a hotspot id. */
function getSpotKey(bet: Pick<BetInput, 'type' | 'coveredNumbers'>): string {
  return `${bet.type}:${bet.coveredNumbers.map(normalizePocketKey).toSorted().join(',')}`;
}

/**
 * Picks the numbers that came up most often and those that have been missing the longest.
 * History is newest first.
 */
export function getHotAndColdPockets(
  history: readonly RoundHistoryEntry[],
  variant: WheelVariant,
  count: number
): { hot: PocketValue[]; cold: PocketValue[] } {
  const spins = history.map((h) => h.pocket).filter((p) => isValidPocket(p, variant));
  const stats = getWheelSequence(variant).map((pocket) => {
    const lastSeen = spins.indexOf(pocket);
    return {
      pocket,
      hits: spins.filter((p) => p === pocket).length,
      gap: lastSeen === -1 ? spins.length : lastSeen,
    };
  });
  return {
    hot: stats
      .filter((s) => s.hits > 1)
      .toSorted((a, b) => b.hits - a.hits || a.gap - b.gap)
      .slice(0, count)
      .map((s) => s.pocket),
    cold: stats
      .toSorted((a, b) => b.gap - a.gap)
      .slice(0, count)
      .map((s) => s.pocket),
  };
}

/** The limits that a table can have, for one player on one spot. */
export const TABLE_LIMITS: readonly Pick<TableConfig, 'tableMin' | 'tableMax'>[] = [
  { tableMin: 1, tableMax: 1000 },
  { tableMin: 5, tableMax: 500 },
  { tableMin: 25, tableMax: 5000 },
];

export interface DrawnResult {
  pocket: PocketValue;
  luckyNumbers: readonly LuckyNumber[];
}

/** Everything that makes up a table, as plain data. */
export interface EngineSnapshot {
  config: TableConfig;
  roundState: RoundState;
  players: Player[];
  activePlayerIndex: number;
  roundNumber: number;
  bets: Bet[];
  winningPocket: PocketValue | null;
  luckyNumbers: readonly LuckyNumber[];
  lastSettlement: RoundSettlementSummary | null;
  history: RoundHistoryEntry[];
  betCounter: number;
  groupCounter: number;
}

export class RouletteGameEngine {
  public config: TableConfig;
  public roundState: RoundState = 'BETTING_OPEN';
  public players: Player[] = [];
  public activePlayerIndex = 0;
  public roundNumber = 1;
  public bets: Bet[] = [];
  public winningPocket: PocketValue | null = null;
  /** The lucky numbers of this round. Drawn when betting is closed. */
  public luckyNumbers: readonly LuckyNumber[] = [];
  public lastSettlement: RoundSettlementSummary | null = null;
  public history: RoundHistoryEntry[] = [];

  private betCounter = 0;
  private groupCounter = 0;
  private readonly rng: (maxExclusive: number) => number;

  constructor(options?: {
    config?: Partial<TableConfig>;
    players?: Array<Omit<Player, 'confirmed' | 'lastRoundBets'>>;
    rng?: (maxExclusive: number) => number;
  }) {
    this.config = {
      variant: options?.config?.variant ?? 'european',
      zeroRule: options?.config?.zeroRule ?? 'none',
      luckyNumbers: options?.config?.luckyNumbers ?? false,
      tableMin: options?.config?.tableMin ?? 1,
      tableMax: options?.config?.tableMax ?? 1000,
      turnMode: options?.config?.turnMode ?? 'sequential',
    };
    this.rng = options?.rng ?? cryptoRandomInt;

    const defaultPlayers = options?.players ?? [
      { id: 'p1', name: 'Player 1', color: '#EAB308', isBot: false, balance: 1000 },
      { id: 'p2', name: 'Player 2', color: '#38BDF8', isBot: false, balance: 1000 },
    ];

    this.players = defaultPlayers.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isBot: p.isBot,
      botStyle: p.botStyle,
      balance: p.balance,
      confirmed: false,
      lastRoundBets: [],
    }));
  }

  /** A copy of the table. */
  public takeSnapshot(): EngineSnapshot {
    return structuredClone({
      config: this.config,
      roundState: this.roundState,
      players: this.players,
      activePlayerIndex: this.activePlayerIndex,
      roundNumber: this.roundNumber,
      bets: this.bets,
      winningPocket: this.winningPocket,
      luckyNumbers: this.luckyNumbers,
      lastSettlement: this.lastSettlement,
      history: this.history,
      betCounter: this.betCounter,
      groupCounter: this.groupCounter,
    });
  }

  /** Replaces the whole table with a copy from takeSnapshot(). */
  public restore(snapshot: EngineSnapshot): void {
    Object.assign(this, structuredClone(snapshot));
  }

  /** Adds a player without touching the bets of the others. Seats stay in the order of the ids. */
  public seatPlayer(setup: PlayerSetup & { balance: number }): void {
    this.players = [...this.players, { ...setup, confirmed: false, lastRoundBets: [] }].toSorted(
      (a, b) => a.id.localeCompare(b.id)
    );
  }

  /** Removes a player together with their bets. */
  public unseatPlayer(playerId: string): void {
    this.players = this.players.filter((p) => p.id !== playerId);
    this.bets = this.bets.filter((b) => b.playerId !== playerId);
    this.activePlayerIndex = 0;
  }

  public get activePlayer(): Player {
    return this.players[this.activePlayerIndex];
  }

  /** True while a person, and not a bot, may change bets. */
  public get canHumanBet(): boolean {
    const { isBot, confirmed } = this.activePlayer;
    const isDone = this.config.turnMode === 'sequential' && confirmed;
    return this.roundState === 'BETTING_OPEN' && !isBot && !isDone;
  }

  public setPlayers(players: readonly PlayerSetup[]): void {
    if (this.roundState !== 'BETTING_OPEN') {
      throw new Error('Cannot change players while a spin is in progress');
    }
    if (players.length < 1 || players.length > 4) {
      throw new Error('Table supports 1 to 4 players');
    }
    // Refund first, so that kept balances include the chips on the table
    this.clearAllBets();
    const balances = new Map(this.players.map((p) => [p.id, p.balance]));
    this.players = players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isBot: p.isBot,
      botStyle: p.botStyle,
      balance: p.balance ?? balances.get(p.id) ?? STARTING_BALANCE,
      confirmed: false,
      lastRoundBets: [],
    }));
    this.activePlayerIndex = 0;
    this.resetTurns();
  }

  /** Reopens every turn. Sequential play starts at seat 1, open play with a human seat. */
  public resetTurns(): void {
    this.players.forEach((p) => {
      p.confirmed = false;
    });
    if (this.config.turnMode === 'sequential') {
      this.activePlayerIndex = 0;
    } else if (this.activePlayer.isBot) {
      this.activePlayerIndex = Math.max(
        0,
        this.players.findIndex((p) => !p.isBot)
      );
    }
  }

  public updateConfig(partial: Partial<TableConfig>): void {
    if (this.roundState !== 'BETTING_OPEN') {
      throw new Error('Cannot update table rules mid-spin');
    }
    if (partial.variant && partial.variant !== this.config.variant) {
      this.clearAllBets();
      this.players.forEach((p) => {
        p.lastRoundBets = [];
      });
    }
    const turnsChanged =
      (partial.variant ?? this.config.variant) !== this.config.variant ||
      (partial.turnMode ?? this.config.turnMode) !== this.config.turnMode;
    this.config = { ...this.config, ...partial };
    if (turnsChanged) {
      this.resetTurns();
    }
    if (this.config.variant === 'american') {
      this.config.zeroRule = 'none';
    }
  }

  /** The stake of the bets that the player can still change. */
  public getOpenStake(playerId: string): number {
    return this.getOpenBets(playerId).reduce((sum, b) => sum + b.stake, 0);
  }

  /** The bets that the player can still change. */
  public getOpenBets(playerId: string): Bet[] {
    return this.bets.filter((b) => b.playerId === playerId && !b.imprisoned);
  }

  /** The whole stake of a player on the table. */
  public getPlayerActiveStake(playerId: string): number {
    return this.bets.filter((b) => b.playerId === playerId).reduce((sum, b) => sum + b.stake, 0);
  }

  public selectActivePlayer(playerId: string): boolean {
    if (this.roundState !== 'BETTING_OPEN') return false;
    if (this.config.turnMode !== 'simultaneous') return false;
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return false;
    this.activePlayerIndex = idx;
    return true;
  }

  /** Finds a player who may change bets right now, or says why they may not. */
  private findBettor(
    playerId: string
  ): { player: Player; error?: undefined } | { player?: undefined; error: string } {
    if (this.roundState !== 'BETTING_OPEN') {
      return { error: 'Betting is currently locked' };
    }
    const player = this.players.find((p) => p.id === playerId);
    if (!player) {
      return { error: 'Player not found' };
    }
    if (this.config.turnMode === 'sequential') {
      if (player.id !== this.activePlayer.id) {
        return { error: `It is ${this.activePlayer.name}'s turn` };
      }
      if (player.confirmed) {
        return { error: 'Player has already confirmed turn' };
      }
    }
    return { player };
  }

  public placeBet(input: BetInput & { playerId?: string }): {
    ok: boolean;
    error?: string;
    bet?: Bet;
  } {
    const res = this.placeBets([input], input.playerId);
    return res.ok ? { ok: true, bet: res.bets[0] } : { ok: false, error: res.error };
  }

  /** Places every bet, or none of them when one breaks a rule. */
  public placeBets(
    inputs: readonly BetInput[],
    playerId = this.activePlayer.id
  ): { ok: true; bets: Bet[] } | { ok: false; error: string } {
    const { player, error } = this.findBettor(playerId);
    if (!player) return { ok: false, error };

    const { tableMin, tableMax, variant } = this.config;
    const spotTotals = new Map<string, number>();
    for (const bet of this.bets) {
      if (bet.playerId !== player.id) continue;
      const key = getSpotKey(bet);
      spotTotals.set(key, (spotTotals.get(key) ?? 0) + bet.stake);
    }

    let totalStake = 0;
    const newBets: Bet[] = [];
    for (const input of inputs) {
      if (!Number.isFinite(input.stake) || input.stake <= 0) {
        return { ok: false, error: 'Stake must be positive' };
      }
      if (input.stake < tableMin) {
        return { ok: false, error: `Minimum bet is $${tableMin}` };
      }
      const key = getSpotKey(input);
      const spotTotal = (spotTotals.get(key) ?? 0) + input.stake;
      if (spotTotal > tableMax) {
        return { ok: false, error: `Maximum bet is $${tableMax}` };
      }
      spotTotals.set(key, spotTotal);
      totalStake += input.stake;
      if (player.balance < totalStake) {
        return { ok: false, error: 'Insufficient balance' };
      }
      const validation = validateBetDefinition(input.type, input.coveredNumbers, variant);
      if (!validation.valid) {
        return { ok: false, error: validation.reason ?? 'Invalid bet' };
      }
      newBets.push({
        id: `bet-${this.betCounter + newBets.length + 1}`,
        playerId: player.id,
        type: input.type,
        coveredNumbers: [...input.coveredNumbers],
        payoutRatio: getPayoutRatio(input.type, validation.payoutRatio, this.config),
        stake: input.stake,
        label: input.label ?? `${input.type.toUpperCase()} (${input.coveredNumbers.join(', ')})`,
        hotspotId: input.hotspotId,
      });
    }

    player.balance -= totalStake;
    this.betCounter += newBets.length;
    this.bets.push(...newBets);
    return { ok: true, bets: newBets };
  }

  /** Places several chips as one bet, e.g. a wheel section. */
  public placeAnnouncedBet(
    inputs: readonly BetInput[],
    playerId = this.activePlayer.id
  ): { ok: boolean; error?: string } {
    const res = this.placeBets(inputs, playerId);
    if (!res.ok) return res;
    this.groupCounter += 1;
    for (const bet of res.bets) bet.group = this.groupCounter;
    return { ok: true };
  }

  /** Takes back the last chip of the player, or all chips of an announced bet. */
  public undoLastBets(playerId = this.activePlayer.id): Bet[] {
    const { player } = this.findBettor(playerId);
    const last = this.getOpenBets(playerId).at(-1);
    if (!player || !last) return [];
    const { group } = last;
    const removed = group === undefined ? [last] : this.bets.filter((b) => b.group === group);
    this.bets = this.bets.filter((b) => !removed.includes(b));
    player.balance += removed.reduce((sum, b) => sum + b.stake, 0);
    return removed;
  }

  public clearPlayerBets(playerId = this.activePlayer.id): number {
    const { player } = this.findBettor(playerId);
    if (!player) return 0;
    const refunded = this.getOpenStake(playerId);
    this.bets = this.bets.filter((b) => b.playerId !== playerId || b.imprisoned);
    player.balance += refunded;
    return refunded;
  }

  public clearAllBets(): void {
    for (const bet of this.bets) {
      const player = this.players.find((p) => p.id === bet.playerId);
      if (player) {
        player.balance += bet.stake;
      }
    }
    this.bets = [];
  }

  public doublePlayerBets(playerId = this.activePlayer.id): { ok: boolean; error?: string } {
    const playerBets = this.getOpenBets(playerId);
    if (playerBets.length === 0) {
      return { ok: false, error: 'No bets to double' };
    }
    return this.placeBets(playerBets, playerId);
  }

  public rebetPlayer(playerId = this.activePlayer.id): { ok: boolean; error?: string } {
    const lastBets = this.players.find((p) => p.id === playerId)?.lastRoundBets ?? [];
    if (lastBets.length === 0) {
      return { ok: false, error: 'No previous round bets' };
    }
    return this.placeBets(lastBets, playerId);
  }

  /**
   * Confirms a player's turn. In sequential mode only the active player can confirm.
   * Returns { allConfirmed } indicating whether all players are ready for spin.
   */
  public confirmPlayerTurn(playerId = this.activePlayer.id): {
    ok: boolean;
    allConfirmed: boolean;
    nextPlayer: Player | null;
  } {
    const { player } = this.findBettor(playerId);
    if (!player) {
      return { ok: false, allConfirmed: false, nextPlayer: null };
    }
    player.confirmed = true;

    const nextIdx = this.players.findIndex((p) => !p.confirmed);
    if (nextIdx === -1) {
      return { ok: true, allConfirmed: true, nextPlayer: null };
    }
    if (this.config.turnMode === 'sequential') {
      this.activePlayerIndex = nextIdx;
    }
    return { ok: true, allConfirmed: false, nextPlayer: this.players[nextIdx] };
  }

  // --- Round Lifecycle State Machine ---

  public initiateSpin(): { ok: boolean; error?: string } {
    if (this.roundState !== 'BETTING_OPEN') {
      return { ok: false, error: 'Spin already in progress' };
    }
    if (this.bets.length === 0) {
      return { ok: false, error: 'Place at least one bet before spinning' };
    }
    const waitingFor = this.players.find((p) => !p.confirmed);
    if (this.config.turnMode === 'sequential' && waitingFor) {
      return { ok: false, error: `Waiting for ${waitingFor.name} to confirm` };
    }
    this.roundState = 'SPIN_INITIATED';
    return { ok: true };
  }

  /** Draws the result, or takes over one that an online table has drawn. */
  public lockBetsAndDrawPocket(drawn?: DrawnResult): PocketValue {
    if (this.roundState !== 'SPIN_INITIATED') {
      throw new Error(`Invalid transition to NO_MORE_BETS from ${this.roundState}`);
    }
    this.roundState = 'NO_MORE_BETS';
    if (drawn) {
      this.winningPocket = drawn.pocket;
      this.luckyNumbers = drawn.luckyNumbers;
      return drawn.pocket;
    }
    const sequence = getWheelSequence(this.config.variant);
    const index = this.rng(sequence.length);
    this.winningPocket = sequence[index];
    if (this.config.luckyNumbers) this.luckyNumbers = drawLuckyNumbers(sequence, this.rng);
    return this.winningPocket;
  }

  public beginBallDrop(): PocketValue {
    if (this.roundState !== 'NO_MORE_BETS' || this.winningPocket === null) {
      throw new Error(`Invalid transition to BALL_DROP_AND_SETTLE from ${this.roundState}`);
    }
    this.roundState = 'BALL_DROP_AND_SETTLE';
    return this.winningPocket;
  }

  public placeDolly(): PocketValue {
    if (this.roundState !== 'BALL_DROP_AND_SETTLE' || this.winningPocket === null) {
      throw new Error(`Invalid transition to DOLLY_PLACEMENT from ${this.roundState}`);
    }
    this.roundState = 'DOLLY_PLACEMENT';
    return this.winningPocket;
  }

  public sweepAndPayout(): RoundSettlementSummary {
    if (this.roundState !== 'DOLLY_PLACEMENT' || this.winningPocket === null) {
      throw new Error(`Invalid transition to SWEEP_AND_PAYOUT from ${this.roundState}`);
    }
    this.roundState = 'SWEEP_AND_PAYOUT';

    const winningPocket = this.winningPocket;
    const winningColor = getPocketColor(winningPocket);
    const results = this.bets.map((bet) =>
      settleBet(bet, winningPocket, this.config, this.luckyNumbers)
    );

    const playerTotals: Record<string, { wagered: number; returned: number; net: number }> = {};
    for (const p of this.players) {
      playerTotals[p.id] = { wagered: 0, returned: 0, net: 0 };
      p.lastRoundBets = this.bets
        .filter((b) => b.playerId === p.id && !b.imprisoned)
        .map((b) => ({
          id: b.id,
          playerId: b.playerId,
          type: b.type,
          coveredNumbers: [...b.coveredNumbers],
          payoutRatio: b.payoutRatio,
          stake: b.stake,
          label: b.label,
          hotspotId: b.hotspotId,
        }));
    }

    let totalWagered = 0;
    let totalReturned = 0;

    for (const res of results) {
      // It counts in the round that decides it
      if (res.imprisoned) continue;
      totalWagered += res.bet.stake;
      totalReturned += res.payoutReturn;

      const player = this.players.find((p) => p.id === res.bet.playerId);
      if (player) {
        player.balance += res.payoutReturn;
      }
      const pt = playerTotals[res.bet.playerId];
      if (pt) {
        pt.wagered += res.bet.stake;
        pt.returned += res.payoutReturn;
        pt.net = pt.returned - pt.wagered;
      }
    }

    this.history.unshift({
      roundNumber: this.roundNumber,
      pocket: winningPocket,
      color: winningColor,
      totalWagered,
      totalReturned,
    });
    if (this.history.length > HISTORY_LIMIT) {
      this.history.length = HISTORY_LIMIT;
    }

    this.lastSettlement = {
      winningPocket,
      winningColor,
      results,
      playerTotals,
    };
    return this.lastSettlement;
  }

  public cleanupRound(): void {
    if (this.roundState !== 'SWEEP_AND_PAYOUT') {
      throw new Error(`Invalid transition to ROUND_CLEANUP from ${this.roundState}`);
    }
    this.roundState = 'ROUND_CLEANUP';
    this.bets = (this.lastSettlement?.results ?? [])
      .filter((res) => res.imprisoned)
      .map(({ bet }) => Object.assign(bet, { imprisoned: true, group: undefined }));
    this.winningPocket = null;
    this.luckyNumbers = [];
    this.resetTurns();
    this.roundNumber += 1;
    this.roundState = 'BETTING_OPEN';
  }
}
