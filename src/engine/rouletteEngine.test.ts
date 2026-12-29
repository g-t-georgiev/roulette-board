import { describe, it, expect } from 'vite-plus/test';
import {
  EUROPEAN_WHEEL_SEQUENCE,
  AMERICAN_WHEEL_SEQUENCE,
  RED_NUMBERS,
  BLACK_NUMBERS,
  COLUMN_NUMBERS,
  DOZEN_NUMBERS,
  PAYOUT_RATIOS,
  getPocketColor,
  getGridPosition,
  areGridNumbersAdjacent,
  validateBetDefinition,
  generateAllBetHotspots,
  settleBet,
  RouletteGameEngine,
  type Bet,
  type PocketValue,
  type TableConfig,
} from './rouletteEngine';

const SPEC_EUROPEAN_ORDER: PocketValue[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const SPEC_AMERICAN_ORDER: PocketValue[] = [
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

const SPEC_REDS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
const SPEC_BLACKS = [2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35];

describe('Roulette Wheel Variants & Pocket Colors (SKILL.md §1 & §2)', () => {
  it('matches exact European 37-pocket clockwise sequence with no duplicates', () => {
    expect(EUROPEAN_WHEEL_SEQUENCE).toEqual(SPEC_EUROPEAN_ORDER);
    expect(EUROPEAN_WHEEL_SEQUENCE).toHaveLength(37);
    expect(new Set(EUROPEAN_WHEEL_SEQUENCE).size).toBe(37);
  });

  it('matches exact American 38-pocket clockwise sequence with no duplicates', () => {
    expect(AMERICAN_WHEEL_SEQUENCE).toEqual(SPEC_AMERICAN_ORDER);
    expect(AMERICAN_WHEEL_SEQUENCE).toHaveLength(38);
    expect(new Set(AMERICAN_WHEEL_SEQUENCE).size).toBe(38);
  });

  it('maps all 38 pockets (0, 00, 1..36) to exact Green, Red, and Black colors', () => {
    expect(getPocketColor(0)).toBe('green');
    expect(getPocketColor('00')).toBe('green');

    expect(RED_NUMBERS.size).toBe(18);
    expect(BLACK_NUMBERS.size).toBe(18);

    for (const r of SPEC_REDS) {
      expect(getPocketColor(r)).toBe('red');
    }
    for (const b of SPEC_BLACKS) {
      expect(getPocketColor(b)).toBe('black');
    }

    // Verify all 37 European pockets map cleanly without overlap
    const colorCounts = { green: 0, red: 0, black: 0 };
    for (const p of EUROPEAN_WHEEL_SEQUENCE) {
      colorCounts[getPocketColor(p)] += 1;
    }
    expect(colorCounts).toEqual({ green: 1, red: 18, black: 18 });

    // Verify all 38 American pockets map cleanly
    const usColorCounts = { green: 0, red: 0, black: 0 };
    for (const p of AMERICAN_WHEEL_SEQUENCE) {
      usColorCounts[getPocketColor(p)] += 1;
    }
    expect(usColorCounts).toEqual({ green: 2, red: 18, black: 18 });
  });
});

describe('Betting Table 3x12 Grid Topology & Adjacencies (SKILL.md §3)', () => {
  it('places numbers 1..36 into exact 3 rows x 12 columns', () => {
    expect(COLUMN_NUMBERS[0]).toEqual([1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34]);
    expect(COLUMN_NUMBERS[1]).toEqual([2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35]);
    expect(COLUMN_NUMBERS[2]).toEqual([3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36]);

    expect(getGridPosition(1)).toEqual({ streetIndex: 0, rowIndex: 0 });
    expect(getGridPosition(2)).toEqual({ streetIndex: 0, rowIndex: 1 });
    expect(getGridPosition(3)).toEqual({ streetIndex: 0, rowIndex: 2 });
    expect(getGridPosition(34)).toEqual({ streetIndex: 11, rowIndex: 0 });
    expect(getGridPosition(36)).toEqual({ streetIndex: 11, rowIndex: 2 });
  });

  it('validates orthogonal Split adjacencies and rejects diagonal or wrapped pairs', () => {
    // Valid vertical splits within street
    expect(areGridNumbersAdjacent(1, 2, 'european')).toBe(true);
    expect(areGridNumbersAdjacent(2, 3, 'european')).toBe(true);
    // Valid horizontal splits between adjacent streets
    expect(areGridNumbersAdjacent(1, 4, 'european')).toBe(true);
    expect(areGridNumbersAdjacent(17, 20, 'european')).toBe(true);

    // Invalid: wrapping from top row (3) to next street bottom row (4)
    expect(areGridNumbersAdjacent(3, 4, 'european')).toBe(false);
    expect(areGridNumbersAdjacent(6, 7, 'european')).toBe(false);

    // Invalid: diagonal neighbors on 3x12 grid
    expect(areGridNumbersAdjacent(1, 5, 'european')).toBe(false);
    expect(areGridNumbersAdjacent(2, 4, 'european')).toBe(false);

    // Invalid: self or distant numbers
    expect(areGridNumbersAdjacent(10, 10, 'european')).toBe(false);
    expect(areGridNumbersAdjacent(1, 7, 'european')).toBe(false);
  });

  it('validates Zero and Double-Zero adjacencies per variant', () => {
    expect(areGridNumbersAdjacent(0, 1, 'european')).toBe(true);
    expect(areGridNumbersAdjacent(0, 2, 'european')).toBe(true);
    expect(areGridNumbersAdjacent(0, 3, 'european')).toBe(true);
    expect(areGridNumbersAdjacent(0, 4, 'european')).toBe(false);

    expect(areGridNumbersAdjacent(0, '00', 'american')).toBe(true);
    expect(areGridNumbersAdjacent(0, 2, 'american')).toBe(true);
    expect(areGridNumbersAdjacent(0, 3, 'american')).toBe(false);
    expect(areGridNumbersAdjacent(0, 1, 'american')).toBe(true);
    expect(areGridNumbersAdjacent('00', 1, 'american')).toBe(false);
    expect(areGridNumbersAdjacent('00', 2, 'american')).toBe(true);
    expect(areGridNumbersAdjacent('00', 3, 'american')).toBe(true);
  });

  it('validates all inside bet types (Street, Corner, Trio, Basket, Six Line)', () => {
    expect(validateBetDefinition('street', [1, 2, 3], 'european').valid).toBe(true);
    expect(validateBetDefinition('street', [2, 3, 4], 'european').valid).toBe(false);
    expect(validateBetDefinition('street', [0, 1, 2], 'european').valid).toBe(false);

    expect(validateBetDefinition('corner', [1, 2, 4, 5], 'european').valid).toBe(true);
    expect(validateBetDefinition('corner', [2, 3, 5, 6], 'european').valid).toBe(true);
    expect(validateBetDefinition('corner', [3, 4, 6, 7], 'european').valid).toBe(false);
    expect(validateBetDefinition('corner', [1, 2, 7, 8], 'european').valid).toBe(false);

    expect(validateBetDefinition('trio', [0, 1, 2], 'european').valid).toBe(true);
    expect(validateBetDefinition('trio', [0, 2, 3], 'european').valid).toBe(true);
    expect(validateBetDefinition('trio', [0, 1, 3], 'european').valid).toBe(false);
    expect(validateBetDefinition('trio', [0, 1, 2], 'american').valid).toBe(true);
    expect(validateBetDefinition('trio', [0, '00', 2], 'american').valid).toBe(true);
    expect(validateBetDefinition('trio', ['00', 2, 3], 'american').valid).toBe(true);
    expect(validateBetDefinition('trio', [0, 2, 3], 'american').valid).toBe(false);

    expect(validateBetDefinition('first_four', [0, 1, 2, 3], 'european').valid).toBe(true);
    expect(validateBetDefinition('first_four', [0, 1, 2, 3], 'american').valid).toBe(false);

    expect(validateBetDefinition('basket', [0, '00', 1, 2, 3], 'american').valid).toBe(true);
    expect(validateBetDefinition('basket', [0, '00', 1, 2, 3], 'european').valid).toBe(false);

    expect(validateBetDefinition('six_line', [1, 2, 3, 4, 5, 6], 'european').valid).toBe(true);
    expect(validateBetDefinition('six_line', [2, 3, 4, 5, 6, 7], 'european').valid).toBe(false);
  });

  it('generates valid canonical hotspot definitions for all European and American bets', () => {
    const euHotspots = generateAllBetHotspots('european');
    for (const h of euHotspots) {
      const check = validateBetDefinition(h.type, h.coveredNumbers, 'european');
      expect(check.valid, `Expected valid European hotspot ${h.id}`).toBe(true);
      expect(check.payoutRatio).toBe(h.payoutRatio);
    }

    const usHotspots = generateAllBetHotspots('american');
    for (const h of usHotspots) {
      const check = validateBetDefinition(h.type, h.coveredNumbers, 'american');
      expect(check.valid, `Expected valid American hotspot ${h.id}`).toBe(true);
      expect(check.payoutRatio).toBe(h.payoutRatio);
    }
  });
});

describe('Payout Ratios & 0 / 00 Outside Bet Losses (SKILL.md §4 & §5)', () => {
  const euConfig: TableConfig = {
    variant: 'european',
    zeroRule: 'none',
    luckyNumbers: false,
    tableMin: 1,
    tableMax: 1000,
    turnMode: 'sequential',
  };

  const euLaPartageConfig: TableConfig = {
    ...euConfig,
    zeroRule: 'laPartage',
    luckyNumbers: false,
  };

  const usConfig: TableConfig = {
    ...euConfig,
    variant: 'american',
  };

  it('returns stake + stake * payoutRatio for every winning bet type', () => {
    const cases: Array<{
      type: Bet['type'];
      covered: PocketValue[];
      winner: PocketValue;
      expectedRatio: number;
    }> = [
      { type: 'straight', covered: [17], winner: 17, expectedRatio: 35 },
      { type: 'straight', covered: ['00'], winner: '00', expectedRatio: 35 },
      { type: 'split', covered: [14, 17], winner: 14, expectedRatio: 17 },
      { type: 'street', covered: [1, 2, 3], winner: 2, expectedRatio: 11 },
      { type: 'trio', covered: [0, 1, 2], winner: 0, expectedRatio: 11 },
      { type: 'corner', covered: [1, 2, 4, 5], winner: 5, expectedRatio: 8 },
      { type: 'basket', covered: [0, '00', 1, 2, 3], winner: '00', expectedRatio: 6 },
      { type: 'six_line', covered: [1, 2, 3, 4, 5, 6], winner: 6, expectedRatio: 5 },
      { type: 'column', covered: [...COLUMN_NUMBERS[0]], winner: 34, expectedRatio: 2 },
      { type: 'dozen', covered: [...DOZEN_NUMBERS[1]], winner: 20, expectedRatio: 2 },
      { type: 'red', covered: [...RED_NUMBERS], winner: 32, expectedRatio: 1 },
      { type: 'black', covered: [...BLACK_NUMBERS], winner: 15, expectedRatio: 1 },
      {
        type: 'even',
        covered: Array.from({ length: 18 }, (_, i) => (i + 1) * 2),
        winner: 24,
        expectedRatio: 1,
      },
      {
        type: 'odd',
        covered: Array.from({ length: 18 }, (_, i) => i * 2 + 1),
        winner: 19,
        expectedRatio: 1,
      },
      {
        type: 'low',
        covered: Array.from({ length: 18 }, (_, i) => i + 1),
        winner: 18,
        expectedRatio: 1,
      },
      {
        type: 'high',
        covered: Array.from({ length: 18 }, (_, i) => i + 19),
        winner: 19,
        expectedRatio: 1,
      },
    ];

    for (const c of cases) {
      const bet: Bet = {
        id: 'test-bet',
        playerId: 'p1',
        type: c.type,
        coveredNumbers: c.covered,
        payoutRatio: PAYOUT_RATIOS[c.type],
        stake: 10,
        label: c.type,
      };
      const res = settleBet(bet, c.winner, c.type === 'basket' ? usConfig : euConfig);
      expect(res.won).toBe(true);
      expect(res.payoutReturn).toBe(10 + 10 * c.expectedRatio);
      expect(res.netProfit).toBe(10 * c.expectedRatio);
    }
  });

  it('loses ALL outside bets when ball lands on 0 (standard European) or 00 (American)', () => {
    const outsideBets: Bet[] = [
      {
        id: '1',
        playerId: 'p1',
        type: 'red',
        coveredNumbers: [...RED_NUMBERS],
        payoutRatio: 1,
        stake: 10,
        label: 'Red',
      },
      {
        id: '2',
        playerId: 'p1',
        type: 'black',
        coveredNumbers: [...BLACK_NUMBERS],
        payoutRatio: 1,
        stake: 10,
        label: 'Black',
      },
      {
        id: '3',
        playerId: 'p1',
        type: 'even',
        coveredNumbers: Array.from({ length: 18 }, (_, i) => (i + 1) * 2),
        payoutRatio: 1,
        stake: 10,
        label: 'Even',
      },
      {
        id: '4',
        playerId: 'p1',
        type: 'odd',
        coveredNumbers: Array.from({ length: 18 }, (_, i) => i * 2 + 1),
        payoutRatio: 1,
        stake: 10,
        label: 'Odd',
      },
      {
        id: '5',
        playerId: 'p1',
        type: 'low',
        coveredNumbers: Array.from({ length: 18 }, (_, i) => i + 1),
        payoutRatio: 1,
        stake: 10,
        label: 'Low',
      },
      {
        id: '6',
        playerId: 'p1',
        type: 'high',
        coveredNumbers: Array.from({ length: 18 }, (_, i) => i + 19),
        payoutRatio: 1,
        stake: 10,
        label: 'High',
      },
      {
        id: '7',
        playerId: 'p1',
        type: 'dozen',
        coveredNumbers: [...DOZEN_NUMBERS[0]],
        payoutRatio: 2,
        stake: 10,
        label: '1st 12',
      },
      {
        id: '8',
        playerId: 'p1',
        type: 'column',
        coveredNumbers: [...COLUMN_NUMBERS[0]],
        payoutRatio: 2,
        stake: 10,
        label: 'Col 1',
      },
    ];

    for (const bet of outsideBets) {
      const euZero = settleBet(bet, 0, euConfig);
      expect(euZero.won).toBe(false);
      expect(euZero.payoutReturn).toBe(0);

      const usZero = settleBet(bet, 0, usConfig);
      expect(usZero.won).toBe(false);
      expect(usZero.payoutReturn).toBe(0);

      const usDoubleZero = settleBet(bet, '00', usConfig);
      expect(usDoubleZero.won).toBe(false);
      expect(usDoubleZero.payoutReturn).toBe(0);
    }
  });

  it('applies La Partage (50% refund on 0) ONLY to even-money outside bets on European tables', () => {
    const redBet: Bet = {
      id: 'r',
      playerId: 'p1',
      type: 'red',
      coveredNumbers: [...RED_NUMBERS],
      payoutRatio: 1,
      stake: 20,
      label: 'Red',
    };
    const dozenBet: Bet = {
      id: 'd',
      playerId: 'p1',
      type: 'dozen',
      coveredNumbers: [...DOZEN_NUMBERS[0]],
      payoutRatio: 2,
      stake: 20,
      label: '1st 12',
    };
    const straightBet: Bet = {
      id: 's',
      playerId: 'p1',
      type: 'straight',
      coveredNumbers: [17],
      payoutRatio: 35,
      stake: 20,
      label: '17',
    };

    const redRes = settleBet(redBet, 0, euLaPartageConfig);
    expect(redRes.won).toBe(false);
    expect(redRes.laPartageRefund).toBe(true);
    expect(redRes.payoutReturn).toBe(10);
    expect(redRes.netProfit).toBe(-10);

    const dozenRes = settleBet(dozenBet, 0, euLaPartageConfig);
    expect(dozenRes.laPartageRefund).toBe(false);
    expect(dozenRes.payoutReturn).toBe(0);

    const straightRes = settleBet(straightBet, 0, euLaPartageConfig);
    expect(straightRes.laPartageRefund).toBe(false);
    expect(straightRes.payoutReturn).toBe(0);
  });
});

describe('Game State Machine, Limits & Multiplayer Turn Flow (SKILL.md §6)', () => {
  it('enforces tableMin, tableMax, balance, and sequential turn locks', () => {
    const engine = new RouletteGameEngine({
      config: { tableMin: 5, tableMax: 100, turnMode: 'sequential' },
      players: [
        { id: 'p1', name: 'Alice', color: '#EAB308', isBot: false, balance: 50 },
        { id: 'p2', name: 'Bob', color: '#38BDF8', isBot: false, balance: 50 },
      ],
    });

    // Below tableMin
    expect(engine.placeBet({ type: 'straight', coveredNumbers: [7], stake: 1 }).ok).toBe(false);
    // Above tableMax
    expect(engine.placeBet({ type: 'straight', coveredNumbers: [7], stake: 200 }).ok).toBe(false);
    // Wrong player in sequential mode
    expect(
      engine.placeBet({ playerId: 'p2', type: 'straight', coveredNumbers: [7], stake: 10 }).ok
    ).toBe(false);

    // Valid bet for Alice
    expect(
      engine.placeBet({ type: 'straight', coveredNumbers: [7], stake: 25, hotspotId: 'straight-7' })
        .ok
    ).toBe(true);
    expect(engine.activePlayer.balance).toBe(25);

    // Exceeds balance
    expect(engine.placeBet({ type: 'straight', coveredNumbers: [8], stake: 30 }).ok).toBe(false);

    // Undo restores balance
    const [undone] = engine.undoLastBets();
    expect(undone.stake).toBe(25);
    expect(engine.activePlayer.balance).toBe(50);

    // Confirm Alice -> switches to Bob
    const turn1 = engine.confirmPlayerTurn('p1');
    expect(turn1.allConfirmed).toBe(false);
    expect(engine.activePlayer.id).toBe('p2');

    // Bob bets and confirms -> allConfirmed true
    expect(engine.placeBet({ type: 'red', coveredNumbers: [...RED_NUMBERS], stake: 10 }).ok).toBe(
      true
    );
    const turn2 = engine.confirmPlayerTurn('p2');
    expect(turn2.allConfirmed).toBe(true);
  });

  it('executes full round lifecycle and credits winners accurately', () => {
    // Index 1 in EUROPEAN_WHEEL_SEQUENCE is 32 (Red, Even, High, 3rd 12, Col 2)
    const engine = new RouletteGameEngine({
      rng: () => 1,
      players: [
        { id: 'p1', name: 'Alice', color: '#EAB308', isBot: false, balance: 100 },
        { id: 'p2', name: 'Bob', color: '#38BDF8', isBot: false, balance: 100 },
      ],
    });

    engine.placeBet({
      type: 'straight',
      coveredNumbers: [32],
      stake: 10,
      hotspotId: 'straight-32',
    });
    engine.confirmPlayerTurn('p1');
    engine.placeBet({
      type: 'black',
      coveredNumbers: [...BLACK_NUMBERS],
      stake: 20,
      hotspotId: 'black',
    });
    engine.confirmPlayerTurn('p2');

    expect(engine.initiateSpin().ok).toBe(true);
    expect(engine.roundState).toBe('SPIN_INITIATED');

    const pocket = engine.lockBetsAndDrawPocket();
    expect(pocket).toBe(32);
    expect(engine.roundState).toBe('NO_MORE_BETS');

    // Betting locked during NO_MORE_BETS
    expect(engine.placeBet({ type: 'straight', coveredNumbers: [5], stake: 5 }).ok).toBe(false);

    engine.beginBallDrop();
    expect(engine.roundState).toBe('BALL_DROP_AND_SETTLE');

    engine.placeDolly();
    expect(engine.roundState).toBe('DOLLY_PLACEMENT');

    const summary = engine.sweepAndPayout();
    expect(summary.winningPocket).toBe(32);
    expect(summary.winningColor).toBe('red');
    // Alice staked 10 on straight 32 -> returns 10 + 350 = 360. Starting 100 - 10 + 360 = 450.
    expect(engine.players[0].balance).toBe(450);
    // Bob staked 20 on black -> loses. Starting 100 - 20 = 80.
    expect(engine.players[1].balance).toBe(80);
    expect(engine.history).toHaveLength(1);
    expect(engine.history[0].pocket).toBe(32);

    engine.cleanupRound();
    expect(engine.roundState).toBe('BETTING_OPEN');
    expect(engine.bets).toHaveLength(0);
    expect(engine.roundNumber).toBe(2);
    expect(engine.activePlayerIndex).toBe(0);
  });
});
