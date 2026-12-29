import {
  type PlayerSetup,
  type RouletteGameEngine,
  type TurnMode,
  type WheelVariant,
} from '../engine/rouletteEngine';

const STORAGE_KEY = 'roulette-board:table';

export interface SavedTable {
  variant: WheelVariant;
  turnMode: TurnMode;
  laPartage: boolean;
  players: Array<Pick<PlayerSetup, 'name' | 'isBot'> & { balance: number }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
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
    players,
  };
}

/** Reads the last table. Returns null when nothing usable is stored or storage is blocked. */
export function loadTable(): SavedTable | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === null ? null : parseTable(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Saves settings and balances. Call it only while no chips are on the table. */
export function saveTable({ config, players }: RouletteGameEngine): void {
  const table: SavedTable = {
    variant: config.variant,
    turnMode: config.turnMode,
    laPartage: config.laPartage,
    players: players.map(({ name, isBot, balance }) => ({ name, isBot, balance })),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(table));
  } catch {
    // Storage is full or blocked. The game works without it.
  }
}
