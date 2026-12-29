// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { mountRouletteApp, type MountedRouletteApp } from '../app';
import { buildCanvasHotspots } from '../canvas/tableGeometry';
import { type RoundState, type RouletteGameEngine } from '../engine/rouletteEngine';
import { OnlineRoom } from '../../server/room';
import { parseClientMessage, type ServerMessage } from '../online/protocol';
import { formatMoney } from '../format';
import { BETTING_SECONDS } from '../game/seats';

const NOOP = () => {};
/** Longer than any round, from the spin until the next bets. */
const FULL_ROUND = 25_000;

function loadBodyFromIndexHtml(): string {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const match = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  if (!match) {
    throw new Error('Could not find <body> in index.html');
  }
  return match[1].replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

function getEl<T extends HTMLElement>(id: string, ctor: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof ctor)) {
    throw new Error(`Expected #${id} to be ${ctor.name}`);
  }
  return el;
}

function getPlayer1SeatCard(): Element {
  return document.querySelectorAll('#seats-strip .seat-card')[0];
}

function createStubCanvasContext(): Record<string, unknown> {
  const gradientStub = {
    addColorStop: NOOP,
  };

  return {
    canvas: document.createElement('canvas'),
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    font: '12px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save: NOOP,
    restore: NOOP,
    scale: NOOP,
    rotate: NOOP,
    translate: NOOP,
    transform: NOOP,
    setTransform: NOOP,
    resetTransform: NOOP,
    clearRect: NOOP,
    fillRect: NOOP,
    strokeRect: NOOP,
    beginPath: NOOP,
    closePath: NOOP,
    moveTo: NOOP,
    lineTo: NOOP,
    bezierCurveTo: NOOP,
    quadraticCurveTo: NOOP,
    arc: NOOP,
    arcTo: NOOP,
    ellipse: NOOP,
    rect: NOOP,
    roundRect: NOOP,
    fill: NOOP,
    stroke: NOOP,
    clip: NOOP,
    setLineDash: NOOP,
    getLineDash: () => [],
    fillText: NOOP,
    strokeText: NOOP,
    measureText: (text: string) => ({ width: text.length * 7 }),
    createLinearGradient: () => gradientStub,
    createRadialGradient: () => gradientStub,
    createPattern: () => ({ setTransform: NOOP }),
    drawImage: NOOP,
  };
}

function clickSpot(id: string): void {
  const spot = buildCanvasHotspots('european').find((h) => h.def.id === id)!;
  getEl('roulette-canvas', HTMLCanvasElement).dispatchEvent(
    new MouseEvent('click', { clientX: spot.x, clientY: spot.y, bubbles: true })
  );
}

const clickButton = (id: string) => getEl(id, HTMLButtonElement).click();
const pickOnTrack = (label: string) =>
  document
    .querySelector(`#racetrack [aria-label="${label}"]`)!
    .dispatchEvent(new MouseEvent('click', { bubbles: true }));
const setField = (id: string, value: string, event = 'change') => {
  const field = document.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
  field.value = value;
  field.dispatchEvent(new Event(event));
};

const shownBalance = () => document.querySelector('.seat-balance')?.textContent;
const feedback = () => getEl('feedback-line', HTMLElement).textContent;

function waitFor(engine: RouletteGameEngine, state: RoundState): void {
  for (let time = 0; engine.roundState !== state && time < FULL_ROUND; time += 50) {
    vi.advanceTimersByTime(50);
  }
  expect(engine.roundState).toBe(state);
}

