import { describe, expect, it } from 'vite-plus/test';
import {
  getNeighbourBets,
  getNeighbours,
  getSectionBets,
  WHEEL_SECTIONS,
  type WheelSection,
} from './announcedBets';
import { EUROPEAN_WHEEL_SEQUENCE, RouletteGameEngine } from './rouletteEngine';

const getArcNumbers = (section: WheelSection) =>
  WHEEL_SECTIONS[section].arcs.flatMap(([first, last]) => {
    const numbers = [...EUROPEAN_WHEEL_SEQUENCE, ...EUROPEAN_WHEEL_SEQUENCE];
    const start = numbers.indexOf(first);
    return numbers.slice(start, numbers.indexOf(last, start) + 1);
  });

describe('announced bets', () => {
  it.each([
    ['voisins', 9, 17],
    ['tiers', 6, 12],
    ['orphelins', 5, 8],
  ] as const)('%s costs %i chips and covers %i numbers', (section, chips, size) => {
    const bets = getSectionBets(section, 5);
    expect(bets.reduce((sum, bet) => sum + bet.stake, 0)).toBe(chips * 5);
    const covered = new Set(bets.flatMap((bet) => bet.coveredNumbers));
    expect(covered.size).toBe(size);
    expect(covered).toEqual(new Set(getArcNumbers(section)));
  });

  it('covers every number of the wheel once with the three sections', () => {
    const all = (['voisins', 'tiers', 'orphelins'] as const).flatMap(getArcNumbers);
    expect(all).toHaveLength(37);
    expect(new Set(all).size).toBe(37);
  });

  it('finds neighbours across the start of the wheel', () => {
    expect(getNeighbours(0, 2, 'european')).toEqual([3, 26, 0, 32, 15]);
    expect(getNeighbours(26, 1, 'european')).toEqual([3, 26, 0]);
    expect(getNeighbours('00', 1, 'american')).toEqual([1, '00', 27]);
  });

  it.each(['european', 'american'] as const)('places neighbours on the %s table', (variant) => {
    const engine = new RouletteGameEngine({ config: { variant } });
    expect(engine.placeBets(getNeighbourBets(17, 2, 5, variant)).ok).toBe(true);
    expect(engine.bets.map((bet) => bet.type)).toEqual(Array(5).fill('straight'));
    expect(engine.players[0].balance).toBe(975);
  });

  it('takes a whole section back with one undo', () => {
    const engine = new RouletteGameEngine();
    engine.placeAnnouncedBet(getSectionBets('tiers', 5));
    engine.placeAnnouncedBet(getSectionBets('voisins', 5));
    expect(engine.doublePlayerBets().ok).toBe(true);
    // Only announced bets are undone as a whole
    for (let i = 0; i < 13; i += 1) expect(engine.undoLastBets()).toHaveLength(1);
    expect(engine.undoLastBets()).toHaveLength(7);
    expect(engine.bets).toHaveLength(6);
    expect(engine.players[0].balance).toBe(970);
    expect(engine.undoLastBets()).toHaveLength(6);
    expect(engine.players[0].balance).toBe(1000);
    expect(engine.undoLastBets()).toEqual([]);
  });
});
