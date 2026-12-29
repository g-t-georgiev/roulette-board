import {
  getHotAndColdPockets,
  getPayoutRatio,
  getPocketColor,
  getWheelSequence,
  type Bet,
  type Player,
  type PocketValue,
  type RoundHistoryEntry,
  type RoundSettlementSummary,
  type RoundState,
  type WheelVariant,
} from '../engine/rouletteEngine';
import { type Wheel } from '../wheel/wheel';
import { WHEEL_SHAPE, type BallHit } from '../wheel/wheelPhysics';
import { type LuckyNumber } from '../engine/luckyNumbers';
import { formatProfit } from '../format';
import { type Felt } from '../game/settings';
import { buildStacks, type ChipStack } from './chipStacks';
import {
  COLLECT_SECONDS,
  easeInOut,
  getPaidChipPoint,
  getRakeDistance,
  getRakedPoint,
  getSeatPoint,
  planSettlement,
  STROKE_SECONDS,
  TRAY,
  PAYOUT_SECONDS,
  type Payout,
  type RakeStroke,
  type SettlementPlan,
} from './settlement';
import {
  buildCanvasHotspots,
  clientToTablePoint,
  findNextHotspot,
  getPocketCellRect,
  hitTestHotspots,
  TABLE_METRICS,
  type CanvasHotspot,
  type Direction,
} from './tableGeometry';

export interface RendererSnapshot {
  variant: WheelVariant;
  roundState: RoundState;
  bets: readonly Bet[];
  players: readonly Player[];
  activePlayer: Player;
  selectedChipValue: number;
  winningPocket: PocketValue | null;
  luckyNumbers: readonly LuckyNumber[];
  hasLuckyNumbers: boolean;
  lastSettlement: RoundSettlementSummary | null;
  history: readonly RoundHistoryEntry[];
  announcement: string;
  /** The spin of a challenge or a tournament. Empty in free play. */
  matchStatus: string;
}

export interface CanvasCallbacks {
  onHotspotClick: (hotspot: CanvasHotspot) => void;
  onHotspotRightClick: (hotspot: CanvasHotspot) => void;
  /** The keyboard moved to another bet spot. */
  onHotspotFocus: (hotspot: CanvasHotspot) => void;
  /** The ball hit a deflector or a wall between two pockets. */
  onBallHit?: (hit: BallHit) => void;
  /** Called on every frame with the turns per second of the rolling ball, or 0. */
  onBallRoll?: (speed: number) => void;
  /** The croupier moved this many chips. */
  onChipsMoved?: (count: number) => void;
}

const ARROW_KEYS: Readonly<Record<string, Direction>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

/**
 * A real 39 mm chip is about half as wide as a number cell, which is a radius of 15 here.
 * These are a third larger, so that their numbers stay readable on a phone.
 */
const CHIP_RADIUS = 20;
/** Height of one chip in a stack, seen from the player. */
const STACK_STEP = 4;
const MAX_VISIBLE_CHIPS = 6;
/** How long a new bet takes from the player to its spot. */
const PLACE_SECONDS = 0.28;
const RAKE_HALF_WIDTH = 78;

/** How far the camera moves in on the wheel, and where the wheel is on the canvas then. */
const CLOSE_UP = { zoom: 1.65, x: 400, y: 300 };
/** Seconds before the ball drops at which the camera starts to move in. */
const CLOSE_UP_LEAD = 1.2;

/** Spins needed before the hot and cold numbers mean anything. */
const MIN_SPINS_FOR_STATS = 10;

/** From the middle of the table to its edge. */
const FELT_COLORS: Record<Felt, readonly [string, string, string]> = {
  green: ['#146c43', '#0f5132', '#093822'],
  blue: ['#1f5490', '#163d6b', '#0c2545'],
  burgundy: ['#7a2138', '#5a1628', '#380b17'],
};

interface BallTrailPoint {
  x: number;
  y: number;
}

