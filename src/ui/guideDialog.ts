import {
  getPayoutRatio,
  getWheelSequence,
  type RouletteGameEngine,
} from '../engine/rouletteEngine';
import { readStored, writeStored } from '../game/storage';
import { createElement, getElement } from './dom';

const STORAGE_KEY = 'roulette-board:guide-seen';

/** Name, covered numbers, and payout of each bet. */
const BETS: readonly (readonly [string, number, number])[] = [
  ['One number', 1, 35],
  ['Split, 2 numbers', 2, 17],
  ['Street, 3 numbers', 3, 11],
  ['Corner, 4 numbers', 4, 8],
  ['Six line, 6 numbers', 6, 5],
  ['Dozen or column', 12, 2],
  ['Red, black, even, odd, low, high', 18, 1],
];

/** Explains the game. Opens by itself on the first visit. */
export function createGuideDialog(
  engine: RouletteGameEngine,
  events: { opened: () => void; closed: () => void }
): { openOnFirstVisit: () => void; destroy: () => void } {
  const dialog = getElement('guide-dialog', HTMLDialogElement);
  const btnOpen = getElement('btn-guide', HTMLButtonElement);
  const btnClose = getElement('btn-close-guide', HTMLButtonElement);
  const odds = getElement('guide-odds', HTMLElement);
  const edge = getElement('guide-edge', HTMLElement);

  function open(): void {
    if (dialog.open) return;
    const pockets = getWheelSequence(engine.config.variant).length;
    odds.replaceChildren(
      ...BETS.map(([name, covered, normalPayout]) => {
        const type = covered === 1 ? 'straight' : 'split';
        const payout = getPayoutRatio(type, normalPayout, engine.config);
        return createElement(
          'tr',
          '',
          createElement('td', '', name),
          createElement('td', '', `${payout} to 1`),
          createElement('td', '', `${((covered / pockets) * 100).toFixed(1)}%`)
        );
      })
    );
    const share = ((pockets - 36) / pockets) * 100;
    edge.textContent = `Over time the house keeps about ${share.toFixed(1)}% of all bets.`;
    if (engine.config.luckyNumbers) {
      edge.textContent += ' Lucky numbers pay 50 to 500 to 1. They are drawn after the bets.';
    }
    dialog.showModal();
    events.opened();
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  btnOpen.addEventListener('click', open, { signal });
  btnClose.addEventListener('click', () => dialog.close(), { signal });
  dialog.addEventListener('close', events.closed, { signal });

  return {
    openOnFirstVisit: () => {
      if (readStored(STORAGE_KEY) === true) return;
      writeStored(STORAGE_KEY, true);
      open();
    },
    destroy: () => listeners.abort(),
  };
}
