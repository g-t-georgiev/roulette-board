import { describe, expect, it } from 'vite-plus/test';
import { type BotStyle, RouletteGameEngine } from '../engine/rouletteEngine';
import { BOT_STYLES, getBotRemark, isBotStyle, placeBotBets } from './bots';

/** Pockets 1 and 2 of the wheel are 32 red and 15 black. */
function createTable(botStyle: BotStyle, config: { tableMin?: number; tableMax?: number } = {}) {
  const next = { index: 0 };
  const engine = new RouletteGameEngine({
    config: { turnMode: 'simultaneous', ...config },
    players: [{ id: 'p1', name: 'Bot', color: '#fff', isBot: true, botStyle, balance: 1000 }],
    rng: () => next.index,
  });
  const [bot] = engine.players;
  const playRound = (index: number) => {
    next.index = index;
    placeBotBets(engine, bot);
    const stakes = engine.bets.map((bet) => bet.stake);
    const pockets = engine.bets.map((bet) => bet.coveredNumbers[0]);
    engine.initiateSpin();
    engine.lockBetsAndDrawPocket();
    engine.beginBallDrop();
    engine.placeDolly();
    engine.sweepAndPayout();
    const remark = getBotRemark(engine, bot);
    engine.cleanupRound();
    return { stakes, pockets, remark };
  };
  return { engine, bot, playRound };
}

describe('bots', () => {
  it.each(Object.keys(BOT_STYLES).filter(isBotStyle))('%s keeps to the table limits', (style) => {
    const { engine, bot } = createTable(style, { tableMin: 25, tableMax: 100 });
    for (const balance of [100_000, 1000, 30, 25]) {
      bot.balance = balance;
      engine.clearAllBets();
      bot.balance = balance;
      expect(placeBotBets(engine, bot)).toBeGreaterThan(0);
      for (const { stake } of engine.bets) {
        expect(stake).toBeGreaterThanOrEqual(25);
        expect(stake).toBeLessThanOrEqual(100);
      }
      expect(bot.balance).toBeGreaterThanOrEqual(0);
    }
    engine.clearAllBets();
    bot.balance = 24;
    expect(placeBotBets(engine, bot)).toBe(0);
  });

  it('bets much more as a high roller than as a cautious bot', () => {
    const [roller, cautious] = (['highRoller', 'cautious'] as const).map((style) => {
      const { engine, bot } = createTable(style);
      placeBotBets(engine, bot);
      return engine.getPlayerActiveStake('p1');
    });
    expect(roller).toBeGreaterThan(cautious * 10);
  });

  it('doubles after a loss and starts again after a win', () => {
    const { playRound } = createTable('martingale');
    expect(playRound(2)).toMatchObject({ stakes: [10], remark: '' });
    expect(playRound(2).stakes).toEqual([20]);
    expect(playRound(1)).toMatchObject({ stakes: [40], remark: 'Red, as planned.' });
    expect(playRound(1).stakes).toEqual([10]);
  });

  it('starts again when the doubled bet is over the limit', () => {
    const { playRound } = createTable('martingale', { tableMax: 30 });
    playRound(2);
    playRound(2);
    expect(playRound(2).stakes).toEqual([10]);
  });

  it('follows the numbers that came up most often', () => {
    const { playRound } = createTable('hotNumbers');
    playRound(1);
    playRound(2);
    playRound(2);
    expect(playRound(3).pockets).toEqual([15, 32]);
  });
});
