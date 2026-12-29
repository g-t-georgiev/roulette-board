import { isRecord, readStored, writeStored } from './storage';

export const FELTS = ['green', 'blue', 'burgundy'] as const;
export type Felt = (typeof FELTS)[number];

/** Preferences of the person at the screen. They do not change the rules of the game. */
export interface Settings {
  /** 0 to 1 */
  volume: number;
  voice: boolean;
  fastSpin: boolean;
  /** Keeps the camera still. */
  reduceMotion: boolean;
  felt: Felt;
}

const STORAGE_KEY = 'roulette-board:settings';

function getDefaults(): Settings {
  return {
    volume: 1,
    voice: true,
    fastSpin: false,
    reduceMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    felt: 'green',
  };
}

/** Uses the default for everything that is missing or cannot be read. */
export function loadSettings(): Settings {
  const settings = getDefaults();
  const stored = readStored(STORAGE_KEY);
  if (!isRecord(stored)) return settings;
  const { volume, voice, fastSpin, reduceMotion, felt } = stored;
  if (typeof volume === 'number' && volume >= 0 && volume <= 1) settings.volume = volume;
  if (typeof voice === 'boolean') settings.voice = voice;
  if (typeof fastSpin === 'boolean') settings.fastSpin = fastSpin;
  if (typeof reduceMotion === 'boolean') settings.reduceMotion = reduceMotion;
  settings.felt = FELTS.find((name) => name === felt) ?? settings.felt;
  return settings;
}

export function storeSettings(settings: Settings): void {
  writeStored(STORAGE_KEY, settings);
}
