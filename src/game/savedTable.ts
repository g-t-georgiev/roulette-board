import {
  TABLE_LIMITS,
  type PlayerSetup,
  type RouletteGameEngine,
  type TurnMode,
  type WheelVariant,
} from '../engine/rouletteEngine';
import { isRecord, readStored, writeStored } from './storage';

const STORAGE_KEY = 'roulette-board:table';

export interface SavedTable {
  variant: WheelVariant;
  turnMode: TurnMode;
  laPartage: boolean;
  tableMin: number;
  tableMax: number;
  players: Array<Pick<PlayerSetup, 'name' | 'isBot'> & { balance: number }>;
}

function parsePlayer(value: unknown): SavedTable['players'][number] | null {
  if (!isRecord(value)) return null;
  const { name, isBot, balance } = value;
  if (typeof name !== 'string' || name === '' || typeof isBot !== 'boolean') return null;
  if (typeof balance !== 'number' || !Number.isFinite(balance) || balance < 0) return null;
  return { name: name.slice(0, 20), isBot, balance };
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
    laPartage: value.laPartage === true,
    ...(TABLE_LIMITS.find(({ tableMin }) => tableMin === value.tableMin) ?? TABLE_LIMITS[0]),
    players,
  };
}

/** Reads the last table. Returns null when nothing usable is stored or storage is blocked. */
export function loadTable(): SavedTable | null {
  return parseTable(readStored(STORAGE_KEY));
}

/** Saves settings and balances. Call it only while no chips are on the table. */
export function saveTable({ config, players }: RouletteGameEngine): void {
  const table: SavedTable = {
    variant: config.variant,
    turnMode: config.turnMode,
    laPartage: config.laPartage,
    tableMin: config.tableMin,
    tableMax: config.tableMax,
    players: players.map(({ name, isBot, balance }) => ({ name, isBot, balance })),
  };
  writeStored(STORAGE_KEY, table);
}
