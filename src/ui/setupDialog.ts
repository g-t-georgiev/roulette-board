import {
  STARTING_BALANCE,
  type BotStyle,
  type PlayerSetup,
  type RouletteGameEngine,
  type TableConfig,
  type ZeroRule,
} from '../engine/rouletteEngine';
import { formatMoney } from '../format';
import { BOT_STYLES, isBotStyle } from '../game/bots';
import { MATCHES } from '../game/match';
import { PLAYER_COLORS } from '../game/seats';
import { createElement, getElement } from './dom';

/** Styles of the bots on seats that were empty before. */
const NEW_BOT_STYLES: readonly BotStyle[] = ['casual', 'cautious', 'highRoller', 'martingale'];

const ZERO_RULES: readonly ZeroRule[] = ['none', 'laPartage', 'enPrison'];

export interface SetupResult {
  config: Pick<TableConfig, 'variant' | 'turnMode' | 'zeroRule' | 'luckyNumbers'>;
  players: PlayerSetup[];
  /** Empty for free play. */
  matchId: string;
}

export interface SetupDialogEvents {
  opened: () => void;
  /** Closed without applying. */
  cancelled: () => void;
  applied: (result: SetupResult) => void;
  /** Closed to play online. */
  onlinePicked: () => void;
}

function createPlayerRow(draft: PlayerSetup, idx: number): HTMLElement {
  const swatch = createElement('span', 'seat-swatch');
  swatch.style.background = draft.color;

  const nameInput = createElement('input', 'field-input');
  nameInput.type = 'text';
  nameInput.value = draft.name;
  nameInput.maxLength = 20;
  nameInput.setAttribute('aria-label', `Name of player ${idx + 1}`);
  nameInput.addEventListener('input', () => {
    draft.name = nameInput.value.trim() || `Player ${idx + 1}`;
  });

  const humanOption = createElement('option', '', 'Human');
  humanOption.value = 'human';
  const botOptions = Object.entries(BOT_STYLES).map(([style, { label }]) => {
    const option = createElement('option', '', label);
    option.value = style;
    return option;
  });
  const roleSelect = createElement('select', 'field-input', humanOption, ...botOptions);
  roleSelect.value = draft.isBot ? (draft.botStyle ?? 'casual') : 'human';
  roleSelect.setAttribute('aria-label', `Type of player ${idx + 1}`);
  roleSelect.addEventListener('change', () => {
    draft.isBot = roleSelect.value !== 'human';
    draft.botStyle = isBotStyle(roleSelect.value) ? roleSelect.value : undefined;
  });

  return createElement('div', 'player-config-row', swatch, nameInput, roleSelect);
}

