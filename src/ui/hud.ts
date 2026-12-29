import { CHIP_DENOMINATIONS, type Player, type RouletteGameEngine } from '../engine/rouletteEngine';
import { formatMoney } from '../format';
import { BOT_STYLES, getBotRemark } from '../game/bots';
import { type FeedbackTone } from '../game/roundController';
import { createElement, getElement } from './dom';

export interface HudActions {
  undo: () => void;
  clear: () => void;
  double: () => void;
  rebet: () => void;
  confirm: () => void;
  spin: () => void;
  skipSpin: () => void;
  selectChip: (value: number) => void;
  selectSeat: (playerId: string) => void;
}

/** What only an online table knows about the players. */
export interface OnlineView {
  readonly isOnline: boolean;
  isOffline: (playerId: string) => boolean;
  /** What a player just said, or empty. */
  getRemark: (playerId: string) => string;
}

export interface Hud {
  /** Redraws seats, table rules, and button states from the engine. */
  sync: () => void;
  setFeedback: (message: string, tone?: FeedbackTone) => void;
  /** Lets the balances rise to their new value, after a delay. Both times are in seconds. */
  countWinnings: (delay: number, duration: number) => void;
  destroy: () => void;
}

/** The controls and player seats around the canvas. */
export function createHud(
  engine: RouletteGameEngine,
  selectedChip: number,
  actions: HudActions,
  getOnline: () => OnlineView | null
): Hud {
  const rulesSummary = getElement('table-rules-summary', HTMLElement);
  const seatsStrip = getElement('seats-strip', HTMLElement);
  const chipRack = getElement('chip-rack', HTMLElement);
  // Dialogs cover the table, so they repeat the message
  const feedbackLines = [
    getElement('feedback-line', HTMLElement),
    getElement('racetrack-feedback', HTMLElement),
    getElement('saved-bets-feedback', HTMLElement),
  ];
  const btnSetup = getElement('btn-setup', HTMLButtonElement);
  const btnUndo = getElement('btn-undo', HTMLButtonElement);
  const btnUndoRacetrack = getElement('btn-undo-racetrack', HTMLButtonElement);
  const btnClear = getElement('btn-clear', HTMLButtonElement);
  const btnDouble = getElement('btn-double', HTMLButtonElement);
  const btnRebet = getElement('btn-rebet', HTMLButtonElement);
  const btnConfirm = getElement('btn-confirm', HTMLButtonElement);
  const btnSpin = getElement('btn-spin', HTMLButtonElement);
  const btnOnlineTable = getElement('btn-online-table', HTMLButtonElement);
  const btnReact = getElement('btn-react', HTMLButtonElement);
  const btnStatistics = getElement('btn-statistics', HTMLButtonElement);
  const confirmLabel = btnConfirm.textContent;
  const btnSkip = getElement('btn-skip', HTMLButtonElement);

  const listeners = new AbortController();
  const { signal } = listeners;
  btnUndo.addEventListener('click', actions.undo, { signal });
  btnUndoRacetrack.addEventListener('click', actions.undo, { signal });
  btnClear.addEventListener('click', actions.clear, { signal });
  btnDouble.addEventListener('click', actions.double, { signal });
  btnRebet.addEventListener('click', actions.rebet, { signal });
  btnConfirm.addEventListener('click', actions.confirm, { signal });
  btnSpin.addEventListener('click', actions.spin, { signal });
  btnSkip.addEventListener('click', actions.skipSpin, { signal });

  const chipButtons = CHIP_DENOMINATIONS.map((value) => {
    const btn = createElement('button', 'chip-btn', createElement('span', '', String(value)));
    btn.type = 'button';
    btn.dataset.value = String(value);
    btn.setAttribute('aria-label', `$${value} chip`);
    btn.addEventListener('click', () => {
      markSelectedChip(value);
      actions.selectChip(value);
    });
    return btn;
  });
  chipRack.replaceChildren(...chipButtons);
  markSelectedChip(selectedChip);

  function markSelectedChip(value: number): void {
    chipButtons.forEach((btn) => {
      const isSelected = btn.dataset.value === String(value);
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
  }

  /** 0 to 1, how much of the returned chips is already part of the shown balances. */
  let countProgress = 1;
  let countFrame = 0;

  function getShownBalance(player: Player): number {
    if (engine.roundState !== 'SWEEP_AND_PAYOUT' || countProgress === 1) return player.balance;
    const returned = engine.lastSettlement?.playerTotals[player.id]?.returned ?? 0;
    return Math.round(player.balance - returned * (1 - countProgress));
  }

  function countWinnings(delay: number, duration: number): void {
    window.cancelAnimationFrame(countFrame);
    countProgress = 0;
    const start = performance.now() + delay * 1000;
    const step = () => {
      const elapsed = (performance.now() - start) / (duration * 1000);
      countProgress = Math.min(1, Math.max(0, elapsed));
      seatsStrip.querySelectorAll('.seat-balance').forEach((balance, idx) => {
        balance.textContent = formatMoney(getShownBalance(engine.players[idx]));
      });
      if (countProgress < 1) countFrame = window.requestAnimationFrame(step);
    };
    countFrame = window.requestAnimationFrame(step);
  }

  const isOnline = () => getOnline()?.isOnline === true;

  function getSeatStatus(player: Player, isActive: boolean): string {
    if (getOnline()?.isOffline(player.id)) return 'Offline';
    if (engine.roundState !== 'BETTING_OPEN') return 'Locked';
    if (player.confirmed) return 'Ready';
    if (isOnline()) return isActive ? 'You' : 'Betting';
    return isActive ? 'Active Turn' : 'Waiting';
  }

  function createSeatCard(player: Player, idx: number): HTMLElement {
    const bettingOpen = engine.roundState === 'BETTING_OPEN';
    const isActive = bettingOpen && idx === engine.activePlayerIndex;
    const isSelectable =
      !isOnline() && bettingOpen && engine.config.turnMode === 'simultaneous' && !player.isBot;

    const swatch = createElement('span', 'seat-swatch');
    swatch.style.background = player.color;
    const status = getSeatStatus(player, isActive);
    const card = createElement(
      'div',
      'seat-card',
      createElement(
        'div',
        'seat-identity',
        swatch,
        createElement(
          'div',
          'seat-meta',
          createElement('span', 'seat-name', player.name),
          createElement(
            'span',
            'seat-status',
            player.isBot ? `${BOT_STYLES[player.botStyle ?? 'casual'].label}, ${status}` : status
          )
        )
      ),
      createElement(
        'div',
        'seat-figures',
        createElement('span', 'seat-balance', formatMoney(getShownBalance(player))),
        createElement(
          'span',
          'seat-bet',
          `Bet ${formatMoney(engine.getPlayerActiveStake(player.id))}`
        )
      )
    );
    const remark = getOnline()?.getRemark(player.id) || getBotRemark(engine, player);
    if (remark) card.append(createElement('span', 'seat-remark', remark));
    card.classList.toggle('is-active', isActive);
    card.classList.toggle('is-confirmed', player.confirmed);

    if (isSelectable) {
      card.classList.add('is-clickable');
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-pressed', String(isActive));
      card.addEventListener('click', () => actions.selectSeat(player.id));
      card.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        actions.selectSeat(player.id);
      });
    }
    return card;
  }

  function syncSeats(): void {
    // The cards are rebuilt, so keep keyboard focus on the same seat
    const focusedIdx = Array.from(seatsStrip.children).findIndex(
      (card) => card === document.activeElement
    );
    const cards = engine.players.map(createSeatCard);
    seatsStrip.replaceChildren(...cards);
    if (focusedIdx !== -1) cards[focusedIdx]?.focus();
  }

  return {
    sync: () => {
      const { variant, zeroRule, luckyNumbers, turnMode, tableMin, tableMax } = engine.config;
      rulesSummary.textContent = [
        variant === 'european' ? 'European Single-Zero' : 'American Double-Zero',
        ...{ none: [], laPartage: ['La Partage'], enPrison: ['En Prison'] }[zeroRule],
        ...(luckyNumbers ? ['Lucky Numbers'] : []),
        `Bets ${formatMoney(tableMin)} to ${formatMoney(tableMax)}`,
        ...(isOnline()
          ? ['Online Table']
          : [turnMode === 'sequential' ? 'Sequential Turns' : 'Simultaneous Table']),
      ].join(', ');

      syncSeats();

      const player = engine.activePlayer;
      const bettingOpen = engine.roundState === 'BETTING_OPEN';
      const online = isOnline();
      // The players of an online table confirm that they are ready
      const isSequential = turnMode === 'sequential' || online;
      const canBet = engine.canHumanBet;
      const hasBets = engine.getOpenStake(player.id) > 0;
      btnUndo.disabled = !canBet || !hasBets;
      btnUndoRacetrack.disabled = btnUndo.disabled;
      btnClear.disabled = !canBet || !hasBets;
      btnDouble.disabled = !canBet || !hasBets;
      btnRebet.disabled = !canBet || player.lastRoundBets.length === 0;
      btnSetup.disabled = !bettingOpen;

      // Turns end with Confirm, and the last one spins the wheel. The open table has no turns.
      const isSpinning = ['SPIN_INITIATED', 'NO_MORE_BETS', 'BALL_DROP_AND_SETTLE'].includes(
        engine.roundState
      );
      btnSkip.style.display = isSpinning ? '' : 'none';
      btnConfirm.style.display = isSequential && !isSpinning ? '' : 'none';
      btnConfirm.disabled = !canBet || player.confirmed;
      btnConfirm.textContent = online ? 'Ready' : confirmLabel;
      btnSetup.hidden = online;
      btnStatistics.hidden = online;
      btnOnlineTable.hidden = !online;
      btnReact.hidden = !online;
      btnSpin.style.display = isSequential || isSpinning ? 'none' : '';
      btnSpin.disabled = !bettingOpen || engine.bets.length === 0;
    },
    setFeedback: (message, tone = 'neutral') => {
      for (const line of feedbackLines) {
        line.textContent = message;
        line.classList.toggle('is-error', tone === 'error');
        line.classList.toggle('is-win', tone === 'win');
      }
    },
    countWinnings,
    destroy: () => {
      window.cancelAnimationFrame(countFrame);
      listeners.abort();
    },
  };
}
