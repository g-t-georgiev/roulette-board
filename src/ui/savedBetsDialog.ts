import {
  generateAllBetHotspots,
  type BetInput,
  type RouletteGameEngine,
} from '../engine/rouletteEngine';
import { formatMoney } from '../format';
import {
  collectBets,
  getTotal,
  loadSavedBets,
  MAX_SAVED_BETS,
  storeSavedBets,
  toBetInputs,
  type SavedBets,
} from '../game/savedBets';
import { createElement, getElement } from './dom';

export interface SavedBetsDialog {
  /** Closes the dialog when betting ends. */
  sync: () => void;
  destroy: () => void;
}

/** A list of bets to place again with one tap. */
export function createSavedBetsDialog(
  engine: RouletteGameEngine,
  /** Returns false when the bets could not be placed. */
  place: (bets: BetInput[], name: string) => boolean
): SavedBetsDialog {
  const dialog = getElement('saved-bets-dialog', HTMLDialogElement);
  const btnOpen = getElement('btn-saved-bets', HTMLButtonElement);
  const btnClose = getElement('btn-close-saved-bets', HTMLButtonElement);
  const list = getElement('saved-bets-list', HTMLElement);
  const form = getElement('saved-bets-form', HTMLFormElement);
  const nameInput = getElement('saved-bets-name', HTMLInputElement);
  const btnSave = getElement('btn-save-bets', HTMLButtonElement);
  let saved = loadSavedBets();

  function update(next: SavedBets[]): void {
    saved = next;
    storeSavedBets(saved);
    draw();
  }

  function createRow(entry: SavedBets): HTMLElement {
    const btnPlace = createElement(
      'button',
      'btn-secondary saved-bets-place',
      createElement('span', 'seat-name', entry.name),
      createElement('span', '', formatMoney(getTotal(entry)))
    );
    btnPlace.type = 'button';
    btnPlace.addEventListener('click', () => {
      const bets = toBetInputs(entry, generateAllBetHotspots(engine.config.variant));
      if (bets && place(bets, entry.name)) dialog.close();
    });
    const btnDelete = createElement('button', 'btn-secondary', 'Delete');
    btnDelete.type = 'button';
    btnDelete.setAttribute('aria-label', `Delete ${entry.name}`);
    btnDelete.addEventListener('click', () => update(saved.filter((other) => other !== entry)));
    return createElement('div', 'saved-bets-row', btnPlace, btnDelete);
  }

  function draw(): void {
    const usable = saved.filter((entry) => entry.variant === engine.config.variant);
    list.replaceChildren(
      ...(usable.length > 0
        ? usable.map(createRow)
        : [createElement('p', 'field-label', 'Place bets on the table, then save them here.')])
    );
    const hasBets = engine.getPlayerActiveStake(engine.activePlayer.id) > 0;
    const isFull = saved.length >= MAX_SAVED_BETS;
    btnSave.disabled = !hasBets || isFull;
    nameInput.disabled = btnSave.disabled;
    nameInput.placeholder = isFull ? 'The list is full' : 'Name';
  }

  function save(e: Event): void {
    e.preventDefault();
    const bets = collectBets(engine);
    if (bets.length === 0 || saved.length >= MAX_SAVED_BETS) return;
    const { variant } = engine.config;
    const name = nameInput.value.trim() || `Bets ${saved.length + 1}`;
    const others = saved.filter((entry) => entry.name !== name || entry.variant !== variant);
    update([{ name, variant, bets }, ...others]);
    nameInput.value = '';
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  btnOpen.addEventListener(
    'click',
    () => {
      if (!engine.canHumanBet || dialog.open) return;
      draw();
      getElement('saved-bets-feedback', HTMLElement).textContent = '';
      dialog.showModal();
    },
    { signal }
  );
  btnClose.addEventListener('click', () => dialog.close(), { signal });
  form.addEventListener('submit', save, { signal });

  return {
    sync: () => {
      btnOpen.disabled = !engine.canHumanBet;
      if (!engine.canHumanBet && dialog.open) dialog.close();
    },
    destroy: () => listeners.abort(),
  };
}