/** Table rules and seats. Returns a function that removes its listeners. */
export function createSetupDialog(
  engine: RouletteGameEngine,
  getMatchId: () => string,
  events: SetupDialogEvents
): () => void {
  const dialog = getElement('setup-dialog', HTMLDialogElement);
  const form = getElement('setup-form', HTMLFormElement);
  const btnOpen = getElement('btn-setup', HTMLButtonElement);
  const btnClose = getElement('btn-close-setup', HTMLButtonElement);
  const btnOnline = getElement('btn-play-online', HTMLButtonElement);
  const btnReset = getElement('btn-reset-bankrolls', HTMLButtonElement);
  const matchSelect = getElement('cfg-match', HTMLSelectElement);
  const matchHint = getElement('match-hint', HTMLElement);
  const variantSelect = getElement('cfg-variant', HTMLSelectElement);
  const turnModeSelect = getElement('cfg-turn-mode', HTMLSelectElement);
  const zeroRuleSelect = getElement('cfg-zero-rule', HTMLSelectElement);
  const luckyNumbersInput = getElement('cfg-lucky-numbers', HTMLInputElement);
  const seatCountControl = getElement('seat-count-control', HTMLElement);
  const playerList = getElement('player-config-list', HTMLElement);
  const seatCountButtons = Array.from(
    seatCountControl.querySelectorAll<HTMLButtonElement>('.seg-btn')
  );
  const resetLabel = btnReset.textContent;

  const freePlay = createElement('option', '', 'Free Play');
  freePlay.value = '';
  matchSelect.replaceChildren(
    freePlay,
    ...MATCHES.map(({ id, spins, goal }) => {
      const option = createElement(
        'option',
        '',
        goal === null
          ? `Tournament: Highest balance after ${spins} spins`
          : `Challenge: ${formatMoney(goal)} in ${spins} spins`
      );
      option.value = id;
      return option;
    })
  );

  let isOpen = false;
  let resetBankrolls = false;
  let seatCount = 0;
  let drafts: PlayerSetup[] = [];

  function open(): void {
    if (isOpen || engine.roundState !== 'BETTING_OPEN') return;
    isOpen = true;
    resetBankrolls = false;
    btnReset.disabled = false;
    btnReset.textContent = resetLabel;
    matchSelect.value = getMatchId();
    variantSelect.value = engine.config.variant;
    turnModeSelect.value = engine.config.turnMode;
    zeroRuleSelect.value = engine.config.zeroRule;
    luckyNumbersInput.checked = engine.config.luckyNumbers;
    seatCount = engine.players.length;
    drafts = PLAYER_COLORS.map((color, idx) => {
      const player = engine.players.at(idx);
      return {
        id: `p${idx + 1}`,
        name: player?.name ?? `Player ${idx + 1}`,
        color,
        isBot: player?.isBot ?? true,
        botStyle: player ? player.botStyle : NEW_BOT_STYLES[idx],
      };
    });
    syncMatch();
    syncVariant();
    dialog.showModal();
    events.opened();
  }

  /** Also runs when the browser closes the dialog, e.g. with Escape. */
  function handleClosed(): void {
    if (!isOpen) return;
    isOpen = false;
    events.cancelled();
  }

  function syncMatch(): void {
    matchHint.hidden = matchSelect.value === '';
    // A tournament needs someone to play against
    const isTournament = MATCHES.some(({ id, goal }) => id === matchSelect.value && goal === null);
    if (isTournament && seatCount === 1) seatCount = PLAYER_COLORS.length;
    seatCountButtons.forEach((btn) => {
      btn.disabled = isTournament && btn.dataset.count === '1';
    });
    syncSeats();
  }

  function syncVariant(): void {
    const isAmerican = variantSelect.value === 'american';
    zeroRuleSelect.disabled = isAmerican;
    if (isAmerican) zeroRuleSelect.value = 'none';
  }

  function syncSeats(): void {
    seatCountButtons.forEach((btn) => {
      const isActive = Number(btn.dataset.count) === seatCount;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
    playerList.replaceChildren(...drafts.slice(0, seatCount).map(createPlayerRow));
  }

  function apply(e: Event): void {
    e.preventDefault();
    if (!isOpen) return;
    isOpen = false;
    dialog.close();
    const variant = variantSelect.value === 'american' ? 'american' : 'european';
    events.applied({
      matchId: matchSelect.value,
      config: {
        variant,
        turnMode: turnModeSelect.value === 'simultaneous' ? 'simultaneous' : 'sequential',
        luckyNumbers: luckyNumbersInput.checked,
        zeroRule:
          ZERO_RULES.find((rule) => variant === 'european' && rule === zeroRuleSelect.value) ??
          'none',
      },
      players: drafts.slice(0, seatCount).map(({ id, name, color, isBot, botStyle }) => ({
        id,
        name,
        color,
        isBot,
        botStyle,
        balance: resetBankrolls ? STARTING_BALANCE : undefined,
      })),
    });
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  btnOpen.addEventListener('click', open, { signal });
  btnClose.addEventListener('click', () => dialog.close(), { signal });
  btnOnline.addEventListener(
    'click',
    () => {
      dialog.close();
      // Before the next dialog opens, because the close event comes later
      handleClosed();
      events.onlinePicked();
    },
    { signal }
  );
  dialog.addEventListener('close', handleClosed, { signal });
  matchSelect.addEventListener('change', syncMatch, { signal });
  variantSelect.addEventListener('change', syncVariant, { signal });
  form.addEventListener('submit', apply, { signal });
  btnReset.addEventListener(
    'click',
    () => {
      resetBankrolls = true;
      btnReset.disabled = true;
      btnReset.textContent = 'Resets when you apply';
    },
    { signal }
  );
  seatCountButtons.forEach((btn) => {
    btn.addEventListener(
      'click',
      () => {
        seatCount = Number(btn.dataset.count);
        syncSeats();
      },
      { signal }
    );
  });

  return () => listeners.abort();
}
