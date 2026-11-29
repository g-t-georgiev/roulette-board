import { describe, expect, it } from 'vite-plus/test';
import {
  BLACK_NUMBERS,
  COLUMN_NUMBERS,
  DOZEN_NUMBERS,
  RED_NUMBERS,
  RouletteGameEngine,
  generateAllBetHotspots,
  settleBet,
  validateBetDefinition,
  type Bet,
  type TableConfig,
} from './rouletteEngine';
import { buildCanvasHotspots, hitTestHotspots } from '../canvas/tableGeometry';

describe('Roulette Rules & State Machine Regression Tests', () => {
  const euConfig: TableConfig = {
    variant: 'european',
    laPartage: false,
    tableMin: 1,
    tableMax: 1000,
    turnMode: 'sequential',
  };

  it('never allows 0 or 00 to win Even, Low, Red, Black, Odd, High, Dozen, or Column bets (coercion trap)', () => {
    const evenNumbers = Array.from({ length: 18 }, (_, i) => (i + 1) * 2);
    const oddNumbers = Array.from({ length: 18 }, (_, i) => i * 2 + 1);
    const lowNumbers = Array.from({ length: 18 }, (_, i) => i + 1);
    const highNumbers = Array.from({ length: 18 }, (_, i) => i + 19);

    const outsideDefinitions: Array<{
      type: Bet['type'];
      covered: number[];
      ratio: number;
    }> = [
      { type: 'even', covered: evenNumbers, ratio: 1 },
      { type: 'odd', covered: oddNumbers, ratio: 1 },
      { type: 'low', covered: lowNumbers, ratio: 1 },
      { type: 'high', covered: highNumbers, ratio: 1 },
      { type: 'red', covered: [...RED_NUMBERS], ratio: 1 },
      { type: 'black', covered: [...BLACK_NUMBERS], ratio: 1 },
      { type: 'dozen', covered: [...DOZEN_NUMBERS[0]], ratio: 2 },
      { type: 'column', covered: [...COLUMN_NUMBERS[0]], ratio: 2 },
    ];

    for (const def of outsideDefinitions) {
      const bet: Bet = {
        id: def.type,
        playerId: 'p1',
        type: def.type,
        coveredNumbers: def.covered,
        payoutRatio: def.ratio,
        stake: 10,
        label: def.type,
      };
      expect(settleBet(bet, 0, euConfig).won).toBe(false);
      expect(settleBet(bet, '00', { ...euConfig, variant: 'american' }).won).toBe(false);
    }

    // Ensure 0 straight bet does not win on '00', and '00' straight bet does not win on 0
    const straightZero: Bet = {
      id: 's0',
      playerId: 'p1',
      type: 'straight',
      coveredNumbers: [0],
      payoutRatio: 35,
      stake: 10,
      label: '0',
    };
    const straightDoubleZero: Bet = {
      id: 's00',
      playerId: 'p1',
      type: 'straight',
      coveredNumbers: ['00'],
      payoutRatio: 35,
      stake: 10,
      label: '00',
    };

    expect(settleBet(straightZero, '00', { ...euConfig, variant: 'american' }).won).toBe(false);
    expect(settleBet(straightDoubleZero, 0, { ...euConfig, variant: 'american' }).won).toBe(false);
  });

  it('rejects wrap-around Street, Corner, Six-Line, and variant-incompatible Zero/Double-Zero bets', () => {
    // Wrap-around across street boundary
    expect(validateBetDefinition('split', [3, 4], 'european').valid).toBe(false);
    expect(validateBetDefinition('split', [6, 7], 'european').valid).toBe(false);
    expect(validateBetDefinition('street', [3, 4, 5], 'european').valid).toBe(false);
    expect(validateBetDefinition('corner', [2, 3, 4, 5], 'european').valid).toBe(false);
    expect(validateBetDefinition('corner', [3, 4, 6, 7], 'european').valid).toBe(false);
    expect(validateBetDefinition('six_line', [2, 3, 4, 5, 6, 7], 'european').valid).toBe(false);

    // American specific zero/00 split boundaries: 0 sits above (2, 3), 00 sits below (1, 2)
    expect(validateBetDefinition('split', [0, 1], 'american').valid).toBe(false);
    expect(validateBetDefinition('split', ['00', 3], 'american').valid).toBe(false);
    expect(validateBetDefinition('split', [0, 2], 'american').valid).toBe(true);
    expect(validateBetDefinition('split', [0, 3], 'american').valid).toBe(true);
    expect(validateBetDefinition('split', ['00', 1], 'american').valid).toBe(true);
    expect(validateBetDefinition('split', ['00', 2], 'american').valid).toBe(true);
    expect(validateBetDefinition('split', [0, '00'], 'american').valid).toBe(true);

    // Variant exclusivity
    expect(validateBetDefinition('straight', ['00'], 'european').valid).toBe(false);
    expect(validateBetDefinition('trio', [0, 1, 2], 'american').valid).toBe(false);
    expect(validateBetDefinition('basket', [0, '00', 1, 2, 3], 'european').valid).toBe(false);
  });

  it('disables La Partage when switching to American and refuses 00 refunds under La Partage', () => {
    const engine = new RouletteGameEngine({
      config: { variant: 'european', laPartage: true },
    });
    expect(engine.config.laPartage).toBe(true);

    // Switching to American forces laPartage off
    engine.updateConfig({ variant: 'american', laPartage: true });
    expect(engine.config.variant).toBe('american');
    expect(engine.config.laPartage).toBe(false);

    // Re-enable European La Partage and test fractional odd-dollar refund ($5 -> $2.5)
    engine.updateConfig({ variant: 'european', laPartage: true });
    const redHotspot = generateAllBetHotspots('european').find((h) => h.id === 'red')!;
    const oddBet: Bet = {
      id: 'odd5',
      playerId: 'p1',
      type: 'red',
      coveredNumbers: redHotspot.coveredNumbers,
      payoutRatio: 1,
      stake: 5,
      label: 'Red',
    };
    const res = settleBet(oddBet, 0, engine.config);
    expect(res.laPartageRefund).toBe(true);
    expect(res.payoutReturn).toBe(2.5);
    expect(res.netProfit).toBe(-2.5);
  });

  it('keeps doublePlayerBets atomic when player balance cannot double all active bets', () => {
    const engine = new RouletteGameEngine({
      players: [{ id: 'p1', name: 'Alice', color: '#EAB308', isBot: false, balance: 60 }],
    });

    expect(
      engine.placeBet({ type: 'straight', coveredNumbers: [17], stake: 25, label: '17' }).ok
    ).toBe(true);
    expect(
      engine.placeBet({ type: 'straight', coveredNumbers: [20], stake: 25, label: '20' }).ok
    ).toBe(true);
    expect(engine.activePlayer.balance).toBe(10); // Needs $50 more to double $50 total

    const doubleRes = engine.doublePlayerBets('p1');
    expect(doubleRes.ok).toBe(false);
    // Neither bet should have been partially doubled and balance must remain untouched
    expect(engine.activePlayer.balance).toBe(10);
    expect(engine.bets.map((b) => b.stake)).toEqual([25, 25]);
  });

  it('prevents rebet when variant changed and invalidated previous round bets (e.g. 00 on European)', () => {
    const engine = new RouletteGameEngine({
      config: { variant: 'american', turnMode: 'simultaneous' },
      rng: () => 0,
      players: [{ id: 'p1', name: 'Alice', color: '#EAB308', isBot: false, balance: 200 }],
    });

    expect(
      engine.placeBet({ type: 'straight', coveredNumbers: ['00'], stake: 10, label: '00' }).ok
    ).toBe(true);
    engine.initiateSpin();
    engine.lockBetsAndDrawPocket();
    engine.beginBallDrop();
    engine.placeDolly();
    engine.sweepAndPayout();
    engine.cleanupRound();

    // Switch to European: '00' does not exist on European wheel
    engine.updateConfig({ variant: 'european' });
    const rebetRes = engine.rebetPlayer('p1');
    expect(rebetRes.ok).toBe(false);
    expect(engine.bets).toHaveLength(0);
    expect(engine.players[0].balance).toBe(190);
  });

  it('prioritizes Corner, Trio, Basket, Six-Line, Street, and Split over underlying Straight cells on canvas hit-tests', () => {
    const euHotspots = buildCanvasHotspots('european');
    const findEu = (id: string) => euHotspots.find((h) => h.def.id === id)!;

    // Clicking slightly off-center (within hitRadius) of a corner must still win over Straight 1
    const corner1245 = findEu('corner-1-2-4-5');
    expect(hitTestHotspots(corner1245.x + 2, corner1245.y - 2, euHotspots)?.def.id).toBe(
      'corner-1-2-4-5'
    );

    const split01 = findEu('split-0-1');
    expect(hitTestHotspots(split01.x, split01.y, euHotspots)?.def.id).toBe('split-0-1');

    const trio012 = findEu('trio-0-1-2');
    expect(hitTestHotspots(trio012.x, trio012.y, euHotspots)?.def.id).toBe('trio-0-1-2');

    const usHotspots = buildCanvasHotspots('american');
    const basket = usHotspots.find((h) => h.def.id === 'basket-0-00-1-2-3')!;
    expect(hitTestHotspots(basket.x, basket.y, usHotspots)?.def.id).toBe('basket-0-00-1-2-3');
  });
});
