import { type BetSettlementResult, type Player } from '../engine/rouletteEngine';
import { breakIntoChips, buildStacks, type ChipStack } from './chipStacks';
import { TABLE_METRICS, type CanvasHotspot } from './tableGeometry';

/**
 * What the croupier does after a spin, in the order of a real table: rake in the losing chips,
 * pay the winners one after another, and then the players take their chips. Times in seconds.
 */
export interface SettlementPlan {
  strokes: RakeStroke[];
  payouts: Payout[];
  /** Chips that stay on the table until the players take them. */
  kept: ChipStack[];
  /** Chips that wait for the next spin. */
  imprisoned: ChipStack[];
  /** When the players take their chips. */
  collectStart: number;
  duration: number;
  /** Moments at which chips make a sound. */
  cues: { time: number; chips: number }[];
}

export interface RakeStroke {
  start: number;
  /** Direction from the chip tray to the raked chips. */
  angle: number;
  /** How far from the tray the rake is put down. */
  reach: number;
  stacks: ChipStack[];
}

export interface Payout {
  start: number;
  stack: ChipStack;
}

export interface MovingPoint {
  x: number;
  y: number;
  /** 0 to 1, how far the movement is. */
  progress: number;
}

export const STROKE_SECONDS = 1;
export const PAYOUT_SECONDS = 0.5;
export const COLLECT_SECONDS = 0.55;
const FIRST_MOVE = 0.15;
const MAX_STROKES = 3;
/** One stroke of the rake covers this angle, seen from the tray. */
const STROKE_ANGLE = 0.6;
/** Between two chips that are counted out. */
const COUNT_STEP = 0.05;
const MIN_SECONDS = 1.6;

const { chipFloatRect, canvasW, canvasH } = TABLE_METRICS;

/** Where chips leave and reach the chip tray of the croupier. */
export const TRAY = {
  x: chipFloatRect.x + chipFloatRect.w / 2,
  y: chipFloatRect.y + chipFloatRect.h / 2,
} as const;

/** Where the chips of a player come from and go to, just below the table. */
export function getSeatPoint(players: readonly Player[], playerId: string) {
  const idx = Math.max(
    0,
    players.findIndex((p) => p.id === playerId)
  );
  return { x: (canvasW * (idx + 0.5)) / Math.max(1, players.length), y: canvasH + 40 };
}

export function easeInOut(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped * clamped * (3 - 2 * clamped);
}

function polar(stack: ChipStack) {
  const dx = stack.x - TRAY.x;
  const dy = stack.y - TRAY.y;
  return { angle: Math.atan2(dy, dx), distance: Math.hypot(dx, dy) };
}

/** Splits the losing chips into a few strokes, so that the rake never has to be too wide. */
function planStrokes(losing: readonly ChipStack[]): RakeStroke[] {
  if (losing.length === 0) return [];
  const angles = losing.map((stack) => polar(stack).angle);
  const first = Math.min(...angles);
  const span = Math.max(...angles) - first;
  const count = Math.min(MAX_STROKES, Math.max(1, Math.ceil(span / STROKE_ANGLE)));
  const groups = Array.from({ length: count }, (): ChipStack[] => []);
  losing.forEach((stack, i) => {
    const group = span === 0 ? 0 : Math.floor(((angles[i] - first) / span) * count);
    groups[Math.min(count - 1, group)].push(stack);
  });
  return groups
    .filter((stacks) => stacks.length > 0)
    .map((stacks, idx) => {
      const own = stacks.map(polar);
      const angle =
        (Math.min(...own.map((p) => p.angle)) + Math.max(...own.map((p) => p.angle))) / 2;
      const reach = Math.max(...own.map((p) => p.distance * Math.cos(p.angle - angle))) + 45;
      return { start: FIRST_MOVE + idx * STROKE_SECONDS, angle, reach, stacks };
    });
}

