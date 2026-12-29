import {
  getHotAndColdPockets,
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
  laPartage: boolean;
  roundState: RoundState;
  bets: readonly Bet[];
  players: readonly Player[];
  activePlayer: Player;
  selectedChipValue: number;
  winningPocket: PocketValue | null;
  lastSettlement: RoundSettlementSummary | null;
  history: readonly RoundHistoryEntry[];
  announcement: string;
}

export interface CanvasCallbacks {
  onHotspotClick: (hotspot: CanvasHotspot) => void;
  onHotspotRightClick: (hotspot: CanvasHotspot) => void;
  /** The keyboard moved to another bet spot. */
  onHotspotFocus: (hotspot: CanvasHotspot) => void;
  onFretTick?: () => void;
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
/** Distance between the chips of different players on the same spot. */
const SHARED_SPOT_STEP = 13;

/** Spins needed before the hot and cold numbers mean anything. */
const MIN_SPINS_FOR_STATS = 10;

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

  // Wheel & ball kinematics
  private rotorAngle = 0;
  private rotorSpeed = 0.22; // gentle idle drift rad/s
  private ballAngle = 0;
  private ballSpeed = 0;
  private ballRadius = TABLE_METRICS.wheelOuterR * 0.86;
  private ballVisible = false;
  private ballLockedToPocket = false;
  private targetPocketAngleOffset = 0;
  private ballDropElapsed = 0;
  private ballTrail: BallTrailPoint[] = [];
  private lastFretIndex = -1;

  // Dolly & sweep progress (0..1)
  private dollyDropProgress = 0;
  private sweepProgress = 0;
  private pulseClock = 0;

