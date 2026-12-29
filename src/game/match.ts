import { type RouletteGameEngine } from '../engine/rouletteEngine';
import { formatMoney } from '../format';
import { isRecord, readStored, writeStored } from './storage';

const STORAGE_KEY = 'roulette-board:match';

/** A game with a goal and a limited number of spins. Everyone starts with the same balance. */
export interface MatchRules {
  id: string;
  spins: number;
  /** The first player with this balance wins. Bots do not count when a human plays. */
  goal: number;
}

export const MATCHES: readonly MatchRules[] = [
  { id: 'double', spins: 20, goal: 2000 },
  { id: 'climb', spins: 50, goal: 5000 },
];

export interface MatchResult {
  title: string;
  text: string;
}

export class Match {
  constructor(
    public readonly rules: MatchRules,
    private spinsPlayed = 0
  ) {}

  public describe(): string {
    const { spins, goal } = this.rules;
    return `Spin ${Math.min(this.spinsPlayed + 1, spins)} of ${spins}, goal ${formatMoney(goal)}`;
  }

  /** Call when the bets of a round are paid. */
  public countSpin(): void {
    this.spinsPlayed += 1;
    storeMatch(this);
  }

  /** The result, or null while the game goes on. Call it only while betting is open. */
  public getResult({ players, bets, config }: RouletteGameEngine): MatchResult | null {
    if (this.spinsPlayed === 0) return null;
    const { spins, goal } = this.rules;
    const humans = players.filter((p) => !p.isBot);
    const rivals = humans.length > 0 ? humans : players;
    const best = rivals.reduce((a, b) => (b.balance > a.balance ? b : a));
    const count = `${this.spinsPlayed} ${this.spinsPlayed === 1 ? 'spin' : 'spins'}`;
    if (best.balance >= goal) {
      return {
        title: 'Goal Reached',
        text: `${best.name} has ${formatMoney(best.balance)} after ${count}.`,
      };
    }
    // A stake in prison can still come back
    const canGoOn = rivals.some(
      (p) => p.balance >= config.tableMin || bets.some((bet) => bet.playerId === p.id)
    );
    if (this.spinsPlayed < spins && canGoOn) return null;
    return {
      title: 'Goal Not Reached',
      text: `${best.name} has ${formatMoney(best.balance)} of ${formatMoney(goal)} after ${count}.`,
    };
  }

  public toJSON(): unknown {
    return { id: this.rules.id, spinsPlayed: this.spinsPlayed };
  }
}

export function createMatch(id: unknown): Match | null {
  const rules = MATCHES.find((match) => match.id === id);
  return rules ? new Match(rules) : null;
}

export function storeMatch(match: Match | null): void {
  writeStored(STORAGE_KEY, match);
}

/** Continues the game that was running when the page was closed. */
export function loadMatch(): Match | null {
  const value = readStored(STORAGE_KEY);
  if (!isRecord(value)) return null;
  const rules = MATCHES.find((match) => match.id === value.id);
  const { spinsPlayed } = value;
  if (!rules || typeof spinsPlayed !== 'number' || !Number.isInteger(spinsPlayed)) return null;
  return spinsPlayed < 0 || spinsPlayed > rules.spins ? null : new Match(rules, spinsPlayed);
}
