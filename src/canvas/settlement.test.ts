import { describe, expect, it } from 'vite-plus/test';
import { RouletteGameEngine, type PocketValue } from '../engine/rouletteEngine';
import { breakIntoChips, buildStacks } from './chipStacks';
import {
  getPaidChipPoint,
  getRakedPoint,
  planSettlement,
  STROKE_SECONDS,
  TRAY,
  type SettlementPlan,
} from './settlement';
import { buildCanvasHotspots } from './tableGeometry';

const HOTSPOTS = buildCanvasHotspots('european');

function settle(bets: [playerId: string, spot: string, stake: number][], pocketIndex: number) {
  const engine = new RouletteGameEngine({
    config: { turnMode: 'simultaneous', zeroRule: 'laPartage' },
    rng: () => pocketIndex,
  });
  for (const [playerId, spot, stake] of bets) {
    const { type, coveredNumbers, id } = HOTSPOTS.find((h) => h.def.id === spot)!.def;
    engine.placeBet({ playerId, type, coveredNumbers, hotspotId: id, stake });
  }
  engine.initiateSpin();
  const pocket: PocketValue = engine.lockBetsAndDrawPocket();
  engine.beginBallDrop();
  engine.placeDolly();
  const { results } = engine.sweepAndPayout();
  return { pocket, plan: planSettlement(results, HOTSPOTS, engine.players) };
}

const getRaked = (plan: SettlementPlan) => plan.strokes.flatMap((stroke) => stroke.stacks);

describe('chips on the table', () => {
  it.each([
    [1, [1]],
    [130, [100, 25, 5]],
    [1015, [500, 500, 5, 5, 5]],
    [2.5, [1, 1, 1]],
  ])('breaks %d into real chips', (amount, chips) => {
    expect(breakIntoChips(amount)).toEqual(chips);
  });

  it('stacks the bets of one player and spreads the stacks of several players', () => {
    const engine = new RouletteGameEngine({ config: { turnMode: 'simultaneous' } });
    for (const [playerId, stake] of [
      ['p1', 25],
      ['p1', 5],
      ['p2', 100],
    ] as const) {
      engine.placeBet({
        playerId,
        type: 'red',
        coveredNumbers: HOTSPOTS.find((h) => h.def.id === 'red')!.def.coveredNumbers,
        hotspotId: 'red',
        stake,
      });
    }
    const [first, second] = buildStacks(engine.bets, HOTSPOTS, engine.players);
    expect(first).toMatchObject({ playerId: 'p1', chips: [25, 5], total: 30 });
    expect(second).toMatchObject({ playerId: 'p2', chips: [100], total: 100 });
    expect(first.x).toBeLessThan(second.x);
  });
});

describe('settlement', () => {
  it('rakes in the losing chips before it pays the winners', () => {
    // The first pocket after 0 is 32, red
    const { pocket, plan } = settle(
      [
        ['p1', 'red', 10],
        ['p1', 'black', 5],
        ['p2', 'straight-3', 25],
        ['p2', 'column-1', 5],
      ],
      1
    );
    expect(pocket).toBe(32);
    expect(getRaked(plan).map((s) => s.hotspotId)).toHaveLength(3);
    expect(plan.kept.map((s) => s.hotspotId)).toEqual(['red']);
    expect(plan.payouts.map((p) => p.stack.total)).toEqual([10]);
    const lastStroke = plan.strokes.at(-1)!;
    expect(plan.payouts[0].start).toBeGreaterThanOrEqual(lastStroke.start + STROKE_SECONDS);
    expect(plan.collectStart).toBeGreaterThan(plan.payouts[0].start);
    expect(plan.duration).toBeGreaterThan(plan.collectStart);
  });

  it('pulls every losing stack straight to the tray', () => {
    const { plan } = settle(
      [
        ['p1', 'black', 5],
        ['p1', 'straight-1', 5],
        ['p2', 'straight-36', 5],
      ],
      1
    );
    for (const stroke of plan.strokes) {
      for (const stack of stroke.stacks) {
        let last = Infinity;
        for (let time = 0; time <= stroke.start + STROKE_SECONDS; time += 0.02) {
          const point = getRakedPoint(stroke, stack, time);
          if (!point) break;
          const distance = Math.hypot(point.x - TRAY.x, point.y - TRAY.y);
          expect(distance).toBeLessThanOrEqual(last + 1e-9);
          last = distance;
        }
        expect(last).toBeLessThan(80);
        expect(getRakedPoint(stroke, stack, plan.duration)).toBeNull();
      }
    }
  });

  it('rakes in one half with La Partage and leaves the other half', () => {
    const { pocket, plan } = settle([['p1', 'red', 10]], 0);
    expect(pocket).toBe(0);
    expect(getRaked(plan).map((s) => s.total)).toEqual([5]);
    expect(plan.kept.map((s) => s.total)).toEqual([5]);
    expect(plan.payouts).toEqual([]);
  });

  it('counts a payout out of the tray chip by chip', () => {
    const { plan } = settle([['p1', 'straight-32', 5]], 1);
    const [payout] = plan.payouts;
    expect(payout.stack.chips).toEqual([100, 25, 25, 25]);
    const time = payout.start + 0.06;
    expect(getPaidChipPoint(payout, 0, time)).not.toBeNull();
    expect(getPaidChipPoint(payout, 3, time)).toBeNull();
    const end = getPaidChipPoint(payout, 3, plan.collectStart)!;
    expect([end.x, end.y]).toEqual([payout.stack.x, payout.stack.y]);
  });
});
