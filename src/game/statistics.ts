import {
  getPocketColor,
  type PocketValue,
  type RoundSettlementSummary,
} from '../engine/rouletteEngine';
import { isRecord, readStored, writeStored } from './storage';

const STORAGE_KEY = 'roulette-board:statistics';
export const MAX_ROUNDS = 200;

/** One played round. The amounts belong to seats, because players can change their names. */
export interface RoundRecord {
  pocket: PocketValue;
  seats: Record<string, { bet: number; profit: number }>;
}

export interface SeatStatistics {
  /** Only rounds in which the seat had a bet, oldest first. */
  rounds: { pocket: PocketValue; bet: number; profit: number; total: number }[];
  profit: number;
  totalBet: number;
  biggestWin: number;
}

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function parsePocket(value: unknown): PocketValue | null {
  if (value === '00') return '00';
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 36
    ? Number(value)
    : null;
}

function parseRound(value: unknown): RoundRecord | null {
  if (!isRecord(value) || !isRecord(value.seats)) return null;
  const pocket = parsePocket(value.pocket);
  if (pocket === null) return null;
  const seats: RoundRecord['seats'] = {};
  for (const [id, seat] of Object.entries(value.seats)) {
    if (!isRecord(seat) || !isAmount(seat.bet) || !isAmount(seat.profit)) return null;
    seats[id] = { bet: seat.bet, profit: seat.profit };
  }
  return { pocket, seats };
}

/** Remembers the last rounds, also after a reload. */
export class Statistics {
  private rounds: RoundRecord[];

  constructor() {
    const stored = readStored(STORAGE_KEY);
    this.rounds = Array.isArray(stored)
      ? stored
          .map(parseRound)
          .filter((round) => round !== null)
          .slice(-MAX_ROUNDS)
      : [];
  }

  public add({ winningPocket, playerTotals }: RoundSettlementSummary): void {
    const seats: RoundRecord['seats'] = {};
    for (const [id, { wagered, net }] of Object.entries(playerTotals)) {
      if (wagered > 0) seats[id] = { bet: wagered, profit: net };
    }
    this.rounds = [...this.rounds, { pocket: winningPocket, seats }].slice(-MAX_ROUNDS);
    writeStored(STORAGE_KEY, this.rounds);
  }

  public clear(): void {
    this.rounds = [];
    writeStored(STORAGE_KEY, this.rounds);
  }

  /** How often each color came, in all rounds. */
  public countColors(): Record<'red' | 'black' | 'green', number> {
    const counts = { red: 0, black: 0, green: 0 };
    for (const { pocket } of this.rounds) counts[getPocketColor(pocket)] += 1;
    return counts;
  }

  public getSeat(id: string): SeatStatistics {
    const result: SeatStatistics = { rounds: [], profit: 0, totalBet: 0, biggestWin: 0 };
    for (const { pocket, seats } of this.rounds) {
      if (!Object.hasOwn(seats, id)) continue;
      const { bet, profit } = seats[id];
      result.profit += profit;
      result.totalBet += bet;
      result.biggestWin = Math.max(result.biggestWin, profit);
      result.rounds.push({ pocket, bet, profit, total: result.profit });
    }
    return result;
  }
}
