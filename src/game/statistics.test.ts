// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { type PocketValue } from '../engine/rouletteEngine';
import { MAX_ROUNDS, Statistics } from './statistics';

const createRound = (winningPocket: PocketValue, totals: Record<string, [number, number]>) => ({
  winningPocket,
  winningColor: 'red' as const,
  results: [],
  playerTotals: Object.fromEntries(
    Object.entries(totals).map(([id, [wagered, net]]) => [
      id,
      { wagered, net, returned: wagered + net },
    ])
  ),
});

describe('statistics', () => {
  beforeEach(() => window.localStorage.clear());

  it('adds up each seat and skips rounds without a bet', () => {
    const statistics = new Statistics();
    statistics.add(createRound(32, { p1: [10, 10], p2: [5, -5] }));
    statistics.add(createRound('00', { p1: [0, 0], p2: [5, -5] }));
    statistics.add(createRound(4, { p1: [30, -30], p2: [5, 175] }));
    expect(statistics.getSeat('p1')).toEqual({
      rounds: [
        { pocket: 32, bet: 10, profit: 10, total: 10 },
        { pocket: 4, bet: 30, profit: -30, total: -20 },
      ],
      profit: -20,
      totalBet: 40,
      biggestWin: 10,
    });
    expect(statistics.getSeat('p2').biggestWin).toBe(175);
    expect(statistics.countColors()).toEqual({ red: 1, black: 1, green: 1 });
    // The same after a reload
    expect(new Statistics().getSeat('p1')).toEqual(statistics.getSeat('p1'));
  });

  it('keeps a limited number of rounds and can be cleared', () => {
    const statistics = new Statistics();
    for (let i = 0; i < MAX_ROUNDS + 5; i += 1) statistics.add(createRound(i % 37, { p1: [1, 0] }));
    expect(statistics.getSeat('p1').rounds).toHaveLength(MAX_ROUNDS);
    expect(statistics.getSeat('p1').rounds[0].pocket).toBe(5);
    statistics.clear();
    expect(new Statistics().getSeat('p1').rounds).toEqual([]);
  });

  it('ignores stored rounds that cannot be read', () => {
    const good = { pocket: 7, seats: { p1: { bet: 1, profit: 35 } } };
    window.localStorage.setItem(
      'roulette-board:statistics',
      JSON.stringify([good, { pocket: 99, seats: {} }, { pocket: 7, seats: { p1: 'x' } }, null])
    );
    expect(new Statistics().getSeat('p1').rounds).toHaveLength(1);
  });
});
