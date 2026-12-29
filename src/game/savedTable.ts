import {
  TABLE_LIMITS,
  type PlayerSetup,
  type RouletteGameEngine,
  type TurnMode,
  type WheelVariant,
  type ZeroRule,
} from '../engine/rouletteEngine';
import { isBotStyle } from './bots';
import { isRecord, readStored, writeStored } from './storage';

const STORAGE_KEY = 'roulette-board:table';

export interface SavedTable {
  variant: WheelVariant;
  turnMode: TurnMode;
  zeroRule: ZeroRule;
  luckyNumbers: boolean;
  tableMin: number;
  tableMax: number;
  players: Array<Pick<PlayerSetup, 'name' | 'isBot' | 'botStyle'> & { balance: number }>;
}

function parsePlayer(value: unknown): SavedTable['players'][number] | null {
  if (!isRecord(value)) return null;
  const { name, isBot, botStyle, balance } = value;
  if (typeof name !== 'string' || name === '' || typeof isBot !== 'boolean') return null;
  if (typeof balance !== 'number' || !Number.isFinite(balance) || balance < 0) return null;
  return {
    name: name.slice(0, 20),
    isBot,
    botStyle: isBotStyle(botStyle) ? botStyle : undefined,
    balance,
  };
}

function parseZeroRule({ zeroRule, laPartage }: Record<string, unknown>): ZeroRule {
  if (zeroRule === 'laPartage' || zeroRule === 'enPrison') return zeroRule;
  // Tables saved before there was a choice
  return laPartage === true ? 'laPartage' : 'none';
}

function parseTable(value: unknown): SavedTable | null {
  if (!isRecord(value) || !Array.isArray(value.players)) return null;
  const players = value.players.map(parsePlayer).filter((p) => p !== null);
  if (players.length !== value.players.length || players.length < 1 || players.length > 4) {
    return null;
  }
  return {
    variant: value.variant === 'american' ? 'american' : 'european',
    turnMode: value.turnMode === 'simultaneous' ? 'simultaneous' : 'sequential',
    zeroRule: parseZeroRule(value),
    luckyNumbers: value.luckyNumbers === true,
    ...(TABLE_LIMITS.find(({ tableMin }) => tableMin === value.tableMin) ?? TABLE_LIMITS[0]),
    players,
  };
}

/** Reads the last table. Returns null when nothing usable is stored or storage is blocked. */
export function loadTable(): SavedTable | null {
  return parseTable(readStored(STORAGE_KEY));
}

/**
 * Saves settings and balances. Call it only while no open bets are on the table. Bets in prison
 * go back to the saved balance, because the table itself is not saved.
 */
export function saveTable(engine: RouletteGameEngine): void {
  const { config, players, lastSettlement, roundState, bets } = engine;
  const waiting =
    roundState === 'SWEEP_AND_PAYOUT'
      ? (lastSettlement?.results ?? []).filter((res) => res.imprisoned).map((res) => res.bet)
      : bets.filter((bet) => bet.imprisoned);
  const getWaitingStake = (id: string) =>
    waiting.filter((bet) => bet.playerId === id).reduce((sum, bet) => sum + bet.stake, 0);
  const table: SavedTable = {
    variant: config.variant,
    turnMode: config.turnMode,
    zeroRule: config.zeroRule,
    luckyNumbers: config.luckyNumbers,
    tableMin: config.tableMin,
    tableMax: config.tableMax,
    players: players.map(({ id, name, isBot, botStyle, balance }) => ({
      name,
      isBot,
      botStyle,
      balance: balance + getWaitingStake(id),
    })),
  };
  writeStored(STORAGE_KEY, table);
}
