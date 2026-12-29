import { describe, expect, it } from 'vite-plus/test';
import { RouletteGameEngine, type PocketValue } from './rouletteEngine';

function createTable(variant: 'european' | 'american' = 'european') {
  const next = { index: 0 };
  const engine = new RouletteGameEngine({
    config: { variant, zeroRule: 'enPrison', turnMode: 'simultaneous' },
    rng: () => next.index,
  });
  const bet = (type: 'red' | 'dozen', stake: number) => {
    const coveredNumbers =
      type === 'red'
        ? [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]
        : Array.from({ length: 12 }, (_, i) => i + 1);
    expect(engine.placeBet({ type, coveredNumbers, stake, hotspotId: type }).ok).toBe(true);
  };
  /** Pocket 0, 1, and 2 of the wheel are 0, 32 red, and 15 black. */
  const spin = (index: number): PocketValue => {
    next.index = index;
    expect(engine.initiateSpin().ok).toBe(true);
    const pocket = engine.lockBetsAndDrawPocket();
    engine.beginBallDrop();
    engine.placeDolly();
    engine.sweepAndPayout();
    engine.cleanupRound();
    return pocket;
  };
  return { engine, bet, spin, getBalance: () => engine.players[0].balance };
}

describe('en prison', () => {
  it('keeps even-money stakes for the next spin and returns them on a win', () => {
    const { engine, bet, spin, getBalance } = createTable();
    bet('red', 20);
    bet('dozen', 10);
    expect(spin(0)).toBe(0);
    expect(engine.bets.map((b) => [b.type, b.stake, b.imprisoned])).toEqual([['red', 20, true]]);
    expect(getBalance()).toBe(970);
    expect(engine.lastSettlement?.playerTotals.p1).toMatchObject({ wagered: 10, net: -10 });

    expect(spin(1)).toBe(32);
    expect(getBalance()).toBe(990);
    expect(engine.lastSettlement?.playerTotals.p1).toMatchObject({ wagered: 20, net: 0 });
    expect(engine.bets).toEqual([]);
  });

  it('stays in prison on another zero and is lost on the other color', () => {
    const { engine, bet, spin, getBalance } = createTable();
    bet('red', 20);
    spin(0);
    spin(0);
    expect(engine.bets).toHaveLength(1);
    spin(2);
    expect(engine.bets).toEqual([]);
    expect(getBalance()).toBe(980);
  });

  it('does not let the player change a bet in prison', () => {
    const { engine, bet, spin, getBalance } = createTable();
    bet('red', 20);
    spin(0);
    expect(engine.undoLastBets()).toEqual([]);
    expect(engine.clearPlayerBets()).toBe(0);
    expect(engine.doublePlayerBets().ok).toBe(false);
    expect(engine.getPlayerActiveStake('p1')).toBe(20);

    // A new bet on the same box is separate and wins the normal way
    expect(engine.rebetPlayer().ok).toBe(true);
    expect(engine.clearPlayerBets()).toBe(20);
    engine.rebetPlayer();
    spin(1);
    expect(getBalance()).toBe(1020);
  });

  it('does not exist on the American table', () => {
    const { engine, bet, spin } = createTable('american');
    engine.updateConfig({ variant: 'american', zeroRule: 'enPrison' });
    expect(engine.config.zeroRule).toBe('none');
    bet('red', 20);
    spin(0);
    expect(engine.bets).toEqual([]);
  });
});
