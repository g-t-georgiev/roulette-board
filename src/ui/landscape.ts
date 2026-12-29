import { getElement } from './dom';

/** Phones held upright. The same query shows the rotate prompt in main.css. */
const PORTRAIT_PHONE = '(orientation: portrait) and (max-width: 600px) and (pointer: coarse)';

/** Missing from the DOM types, because Safari does not support it. */
type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>;
};

export interface LandscapeGuard {
  /** True while the rotate prompt covers the game. */
  isBlocked: () => boolean;
  destroy: () => void;
}

/**
 * Keeps phones in landscape. Browsers allow an orientation lock only in fullscreen, so the
 * prompt offers a button for both where that works. Elsewhere the player turns the phone.
 */
export function createLandscapeGuard(onChange: () => void): LandscapeGuard {
  const button = getElement('btn-landscape', HTMLButtonElement);
  const portraitPhone = window.matchMedia(PORTRAIT_PHONE);
  const orientation: LockableOrientation | undefined = window.screen.orientation;
  button.hidden = !document.fullscreenEnabled || typeof orientation?.lock !== 'function';

  async function enterLandscape(): Promise<void> {
    try {
      await document.documentElement.requestFullscreen();
      await orientation?.lock?.('landscape');
    } catch {
      // Not supported after all. The prompt still says to turn the phone.
      button.hidden = true;
      if (document.fullscreenElement) await document.exitFullscreen();
    }
  }

  const onClick = () => void enterLandscape();
  button.addEventListener('click', onClick);
  portraitPhone.addEventListener('change', onChange);

  return {
    isBlocked: () => portraitPhone.matches,
    destroy: () => {
      button.removeEventListener('click', onClick);
      portraitPhone.removeEventListener('change', onChange);
    },
  };
}
