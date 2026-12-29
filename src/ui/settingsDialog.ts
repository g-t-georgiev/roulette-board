import { TABLE_LIMITS, type RouletteGameEngine, type TableConfig } from '../engine/rouletteEngine';
import { formatMoney } from '../format';
import { FELTS, type Settings } from '../game/settings';
import { createElement, getElement } from './dom';

export interface SettingsDialogEvents {
  opened: () => void;
  closed: () => void;
  /** Called after every change. There is nothing to confirm. */
  changed: (settings: Settings) => void;
  limitsChanged: (limits: Pick<TableConfig, 'tableMin' | 'tableMax'>) => void;
}

/** Sound, speed, and look of the game. Returns a function that removes its listeners. */
export function createSettingsDialog(
  engine: RouletteGameEngine,
  settings: Settings,
  /** An online table keeps the limits that it was opened with. */
  hasFixedLimits: () => boolean,
  events: SettingsDialogEvents
): () => void {
  const dialog = getElement('settings-dialog', HTMLDialogElement);
  const btnOpen = getElement('btn-settings', HTMLButtonElement);
  const btnClose = getElement('btn-close-settings', HTMLButtonElement);
  const volume = getElement('set-volume', HTMLInputElement);
  const voice = getElement('set-voice', HTMLInputElement);
  const speed = getElement('set-speed', HTMLSelectElement);
  const felt = getElement('set-felt', HTMLSelectElement);
  const reduceMotion = getElement('set-reduce-motion', HTMLInputElement);
  const limits = getElement('set-limits', HTMLSelectElement);

  limits.replaceChildren(
    ...TABLE_LIMITS.map(({ tableMin, tableMax }) => {
      const label = `${formatMoney(tableMin)} to ${formatMoney(tableMax)}`;
      const option = createElement('option', '', label);
      option.value = String(tableMin);
      return option;
    })
  );

  function open(): void {
    if (dialog.open) return;
    volume.value = String(Math.round(settings.volume * 100));
    voice.checked = settings.voice;
    speed.value = settings.fastSpin ? 'fast' : 'normal';
    felt.value = settings.felt;
    reduceMotion.checked = settings.reduceMotion;
    limits.value = String(engine.config.tableMin);
    // The limits of a round stay as they were when the bets were placed
    limits.disabled =
      hasFixedLimits() || engine.roundState !== 'BETTING_OPEN' || engine.bets.length > 0;
    dialog.showModal();
    events.opened();
  }

  function change(): void {
    settings.volume = Number(volume.value) / 100;
    settings.voice = voice.checked;
    settings.fastSpin = speed.value === 'fast';
    settings.felt = FELTS.find((name) => name === felt.value) ?? settings.felt;
    settings.reduceMotion = reduceMotion.checked;
    events.changed(settings);
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  btnOpen.addEventListener('click', open, { signal });
  btnClose.addEventListener('click', () => dialog.close(), { signal });
  dialog.addEventListener('close', events.closed, { signal });
  volume.addEventListener('input', change, { signal });
  for (const field of [voice, speed, felt, reduceMotion]) {
    field.addEventListener('change', change, { signal });
  }
  limits.addEventListener(
    'change',
    () => {
      const picked = TABLE_LIMITS.find(({ tableMin }) => String(tableMin) === limits.value);
      if (picked) events.limitsChanged(picked);
    },
    { signal }
  );

  return () => listeners.abort();
}
