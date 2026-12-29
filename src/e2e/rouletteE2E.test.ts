// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { mountRouletteApp, type MountedRouletteApp } from '../app';
import { buildCanvasHotspots, TABLE_METRICS } from '../canvas/tableGeometry';
import { AMERICAN_WHEEL_SEQUENCE, EUROPEAN_WHEEL_SEQUENCE } from '../engine/rouletteEngine';

const NOOP = () => {};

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

function createTrackingCanvasContext(): Record<string, unknown> {
  const gradientStub = { addColorStop: NOOP };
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

describe('Roulette End-to-End Multi-Round User Journeys', () => {
  let mounted: MountedRouletteApp | null = null;
  let originalGetContextDescriptor: PropertyDescriptor | undefined;
  let originalGetBoundingClientRectDescriptor: PropertyDescriptor | undefined;
  let rafCallback: ((time: number) => void) | null = null;
  let rafCounter = 0;

  // Scaled viewport (half size of logical 1400x600 canvas) to verify responsive coordinate mapping end-to-end
  const CSS_SCALE = 0.5;

  function stepRenderFrames(count = 3): void {
    for (let i = 0; i < count; i += 1) {
      if (rafCallback) {
        const cb = rafCallback;
        rafCallback = null;
        cb(performance.now() + 16 * (i + 1));
      }
    }
  }

  function clickLogicalCanvasPoint(canvas: HTMLCanvasElement, lx: number, ly: number): void {
    const clientX = lx * CSS_SCALE;
    const clientY = ly * CSS_SCALE;
    canvas.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY, bubbles: true }));
    stepRenderFrames(1);
    canvas.dispatchEvent(new MouseEvent('click', { clientX, clientY, bubbles: true }));
    stepRenderFrames(1);
  }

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

    const stubCtx = createTrackingCanvasContext();
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: (contextId: string) => (contextId === '2d' ? stubCtx : null),
    });

    Object.defineProperty(HTMLCanvasElement.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        left: 0,
        top: 0,
        right: TABLE_METRICS.canvasW * CSS_SCALE,
        bottom: TABLE_METRICS.canvasH * CSS_SCALE,
        width: TABLE_METRICS.canvasW * CSS_SCALE,
        height: TABLE_METRICS.canvasH * CSS_SCALE,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => {
      rafCallback = cb;
      rafCounter += 1;
      return rafCounter;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      rafCallback = null;
    });
  });

  afterEach(() => {
    mounted?.destroy();
    mounted = null;
    rafCallback = null;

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

  it('plays multi-round E2E session: European La Partage on 0 -> American Simultaneous 3-seat with 00 -> Bankroll Reset', () => {
    // Queue deterministic outcomes:
    // Spin 1 (European): index 0 -> pocket 0 (Green)
    // Spin 2 (American): index of '00' in AMERICAN_WHEEL_SEQUENCE (19) -> pocket '00' (Green)
    const outcomes = [EUROPEAN_WHEEL_SEQUENCE.indexOf(0), AMERICAN_WHEEL_SEQUENCE.indexOf('00')];
    let drawCall = 0;

    mounted = mountRouletteApp({
      rng: () => {
        const idx = outcomes[drawCall] ?? 0;
        drawCall += 1;
        return idx;
      },
    });

    const canvas = getEl('roulette-canvas', HTMLCanvasElement);

    // 1. Verify sound toggle works end-to-end
    const soundBtn = getEl('btn-sound', HTMLButtonElement);
    expect(soundBtn.textContent).toBe('Sound On');
    soundBtn.click();
    expect(soundBtn.textContent).toBe('Muted');

    // 2. Enable La Partage and switch seat 2 to Human in Table Setup so both seats are user-controlled
    getEl('btn-setup', HTMLButtonElement).click();
    const laPartageCheckbox = getEl('cfg-la-partage', HTMLInputElement);
    laPartageCheckbox.checked = true;

    const roleSelects = document.querySelectorAll<HTMLSelectElement>('#player-config-list select');
    roleSelects[1].value = 'human';
    roleSelects[1].dispatchEvent(new Event('change'));

    getEl('setup-form', HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    expect(getEl('table-rules-summary', HTMLElement).textContent).toContain('La Partage');

    // 3. Round 1 (European Sequential): Player 1 places $5 Straight 17 + $10 Red + $1 Black (right-click undoes $1 Black)
    const euHotspots = buildCanvasHotspots('european');
    const straight17 = euHotspots.find((h) => h.def.id === 'straight-17')!;
    const redBetEu = euHotspots.find((h) => h.def.id === 'red')!;
    const blackBetEu = euHotspots.find((h) => h.def.id === 'black')!;

    document.querySelector<HTMLButtonElement>('.chip-btn[data-value="5"]')!.click();
    clickLogicalCanvasPoint(canvas, straight17.x, straight17.y);
    clickLogicalCanvasPoint(canvas, redBetEu.x, redBetEu.y);
    clickLogicalCanvasPoint(canvas, redBetEu.x, redBetEu.y); // $10 total on Red

    document.querySelector<HTMLButtonElement>('.chip-btn[data-value="1"]')!.click();
    clickLogicalCanvasPoint(canvas, blackBetEu.x, blackBetEu.y);

    // Right-click canvas hotspot triggers Undo of the $1 Black bet
    canvas.dispatchEvent(
      new MouseEvent('contextmenu', {
        clientX: blackBetEu.x * CSS_SCALE,
        clientY: blackBetEu.y * CSS_SCALE,
        bubbles: true,
        cancelable: true,
      })
    );
    expect(mounted.engine.getPlayerActiveStake('p1')).toBe(15);

    // Player 1 confirms -> Player 2 confirms with $0 -> wheel spins on pocket 0
    getEl('btn-confirm', HTMLButtonElement).click();
    getEl('btn-confirm', HTMLButtonElement).click();

    // Advance spin while ticking canvas animation frames across every state
    for (let t = 0; t < 50; t += 1) {
      vi.advanceTimersByTime(500);
      stepRenderFrames(2);
    }

    // Round 1 result: pocket 0! Straight 17 ($5) loses; Red ($10) gets 50% La Partage refund ($5 returned).
    // Net balance for Player 1: 1000 - 15 + 5 = $990
    expect(mounted.engine.roundState).toBe('BETTING_OPEN');
    expect(mounted.engine.history).toHaveLength(1);
    expect(mounted.engine.history[0].pocket).toBe(0);
    expect(mounted.engine.players[0].balance).toBe(990);
    expect(document.querySelectorAll('#seats-strip .seat-card')[0].textContent).toContain('$990');

    // 4. Reconfigure to American Simultaneous 3-Seat Table
    getEl('btn-setup', HTMLButtonElement).click();
    const variantSelect = getEl('cfg-variant', HTMLSelectElement);
    variantSelect.value = 'american';
    variantSelect.dispatchEvent(new Event('change'));
    // Note: La Partage checkbox automatically disables and unchecks for American
    expect(laPartageCheckbox.disabled).toBe(true);
    expect(laPartageCheckbox.checked).toBe(false);

    const modeSelect = getEl('cfg-turn-mode', HTMLSelectElement);
    modeSelect.value = 'simultaneous';

    document
      .querySelector<HTMLButtonElement>('#seat-count-control .seg-btn[data-count="3"]')!
      .click();
    // Make Seat 3 human as well for deterministic E2E seat selection
    const updatedRoles = document.querySelectorAll<HTMLSelectElement>('#player-config-list select');
    updatedRoles[2].value = 'human';
    updatedRoles[2].dispatchEvent(new Event('change'));

    getEl('setup-form', HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    expect(mounted.engine.config.laPartage).toBe(false);
    expect(mounted.engine.players).toHaveLength(3);

    // 5. Round 2 (American Simultaneous):
    // Player 1 places $25 Top Line Basket (0-00-1-2-3, pays 6:1)
    const usHotspots = buildCanvasHotspots('american');
    const basket = usHotspots.find((h) => h.def.id === 'basket-0-00-1-2-3')!;
    const redBetUs = usHotspots.find((h) => h.def.id === 'red')!;
    const straight00 = usHotspots.find((h) => h.def.id === 'straight-00')!;

    document.querySelector<HTMLButtonElement>('.chip-btn[data-value="25"]')!.click();
    clickLogicalCanvasPoint(canvas, basket.x, basket.y);

    // Switch seat control to Player 2 via seat card click in Simultaneous mode
    const seatCards = document.querySelectorAll<HTMLElement>('#seats-strip .seat-card');
    seatCards[1].click();
    expect(mounted.engine.activePlayer.id).toBe('p2');

    // Player 2 bets $5 on Straight 00 (35:1) and $25 on Red (1:1)
    document.querySelector<HTMLButtonElement>('.chip-btn[data-value="5"]')!.click();
    clickLogicalCanvasPoint(canvas, straight00.x, straight00.y);
    document.querySelector<HTMLButtonElement>('.chip-btn[data-value="25"]')!.click();
    clickLogicalCanvasPoint(canvas, redBetUs.x, redBetUs.y);

    // Spin Wheel -> settles on '00'
    getEl('btn-spin', HTMLButtonElement).click();
    for (let t = 0; t < 50; t += 1) {
      vi.advanceTimersByTime(500);
      stepRenderFrames(2);
    }

    expect(mounted.engine.history).toHaveLength(2);
    expect(mounted.engine.history[0].pocket).toBe('00');
    expect(mounted.engine.history[1].pocket).toBe(0);

    // Player 1: 990 - 25 + 25*(1+6) = 990 - 25 + 175 = $1,140
    expect(mounted.engine.players[0].balance).toBe(1140);
    // Player 2: 1000 - 30 + 5*(1+35) = 970 + 180 = $1,150 (Red $25 loses with no La Partage)
    expect(mounted.engine.players[1].balance).toBe(1150);
    // Player 3: untouched $1,000
    expect(mounted.engine.players[2].balance).toBe(1000);

    // 6. Reset Bankrolls via Setup Modal
    getEl('btn-setup', HTMLButtonElement).click();
    getEl('btn-reset-bankrolls', HTMLButtonElement).click();
    getEl('setup-form', HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));

    expect(mounted.engine.players.map((p) => p.balance)).toEqual([1000, 1000, 1000]);
  });
});
