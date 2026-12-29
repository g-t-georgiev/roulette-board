import { type LuckyNumber } from '../engine/luckyNumbers';
import {
  TABLE_LIMITS,
  type EngineSnapshot,
  type PocketValue,
  type TableConfig,
} from '../engine/rouletteEngine';

/** Messages between the browser and the table server. Both sides use this file. */

export type OnlineRules = Pick<
  TableConfig,
  'variant' | 'zeroRule' | 'luckyNumbers' | 'tableMin' | 'tableMax'
>;

export const REACTIONS = {
  luck: 'Good luck!',
  nice: 'Nice win!',
  close: 'So close!',
  ouch: 'Ouch!',
  played: 'Well played!',
  more: 'One more!',
} as const;
export type Reaction = keyof typeof REACTIONS;

export type JoinMessage =
  | { type: 'create'; name: string; rules: OnlineRules }
  /** The token is the proof that the seat is ours after a lost connection or a reload. */
  | { type: 'join'; name: string; token?: string };

export type PlayMessage =
  | { type: 'place'; bets: { spot: string; stake: number }[]; asOne: boolean }
  | { type: 'undo' | 'clear' | 'double' | 'rebet' | 'ready' | 'leave' }
  /** The wheel and the chips have stopped on this screen. */
  | { type: 'done' }
  | { type: 'react'; reaction: Reaction };

/** `n` counts the messages of a connection, so that old states can be told from new ones. */
export type ClientMessage = (JoinMessage | PlayMessage) & { n: number };

export type ServerMessage =
  | { type: 'welcome'; code: string; token: string; playerId: string }
  | {
      type: 'state';
      phase: 'betting' | 'spinning';
      /** Milliseconds until the wheel spins, or null before the first bet. */
      closesIn: number | null;
      offline: string[];
      table: EngineSnapshot;
      /** The last message of this player that the state includes. */
      ack: number;
    }
  /** The table as it was when betting closed, and the drawn result. */
  | { type: 'spin'; table: EngineSnapshot; pocket: PocketValue; luckyNumbers: LuckyNumber[] }
  | { type: 'reaction'; playerId: string; reaction: Reaction }
  | { type: 'notice'; text: string }
  | { type: 'error'; text: string }
  /** The connection ends, and trying again does not help. */
  | { type: 'rejected'; text: string };

export const MAX_NAME_LENGTH = 20;
export const MAX_MESSAGE_LENGTH = 8000;
/** The most chips in one message. A racetrack bet has at most 9 spots, and saved bets have more. */
const MAX_BETS_PER_MESSAGE = 160;

/** Without characters that look alike. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;

export function createTableCode(rng: (maxExclusive: number) => number): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[rng(CODE_LETTERS.length)]).join('');
}

/** Returns null when this cannot be the code of a table. */
export function parseTableCode(text: string): string | null {
  const code = text.trim().toUpperCase();
  const isValid =
    code.length === CODE_LENGTH &&
    Array.from(code).every((letter) => CODE_LETTERS.includes(letter));
  return isValid ? code : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isReaction(value: unknown): value is Reaction {
  return typeof value === 'string' && Object.hasOwn(REACTIONS, value);
}

function parseRules(value: unknown): OnlineRules | null {
  if (!isRecord(value)) return null;
  const limits = TABLE_LIMITS.find(({ tableMin }) => tableMin === value.tableMin);
  if (!limits) return null;
  const isAmerican = value.variant === 'american';
  const { zeroRule } = value;
  const hasZeroRule = !isAmerican && (zeroRule === 'laPartage' || zeroRule === 'enPrison');
  return {
    variant: isAmerican ? 'american' : 'european',
    zeroRule: hasZeroRule ? zeroRule : 'none',
    luckyNumbers: value.luckyNumbers === true,
    tableMin: limits.tableMin,
    tableMax: limits.tableMax,
  };
}

function parseBets(value: unknown): { spot: string; stake: number }[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_BETS_PER_MESSAGE) return null;
  const bets = [];
  for (const bet of value as unknown[]) {
    if (!isRecord(bet)) return null;
    const { spot, stake } = bet;
    if (typeof spot !== 'string' || typeof stake !== 'number') return null;
    if (!Number.isSafeInteger(stake) || stake < 1) return null;
    bets.push({ spot, stake });
  }
  return bets;
}

/** Checks everything that a browser sends. Returns null for anything unexpected. */
export function parseClientMessage(data: string): ClientMessage | null {
  if (data.length > MAX_MESSAGE_LENGTH) return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.n !== 'number' || !Number.isSafeInteger(value.n)) {
    return null;
  }
  const { n, type } = value;
  switch (type) {
    case 'create': {
      const rules = parseRules(value.rules);
      return rules && typeof value.name === 'string' ? { n, type, name: value.name, rules } : null;
    }
    case 'join': {
      const token = typeof value.token === 'string' ? value.token : undefined;
      return typeof value.name === 'string' ? { n, type, name: value.name, token } : null;
    }
    case 'place': {
      const bets = parseBets(value.bets);
      return bets && { n, type, bets, asOne: value.asOne === true };
    }
    case 'react': {
      const { reaction } = value;
      return isReaction(reaction) ? { n, type, reaction } : null;
    }
    case 'undo':
    case 'clear':
    case 'double':
    case 'rebet':
    case 'ready':
    case 'leave':
    case 'done':
      return { n, type };
    default:
      return null;
  }
}
