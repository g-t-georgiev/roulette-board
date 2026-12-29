import {
  generateAllBetHotspots,
  type BetHotspotDefinition,
  type BetType,
  type BotStyle,
  type Player,
  type RouletteGameEngine,
} from '../engine/rouletteEngine';

const EVEN_MONEY_TYPES: readonly BetType[] = ['red', 'black', 'even', 'odd', 'low', 'high'];
const DOZEN_TYPES: readonly BetType[] = ['dozen', 'column'];
const INSIDE_TYPES: readonly BetType[] = ['straight', 'split', 'corner', 'street'];

const HOT_NUMBERS = 3;

interface PlannedBet {
  spot: BetHotspotDefinition;
  stake: number;
}

/** What a bot looks at: the table, its own seat, and past rounds. Never the next number. */
interface BotView {
  engine: RouletteGameEngine;
  bot: Player;
  hotspots: readonly BetHotspotDefinition[];
}

export const BOT_STYLES: Record<BotStyle, { label: string; winRemark: string }> = {
  casual: { label: 'Casual Bot', winRemark: 'Lucky me!' },
  cautious: { label: 'Cautious Bot', winRemark: 'Slow and steady.' },
  highRoller: { label: 'High Roller Bot', winRemark: 'Drinks for everyone!' },
  martingale: { label: 'Martingale Bot', winRemark: 'Red, as planned.' },
  hotNumbers: { label: 'Hot Numbers Bot', winRemark: 'Still hot!' },
};

export function isBotStyle(value: unknown): value is BotStyle {
  return typeof value === 'string' && Object.hasOwn(BOT_STYLES, value);
}

function pickSpot(
  hotspots: readonly BetHotspotDefinition[],
  types: readonly BetType[]
): BetHotspotDefinition {
  const pool = hotspots.filter((spot) => types.includes(spot.type));
  return pool[Math.floor(Math.random() * pool.length)];
}

/** A share of the balance, rounded to chips of $5. */
function getShare({ bot }: BotView, share: number): number {
  return Math.max(5, Math.round((bot.balance * share) / 5) * 5);
}

/** Doubles the bet on red after every loss, and starts again after a win. */
function planMartingale({ engine, bot, hotspots }: BotView): PlannedBet[] {
  const start = Math.max(10, engine.config.tableMin);
  const last = bot.lastRoundBets.find((bet) => bet.type === 'red');
  const result = engine.lastSettlement?.results.find(
    (res) => res.bet.playerId === bot.id && res.bet.id === last?.id
  );
  const next = last && result && !result.won && !result.imprisoned ? last.stake * 2 : start;
  const canAfford = next <= bot.balance && next <= engine.config.tableMax;
  return [{ spot: pickSpot(hotspots, ['red']), stake: canAfford ? next : start }];
}

/** Bets on the numbers that came up most often. This does not make them more likely. */
function planHotNumbers(view: BotView): PlannedBet[] {
  const { engine, hotspots } = view;
  const counts = new Map<string, number>();
  for (const { pocket } of engine.history) {
    counts.set(String(pocket), (counts.get(String(pocket)) ?? 0) + 1);
  }
  const numbers = hotspots.filter((spot) => spot.type === 'straight');
  const getCount = (spot: BetHotspotDefinition) => counts.get(String(spot.coveredNumbers[0])) ?? 0;
  const hottest = numbers
    .filter((spot) => getCount(spot) > 0)
    .toSorted((a, b) => getCount(b) - getCount(a))
    .slice(0, HOT_NUMBERS);
  const spots = hottest.length > 0 ? hottest : [pickSpot(hotspots, ['straight'])];
  return spots.map((spot) => ({ spot, stake: getShare(view, 0.01) }));
}

const PLANS: Record<BotStyle, (view: BotView) => PlannedBet[]> = {
  casual: ({ hotspots }) => [
    { spot: pickSpot(hotspots, [...EVEN_MONEY_TYPES, ...DOZEN_TYPES]), stake: 25 },
    { spot: pickSpot(hotspots, INSIDE_TYPES), stake: 5 },
  ],
  cautious: (view) => [
    { spot: pickSpot(view.hotspots, EVEN_MONEY_TYPES), stake: getShare(view, 0.01) },
  ],
  highRoller: (view) => [
    { spot: pickSpot(view.hotspots, DOZEN_TYPES), stake: getShare(view, 0.12) },
    { spot: pickSpot(view.hotspots, INSIDE_TYPES), stake: getShare(view, 0.03) },
    { spot: pickSpot(view.hotspots, INSIDE_TYPES), stake: getShare(view, 0.03) },
  ],
  martingale: planMartingale,
  hotNumbers: planHotNumbers,
};

/** Places the bets of a bot in its own style. Returns how many were placed. */
export function placeBotBets(engine: RouletteGameEngine, bot: Player): number {
  const hotspots = generateAllBetHotspots(engine.config.variant);
  const { tableMin, tableMax } = engine.config;
  let placed = 0;
  for (const { spot, stake } of PLANS[bot.botStyle ?? 'casual']({ engine, bot, hotspots })) {
    const res = engine.placeBet({
      playerId: bot.id,
      type: spot.type,
      coveredNumbers: spot.coveredNumbers,
      stake: Math.min(Math.max(stake, tableMin), tableMax, bot.balance),
      label: spot.label,
      hotspotId: spot.id,
    });
    if (res.ok) placed += 1;
  }
  return placed;
}

/** What a bot says while the bets are paid. Empty unless it won. */
export function getBotRemark({ roundState, lastSettlement }: RouletteGameEngine, player: Player) {
  if (!player.isBot || roundState !== 'SWEEP_AND_PAYOUT') return '';
  const net = lastSettlement?.playerTotals[player.id]?.net ?? 0;
  return net > 0 ? BOT_STYLES[player.botStyle ?? 'casual'].winRemark : '';
}
