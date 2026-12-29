import { isReaction, REACTIONS, type Reaction } from '../online/protocol';
import { createElement, getElement } from './dom';

/** Short messages to the others at an online table. Returns a function that removes it. */
export function createReactionMenu(send: (reaction: Reaction) => void): () => void {
  const btnOpen = getElement('btn-react', HTMLButtonElement);
  const menu = getElement('reaction-menu', HTMLElement);

  function toggle(isOpen: boolean): void {
    menu.hidden = !isOpen;
    btnOpen.setAttribute('aria-expanded', String(isOpen));
  }

  const buttons = Object.keys(REACTIONS)
    .filter(isReaction)
    .map((reaction) => {
      const btn = createElement('button', 'btn-secondary', REACTIONS[reaction]);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        toggle(false);
        btnOpen.focus();
        send(reaction);
      });
      return btn;
    });
  menu.replaceChildren(...buttons);
  toggle(false);

  const listeners = new AbortController();
  const { signal } = listeners;
  btnOpen.addEventListener('click', () => toggle(menu.hidden === true), { signal });
  document.addEventListener(
    'click',
    ({ target }) => {
      const isInside =
        target instanceof Node && (menu.contains(target) || btnOpen.contains(target));
      if (!isInside) toggle(false);
    },
    { signal }
  );
  document.addEventListener(
    'keydown',
    ({ key }) => {
      if (key === 'Escape') toggle(false);
    },
    { signal }
  );
  return () => listeners.abort();
}
