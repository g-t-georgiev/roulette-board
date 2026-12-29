import {
  generateAllBetHotspots,
  type BetType,
  type Player,
  type RouletteGameEngine,
} from '../engine/rouletteEngine';

const OUTSIDE_TYPES: ReadonlySet<BetType> = new Set([
  'red',
  'black',
  'even',
  'odd',
  'low',
  'high',
  'dozen',
  'column',
]);
const INSIDE_TYPES: ReadonlySet<BetType> = new Set(['straight', 'split', 'corner', 'street']);

/** Places one outside and one inside bet for a bot. Returns how many were placed. */
export function placeBotBets(engine: RouletteGameEngine, bot: Player): number {
  const hotspots = generateAllBetHotspots(engine.config.variant);
  let placed = 0;
  for (const [types, maxStake] of [
    [OUTSIDE_TYPES, 25],
    [INSIDE_TYPES, 5],
  ] as const) {
    const pool = hotspots.filter((h) => types.has(h.type));
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const res = engine.placeBet({
      playerId: bot.id,
      type: pick.type,
      coveredNumbers: pick.coveredNumbers,
      stake: Math.min(Math.max(maxStake, engine.config.tableMin), bot.balance),
      label: pick.label,
      hotspotId: pick.id,
    });
    if (res.ok) placed += 1;
  }
  return placed;
}
