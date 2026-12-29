import {
  type BetHotspotDefinition,
  type BetInput,
  type RouletteGameEngine,
  type WheelVariant,
} from '../engine/rouletteEngine';

const STORAGE_KEY = 'roulette-board:saved-bets';
export const MAX_SAVED_BETS = 12;

/** A set of bets that the player can place again with one tap. */
export interface SavedBets {
  name: string;
  /** The American table has other bets around the zeros. */
  variant: WheelVariant;
  bets: { spot: string; stake: number }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseBet(value: unknown): SavedBets['bets'][number] | null {
  if (!isRecord(value)) return null;
  const { spot, stake } = value;
  if (typeof spot !== 'string') return null;
  if (typeof stake !== 'number' || !Number.isFinite(stake) || stake <= 0) return null;
  return { spot, stake };
}

function parseSavedBets(value: unknown): SavedBets | null {
  if (!isRecord(value) || !Array.isArray(value.bets) || typeof value.name !== 'string') return null;
  const bets = value.bets.map(parseBet).filter((bet) => bet !== null);
  if (bets.length === 0 || bets.length !== value.bets.length || value.name === '') return null;
  return {
    name: value.name.slice(0, 20),
    variant: value.variant === 'american' ? 'american' : 'european',
    bets,
  };
}

/** Skips entries that cannot be read. */
export function loadSavedBets(): SavedBets[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored
      .map(parseSavedBets)
      .filter((entry) => entry !== null)
      .slice(0, MAX_SAVED_BETS);
  } catch {
    return [];
  }
}

export function storeSavedBets(list: readonly SavedBets[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Storage is full or blocked. The list lives until the page closes.
  }
}

/** The bets of the active player, with one entry for each spot. */
export function collectBets({ bets, activePlayer }: RouletteGameEngine): SavedBets['bets'] {
  const stakes = new Map<string, number>();
  for (const { playerId, hotspotId, stake } of bets) {
    if (playerId !== activePlayer.id || hotspotId === undefined) continue;
    stakes.set(hotspotId, (stakes.get(hotspotId) ?? 0) + stake);
  }
  return Array.from(stakes, ([spot, stake]) => ({ spot, stake }));
}

export function getTotal({ bets }: SavedBets): number {
  return bets.reduce((sum, bet) => sum + bet.stake, 0);
}

/** Returns null when a spot does not exist on this table. */
export function toBetInputs(
  { bets }: SavedBets,
  spots: readonly BetHotspotDefinition[]
): BetInput[] | null {
  const inputs: BetInput[] = [];
  for (const { spot: id, stake } of bets) {
    const spot = spots.find((s) => s.id === id);
    if (!spot) return null;
    const { type, coveredNumbers, label } = spot;
    inputs.push({ type, coveredNumbers, label, hotspotId: id, stake });
  }
  return inputs;
}
