import { CHIP_DENOMINATIONS, type Bet, type Player } from '../engine/rouletteEngine';
import { type CanvasHotspot } from './tableGeometry';

/** Distance between the chips of different players on the same spot. */
const SHARED_SPOT_STEP = 13;

/** The chips of one player on one spot. */
export interface ChipStack {
  hotspotId: string;
  playerId: string;
  playerColor: string;
  x: number;
  y: number;
  /** Bottom to top. */
  chips: number[];
  total: number;
}

const LARGEST_FIRST = CHIP_DENOMINATIONS.toSorted((a, b) => b - a);

/** Breaks an amount into real chips, the largest first. Half a dollar needs a $1 chip as well. */
export function breakIntoChips(amount: number): number[] {
  const chips: number[] = [];
  let rest = amount;
  for (const value of LARGEST_FIRST) {
    const count = Math.floor(rest / value);
    for (let i = 0; i < count; i += 1) chips.push(value);
    rest -= count * value;
  }
  if (rest > 0) chips.push(1);
  return chips;
}

export function getHotspotId(bet: Bet): string {
  return bet.hotspotId ?? `straight-${String(bet.coveredNumbers[0])}`;
}

/** Puts the bets into stacks. Stacks of several players on one spot are spread around its center. */
export function buildStacks(
  bets: readonly Bet[],
  hotspots: readonly CanvasHotspot[],
  players: readonly Player[]
): ChipStack[] {
  const stacks = new Map<string, ChipStack>();
  const bySpot = new Map<string, ChipStack[]>();
  for (const bet of bets) {
    const hotspotId = getHotspotId(bet);
    const key = `${hotspotId}::${bet.playerId}`;
    let stack = stacks.get(key);
    if (!stack) {
      const hotspot = hotspots.find((h) => h.def.id === hotspotId);
      if (!hotspot) continue;
      stack = {
        hotspotId,
        playerId: bet.playerId,
        playerColor: players.find((p) => p.id === bet.playerId)?.color ?? '#eab308',
        x: hotspot.x,
        y: hotspot.y,
        chips: [],
        total: 0,
      };
      stacks.set(key, stack);
      bySpot.set(hotspotId, [...(bySpot.get(hotspotId) ?? []), stack]);
    }
    stack.chips.push(...breakIntoChips(bet.stake));
    stack.total += bet.stake;
  }
  for (const shared of bySpot.values()) {
    shared.forEach((stack, idx) => {
      const spread = idx - (shared.length - 1) / 2;
      stack.x += spread * SHARED_SPOT_STEP;
      stack.y -= spread * 4;
    });
  }
  return [...stacks.values()];
}