export function planSettlement(
  results: readonly BetSettlementResult[],
  hotspots: readonly CanvasHotspot[],
  players: readonly Player[]
): SettlementPlan {
  const stacksOf = (part: (result: BetSettlementResult) => number) =>
    buildStacks(
      results.flatMap((result) => {
        const stake = part(result);
        return stake > 0 ? [{ ...result.bet, stake }] : [];
      }),
      hotspots,
      players
    );
  // With La Partage one half of the stake is raked in, and the other half stays with the player
  const losing = stacksOf((r) => (r.won || r.imprisoned ? 0 : r.bet.stake - r.payoutReturn));
  const kept = stacksOf((r) => (r.won ? r.bet.stake : r.payoutReturn));
  const imprisoned = buildStacks(
    results.filter((r) => r.imprisoned).map((r) => Object.assign({}, r.bet, { imprisoned: true })),
    hotspots,
    players
  );
  const winnings = stacksOf((r) => (r.won ? r.netProfit : 0));
  for (const stack of winnings) {
    stack.chips = breakIntoChips(stack.total);
    // Next to the bet that won
    stack.x += 34;
    stack.y -= 6;
  }

  const strokes = planStrokes(losing);
  const payStart = FIRST_MOVE + strokes.length * STROKE_SECONDS;
  const payStep = Math.min(0.45, 1.6 / Math.max(1, winnings.length));
  const payouts = winnings.map((stack, idx) => ({ start: payStart + idx * payStep, stack }));

  const cues = [
    ...strokes.map(({ start, stacks }) => ({
      time: start + STROKE_SECONDS * 0.75,
      chips: stacks.reduce((sum, stack) => sum + stack.chips.length, 0),
    })),
    ...payouts.map(({ start, stack }) => ({
      time: start + PAYOUT_SECONDS * 0.6,
      chips: Math.min(6, stack.chips.length),
    })),
  ];
  const lastPayout = payouts.at(-1);
  const collectStart = lastPayout
    ? lastPayout.start + PAYOUT_SECONDS + COUNT_STEP * 6 + 0.35
    : payStart;
  const end = kept.length > 0 ? collectStart + COLLECT_SECONDS : payStart;
  return {
    strokes,
    payouts,
    kept,
    imprisoned,
    collectStart,
    duration: Math.max(MIN_SECONDS, end + 0.15),
    cues,
  };
}

/** Distance of the rake from the tray, or null while it is not on the table. */
export function getRakeDistance(stroke: RakeStroke, time: number): number | null {
  const progress = (time - stroke.start) / STROKE_SECONDS;
  if (progress < 0 || progress > 1) return null;
  // Put down first, then pulled in
  return stroke.reach * (1 - easeInOut((progress - 0.12) / 0.88));
}

/** A losing stack lies still until the rake reaches it, and is then pushed to the tray. */
export function getRakedPoint(
  stroke: RakeStroke,
  stack: ChipStack,
  time: number
): MovingPoint | null {
  if (time <= stroke.start) return { x: stack.x, y: stack.y, progress: 0 };
  const rake = getRakeDistance(stroke, time);
  if (rake === null) return null;
  const { angle, distance } = polar(stack);
  const along = distance * Math.cos(angle - stroke.angle);
  const share = Math.min(1, rake / along);
  if (share < 0.06) return null;
  return {
    x: TRAY.x + (stack.x - TRAY.x) * share,
    y: TRAY.y + (stack.y - TRAY.y) * share,
    progress: 1 - share,
  };
}

/** One chip of a payout on its way from the tray, or null before it is counted out. */
export function getPaidChipPoint(
  payout: Payout,
  chipIdx: number,
  time: number
): MovingPoint | null {
  const start = payout.start + Math.min(chipIdx, 6) * COUNT_STEP;
  if (time < start) return null;
  const progress = easeInOut((time - start) / PAYOUT_SECONDS);
  return {
    x: TRAY.x + (payout.stack.x - TRAY.x) * progress,
    y: TRAY.y + (payout.stack.y - TRAY.y) * progress,
    progress,
  };
}