export class RouletteCanvasRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: CanvasCallbacks;
  private getSnapshot: () => RendererSnapshot;

  private hotspots: CanvasHotspot[] = [];
  private cachedVariant: WheelVariant | null = null;
  private feltPatternCanvas: HTMLCanvasElement | null = null;

  private hoveredHotspot: CanvasHotspot | null = null;
  private pointerPos: { x: number; y: number } | null = null;

  // Animation state
  private rafId: number | null = null;
  private lastFrameTime = 0;

  private ballTrail: BallTrailPoint[] = [];
  /** Set while the player turns the wheel by hand. */
  private wheelGrab: { angle: number; time: number; speed: number } | null = null;

  // Dolly progress (0..1)
  private dollyDropProgress = 0;
  private settlement: { plan: SettlementPlan; time: number } | null = null;
  /** Seconds since each bet was placed. */
  private readonly betAges = new Map<string, number>();
  private pulseClock = 0;
  /** 0 shows the whole table, 1 the wheel. */
  private closeUp = 0;
  /** 0 to 1 while the winning number pops up on the wheel. */
  private resultPop = 0;
  /** Keeps the camera still. */
  public reduceMotion = false;
  public felt: Felt = 'green';

  constructor(
    canvas: HTMLCanvasElement,
    private readonly wheel: Wheel,
    getSnapshot: () => RendererSnapshot,
    callbacks: CanvasCallbacks
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.getSnapshot = getSnapshot;
    this.callbacks = callbacks;

    this.buildFeltGrainPattern();
    this.bindEvents();
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
      this.lastFrameTime = now;
      this.update(dt);
      this.draw();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindEvents();
  }

  /** Starts to move the chips after a spin. */
  public startSettlement(): SettlementPlan {
    const { lastSettlement, players, variant } = this.getSnapshot();
    this.ensureHotspots(variant);
    const plan = planSettlement(lastSettlement?.results ?? [], this.hotspots, players);
    this.settlement = { plan, time: 0 };
    return plan;
  }

  private buildFeltGrainPattern(): void {
    const pCanvas = document.createElement('canvas');
    pCanvas.width = 64;
    pCanvas.height = 64;
    const pCtx = pCanvas.getContext('2d');
    if (!pCtx) return;

    pCtx.clearRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 2) {
      for (let x = 0; x < 64; x += 2) {
        const alpha = ((x * 13 + y * 29) % 17) / 480;
        pCtx.fillStyle =
          (x + y) % 4 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.4})`;
        pCtx.fillRect(x, y, 2, 2);
      }
    }
    this.feltPatternCanvas = pCanvas;
  }

  private toLogicalCoords(clientX: number, clientY: number): { x: number; y: number } {
    return clientToTablePoint(clientX, clientY, this.canvas.getBoundingClientRect());
  }

  /** Angle of a point around the wheel center, or null outside of the wheel. */
  private getWheelAngle(point: { x: number; y: number }): number | null {
    const { wheelCenter, wheelOuterR } = TABLE_METRICS;
    const dx = point.x - wheelCenter.x;
    const dy = point.y - wheelCenter.y;
    return Math.hypot(dx, dy) <= wheelOuterR ? Math.atan2(dy, dx) : null;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.getSnapshot().roundState !== 'BETTING_OPEN') return;
    const angle = this.getWheelAngle(this.toLogicalCoords(e.clientX, e.clientY));
    if (angle === null) return;
    this.wheelGrab = { angle, time: e.timeStamp, speed: 0 };
    this.wheel.turnBy(0);
    this.canvas.setPointerCapture?.(e.pointerId);
  };

  private dragWheel(grab: NonNullable<typeof this.wheelGrab>, e: PointerEvent): void {
    const { wheelCenter } = TABLE_METRICS;
    const pos = this.toLogicalCoords(e.clientX, e.clientY);
    const angle = Math.atan2(pos.y - wheelCenter.y, pos.x - wheelCenter.x);
    const turned = Math.atan2(Math.sin(angle - grab.angle), Math.cos(angle - grab.angle));
    const seconds = Math.max(0.001, (e.timeStamp - grab.time) / 1000);
    this.wheel.turnBy(turned);
    this.wheelGrab = {
      angle,
      time: e.timeStamp,
      speed: grab.speed * 0.4 + (turned / seconds) * 0.6,
    };
  }

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.wheelGrab) return;
    // Holding still before letting go stops the wheel
    const isFlick = e.timeStamp - this.wheelGrab.time < 80;
    this.wheel.release(isFlick ? this.wheelGrab.speed : 0.01);
    this.wheelGrab = null;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.wheelGrab) {
      this.dragWheel(this.wheelGrab, e);
      return;
    }
    const pos = this.toLogicalCoords(e.clientX, e.clientY);
    this.pointerPos = pos;
    const snap = this.getSnapshot();
    this.ensureHotspots(snap.variant);

    if (snap.roundState === 'BETTING_OPEN') {
      this.hoveredHotspot = hitTestHotspots(pos.x, pos.y, this.hotspots);
      const isOverWheel = this.getWheelAngle(pos) !== null;
      this.canvas.style.cursor = this.hoveredHotspot ? 'pointer' : isOverWheel ? 'grab' : 'default';
    } else {
      this.hoveredHotspot = null;
      this.canvas.style.cursor = 'default';
    }
  };

  private handlePointerLeave = (): void => {
    this.pointerPos = null;
    this.hoveredHotspot = null;
    this.canvas.style.cursor = 'default';
  };

  private handleClick = (e: MouseEvent): void => {
    const pos = this.toLogicalCoords(e.clientX, e.clientY);
    const snap = this.getSnapshot();
    if (snap.roundState !== 'BETTING_OPEN') return;
    this.ensureHotspots(snap.variant);
    const hit = hitTestHotspots(pos.x, pos.y, this.hotspots);
    if (hit) {
      this.callbacks.onHotspotClick(hit);
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    const pos = this.toLogicalCoords(e.clientX, e.clientY);
    const snap = this.getSnapshot();
    if (snap.roundState !== 'BETTING_OPEN') return;
    this.ensureHotspots(snap.variant);
    const hit = hitTestHotspots(pos.x, pos.y, this.hotspots);
    if (hit) {
      this.callbacks.onHotspotRightClick(hit);
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const snap = this.getSnapshot();
    if (snap.roundState !== 'BETTING_OPEN' || e.ctrlKey || e.metaKey || e.altKey) return;
    this.ensureHotspots(snap.variant);

    const direction = ARROW_KEYS[e.key];
    if (direction) {
      const next = this.hoveredHotspot
        ? findNextHotspot(this.hoveredHotspot, direction, this.hotspots)
        : this.hotspots.find((h) => h.def.id === 'straight-1');
      if (next) {
        this.hoveredHotspot = next;
        this.pointerPos = null;
        this.callbacks.onHotspotFocus(next);
      }
    } else if (this.hoveredHotspot && (e.key === 'Enter' || e.key === ' ')) {
      this.callbacks.onHotspotClick(this.hoveredHotspot);
    } else if (this.hoveredHotspot && (e.key === 'Backspace' || e.key === 'Delete')) {
      this.callbacks.onHotspotRightClick(this.hoveredHotspot);
    } else {
      return;
    }
    e.preventDefault();
  };

  private bindEvents(): void {
    this.canvas.addEventListener('keydown', this.handleKeyDown);
    this.canvas.addEventListener('blur', this.handlePointerLeave);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('click', this.handleClick);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  private unbindEvents(): void {
    this.canvas.removeEventListener('keydown', this.handleKeyDown);
    this.canvas.removeEventListener('blur', this.handlePointerLeave);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('click', this.handleClick);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
  }

  private ensureHotspots(variant: WheelVariant): void {
    if (this.cachedVariant !== variant) {
      this.cachedVariant = variant;
      this.hoveredHotspot = null;
      this.hotspots = buildCanvasHotspots(variant);
    }
  }

  private update(dt: number): void {
    const snap = this.getSnapshot();
    this.ensureHotspots(snap.variant);
    this.pulseClock += dt;

    for (const hit of this.wheel.advance()) this.callbacks.onBallHit?.(hit);
    this.callbacks.onBallRoll?.(this.wheel.rollingSpeed);
    if (this.wheel.ballState === 'flying') {
      this.recordTrailPoint();
    } else {
      this.ballTrail = [];
    }

    const hasResult =
      snap.roundState === 'DOLLY_PLACEMENT' || snap.roundState === 'SWEEP_AND_PAYOUT';
    this.dollyDropProgress = hasResult
      ? Math.min(1, this.dollyDropProgress + dt * 3.5)
      : Math.max(0, this.dollyDropProgress - dt * 4);
    const isLanding =
      snap.roundState === 'BALL_DROP_AND_SETTLE' ||
      (this.wheel.timeToDrop ?? Infinity) < CLOSE_UP_LEAD;
    const cameraStep = isLanding && !this.reduceMotion ? dt / 1.1 : -dt / 0.7;
    this.closeUp = Math.min(1, Math.max(0, this.closeUp + cameraStep));
    this.resultPop = this.isResultShown(snap) ? Math.min(1, this.resultPop + dt * 3) : 0;
    this.updateChips(snap, dt);
  }

  private updateChips(snap: RendererSnapshot, dt: number): void {
    const ids = new Set(snap.bets.map((bet) => bet.id));
    for (const id of this.betAges.keys()) if (!ids.has(id)) this.betAges.delete(id);
    for (const id of ids) this.betAges.set(id, (this.betAges.get(id) ?? 0) + dt);

    if (!this.settlement) return;
    if (snap.roundState !== 'SWEEP_AND_PAYOUT') {
      this.settlement = null;
      return;
    }
    const before = this.settlement.time;
    this.settlement.time += dt;
    for (const { time, chips } of this.settlement.plan.cues) {
      if (time > before && time <= this.settlement.time) this.callbacks.onChipsMoved?.(chips);
    }
  }

  private isResultShown(snap: RendererSnapshot): boolean {
    return this.wheel.ballState === 'resting' && snap.winningPocket !== null;
  }

  /** Where the ball is on the canvas. A ball in the air looks closer, so it moves up a little. */
  private getBallPoint(): BallTrailPoint {
    const { wheelCenter, wheelOuterR } = TABLE_METRICS;
    const r = this.wheel.ballR * wheelOuterR;
    return {
      x: wheelCenter.x + Math.cos(this.wheel.ballAngle) * r,
      y: wheelCenter.y + Math.sin(this.wheel.ballAngle) * r - this.wheel.ballZ * wheelOuterR * 0.6,
    };
  }

  private recordTrailPoint(): void {
    this.ballTrail.push(this.getBallPoint());
    if (this.ballTrail.length > 7) this.ballTrail.shift();
  }

  private draw(): void {
    const { canvasW, canvasH } = TABLE_METRICS;
    // Match the pixels on screen. A canvas that the browser has to shrink or stretch is blurry.
    const shownW = (this.canvas.clientWidth || canvasW) * (window.devicePixelRatio || 1);
    const targetW = Math.round(Math.min(shownW, canvasW * 2));
    const scale = targetW / canvasW;
    const targetH = Math.round(canvasH * scale);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(scale, scale);
    ctx.clearRect(0, 0, canvasW, canvasH);

    const snap = this.getSnapshot();

    this.applyCamera(ctx);
    this.drawTableSurface(ctx);
    this.drawHistoryMarquee(ctx, snap.history, snap.variant);
    this.drawCroupierStation(ctx, snap);
    this.drawWheel(ctx, snap.variant);
    this.drawResultBadge(ctx, snap);
    this.drawBettingFelt(ctx, snap);
    this.drawLuckyNumbers(ctx, snap);
    this.drawPlacedChips(ctx, snap);
    this.drawHoverOverlay(ctx, snap);
    this.drawDolly(ctx, snap);
    for (const stroke of this.settlement?.plan.strokes ?? []) {
      this.drawRake(ctx, stroke, this.settlement?.time ?? 0);
    }

    ctx.restore();
  }

  private applyCamera(ctx: CanvasRenderingContext2D): void {
    if (this.closeUp === 0) return;
    const { wheelCenter } = TABLE_METRICS;
    const ease = this.closeUp * this.closeUp * (3 - 2 * this.closeUp);
    const zoom = 1 + (CLOSE_UP.zoom - 1) * ease;
    ctx.translate(
      wheelCenter.x + (CLOSE_UP.x - wheelCenter.x) * ease,
      wheelCenter.y + (CLOSE_UP.y - wheelCenter.y) * ease
    );
    ctx.scale(zoom, zoom);
    ctx.translate(-wheelCenter.x, -wheelCenter.y);
  }

  /** Shows the winning number in the middle of the wheel. */
  private drawResultBadge(ctx: CanvasRenderingContext2D, snap: RendererSnapshot): void {
    if (snap.winningPocket === null || !this.isResultShown(snap)) return;
    const { wheelCenter, wheelOuterR } = TABLE_METRICS;
    const color = getPocketColor(snap.winningPocket);
    // Grows a little too far, then settles
    const pop = this.resultPop;
    const size = 1 + 2.7 * (pop - 1) ** 3 + 1.7 * (pop - 1) ** 2;

    ctx.save();
    ctx.translate(wheelCenter.x, wheelCenter.y);
    ctx.scale(size, size);
    ctx.beginPath();
    ctx.arc(0, 0, wheelOuterR * 0.36, 0, Math.PI * 2);
    ctx.fillStyle = color === 'red' ? '#c81e1e' : color === 'black' ? '#171717' : '#059669';
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 62px "Chronica Pro", ui-sans-serif, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(snap.winningPocket), 0, 3);
    ctx.restore();
  }

  private drawTableSurface(ctx: CanvasRenderingContext2D): void {
    const { canvasW, canvasH } = TABLE_METRICS;

    // Outer leather bumper
    ctx.fillStyle = '#120b08';
    this.roundRect(ctx, 2, 2, canvasW - 4, canvasH - 4, 34);
    ctx.fill();

    // Polished mahogany trim
    const woodGrad = ctx.createLinearGradient(0, 0, canvasW, canvasH);
    woodGrad.addColorStop(0, '#4f2714');
    woodGrad.addColorStop(0.5, '#33170b');
    woodGrad.addColorStop(1, '#4a2412');
    ctx.fillStyle = woodGrad;
    this.roundRect(ctx, 10, 10, canvasW - 20, canvasH - 20, 28);
    ctx.fill();

    // Subtle gold brass inlay line
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
    ctx.lineWidth = 1.5;
    this.roundRect(ctx, 18, 18, canvasW - 36, canvasH - 36, 22);
    ctx.stroke();

    // Baize green felt surface
    const feltGrad = ctx.createRadialGradient(
      canvasW * 0.56,
      canvasH * 0.5,
      80,
      canvasW * 0.56,
      canvasH * 0.5,
      canvasW * 0.68
    );
    const [light, middle, dark] = FELT_COLORS[this.felt];
    feltGrad.addColorStop(0, light);
    feltGrad.addColorStop(0.65, middle);
    feltGrad.addColorStop(1, dark);
    ctx.fillStyle = feltGrad;
    this.roundRect(ctx, 20, 20, canvasW - 40, canvasH - 40, 20);
    ctx.fill();

    // Subtle felt texture overlay
    if (this.feltPatternCanvas) {
      const pattern = ctx.createPattern(this.feltPatternCanvas, 'repeat');
      if (pattern) {
        ctx.fillStyle = pattern;
        this.roundRect(ctx, 20, 20, canvasW - 40, canvasH - 40, 20);
        ctx.fill();
      }
    }
  }

  private drawHistoryMarquee(
    ctx: CanvasRenderingContext2D,
    history: readonly RoundHistoryEntry[],
    variant: WheelVariant
  ): void {
    const r = TABLE_METRICS.marqueeRect;

    ctx.fillStyle = 'rgba(10, 14, 13, 0.86)';
    this.roundRect(ctx, r.x, r.y, r.w, r.h, 10);
    ctx.fill();

    ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
    ctx.lineWidth = 1.2;
    this.roundRect(ctx, r.x, r.y, r.w, r.h, 10);
    ctx.stroke();

    ctx.fillStyle = '#d4af37';
    ctx.font = '700 10px "Chronica Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LAST', r.x + r.w / 2, r.y + 18);

    const maxEntries = 10;
    const startY = r.y + 44;
    const stepY = 28;

    if (history.length === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.font = '500 11px monospace';
      ctx.fillText('—', r.x + r.w / 2, startY + 20);
      return;
    }

    history.slice(0, maxEntries).forEach((entry, idx) => {
      const cy = startY + idx * stepY;
      const cx = r.x + r.w / 2;
      this.drawPocketBadge(ctx, cx, cy, entry.pocket, idx === 0);
    });

    if (history.length < MIN_SPINS_FOR_STATS) return;
    const { hot, cold } = getHotAndColdPockets(history, variant, 2);
    for (const [label, pockets, labelY] of [
      ['HOT', hot, r.y + 330],
      ['COLD', cold, r.y + 378],
    ] as const) {
      if (pockets.length === 0) continue;
      ctx.fillStyle = '#d4af37';
      ctx.font = '700 10px "Chronica Pro", sans-serif';
      ctx.fillText(label, r.x + r.w / 2, labelY);
      const firstX = r.x + r.w / 2 - (pockets.length - 1) * 13;
      pockets.forEach((pocket, idx) => {
        this.drawPocketBadge(ctx, firstX + idx * 26, labelY + 21, pocket, false);
      });
    }
  }

  private drawPocketBadge(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    pocket: PocketValue,
    isLatest: boolean
  ): void {
    const color = getPocketColor(pocket);
    ctx.beginPath();
    ctx.arc(cx, cy, isLatest ? 14 : 12, 0, Math.PI * 2);
    ctx.fillStyle = color === 'red' ? '#c81e1e' : color === 'black' ? '#1a1a1a' : '#059669';
    ctx.fill();
    ctx.strokeStyle = isLatest ? '#facc15' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = isLatest ? 2 : 1;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 ${isLatest ? 13 : 11}px ui-monospace, monospace`;
    ctx.fillText(String(pocket), cx, cy + 0.5);
  }

  private drawCroupierStation(ctx: CanvasRenderingContext2D, snap: RendererSnapshot): void {
    const { croupierRect, chipFloatRect, dollyDock } = TABLE_METRICS;

    // Croupier recessed rail
    ctx.fillStyle = 'rgba(8, 28, 19, 0.72)';
    this.roundRect(ctx, croupierRect.x, croupierRect.y, croupierRect.w, croupierRect.h, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.32)';
    ctx.lineWidth = 1.2;
    this.roundRect(ctx, croupierRect.x, croupierRect.y, croupierRect.w, croupierRect.h, 12);
    ctx.stroke();

    // Chip Float Bank Tray
    ctx.fillStyle = '#181310';
    this.roundRect(ctx, chipFloatRect.x, chipFloatRect.y, chipFloatRect.w, chipFloatRect.h, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.4)';
    ctx.lineWidth = 1;
    this.roundRect(ctx, chipFloatRect.x, chipFloatRect.y, chipFloatRect.w, chipFloatRect.h, 8);
    ctx.stroke();

    const bankDenoms = [1, 5, 25, 100, 500];
    const rackSpacing = chipFloatRect.w / bankDenoms.length;
    bankDenoms.forEach((val, idx) => {
      const cx = chipFloatRect.x + rackSpacing * (idx + 0.5);
      const cy = chipFloatRect.y + chipFloatRect.h / 2;
      for (let stack = 0; stack < 3; stack++) {
        this.drawCasinoChip(ctx, cx, cy + 3 - stack * 3, CHIP_RADIUS, val, '#d4af37');
      }
    });

    // Dolly Dock
    ctx.beginPath();
    ctx.arc(dollyDock.x, dollyDock.y, 17, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Croupier Announcement Text
    const textX = dollyDock.x + 36;
    const textW = croupierRect.x + croupierRect.w - textX - 18;
    const centerY = croupierRect.y + croupierRect.h / 2;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const stateTag =
      snap.roundState === 'BETTING_OPEN'
        ? 'CROUPIER · BETTING OPEN'
        : snap.roundState === 'NO_MORE_BETS' ||
            snap.roundState === 'SPIN_INITIATED' ||
            snap.roundState === 'BALL_DROP_AND_SETTLE'
          ? 'CROUPIER · NO MORE BETS'
          : 'CROUPIER · PAYOUT';

    ctx.fillStyle =
      snap.roundState === 'BETTING_OPEN'
        ? '#86efac'
        : snap.roundState === 'DOLLY_PLACEMENT' || snap.roundState === 'SWEEP_AND_PAYOUT'
          ? '#fde047'
          : '#fca5a5';
    ctx.font = '700 11px ui-monospace, monospace';
    ctx.fillText(stateTag, textX, centerY - 15, textW);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 18px "Chronica Pro", sans-serif';
    ctx.fillText(snap.announcement, textX, centerY + 10, textW);

    ctx.textAlign = 'right';
    ctx.font = '700 16px "Chronica Pro", sans-serif';
    ctx.fillText(snap.matchStatus, textX + textW, centerY - 15);
  }

  private drawWheel(ctx: CanvasRenderingContext2D, variant: WheelVariant): void {
    const { wheelCenter, wheelOuterR } = TABLE_METRICS;
    const { x: cx, y: cy } = wheelCenter;

    // Drop shadow under wheel well
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx + 4, cy + 7, wheelOuterR + 8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fill();
    ctx.restore();

    // Outer mahogany bowl
    const bowlGrad = ctx.createRadialGradient(
      cx - 25,
      cy - 25,
      wheelOuterR * 0.3,
      cx,
      cy,
      wheelOuterR + 6
    );
    bowlGrad.addColorStop(0, '#69341b');
    bowlGrad.addColorStop(0.85, '#3b1b0d');
    bowlGrad.addColorStop(1, '#200d05');
    ctx.beginPath();
    ctx.arc(cx, cy, wheelOuterR + 6, 0, Math.PI * 2);
    ctx.fillStyle = bowlGrad;
    ctx.fill();

    // Outer brass rim
    ctx.beginPath();
    ctx.arc(cx, cy, wheelOuterR + 6, 0, Math.PI * 2);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Ball track & sloped apron
    const apronGrad = ctx.createRadialGradient(
      cx,
      cy,
      wheelOuterR * 0.65,
      cx,
      cy,
      wheelOuterR * 0.94
    );
    apronGrad.addColorStop(0, '#2a1208');
    apronGrad.addColorStop(0.65, '#4b2310');
    apronGrad.addColorStop(1, '#1d0b04');
    ctx.beginPath();
    ctx.arc(cx, cy, wheelOuterR * 0.94, 0, Math.PI * 2);
    ctx.fillStyle = apronGrad;
    ctx.fill();

    // Inner track brass ring
    ctx.beginPath();
    ctx.arc(cx, cy, wheelOuterR * 0.81, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 8 Metallic Diamond Deflectors along sloped apron
    const deflectorR = wheelOuterR * WHEEL_SHAPE.deflectorR;
    for (let i = 0; i < WHEEL_SHAPE.deflectorCount; i++) {
      const ang = (i * Math.PI) / 4;
      const dx = cx + Math.cos(ang) * deflectorR;
      const dy = cy + Math.sin(ang) * deflectorR;
      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(ang);
      ctx.beginPath();
      if (i % 2 === 0) {
        // Horizontal/vertical diamond
        ctx.moveTo(0, -6);
        ctx.lineTo(4, 0);
        ctx.lineTo(0, 6);
        ctx.lineTo(-4, 0);
      } else {
        // Radial elongated diamond
        ctx.moveTo(-6, 0);
        ctx.lineTo(0, -3.5);
        ctx.lineTo(6, 0);
        ctx.lineTo(0, 3.5);
      }
      ctx.closePath();
      ctx.fillStyle = '#eab308';
      ctx.fill();
      ctx.strokeStyle = '#713f12';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
    }

    // Spinning Rotor (Wheel Head)
    const seq = getWheelSequence(variant);
    const slice = (Math.PI * 2) / seq.length;
    const outerPocketR = wheelOuterR * WHEEL_SHAPE.headR;
    const numberBandInnerR = wheelOuterR * WHEEL_SHAPE.pocketOuterR;
    const innerPocketR = wheelOuterR * WHEEL_SHAPE.pocketInnerR;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.wheel.headAngle);

    seq.forEach((pocket, idx) => {
      const startA = idx * slice - slice / 2;
      const endA = startA + slice;
      const color = getPocketColor(pocket);
      const fill = color === 'red' ? '#c81e1e' : color === 'black' ? '#171717' : '#059669';

      // Outer number ring sector
      ctx.beginPath();
      ctx.arc(0, 0, outerPocketR, startA, endA);
      ctx.arc(0, 0, innerPocketR, endA, startA, true);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      // Inner pocket shadow ring
      ctx.beginPath();
      ctx.arc(0, 0, numberBandInnerR, startA, endA);
      ctx.arc(0, 0, innerPocketR, endA, startA, true);
      ctx.closePath();
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fill();

      // Metallic fret divider
      ctx.beginPath();
      ctx.moveTo(Math.cos(startA) * innerPocketR, Math.sin(startA) * innerPocketR);
      ctx.lineTo(Math.cos(startA) * outerPocketR, Math.sin(startA) * outerPocketR);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Outward-facing radial pocket number
      const midA = idx * slice;
      const textR = (outerPocketR + numberBandInnerR) / 2;
      ctx.save();
      ctx.rotate(midA + Math.PI / 2);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(pocket), 0, -textR);
      ctx.restore();
    });

    // Brass ring around rotor outer & inner pocket rim
    ctx.beginPath();
    ctx.arc(0, 0, outerPocketR, 0, Math.PI * 2);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, numberBandInnerR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Central wooden cone + brass turret
    const coneGrad = ctx.createRadialGradient(-8, -8, 4, 0, 0, innerPocketR);
    coneGrad.addColorStop(0, '#854d27');
    coneGrad.addColorStop(0.65, '#3b1d0c');
    coneGrad.addColorStop(1, '#1d0e05');
    ctx.beginPath();
    ctx.arc(0, 0, innerPocketR, 0, Math.PI * 2);
    ctx.fillStyle = coneGrad;
    ctx.fill();
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Turret cross handles
    for (let h = 0; h < 4; h++) {
      const ang = (h * Math.PI) / 2;
      ctx.save();
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, -3);
      ctx.lineTo(innerPocketR * 0.52, -1.8);
      ctx.lineTo(innerPocketR * 0.52, 1.8);
      ctx.lineTo(0, 3);
      ctx.closePath();
      ctx.fillStyle = '#eab308';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(innerPocketR * 0.55, 0, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#fde047';
      ctx.fill();
      ctx.restore();
    }

    // Center brass cap
    const capGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, 16);
    capGrad.addColorStop(0, '#fef08a');
    capGrad.addColorStop(0.6, '#d4af37');
    capGrad.addColorStop(1, '#78350f');
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fillStyle = capGrad;
    ctx.fill();

    ctx.restore();

    // Ivory Ball + Motion Trail
    if (this.wheel.ballState !== 'hidden') {
      for (let i = 0; i < this.ballTrail.length; i++) {
        const pt = this.ballTrail[i];
        const alpha = ((i + 1) / (this.ballTrail.length + 1)) * 0.35;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(248, 250, 252, ${alpha})`;
        ctx.fill();
      }

      const { x: bx, y: by } = this.getBallPoint();
      const lift = this.wheel.ballZ * wheelOuterR;

      // Ball shadow
      ctx.beginPath();
      ctx.arc(bx + 2 + lift * 0.4, by + 2.5 + lift, 6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fill();

      // Ivory ball with specular highlight
      const ballGrad = ctx.createRadialGradient(bx - 2, by - 2, 1, bx, by, 6);
      ballGrad.addColorStop(0, '#ffffff');
      ballGrad.addColorStop(0.7, '#e2e8f0');
      ballGrad.addColorStop(1, '#94a3b8');
      ctx.beginPath();
      ctx.arc(bx, by, 6, 0, Math.PI * 2);
      ctx.fillStyle = ballGrad;
      ctx.fill();
    }
  }

  private drawBettingFelt(ctx: CanvasRenderingContext2D, snap: RendererSnapshot): void {
    const { feltOrigin, zeroWidth, cellW, cellH, colBoxW, outsideRowH } = TABLE_METRICS;
    const gridLeft = feltOrigin.x + zeroWidth;
    const gridBottom = feltOrigin.y + cellH * 3;
    const gridRight = gridLeft + cellW * 12;

    const winningPocket =
      snap.roundState === 'DOLLY_PLACEMENT' || snap.roundState === 'SWEEP_AND_PAYOUT'
        ? snap.winningPocket
        : null;

    // 1. Zero / Double-Zero Cells
    const zeroPockets: PocketValue[] = snap.variant === 'american' ? [0, '00'] : [0];
    for (const zp of zeroPockets) {
      const r = getPocketCellRect(zp, snap.variant);
      ctx.fillStyle = '#059669';
      ctx.fillRect(r.x, r.y, r.w, r.h);

      if (winningPocket === zp) {
        this.drawWinningCellGlow(ctx, r);
      }

      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 22px "Chronica Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(zp), r.x + r.w / 2, r.y + r.h / 2);
    }

    // 2. Main 3x12 Number Cells (1..36)
    for (let n = 1; n <= 36; n++) {
      const r = getPocketCellRect(n, snap.variant);
      const color = getPocketColor(n);

      ctx.fillStyle = color === 'red' ? '#b91c1c' : '#18181b';
      ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);

      if (winningPocket === n) {
        this.drawWinningCellGlow(ctx, r);
      }

      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 21px "Chronica Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(n), r.x + r.w / 2, r.y + r.h / 2);
    }

    // 3. Column 2:1 Boxes (Right Edge)
    for (let row = 0; row < 3; row++) {
      const r = {
        x: gridRight,
        y: feltOrigin.y + row * cellH,
        w: colBoxW,
        h: cellH,
      };
      ctx.fillStyle = FELT_COLORS[this.felt][1];
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 17px "Chronica Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('2:1', r.x + r.w / 2, r.y + r.h / 2);
    }

    // 4. Outside Row 1: Dozens
    const dozenLabels = ['1st 12', '2nd 12', '3rd 12'];
    for (let d = 0; d < 3; d++) {
      const w = cellW * 4;
      const r = { x: gridLeft + d * w, y: gridBottom, w, h: outsideRowH };
      ctx.fillStyle = FELT_COLORS[this.felt][1];
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 18px "Chronica Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(dozenLabels[d], r.x + r.w / 2, r.y + r.h / 2);
    }

    // 5. Outside Row 2: Even-Money Boxes
    const emLabels = ['1 to 18', 'EVEN', 'RED', 'BLACK', 'ODD', '19 to 36'];
    for (let i = 0; i < 6; i++) {
      const w = cellW * 2;
      const r = { x: gridLeft + i * w, y: gridBottom + outsideRowH, w, h: outsideRowH };
      ctx.fillStyle = FELT_COLORS[this.felt][1];
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);

      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      if (emLabels[i] === 'RED' || emLabels[i] === 'BLACK') {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy - 18);
        ctx.lineTo(cx + 28, cy);
        ctx.lineTo(cx, cy + 18);
        ctx.lineTo(cx - 28, cy);
        ctx.closePath();
        ctx.fillStyle = emLabels[i] === 'RED' ? '#c81e1e' : '#18181b';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 16px "Chronica Pro", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(emLabels[i], cx, cy);
      }
    }
  }

  /** A gold frame and the payout on every lucky number of the round. */
  private drawLuckyNumbers(ctx: CanvasRenderingContext2D, snap: RendererSnapshot): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 15px "Chronica Pro", ui-sans-serif, sans-serif';
    for (const { pocket, multiplier } of snap.luckyNumbers) {
      const { x, y, w, h } = getPocketCellRect(pocket, snap.variant);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(x + 3, y + h - 24, w - 6, 21);
      ctx.fillStyle = '#18181b';
      ctx.fillText(`${multiplier}x`, x + w / 2, y + h - 13);
    }
    ctx.restore();
  }

  private drawWinningCellGlow(
    ctx: CanvasRenderingContext2D,
    r: { x: number; y: number; w: number; h: number }
  ): void {
    const pulse = 0.25 + 0.15 * Math.sin(this.pulseClock * 6);
    ctx.fillStyle = `rgba(250, 204, 21, ${pulse})`;
    ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
  }

  private drawHoverOverlay(ctx: CanvasRenderingContext2D, snap: RendererSnapshot): void {
    if (!this.hoveredHotspot || snap.roundState !== 'BETTING_OPEN') return;
    const h = this.hoveredHotspot;

    // Illuminate every number covered by the hovered bet
    for (const pocket of h.def.coveredNumbers) {
      const r = getPocketCellRect(pocket, snap.variant);
      ctx.fillStyle = 'rgba(255, 215, 0, 0.28)';
      ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
    }

    // If hovering an outside bet box, illuminate the outside box itself too
    if (
      h.hitRect &&
      ['column', 'dozen', 'low', 'even', 'red', 'black', 'odd', 'high'].includes(h.def.type)
    ) {
      ctx.fillStyle = 'rgba(255, 215, 0, 0.18)';
      ctx.fillRect(h.hitRect.x + 2, h.hitRect.y + 2, h.hitRect.w - 4, h.hitRect.h - 4);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(h.hitRect.x + 1, h.hitRect.y + 1, h.hitRect.w - 2, h.hitRect.h - 2);
    }

    // Target indicator & Ghost chip at hotspot center
    ctx.save();
    ctx.globalAlpha = 0.72;
    this.drawCasinoChip(
      ctx,
      h.x,
      h.y,
      CHIP_RADIUS,
      snap.selectedChipValue,
      snap.activePlayer.color,
      { isGhost: true }
    );
    ctx.restore();

    // Tooltip preview
    const ratio = getPayoutRatio(h.def.type, h.def.payoutRatio, {
      luckyNumbers: snap.hasLuckyNumbers,
    });
    const tipText = `${h.def.label} · Pays ${ratio}:1`;
    ctx.font = '600 12px "Chronica Pro", ui-sans-serif, sans-serif';
    const textW = ctx.measureText(tipText).width;
    const boxW = textW + 24;
    const boxH = 28;
    const anchorX = this.pointerPos ? this.pointerPos.x + 14 : h.x + 16;
    const anchorY = this.pointerPos ? this.pointerPos.y - 34 : h.y - 34;
    const tx = Math.min(TABLE_METRICS.canvasW - boxW - 14, Math.max(14, anchorX));
    const ty = Math.max(14, anchorY);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    this.roundRect(ctx, tx, ty, boxW, boxH, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 1;
    this.roundRect(ctx, tx, ty, boxW, boxH, 6);
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tipText, tx + 12, ty + boxH / 2);
  }

  private drawPlacedChips(ctx: CanvasRenderingContext2D, snap: RendererSnapshot): void {
    if (snap.roundState === 'SWEEP_AND_PAYOUT' && this.settlement) {
      this.drawSettlement(ctx, snap, this.settlement);
      return;
    }
    const landed = snap.bets.filter((bet) => (this.betAges.get(bet.id) ?? 0) >= PLACE_SECONDS);
    const stacks = buildStacks(landed, this.hotspots, snap.players);
    for (const stack of stacks) {
      if (stack.imprisoned) this.drawImprisoned(ctx, stack);
      else this.drawStack(ctx, stack.x, stack.y, stack);
    }
    for (const bet of snap.bets) {
      const age = this.betAges.get(bet.id) ?? 0;
      if (age < PLACE_SECONDS) this.drawFlyingBet(ctx, snap, bet, age / PLACE_SECONDS, stacks);
    }
  }

  /** A new bet slides from the seat of its player onto the table. */
  private drawFlyingBet(
    ctx: CanvasRenderingContext2D,
    snap: RendererSnapshot,
    bet: Bet,
    progress: number,
    stacks: readonly ChipStack[]
  ): void {
    const [stack] = buildStacks([bet], this.hotspots, snap.players);
    if (!stack) return;
    const below = stacks.find((s) => s.key === stack.key);
    const targetX = below?.x ?? stack.x;
    const targetY =
      (below?.y ?? stack.y) - Math.min(below?.chips.length ?? 0, MAX_VISIBLE_CHIPS) * STACK_STEP;
    const from = getSeatPoint(snap.players, bet.playerId);
    const ease = 1 - (1 - progress) ** 3;
    const x = from.x + (targetX - from.x) * ease;
    const y = from.y + (targetY - from.y) * ease;
    this.drawStack(ctx, x, y, stack, 1 + 0.25 * (1 - ease));
  }

  private drawSettlement(
    ctx: CanvasRenderingContext2D,
    snap: RendererSnapshot,
    { plan, time }: { plan: SettlementPlan; time: number }
  ): void {
    const collect = easeInOut((time - plan.collectStart) / COLLECT_SECONDS);
    const towardsSeat = (stack: ChipStack, x: number, y: number) => {
      const seat = getSeatPoint(snap.players, stack.playerId);
      return { x: x + (seat.x - x) * collect, y: y + (seat.y - y) * collect };
    };

    for (const stack of plan.imprisoned) this.drawImprisoned(ctx, stack);
    for (const stack of plan.kept) {
      const point = towardsSeat(stack, stack.x, stack.y);
      this.drawStack(ctx, point.x, point.y, stack);
    }
    for (const stroke of plan.strokes) {
      for (const stack of stroke.stacks) {
        const point = getRakedPoint(stroke, stack, time);
        if (point) this.drawStack(ctx, point.x, point.y, stack);
      }
    }
    for (const payout of plan.payouts) {
      const { stack } = payout;
      const chips = stack.chips.slice(-MAX_VISIBLE_CHIPS);
      chips.forEach((value, idx) => {
        const point = getPaidChipPoint(payout, idx, time);
        if (!point) return;
        const { x, y } = towardsSeat(stack, point.x, point.y - idx * STACK_STEP);
        const isTop = idx === chips.length - 1;
        this.drawCasinoChip(ctx, x, y, CHIP_RADIUS, value, stack.playerColor, {
          label: isTop ? stack.total : value,
        });
      });
    }
    // Last, so that no chip covers them
    for (const payout of plan.payouts) {
      const landed = easeInOut((time - payout.start - PAYOUT_SECONDS) / 0.2);
      this.drawPayoutLabel(ctx, payout, landed * (1 - collect));
    }
  }

  /** The profit of a bet, above the chips that were paid for it. */
  private drawPayoutLabel(ctx: CanvasRenderingContext2D, { stack }: Payout, opacity: number): void {
    if (opacity <= 0) return;
    const height = Math.min(stack.chips.length, MAX_VISIBLE_CHIPS) * STACK_STEP;
    const y = stack.y - CHIP_RADIUS - height - 8;
    const text = formatProfit(stack.total);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.font = '800 24px "Chronica Pro", ui-sans-serif, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#06100c';
    ctx.strokeText(text, stack.x, y);
    ctx.fillStyle = '#fde047';
    ctx.fillText(text, stack.x, y);
    ctx.restore();
  }

  /** The top chip shows the value of the whole stack, the colors below show the real chips. */
  private drawStack(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    { chips, total, playerColor }: ChipStack,
    scale = 1
  ): void {
    const visible = chips.slice(-MAX_VISIBLE_CHIPS);
    visible.forEach((value, idx) => {
      const isTop = idx === visible.length - 1;
      this.drawCasinoChip(ctx, x, y - idx * STACK_STEP, CHIP_RADIUS * scale, value, playerColor, {
        label: isTop ? total : value,
      });
    });
  }

  /** A bet that waits for the next spin, at the edge of its box. */
  private drawImprisoned(ctx: CanvasRenderingContext2D, stack: ChipStack): void {
    this.drawStack(ctx, stack.x, stack.y, stack, 0.8);
    ctx.save();
    ctx.font = '700 11px "Chronica Pro", ui-sans-serif, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('Prison', stack.x, stack.y + CHIP_RADIUS + 9);
    ctx.restore();
  }

  /** The croupier's rake: a long handle with a flat wooden head that pulls the chips in. */
  private drawRake(ctx: CanvasRenderingContext2D, stroke: RakeStroke, time: number): void {
    const distance = getRakeDistance(stroke, time);
    if (distance === null) return;
    const progress = (time - stroke.start) / STROKE_SECONDS;
    const x = TRAY.x + Math.cos(stroke.angle) * (distance + CHIP_RADIUS);
    const y = TRAY.y + Math.sin(stroke.angle) * (distance + CHIP_RADIUS);

    ctx.save();
    ctx.globalAlpha = Math.min(1, progress / 0.1, (1 - progress) / 0.12);
    ctx.translate(x, y);
    // The croupier stands behind the tray and holds the other end
    const handleAngle = Math.atan2(TRAY.y - 160 - y, TRAY.x - x);
    ctx.lineCap = 'round';
    for (const [color, width, offset] of [
      ['rgba(0, 0, 0, 0.35)', 9, 7],
      ['#5b3216', 8, 0],
      ['#a8672f', 3, -1],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(offset, offset);
      ctx.lineTo(Math.cos(handleAngle) * 1200 + offset, Math.sin(handleAngle) * 1200 + offset);
      ctx.stroke();
    }

    ctx.rotate(stroke.angle);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    this.roundRect(ctx, -2, -RAKE_HALF_WIDTH + 6, 16, RAKE_HALF_WIDTH * 2, 5);
    ctx.fill();
    ctx.fillStyle = '#6b3a19';
    this.roundRect(ctx, -7, -RAKE_HALF_WIDTH, 15, RAKE_HALF_WIDTH * 2, 5);
    ctx.fill();
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  private drawDolly(ctx: CanvasRenderingContext2D, snap: RendererSnapshot): void {
    const { dollyDock } = TABLE_METRICS;
    let x = dollyDock.x;
    let y = dollyDock.y;
    let scale = 1;

    if (
      (snap.roundState === 'DOLLY_PLACEMENT' || snap.roundState === 'SWEEP_AND_PAYOUT') &&
      snap.winningPocket !== null
    ) {
      const targetRect = getPocketCellRect(snap.winningPocket, snap.variant);
      const tx = targetRect.x + targetRect.w / 2;
      const ty = targetRect.y + targetRect.h / 2;
      const ease = 1 - Math.pow(1 - this.dollyDropProgress, 3);
      x = dollyDock.x + (tx - dollyDock.x) * ease;
      y = dollyDock.y + (ty - dollyDock.y) * ease;
      scale = 1 + Math.sin(ease * Math.PI) * 0.25;
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Shadow
    ctx.beginPath();
    ctx.ellipse(2, 6, 13, 8, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();

    // Brass base
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#ca8a04';
    ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Clear acrylic / glass top dome
    const domeGrad = ctx.createRadialGradient(-3, -6, 1, 0, -4, 10);
    domeGrad.addColorStop(0, 'rgba(255,255,255,0.92)');
    domeGrad.addColorStop(0.55, 'rgba(226,232,240,0.55)');
    domeGrad.addColorStop(1, 'rgba(148,163,184,0.35)');
    ctx.beginPath();
    ctx.arc(0, -4, 8.5, 0, Math.PI * 2);
    ctx.fillStyle = domeGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  private drawCasinoChip(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    value: number,
    playerRingColor: string,
    { isGhost = false, label: amount = value }: { isGhost?: boolean; label?: number } = {}
  ): void {
    const bodyColor =
      value >= 500
        ? '#6d28d9'
        : value >= 100
          ? '#18181b'
          : value >= 25
            ? '#047857'
            : value >= 5
              ? '#b91c1c'
              : '#1d4ed8';

    ctx.save();

    if (!isGhost) {
      ctx.beginPath();
      ctx.arc(cx + 1.5, cy + 2.5, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fill();
    }

    // Outer clay disc
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = bodyColor;
    ctx.fill();

    // Edge stripes (8 notches)
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 1.5, a - 0.14, a + 0.14);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2.8;
      ctx.stroke();
    }

    // Player seat identification ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = playerRingColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner inlay circle
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.74, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Denomination label
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = amount >= 1000 ? `${Math.round(amount / 100) / 10}k` : String(amount);
    // As large as fits inside the inlay
    const fontSize = radius * (label.length <= 2 ? 0.95 : label.length === 3 ? 0.72 : 0.58);
    ctx.font = `800 ${fontSize}px "Chronica Pro", ui-sans-serif, sans-serif`;
    ctx.fillText(label, cx, cy + 0.5);

    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