  constructor(
    canvas: HTMLCanvasElement,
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

  public triggerSpinAnimation(): void {
    this.rotorSpeed = 3.2;
    this.ballVisible = true;
    this.ballLockedToPocket = false;
    this.ballAngle = -Math.PI / 2;
    this.ballSpeed = -9.6; // counter-clockwise
    this.ballRadius = TABLE_METRICS.wheelOuterR * 0.87;
    this.ballTrail = [];
    this.ballDropElapsed = 0;
    this.dollyDropProgress = 0;
    this.sweepProgress = 0;
  }

  public triggerBallDrop(winningPocket: PocketValue, variant: WheelVariant): void {
    const seq = getWheelSequence(variant);
    const idx = seq.indexOf(winningPocket);
    const slice = (Math.PI * 2) / seq.length;
    this.targetPocketAngleOffset = idx * slice;
    this.ballDropElapsed = 0;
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

  private handlePointerMove = (e: PointerEvent): void => {
    const pos = this.toLogicalCoords(e.clientX, e.clientY);
    this.pointerPos = pos;
    const snap = this.getSnapshot();
    this.ensureHotspots(snap.variant);

    if (snap.roundState === 'BETTING_OPEN') {
      this.hoveredHotspot = hitTestHotspots(pos.x, pos.y, this.hotspots);
      this.canvas.style.cursor = this.hoveredHotspot ? 'pointer' : 'default';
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
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('click', this.handleClick);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  private unbindEvents(): void {
    this.canvas.removeEventListener('keydown', this.handleKeyDown);
    this.canvas.removeEventListener('blur', this.handlePointerLeave);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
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

    const { wheelOuterR } = TABLE_METRICS;
    const trackR = wheelOuterR * 0.87;
    const pocketR = wheelOuterR * 0.56;

    if (snap.roundState === 'BETTING_OPEN') {
      this.rotorSpeed = 0.14;
      this.rotorAngle = (this.rotorAngle + this.rotorSpeed * dt) % (Math.PI * 2);
      if (this.ballLockedToPocket) {
        this.ballAngle = this.rotorAngle + this.targetPocketAngleOffset;
      }
      this.dollyDropProgress = Math.max(0, this.dollyDropProgress - dt * 4);
      this.sweepProgress = 0;
    } else if (snap.roundState === 'SPIN_INITIATED' || snap.roundState === 'NO_MORE_BETS') {
      this.rotorAngle = (this.rotorAngle + this.rotorSpeed * dt) % (Math.PI * 2);
      this.rotorSpeed = Math.max(2.3, this.rotorSpeed - dt * 0.25);

      this.ballAngle += this.ballSpeed * dt;
      this.ballSpeed = Math.min(-4.8, this.ballSpeed + dt * 1.4);
      this.ballRadius = trackR;
      this.recordTrailPoint();
      this.checkFretTick(snap.variant);
    } else if (snap.roundState === 'BALL_DROP_AND_SETTLE') {
      this.rotorAngle = (this.rotorAngle + this.rotorSpeed * dt) % (Math.PI * 2);
      this.rotorSpeed = Math.max(0.65, this.rotorSpeed - dt * 0.75);

      this.ballDropElapsed += dt;
      const dropDuration = 1.65;
      const t = Math.min(1, this.ballDropElapsed / dropDuration);

      if (t < 0.72) {
        // Spiraling down across diamond deflectors with realistic bounce jitter
        const spiralT = t / 0.72;
        const bounce = Math.sin(spiralT * Math.PI * 5) * (1 - spiralT) * 7;
        this.ballRadius = trackR - (trackR - pocketR) * (spiralT * 0.88) + bounce;
        this.ballSpeed = -4.8 + spiralT * 4.2;
        this.ballAngle += this.ballSpeed * dt;
        this.recordTrailPoint();
        this.checkFretTick(snap.variant);
      } else if (!this.ballLockedToPocket) {
        // Smoothly snap into the exact winning pocket angle on the rotor
        const settleT = (t - 0.72) / 0.28;
        const targetAbs = this.rotorAngle + this.targetPocketAngleOffset;
        const diff = this.shortestAngleDiff(this.ballAngle, targetAbs);
        this.ballAngle += diff * Math.min(1, settleT * 0.45 + 0.15);
        this.ballRadius = pocketR + (1 - settleT) * 8;
        this.ballTrail = [];
        if (t >= 0.98) {
          this.ballLockedToPocket = true;
          this.ballAngle = targetAbs;
          this.ballRadius = pocketR;
        }
      } else {
        this.ballAngle = this.rotorAngle + this.targetPocketAngleOffset;
        this.ballRadius = pocketR;
      }
    } else if (snap.roundState === 'DOLLY_PLACEMENT') {
      this.rotorSpeed = Math.max(0.15, this.rotorSpeed - dt * 0.6);
      this.rotorAngle = (this.rotorAngle + this.rotorSpeed * dt) % (Math.PI * 2);
      this.ballLockedToPocket = true;
      this.ballAngle = this.rotorAngle + this.targetPocketAngleOffset;
      this.ballRadius = pocketR;
      this.ballTrail = [];
      this.dollyDropProgress = Math.min(1, this.dollyDropProgress + dt * 3.5);
    } else if (snap.roundState === 'SWEEP_AND_PAYOUT') {
      this.rotorSpeed = 0.14;
      this.rotorAngle = (this.rotorAngle + this.rotorSpeed * dt) % (Math.PI * 2);
      this.ballAngle = this.rotorAngle + this.targetPocketAngleOffset;
      this.dollyDropProgress = 1;
      this.sweepProgress = Math.min(1, this.sweepProgress + dt * 1.15);
    }
  }

  private shortestAngleDiff(from: number, to: number): number {
    let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  private recordTrailPoint(): void {
    const { wheelCenter } = TABLE_METRICS;
    const x = wheelCenter.x + Math.cos(this.ballAngle) * this.ballRadius;
    const y = wheelCenter.y + Math.sin(this.ballAngle) * this.ballRadius;
    this.ballTrail.push({ x, y });
    if (this.ballTrail.length > 7) {
      this.ballTrail.shift();
    }
  }

  private checkFretTick(variant: WheelVariant): void {
    if (!this.callbacks.onFretTick) return;
    const count = getWheelSequence(variant).length;
    const relAngle =
      (((this.ballAngle - this.rotorAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const fret = Math.floor((relAngle / (Math.PI * 2)) * count);
    if (fret !== this.lastFretIndex) {
      this.lastFretIndex = fret;
      this.callbacks.onFretTick();
    }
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

    this.drawTableSurface(ctx);
    this.drawHistoryMarquee(ctx, snap.history, snap.variant);
    this.drawCroupierStation(ctx, snap);
    this.drawWheel(ctx, snap.variant);
    this.drawBettingFelt(ctx, snap);
    this.drawPlacedChips(ctx, snap);
    this.drawHoverOverlay(ctx, snap);
    this.drawDolly(ctx, snap);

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
    feltGrad.addColorStop(0, '#146c43');
    feltGrad.addColorStop(0.65, '#0f5132');
    feltGrad.addColorStop(1, '#093822');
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
        this.drawCasinoChip(ctx, cx, cy + 3 - stack * 3, CHIP_RADIUS, val, '#d4af37', false);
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
    const deflectorR = wheelOuterR * 0.78;
    for (let i = 0; i < 8; i++) {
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
    const outerPocketR = wheelOuterR * 0.71;
    const numberBandInnerR = wheelOuterR * 0.56;
    const innerPocketR = wheelOuterR * 0.45;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.rotorAngle);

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
    if (this.ballVisible) {
      for (let i = 0; i < this.ballTrail.length; i++) {
        const pt = this.ballTrail[i];
        const alpha = ((i + 1) / (this.ballTrail.length + 1)) * 0.35;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(248, 250, 252, ${alpha})`;
        ctx.fill();
      }

      const bx = cx + Math.cos(this.ballAngle) * this.ballRadius;
      const by = cy + Math.sin(this.ballAngle) * this.ballRadius;

      // Ball shadow
      ctx.beginPath();
      ctx.arc(bx + 2, by + 2.5, 6, 0, Math.PI * 2);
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
      ctx.fillStyle = 'rgba(15, 81, 50, 0.6)';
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
      ctx.fillStyle = 'rgba(15, 81, 50, 0.6)';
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
      ctx.fillStyle = 'rgba(15, 81, 50, 0.6)';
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
      true
    );
    ctx.restore();

    // Tooltip preview
    const tipText = `${h.def.label} · Pays ${h.def.payoutRatio}:1`;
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
    if (snap.bets.length === 0) return;

    // Group bets by hotspotId + playerId so each player's stake on a spot stacks cleanly
    const groups = new Map<
      string,
      { hotspotId: string; playerId: string; totalStake: number; count: number; won: boolean }
    >();

    const settlementMap = new Map<string, boolean>();
    if (snap.lastSettlement && snap.roundState === 'SWEEP_AND_PAYOUT') {
      for (const r of snap.lastSettlement.results) {
        settlementMap.set(r.bet.id, r.won || r.laPartageRefund);
      }
    }

    for (const bet of snap.bets) {
      const hId = bet.hotspotId ?? `straight-${String(bet.coveredNumbers[0])}`;
      const key = `${hId}::${bet.playerId}`;
      const existing = groups.get(key);
      const isWinner = settlementMap.get(bet.id) ?? false;
      if (existing) {
        existing.totalStake += bet.stake;
        existing.count += 1;
        existing.won = existing.won || isWinner;
      } else {
        groups.set(key, {
          hotspotId: hId,
          playerId: bet.playerId,
          totalStake: bet.stake,
          count: 1,
          won: isWinner,
        });
      }
    }

    // Chips of several players on one spot are spread out around its center
    const playersOnSpot = new Map<string, number>();
    for (const { hotspotId } of groups.values()) {
      playersOnSpot.set(hotspotId, (playersOnSpot.get(hotspotId) ?? 0) + 1);
    }
    const hotspotPlayerIndex = new Map<string, number>();

    for (const g of groups.values()) {
      const hotspot = this.hotspots.find((h) => h.def.id === g.hotspotId);
      if (!hotspot) continue;

      const playerIdx = snap.players.findIndex((p) => p.id === g.playerId);
      const player = snap.players[playerIdx];
      const playerColor = player?.color ?? '#eab308';

      const sameSpotIdx = hotspotPlayerIndex.get(g.hotspotId) ?? 0;
      hotspotPlayerIndex.set(g.hotspotId, sameSpotIdx + 1);

      const spread = sameSpotIdx - ((playersOnSpot.get(g.hotspotId) ?? 1) - 1) / 2;
      let drawX = hotspot.x + spread * SHARED_SPOT_STEP;
      let drawY = hotspot.y - spread * 4;

      if (snap.roundState === 'SWEEP_AND_PAYOUT') {
        const trayX = TABLE_METRICS.chipFloatRect.x + TABLE_METRICS.chipFloatRect.w / 2;
        const trayY = TABLE_METRICS.chipFloatRect.y + TABLE_METRICS.chipFloatRect.h / 2;
        if (!g.won) {
          // Losing chips sweep toward the dealer tray
          drawX = drawX + (trayX - drawX) * this.sweepProgress;
          drawY = drawY + (trayY - drawY) * this.sweepProgress;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - this.sweepProgress);
        } else {
          // Draw payout stack sliding out from dealer tray to the winning spot
          const payX = trayX + (drawX + 22 - trayX) * this.sweepProgress;
          const payY = trayY + (drawY - 6 - trayY) * this.sweepProgress;
          this.drawCasinoChip(ctx, payX, payY, CHIP_RADIUS, g.totalStake, playerColor, false);
        }
      }

      const stackCount = Math.min(4, g.count);
      for (let s = 0; s < stackCount; s++) {
        this.drawCasinoChip(
          ctx,
          drawX,
          drawY - s * 3,
          CHIP_RADIUS,
          g.totalStake,
          playerColor,
          false
        );
      }

      if (snap.roundState === 'SWEEP_AND_PAYOUT' && !g.won) {
        ctx.restore();
      }
    }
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
    isGhost: boolean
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
    const label = value >= 1000 ? `${Math.round(value / 100) / 10}k` : String(value);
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
