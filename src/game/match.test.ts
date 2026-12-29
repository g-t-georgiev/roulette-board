import { describe, expect, it } from 'vite-plus/test';
import { RouletteGameEngine } from '../engine/rouletteEngine';
import { Match } from './match';

const RULES = { id: 'test', spins: 3, goal: 2000 };

function createTable(balances: number[], bots: boolean[] = []): RouletteGameEngine {
  return new RouletteGameEngine({
    config: { turnMode: 'simultaneous', zeroRule: 'enPrison' },
    players: balances.map((balance, idx) => ({
      id: `p${idx + 1}`,
      name: `Player ${idx + 1}`,
      color: '#fff',
      isBot: bots[idx] ?? false,
      balance,
    })),
    rng: () => 0,
  });
}

describe('challenges', () => {
  it('ends when a human reaches the goal, but not when a bot does', () => {
    const match = new Match(RULES);
    match.countSpin();
    expect(match.getResult(createTable([1500, 9000], [false, true]))).toBeNull();
    expect(match.getResult(createTable([2000, 100]))).toEqual({
      title: 'Goal Reached',
      text: 'Player 1 has $2,000 after 1 spin.',
    });
  });

  it('ends after the last spin', () => {
    const match = new Match(RULES);
    const engine = createTable([1200]);
    match.countSpin();
    match.countSpin();
    expect(match.describe()).toBe('Spin 3 of 3, goal $2,000');
    expect(match.getResult(engine)).toBeNull();
    match.countSpin();
    expect(match.getResult(engine)?.text).toBe('Player 1 has $1,200 of $2,000 after 3 spins.');
  });

  it('ends early when nobody can bet, unless a stake waits in prison', () => {
    const match = new Match(RULES);
    match.countSpin();
    expect(match.getResult(createTable([0]))?.title).toBe('Goal Not Reached');

    const engine = createTable([20]);
    engine.placeBet({
      type: 'low',
      coveredNumbers: Array.from({ length: 18 }, (_, i) => i + 1),
      stake: 20,
    });
    engine.initiateSpin();
    engine.lockBetsAndDrawPocket();
    engine.beginBallDrop();
    engine.placeDolly();
    engine.sweepAndPayout();
    engine.cleanupRound();
    expect(engine.players[0].balance).toBe(0);
    expect(match.getResult(engine)).toBeNull();
  });
});
