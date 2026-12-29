import { type MatchResult } from '../game/match';
import { getElement } from './dom';

/** Shows how a challenge or a tournament ended. */
export function createMatchDialog(events: {
  opened: () => void;
  playAgain: () => void;
  closed: () => void;
}): { show: (result: MatchResult) => void; destroy: () => void } {
  const dialog = getElement('match-dialog', HTMLDialogElement);
  const title = getElement('match-title', HTMLElement);
  const text = getElement('match-text', HTMLElement);
  const btnClose = getElement('btn-close-match', HTMLButtonElement);
  const btnAgain = getElement('btn-match-again', HTMLButtonElement);

  const listeners = new AbortController();
  const { signal } = listeners;
  btnClose.addEventListener('click', () => dialog.close(), { signal });
  btnAgain.addEventListener(
    'click',
    () => {
      events.playAgain();
      dialog.close();
    },
    { signal }
  );
  dialog.addEventListener('close', events.closed, { signal });

  return {
    show: (result) => {
      title.textContent = result.title;
      text.textContent = result.text;
      dialog.showModal();
      events.opened();
    },
    destroy: () => listeners.abort(),
  };
}