function applySetup(change: () => void = NOOP): void {
  clickButton('btn-setup');
  change();
  getEl('setup-form', HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
}

/** Connects the browser side of the game to a real table room, without a network. */
class LocalSocket extends EventTarget {
  public static readonly OPEN = 1;
  public static room: OnlineRoom | null = null;
  public static readonly sockets = new Map<string, LocalSocket>();
  public static isServerUp = true;
  /** What the browser sent, without pings. */
  public static readonly sent: string[] = [];

  public static reset(): void {
    LocalSocket.room = null;
    LocalSocket.sockets.clear();
    LocalSocket.isServerUp = true;
    LocalSocket.sent.length = 0;
  }

  public static deliver(playerId: string, message: ServerMessage): void {
    LocalSocket.sockets.get(playerId)?.receive(JSON.stringify(message));
  }

  public readyState = 0;
  private playerId = '';

  constructor(public readonly url: string) {
    super();
    window.setTimeout(() => {
      if (!LocalSocket.isServerUp) {
        this.drop();
        return;
      }
      this.readyState = 1;
      this.dispatchEvent(new Event('open'));
    }, 10);
  }

  public send(data: string): void {
    if (data === 'ping') {
      this.receive('pong');
      return;
    }
    LocalSocket.sent.push(data);
    const message = parseClientMessage(data);
    if (!message) throw new Error(`The server does not understand ${data}`);
    if (message.type !== 'create' && message.type !== 'join') {
      LocalSocket.room?.handle(this.playerId, message);
      return;
    }
    if (message.type === 'create') {
      LocalSocket.room = new OnlineRoom(message.rules, {
        send: (id, reply) => LocalSocket.deliver(id, reply),
        rng: () => 1,
      });
    }
    const seat = LocalSocket.room?.join(message) ?? { error: 'There is no table with this code.' };
    if ('error' in seat) {
      this.receive(JSON.stringify({ type: 'rejected', text: seat.error }));
      return;
    }
    this.playerId = seat.playerId;
    LocalSocket.sockets.set(seat.playerId, this);
    LocalSocket.deliver(seat.playerId, { type: 'welcome', code: 'ABCDE', ...seat });
    LocalSocket.room?.broadcastState();
  }

  public receive(data: string): void {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }

  /** The network is gone. */
  public drop(): void {
    this.close();
    this.dispatchEvent(new CloseEvent('close', { code: 1006 }));
  }

  public close(): void {
    this.readyState = 3;
    if (this.playerId) LocalSocket.room?.disconnect(this.playerId);
  }
}

const joinAsBen = () => {
  LocalSocket.room!.join({ type: 'join', name: 'Ben', n: 1 });
  LocalSocket.room!.broadcastState();
};

const seatTexts = () =>
  Array.from(document.querySelectorAll('.seat-card'), (card) => card.textContent);

const useOpenTable = () => {
  getEl('cfg-turn-mode', HTMLSelectElement).value = 'simultaneous';
};

describe('Roulette App Integration (DOM + Canvas + Engine)', () => {
  let mounted: MountedRouletteApp | null = null;
  let originalGetContextDescriptor: PropertyDescriptor | undefined;
  let originalGetBoundingClientRectDescriptor: PropertyDescriptor | undefined;
  let nextRafId = 1;

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    window.localStorage.setItem('roulette-board:guide-seen', 'true');
    document.body.innerHTML = loadBodyFromIndexHtml();

    originalGetContextDescriptor = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      'getContext'
    );
    originalGetBoundingClientRectDescriptor = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      'getBoundingClientRect'
    );

    const stubCtx = createStubCanvasContext();
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: (contextId: string) => (contextId === '2d' ? stubCtx : null),
    });

    Object.defineProperty(HTMLCanvasElement.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        left: 0,
        top: 0,
        right: 1400,
        bottom: 600,
        width: 1400,
        height: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    vi.stubGlobal('requestAnimationFrame', () => {
      nextRafId += 1;
      return nextRafId;
    });
    vi.stubGlobal('cancelAnimationFrame', NOOP);
  });

  afterEach(() => {
    mounted?.destroy();
    mounted = null;

    if (originalGetContextDescriptor) {
      Object.defineProperty(
        HTMLCanvasElement.prototype,
        'getContext',
        originalGetContextDescriptor
      );
    }
    if (originalGetBoundingClientRectDescriptor) {
      Object.defineProperty(
        HTMLCanvasElement.prototype,
        'getBoundingClientRect',
        originalGetBoundingClientRectDescriptor
      );
    }

    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('mounts HUD controls, seats, and chip rack from index.html', () => {
    mounted = mountRouletteApp({ rng: () => 1 });

    const chips = document.querySelectorAll('#chip-rack .chip-btn');
    expect(chips).toHaveLength(5);
    expect(Array.from(chips).map((c) => c.textContent?.trim())).toEqual([
      '1',
      '5',
      '25',
      '100',
      '500',
    ]);

    const seatCards = document.querySelectorAll('#seats-strip .seat-card');
    expect(seatCards).toHaveLength(2);
    expect(seatCards[0].textContent).toContain('Player 1');
    expect(seatCards[0].textContent).toContain('$1,000');
    expect(seatCards[1].textContent).toContain('House Bot');

    const btnSpin = getEl('btn-spin', HTMLButtonElement);
    const btnRebet = getEl('btn-rebet', HTMLButtonElement);
    expect(btnSpin.disabled).toBe(true);
    expect(btnRebet.disabled).toBe(true);
  });

  it('handles canvas inside/outside hotspot betting, Double 2x, Undo, and Clear', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    const canvas = getEl('roulette-canvas', HTMLCanvasElement);
    const hotspots = buildCanvasHotspots('european');
    const split1417 = hotspots.find((h) => h.def.id === 'split-14-17');
    const redBet = hotspots.find((h) => h.def.id === 'red');
    expect(split1417).toBeDefined();
    expect(redBet).toBeDefined();

    // Select $25 chip
    const chip25 = document.querySelector<HTMLButtonElement>('.chip-btn[data-value="25"]');
    expect(chip25).not.toBeNull();
    chip25!.click();
    const updatedChip25 = document.querySelector<HTMLButtonElement>('.chip-btn[data-value="25"]');
    expect(updatedChip25!.getAttribute('aria-pressed')).toBe('true');

    // Click Split 14/17 and Red directly on Canvas coordinates
    canvas.dispatchEvent(
      new MouseEvent('click', { clientX: split1417!.x, clientY: split1417!.y, bubbles: true })
    );
    canvas.dispatchEvent(
      new MouseEvent('click', { clientX: redBet!.x, clientY: redBet!.y, bubbles: true })
    );

    expect(getPlayer1SeatCard().textContent).toContain('$950');
    expect(getPlayer1SeatCard().textContent).toContain('Bet $50');

    // Double 2x -> $100 total wagered, $900 remaining
    getEl('btn-double', HTMLButtonElement).click();
    expect(getPlayer1SeatCard().textContent).toContain('$900');
    expect(getPlayer1SeatCard().textContent).toContain('Bet $100');

    // Undo -> pops last doubled $25 chip (leaving $75 total staked, $925 balance)
    getEl('btn-undo', HTMLButtonElement).click();
    expect(getPlayer1SeatCard().textContent).toContain('$925');
    expect(getPlayer1SeatCard().textContent).toContain('Bet $75');

    // Clear -> refunds remaining $50 back to $1,000
    getEl('btn-clear', HTMLButtonElement).click();
    expect(getPlayer1SeatCard().textContent).toContain('$1,000');
    expect(getPlayer1SeatCard().textContent).toContain('Bet $0');
  });

  it('runs sequential turn handoff to House Bot, full spin lifecycle, payout, and Rebet', () => {
    // Index 1 in European wheel sequence is pocket 32 (Red, Even, High)
    mounted = mountRouletteApp({ rng: () => 1 });
    const canvas = getEl('roulette-canvas', HTMLCanvasElement);
    const hotspots = buildCanvasHotspots('european');
    const redBet = hotspots.find((h) => h.def.id === 'red')!;

    document.querySelector<HTMLButtonElement>('.chip-btn[data-value="25"]')!.click();
    canvas.dispatchEvent(
      new MouseEvent('click', { clientX: redBet.x, clientY: redBet.y, bubbles: true })
    );

    // Confirm Player 1 turn -> hands over to House Bot
    getEl('btn-confirm', HTMLButtonElement).click();
    expect(mounted.engine.activePlayer.id).toBe('p2');
    expect(document.querySelectorAll('#seats-strip .seat-card')[1].textContent).toContain(
      'Active Turn'
    );

    // Bot thinks and confirms (600ms + 650ms) -> initiates wheel spin
    vi.advanceTimersByTime(1400);
    expect(mounted.engine.roundState).not.toBe('BETTING_OPEN');
    expect(getEl('btn-spin', HTMLButtonElement).disabled).toBe(true);
    expect(getEl('btn-setup', HTMLButtonElement).disabled).toBe(true);

    vi.advanceTimersByTime(FULL_ROUND);

    expect(mounted.engine.roundState).toBe('BETTING_OPEN');
    expect(mounted.engine.history).toHaveLength(1);
    expect(mounted.engine.history[0].pocket).toBe(32);

    // Player 1 bet $25 on Red and won $50 -> balance $1,025
    expect(getPlayer1SeatCard().textContent).toContain('$1,025');

    // Rebet should now be enabled and re-place $25
    const btnRebet = getEl('btn-rebet', HTMLButtonElement);
    expect(btnRebet.disabled).toBe(false);
    btnRebet.click();
    expect(getPlayer1SeatCard().textContent).toContain('$1,000');
    expect(getPlayer1SeatCard().textContent).toContain('Bet $25');
  });

  it('applies table setup modal changes to American simultaneous mode with 3 seats', () => {
    mounted = mountRouletteApp({ rng: () => 1 });

    getEl('btn-setup', HTMLButtonElement).click();
    const variantSelect = getEl('cfg-variant', HTMLSelectElement);
    const modeSelect = getEl('cfg-turn-mode', HTMLSelectElement);
    variantSelect.value = 'american';
    variantSelect.dispatchEvent(new Event('change'));
    modeSelect.value = 'simultaneous';

    const threeSeatBtn = document.querySelector<HTMLButtonElement>(
      '#seat-count-control .seg-btn[data-count="3"]'
    )!;
    threeSeatBtn.click();

    const setupForm = getEl('setup-form', HTMLFormElement);
    setupForm.dispatchEvent(new Event('submit', { cancelable: true }));

    expect(mounted.engine.config.variant).toBe('american');
    expect(mounted.engine.config.turnMode).toBe('simultaneous');
    expect(mounted.engine.players).toHaveLength(3);

    const summary = getEl('table-rules-summary', HTMLElement).textContent;
    expect(summary).toContain('American Double-Zero');
    expect(summary).toContain('Simultaneous Table');

    expect(document.querySelectorAll('#seats-strip .seat-card')).toHaveLength(3);
    expect(getEl('btn-confirm', HTMLButtonElement).style.display).toBe('none');
  });

  it('refunds chips on the table when the setup is applied', () => {
    mounted = mountRouletteApp();
    clickSpot('red');
    applySetup();
    expect(mounted.engine.bets).toHaveLength(0);
    expect(mounted.engine.players[0].balance).toBe(1000);
  });

  it('pauses the bot while the setup is open and finishes the round afterwards', () => {
    mounted = mountRouletteApp();
    clickSpot('red');
    clickButton('btn-confirm');
    clickButton('btn-setup');
    vi.advanceTimersByTime(10_000);
    expect(mounted.engine.roundState).toBe('BETTING_OPEN');

    clickButton('btn-close-setup');
    vi.advanceTimersByTime(FULL_ROUND);
    expect(mounted.engine.history).toHaveLength(1);
    expect(mounted.engine.roundState).toBe('BETTING_OPEN');
  });

  it('does not let a bot bet twice when the setup interrupts its turn', () => {
    mounted = mountRouletteApp();
    clickSpot('red');
    clickButton('btn-confirm');
    vi.advanceTimersByTime(700);
    const stake = mounted.engine.getPlayerActiveStake('p2');
    expect(stake).toBeGreaterThan(0);
    clickButton('btn-setup');
    clickButton('btn-close-setup');
    vi.advanceTimersByTime(700);
    expect(mounted.engine.getPlayerActiveStake('p2')).toBe(stake);
  });

  it('gives the turn back when nobody bets', () => {
    mounted = mountRouletteApp();
    mounted.engine.players[1].balance = 0;
    clickButton('btn-confirm');
    vi.advanceTimersByTime(5_000);
    expect(mounted.engine.activePlayer.id).toBe('p1');
    expect(getEl('btn-confirm', HTMLButtonElement).disabled).toBe(false);
    expect(feedback()).toContain('Place at least one bet');
  });

  it('stops and explains when everyone is out of money', () => {
    mounted = mountRouletteApp();
    mounted.engine.players.forEach((p) => (p.balance = 0));
    clickButton('btn-confirm');
    vi.advanceTimersByTime(5_000);
    expect(feedback()).toContain('Reset the bankrolls');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports a La Partage refund as a loss', () => {
    mounted = mountRouletteApp({ rng: () => 0 });
    applySetup(() => {
      getEl('cfg-zero-rule', HTMLSelectElement).value = 'laPartage';
      useOpenTable();
      document.querySelector<HTMLButtonElement>('#seat-count-control [data-count="1"]')!.click();
    });
    clickSpot('red');
    clickSpot('red');
    clickButton('btn-spin');
    vi.advanceTimersByTime(FULL_ROUND);
    expect(feedback()).toBe('Player 1 lost $5 and got $5 back');
  });

  it('spins the open table when the countdown ends', () => {
    mounted = mountRouletteApp();
    applySetup(useOpenTable);
    vi.advanceTimersByTime(60_000);
    expect(mounted.engine.roundState).toBe('BETTING_OPEN');

    clickSpot('red');
    vi.advanceTimersByTime((BETTING_SECONDS - 1) * 1000);
    expect(mounted.engine.roundState).toBe('BETTING_OPEN');
    vi.advanceTimersByTime(1000);
    expect(mounted.engine.roundState).toBe('SPIN_INITIATED');
  });

  it('keeps balances and settings after a reload', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    applySetup(useOpenTable);
    clickSpot('red');
    clickButton('btn-spin');
    vi.advanceTimersByTime(FULL_ROUND);
    mounted.destroy();

    mounted = mountRouletteApp();
    expect(mounted.engine.config.turnMode).toBe('simultaneous');
    expect(mounted.engine.players[0].balance).toBe(1005);
  });

  it.each(['not json', '{}', '{"players":[{"name":"A","isBot":false,"balance":-5}]}'])(
    'starts a new table when the saved one is broken: %s',
    (saved) => {
      window.localStorage.setItem('roulette-board:table', saved);
      mounted = mountRouletteApp();
      expect(mounted.engine.players.map((p) => p.balance)).toEqual([1000, 1000]);
    }
  );

  it('places and undoes bets with the keyboard', () => {
    mounted = mountRouletteApp();
    const canvas = getEl('roulette-canvas', HTMLCanvasElement);
    const press = (key: string) =>
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    press('ArrowRight');
    expect(feedback()).toBe('Straight Up 1, pays 35 to 1');
    press('ArrowRight');
    expect(feedback()).toBe('Split 1 / 4, pays 17 to 1');
    press('Enter');
    expect(mounted.engine.bets.map((b) => b.hotspotId)).toEqual(['split-1-4']);
    press('Backspace');
    expect(mounted.engine.bets).toHaveLength(0);
  });

  it('waits while the rotate prompt covers the game, but lets a spin finish', () => {
    const portrait = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal('matchMedia', () => portrait);
    const turnPhone = (isPortrait: boolean) => {
      portrait.matches = isPortrait;
      portrait.dispatchEvent(new Event('change'));
    };
    mounted = mountRouletteApp();
    applySetup(useOpenTable);
    clickSpot('red');
    vi.advanceTimersByTime(5_000);

    turnPhone(true);
    vi.advanceTimersByTime(60_000);
    expect(mounted.engine.roundState).toBe('BETTING_OPEN');

    turnPhone(false);
    vi.advanceTimersByTime((BETTING_SECONDS - 5) * 1000);
    expect(mounted.engine.roundState).toBe('SPIN_INITIATED');

    turnPhone(true);
    vi.advanceTimersByTime(60_000);
    expect(mounted.engine.history).toHaveLength(1);
    expect(mounted.engine.bets).toHaveLength(0);

    turnPhone(false);
    vi.advanceTimersByTime(1_000);
    expect(mounted.engine.getPlayerActiveStake('p2')).toBeGreaterThan(0);
  });

  it('skips the spin at any moment and still pays the drawn number', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    const { engine } = mounted;
    applySetup(useOpenTable);
    // Before the draw, on the track, and close to the end
    for (const [round, wait] of [100, 2_000, 7_000].entries()) {
      clickSpot('red');
      clickButton('btn-spin');
      vi.advanceTimersByTime(wait);
      expect(engine.roundState).not.toBe('DOLLY_PLACEMENT');
      clickButton('btn-skip');
      expect(engine.roundState).toBe('DOLLY_PLACEMENT');
      // Longer than the longest payout, which depends on the random bets of the bot
      vi.advanceTimersByTime(9_000);
      expect(engine.history).toHaveLength(round + 1);
      expect(engine.history[0].pocket).toBe(32);
      expect(engine.players[0].balance).toBe(1005 + round * 5);
    }
  });

  it('raises the shown balance only when the player takes the chips', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    const { engine } = mounted;
    applySetup(useOpenTable);
    clickSpot('red');
    clickButton('btn-spin');
    clickButton('btn-skip');
    waitFor(engine, 'SWEEP_AND_PAYOUT');
    expect(engine.players[0].balance).toBe(1005);
    expect(shownBalance()).toBe('$995');
    waitFor(engine, 'BETTING_OPEN');
    expect(shownBalance()).toBe('$1,005');
  });

  it('bets on wheel sections and neighbours with the racetrack', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    const { engine } = mounted;
    clickButton('btn-racetrack');
    pickOnTrack('Voisins');
    expect(engine.players[0].balance).toBe(955);
    expect(getEl('racetrack-feedback', HTMLElement).textContent).toBe('$45 on Voisins');
    pickOnTrack('26 and neighbours');
    expect(engine.bets.slice(-5).map((bet) => bet.coveredNumbers[0])).toEqual([35, 3, 26, 0, 32]);
    clickButton('btn-undo-racetrack');
    expect(engine.players[0].balance).toBe(955);
    clickButton('btn-confirm');
    expect(getEl('racetrack-dialog', HTMLDialogElement).open).toBe(false);
    expect(getEl('btn-racetrack', HTMLButtonElement).disabled).toBe(true);
  });

  it('offers no wheel sections on the American wheel', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    applySetup(() => {
      getEl('cfg-variant', HTMLSelectElement).value = 'american';
    });
    clickButton('btn-racetrack');
    expect(document.querySelectorAll('#racetrack .track-cell')).toHaveLength(38);
    expect(document.querySelectorAll('#racetrack .track-section')).toHaveLength(0);
  });

  it('saves the bets on the table and places them again with one tap', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    clickButton('btn-saved-bets');
    expect(getEl('btn-save-bets', HTMLButtonElement).disabled).toBe(true);
    clickButton('btn-close-saved-bets');

    clickSpot('red');
    clickSpot('red');
    clickSpot('straight-17');
    clickButton('btn-saved-bets');
    getEl('saved-bets-name', HTMLInputElement).value = 'Lucky';
    getEl('saved-bets-form', HTMLFormElement).dispatchEvent(
      new Event('submit', { cancelable: true })
    );
    clickButton('btn-close-saved-bets');
    clickButton('btn-clear');

    // The list survives a reload
    mounted.destroy();
    document.body.innerHTML = loadBodyFromIndexHtml();
    mounted = mountRouletteApp({ rng: () => 1 });
    const { engine } = mounted;
    clickButton('btn-saved-bets');
    expect(getEl('saved-bets-list', HTMLElement).textContent).toBe('Lucky$15Delete');
    document.querySelector<HTMLButtonElement>('.saved-bets-place')!.click();
    expect(engine.bets.map((bet) => [bet.hotspotId, bet.stake])).toEqual([
      ['red', 10],
      ['straight-17', 5],
    ]);
    expect(feedback()).toBe('$15 on Lucky');
    expect(getEl('saved-bets-dialog', HTMLDialogElement).open).toBe(false);
    clickButton('btn-undo');
    expect(engine.bets).toEqual([]);

    clickButton('btn-saved-bets');
    document.querySelector<HTMLButtonElement>('[aria-label="Delete Lucky"]')!.click();
    expect(document.querySelectorAll('.saved-bets-place')).toHaveLength(0);
  });

  it('ignores saved bets that cannot be read', () => {
    window.localStorage.setItem(
      'roulette-board:saved-bets',
      JSON.stringify([
        { name: 'Bad', variant: 'european', bets: [{ spot: 'red', stake: -5 }] },
        { name: 'Good', variant: 'european', bets: [{ spot: 'red', stake: 5 }] },
      ])
    );
    mounted = mountRouletteApp({ rng: () => 1 });
    clickButton('btn-saved-bets');
    expect(getEl('saved-bets-list', HTMLElement).textContent).toBe('Good$5Delete');
  });

  it('keeps every saved entry when the list is full', () => {
    const entry = { variant: 'european', bets: [{ spot: 'red', stake: 5 }] };
    const full = Array.from({ length: 12 }, (_, i) => ({ ...entry, name: `Bets ${i}` }));
    window.localStorage.setItem('roulette-board:saved-bets', JSON.stringify(full));
    mounted = mountRouletteApp({ rng: () => 1 });
    clickSpot('red');
    clickButton('btn-saved-bets');
    expect(getEl('btn-save-bets', HTMLButtonElement).disabled).toBe(true);
    getEl('saved-bets-form', HTMLFormElement).dispatchEvent(
      new Event('submit', { cancelable: true })
    );
    expect(document.querySelectorAll('.saved-bets-place')).toHaveLength(12);
  });

  it('applies and remembers the settings and the table limits', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    clickButton('btn-settings');
    setField('set-volume', '40', 'input');
    setField('set-speed', 'fast');
    setField('set-felt', 'blue');
    setField('set-limits', '25');
    clickButton('btn-close-settings');
    expect(mounted.engine.config).toMatchObject({ tableMin: 25, tableMax: 5000 });
    clickSpot('red');
    expect(feedback()).toBe('Minimum bet is $25');

    mounted.destroy();
    document.body.innerHTML = loadBodyFromIndexHtml();
    mounted = mountRouletteApp({ rng: () => 1 });
    const { engine } = mounted;
    expect(engine.config).toMatchObject({ tableMin: 25, tableMax: 5000 });
    clickButton('btn-settings');
    expect(getEl('set-volume', HTMLInputElement).value).toBe('40');
    expect(getEl('set-speed', HTMLSelectElement).value).toBe('fast');
    expect(getEl('set-felt', HTMLSelectElement).value).toBe('blue');
    clickButton('btn-close-settings');

    // Bots respect the minimum too
    document.querySelector<HTMLButtonElement>('.chip-btn[data-value="25"]')!.click();
    clickSpot('red');
    clickButton('btn-settings');
    expect(getEl('set-limits', HTMLSelectElement).disabled).toBe(true);
    clickButton('btn-close-settings');
    clickButton('btn-confirm');
    vi.advanceTimersByTime(800);
    expect(engine.bets.filter((bet) => bet.playerId === 'p2').map((bet) => bet.stake)).toEqual([
      25, 25,
    ]);
  });

  it('shows the played rounds in the statistics and clears them on the second click', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    const { engine } = mounted;
    applySetup(useOpenTable);
    const content = getEl('statistics-content', HTMLElement);
    clickButton('btn-statistics');
    expect(content.textContent).toBe('No rounds played yet.');
    clickButton('btn-close-statistics');
    clickSpot('red');
    clickButton('btn-spin');
    clickButton('btn-skip');
    waitFor(engine, 'BETTING_OPEN');
    clickButton('btn-statistics');
    expect(content.querySelector('.figures')?.textContent).toBe(
      'Profit+$5Rounds1Total Bet$5Biggest Win$5'
    );
    expect(content.querySelector('tbody')?.textContent).toBe('32$5+$5');
    clickButton('btn-clear-statistics');
    expect(content.querySelectorAll('tbody tr')).toHaveLength(1);
    clickButton('btn-clear-statistics');
    expect(content.textContent).toBe('No rounds played yet.');
  });

  it('opens the guide only on the first visit, with the odds of the current wheel', () => {
    window.localStorage.removeItem('roulette-board:guide-seen');
    mounted = mountRouletteApp({ rng: () => 1 });
    const isOpen = () => getEl('guide-dialog', HTMLDialogElement).open;
    expect(isOpen()).toBe(true);
    expect(getEl('guide-odds', HTMLElement).firstElementChild?.textContent).toBe(
      'One number35 to 12.7%'
    );
    clickButton('btn-close-guide');

    mounted.destroy();
    document.body.innerHTML = loadBodyFromIndexHtml();
    mounted = mountRouletteApp({ rng: () => 1 });
    expect(isOpen()).toBe(false);
    applySetup(() => {
      getEl('cfg-variant', HTMLSelectElement).value = 'american';
    });
    clickButton('btn-guide');
    expect(getEl('guide-edge', HTMLElement).textContent).toContain('5.3%');
  });

  it('keeps a bet in prison for the next spin, and does not lose it on a reload', () => {
    const pockets = [0, 1];
    mounted = mountRouletteApp({ rng: () => pockets.shift() ?? 0 });
    const { engine } = mounted;
    applySetup(() => {
      useOpenTable();
      getEl('cfg-zero-rule', HTMLSelectElement).value = 'enPrison';
      document.querySelector<HTMLButtonElement>('#seat-count-control [data-count="1"]')!.click();
    });
    clickSpot('red');
    clickButton('btn-spin');
    clickButton('btn-skip');
    waitFor(engine, 'BETTING_OPEN');
    expect(feedback()).toBe('Player 1 has $5 in prison');
    expect(shownBalance()).toBe('$995');
    expect(getEl('btn-undo', HTMLButtonElement).disabled).toBe(true);
    const saved = JSON.parse(window.localStorage.getItem('roulette-board:table') ?? '');
    expect(saved).toMatchObject({ zeroRule: 'enPrison', players: [{ balance: 1000 }] });

    clickButton('btn-spin');
    clickButton('btn-skip');
    waitFor(engine, 'BETTING_OPEN');
    expect(feedback()).toBe('Player 1 broke even');
    expect(shownBalance()).toBe('$1,000');
  });

  it('still reads tables that were saved with the old La Partage switch', () => {
    window.localStorage.setItem(
      'roulette-board:table',
      JSON.stringify({ laPartage: true, players: [{ name: 'A', isBot: false, balance: 10 }] })
    );
    mounted = mountRouletteApp({ rng: () => 1 });
    expect(mounted.engine.config.zeroRule).toBe('laPartage');
  });

  it('announces the lucky numbers after the bets and remembers the mode', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    const { engine } = mounted;
    applySetup(() => {
      useOpenTable();
      getEl('cfg-lucky-numbers', HTMLInputElement).checked = true;
    });
    expect(getEl('table-rules-summary', HTMLElement).textContent).toContain('Lucky Numbers');
    clickSpot('straight-32');
    expect(engine.bets[0].payoutRatio).toBe(29);
    clickButton('btn-spin');
    expect(engine.luckyNumbers).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(feedback()).toBe('Lucky: 32 pays 50 to 1, 15 pays 50 to 1');
    clickButton('btn-skip');
    waitFor(engine, 'BETTING_OPEN');
    expect(engine.players[0].balance).toBe(1250);
    const saved = JSON.parse(window.localStorage.getItem('roulette-board:table') ?? '');
    expect(saved.luckyNumbers).toBe(true);
  });

  it('plays a challenge, continues it after a reload, and starts it again', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    applySetup(() => {
      useOpenTable();
      document.querySelector<HTMLButtonElement>('#seat-count-control [data-count="1"]')!.click();
      setField('cfg-match', 'double');
    });
    const playRound = (id: string) => {
      clickSpot(id);
      clickButton('btn-spin');
      clickButton('btn-skip');
      waitFor(mounted!.engine, 'BETTING_OPEN');
    };
    const dialog = getEl('match-dialog', HTMLDialogElement);
    playRound('red');
    expect(dialog.open).toBe(false);

    mounted.destroy();
    mounted = mountRouletteApp({ rng: () => 1 });
    expect(JSON.parse(window.localStorage.getItem('roulette-board:match') ?? '')).toEqual({
      id: 'double',
      spinsPlayed: 1,
    });
    for (let i = 0; i < 6; i += 1) playRound('straight-32');
    expect(dialog.open).toBe(true);
    expect(getEl('match-title', HTMLElement).textContent).toBe('Goal Reached');
    expect(getEl('match-text', HTMLElement).textContent).toBe('Player 1 has $2,055 after 7 spins.');

    clickButton('btn-match-again');
    expect(dialog.open).toBe(false);
    expect(shownBalance()).toBe('$1,000');
    playRound('red');
    expect(shownBalance()).toBe('$1,005');
  });

  it('goes back to free play and keeps the balance after a challenge', () => {
    window.localStorage.setItem(
      'roulette-board:table',
      JSON.stringify({ players: [{ name: 'A', isBot: false, balance: 1300 }] })
    );
    window.localStorage.setItem(
      'roulette-board:match',
      JSON.stringify({ id: 'double', spinsPlayed: 20 })
    );
    mounted = mountRouletteApp({ rng: () => 1 });
    expect(getEl('match-title', HTMLElement).textContent).toBe('Goal Not Reached');
    clickButton('btn-close-match');
    expect(shownBalance()).toBe('$1,300');
    clickButton('btn-setup');
    expect(getEl('cfg-match', HTMLSelectElement).value).toBe('');
    expect(window.localStorage.getItem('roulette-board:match')).toBe('null');
  });

  it('remembers the style of a bot, which speaks only after a win', () => {
    mounted = mountRouletteApp({ rng: () => 1 });
    applySetup(() => {
      useOpenTable();
      const [, role] = document.querySelectorAll<HTMLSelectElement>('#player-config-list select');
      role.value = 'martingale';
      role.dispatchEvent(new Event('change'));
    });
    vi.advanceTimersByTime(1000);
    expect(mounted.engine.bets.map((bet) => [bet.type, bet.stake])).toEqual([['red', 10]]);
    expect(document.querySelector('.seat-remark')).toBeNull();
    clickButton('btn-spin');
    clickButton('btn-skip');
    waitFor(mounted.engine, 'SWEEP_AND_PAYOUT');
    expect(document.querySelector('.seat-remark')?.textContent).toBe('Red, as planned.');
    waitFor(mounted.engine, 'BETTING_OPEN');
    expect(document.querySelector('.seat-remark')).toBeNull();

    mounted.destroy();
    mounted = mountRouletteApp({ rng: () => 1 });
    expect(mounted.engine.players[1].botStyle).toBe('martingale');
  });

  it('fills the table for a tournament and gives everyone the same balance', () => {
    window.localStorage.setItem(
      'roulette-board:table',
      JSON.stringify({ players: [{ name: 'A', isBot: false, balance: 7000 }] })
    );
    mounted = mountRouletteApp({ rng: () => 1 });
    applySetup(() => {
      setField('cfg-match', 'tournament');
      const one = document.querySelector<HTMLButtonElement>(
        '#seat-count-control [data-count="1"]'
      )!;
      expect(one.disabled).toBe(true);
    });
    expect(mounted.engine.players.map((p) => [p.balance, p.isBot])).toEqual([
      [1000, false],
      [1000, true],
      [1000, true],
      [1000, true],
    ]);
  });

  const openOnlineTable = () => {
    LocalSocket.reset();
    window.sessionStorage.clear();
    vi.stubGlobal('WebSocket', LocalSocket);
    mounted = mountRouletteApp({ rng: () => 0 });
    clickButton('btn-setup');
    clickButton('btn-play-online');
    getEl('online-name', HTMLInputElement).value = 'Ann';
    clickButton('btn-create-table');
    vi.advanceTimersByTime(20);
    expect(getEl('online-table-code', HTMLElement).textContent).toBe('ABCDE');
    clickButton('btn-close-online');
    return mounted;
  };

  describe('at an online table', () => {
    it('replaces the local table and gives it back', () => {
      const { engine } = openOnlineTable();
      const localTable = window.localStorage.getItem('roulette-board:table');
      expect(seatTexts()).toHaveLength(1);
      expect(seatTexts()[0]).toContain('Ann');
      expect(getEl('btn-setup', HTMLButtonElement).hidden).toBe(true);
      joinAsBen();
      expect(seatTexts()[1]).toContain('Ben');

      clickSpot('red');
      clickButton('btn-online-table');
      clickButton('btn-leave-table');
      expect(engine.players.map((p) => p.name)).toEqual(['Player 1', 'House Bot']);
      expect(shownBalance()).toBe('$1,000');
      expect(feedback()).toBe('You are back at your own table.');
      expect(window.localStorage.getItem('roulette-board:table')).toBe(localTable);
      expect(window.sessionStorage.length).toBe(0);
    });

    it('places every kind of bet as the server sees it', () => {
      const { engine } = openOnlineTable();
      const areEqual = () => {
        const { bets, players } = LocalSocket.room!.toJSON().table;
        expect(engine.bets).toEqual(bets);
        expect(shownBalance()).toBe(formatMoney(players[0].balance));
      };
      clickSpot('red');
      clickSpot('dozen-1');
      areEqual();
      clickButton('btn-double');
      areEqual();
      clickButton('btn-undo');
      areEqual();
      clickButton('btn-racetrack');
      pickOnTrack('Voisins');
      areEqual();
      expect(engine.bets.length).toBeGreaterThan(8);
      clickButton('btn-undo-racetrack');
      areEqual();
      expect(engine.bets).toHaveLength(3);
      clickButton('btn-clear');
      areEqual();
      expect(engine.bets).toHaveLength(0);
    });

    it('shows the spin of the server and then opens the next round', () => {
      const { engine } = openOnlineTable();
      clickSpot('red');
      vi.advanceTimersByTime(3000);
      expect(engine.roundState).toBe('BETTING_OPEN');
      clickButton('btn-confirm');
      expect(engine.roundState).toBe('SPIN_INITIATED');
      waitFor(engine, 'DOLLY_PLACEMENT');
      // The local generator would draw 0
      expect(engine.winningPocket).toBe(32);
      waitFor(engine, 'BETTING_OPEN');
      expect(shownBalance()).toBe('$1,005');
      expect(feedback()).toBe('Ann won $5');
      expect(engine.history).toHaveLength(1);
      clickButton('btn-rebet');
      expect(engine.getOpenStake('p1')).toBe(5);
    });

    it('spins after the countdown of the server, and catches up when it is late', () => {
      const { engine } = openOnlineTable();
      joinAsBen();
      clickSpot('red');
      vi.advanceTimersByTime(BETTING_SECONDS * 1000);
      expect(engine.roundState).toBe('BETTING_OPEN');
      LocalSocket.room!.tick();
      expect(engine.roundState).toBe('SPIN_INITIATED');
      vi.advanceTimersByTime(1000);
      // The next round starts although this screen is still in the middle of the spin
      vi.setSystemTime(Date.now() + 60_000);
      LocalSocket.room!.tick();
      expect(engine.roundState).toBe('BETTING_OPEN');
      expect(shownBalance()).toBe('$1,005');
      vi.advanceTimersByTime(FULL_ROUND);
      expect(engine.roundState).toBe('BETTING_OPEN');
    });

    it('shows reactions for a moment', () => {
      openOnlineTable();
      clickButton('btn-react');
      document.querySelector<HTMLButtonElement>('#reaction-menu button')!.click();
      expect(getEl('reaction-menu', HTMLElement).hidden).toBe(true);
      expect(document.querySelector('.seat-remark')?.textContent).toBe('Good luck!');
      vi.advanceTimersByTime(4000);
      expect(document.querySelector('.seat-remark')).toBeNull();
    });

    it('comes back to its seat after a lost connection and after a reload', () => {
      const { engine } = openOnlineTable();
      clickSpot('red');
      LocalSocket.isServerUp = false;
      LocalSocket.sockets.get('p1')!.drop();
      expect(getEl('btn-confirm', HTMLButtonElement).disabled).toBe(true);
      clickSpot('black');
      expect(engine.bets).toHaveLength(1);
      vi.advanceTimersByTime(2000);
      LocalSocket.isServerUp = true;
      vi.advanceTimersByTime(5000);
      expect(engine.roundState).toBe('BETTING_OPEN');
      expect(shownBalance()).toBe('$995');

      mounted!.destroy();
      mounted = mountRouletteApp({ rng: () => 0 });
      expect(getEl('online-dialog', HTMLDialogElement).open).toBe(true);
      vi.advanceTimersByTime(20);
      expect(getEl('online-dialog', HTMLDialogElement).open).toBe(false);
      expect(seatTexts()).toHaveLength(1);
      expect(shownBalance()).toBe('$995');
    });

    it('goes back to the local table when the connection stays lost', () => {
      const { engine } = openOnlineTable();
      LocalSocket.isServerUp = false;
      LocalSocket.sockets.get('p1')!.drop();
      vi.advanceTimersByTime(120_000);
      expect(engine.players[1].name).toBe('House Bot');
      expect(getEl('online-status', HTMLElement).textContent).toContain('was lost');
    });

    it('says why a table cannot be joined and keeps the local table', () => {
      LocalSocket.reset();
      window.sessionStorage.clear();
      vi.stubGlobal('WebSocket', LocalSocket);
      mounted = mountRouletteApp({ rng: () => 0 });
      clickButton('btn-setup');
      clickButton('btn-play-online');
      const submit = () =>
        getEl('online-form', HTMLFormElement).dispatchEvent(
          new Event('submit', { cancelable: true })
        );
      const status = () => getEl('online-status', HTMLElement).textContent;
      getEl('online-code', HTMLInputElement).value = 'nope';
      submit();
      expect(status()).toContain('five letters');
      getEl('online-code', HTMLInputElement).value = 'abcde';
      submit();
      vi.advanceTimersByTime(20);
      expect(status()).toBe('There is no table with this code.');
      expect(getEl('btn-join-table', HTMLButtonElement).disabled).toBe(false);
      expect(mounted.engine.players[1].name).toBe('House Bot');
    });
  });
});
