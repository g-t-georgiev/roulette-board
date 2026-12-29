import {
  generateAllBetHotspots,
  getGridPosition,
  type BetHotspotDefinition,
  type PocketValue,
  type WheelVariant,
} from '../engine/rouletteEngine';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CanvasHotspot {
  def: BetHotspotDefinition;
  x: number;
  y: number;
  hitRect?: Rect;
  hitRadius?: number;
  priority: number; // Higher priority wins on overlapping borders/intersections
}

export interface TableLayoutMetrics {
  canvasW: number;
  canvasH: number;
  marqueeRect: Rect;
  wheelCenter: { x: number; y: number };
  wheelOuterR: number;
  croupierRect: Rect;
  chipFloatRect: Rect;
  dollyDock: { x: number; y: number };
  feltOrigin: { x: number; y: number };
  zeroWidth: number;
  cellW: number;
  cellH: number;
  colBoxW: number;
  outsideRowH: number;
}

export const TABLE_METRICS: TableLayoutMetrics = {
  canvasW: 1400,
  canvasH: 600,
  marqueeRect: { x: 26, y: 128, w: 58, h: 424 },
  wheelCenter: { x: 268, y: 342 },
  wheelOuterR: 164,
  croupierRect: { x: 472, y: 26, w: 886, h: 92 },
  chipFloatRect: { x: 492, y: 38, w: 300, h: 68 },
  dollyDock: { x: 822, y: 72 },
  feltOrigin: { x: 472, y: 142 },
  zeroWidth: 66,
  cellW: 62,
  cellH: 86,
  colBoxW: 76,
  outsideRowH: 64,
};

/**
 * Returns the canvas rectangle for a specific number cell (0, '00', or 1..36).
 * Top row (visual row 0): 3, 6, 9, ..., 36
 * Middle row (visual row 1): 2, 5, 8, ..., 35
 * Bottom row (visual row 2): 1, 4, 7, ..., 34
 */
export function getPocketCellRect(pocket: PocketValue, variant: WheelVariant): Rect {
  const { feltOrigin, zeroWidth, cellW, cellH } = TABLE_METRICS;
  const gridLeft = feltOrigin.x + zeroWidth;

  if (pocket === 0) {
    if (variant === 'european') {
      return { x: feltOrigin.x, y: feltOrigin.y, w: zeroWidth, h: cellH * 3 };
    }
    // American: 0 sits in the bottom half of the zero column, next to 1 and 2
    return {
      x: feltOrigin.x,
      y: feltOrigin.y + (cellH * 3) / 2,
      w: zeroWidth,
      h: (cellH * 3) / 2,
    };
  }

  if (pocket === '00') {
    // American: 00 sits in the top half, next to 2 and 3
    return { x: feltOrigin.x, y: feltOrigin.y, w: zeroWidth, h: (cellH * 3) / 2 };
  }

  const { streetIndex, rowIndex } = getGridPosition(pocket);
  const visualRow = 2 - rowIndex; // rowIndex 2 (3,6,9..) -> visualRow 0 (top)
  return {
    x: gridLeft + streetIndex * cellW,
    y: feltOrigin.y + visualRow * cellH,
    w: cellW,
    h: cellH,
  };
}

/**
 * Builds the exact interactive hotspot geometry for every bet defined by the engine.
 */
export function buildCanvasHotspots(variant: WheelVariant): CanvasHotspot[] {
  const defs = generateAllBetHotspots(variant);
  const { feltOrigin, zeroWidth, cellW, cellH, colBoxW, outsideRowH } = TABLE_METRICS;
  const gridLeft = feltOrigin.x + zeroWidth;
  const gridBottom = feltOrigin.y + cellH * 3;
  const gridRight = gridLeft + cellW * 12;

  const hotspots: CanvasHotspot[] = [];

  for (const def of defs) {
    if (def.type === 'straight') {
      const p = def.coveredNumbers[0];
      const rect = getPocketCellRect(p, variant);
      hotspots.push({
        def,
        x: rect.x + rect.w / 2,
        y: rect.y + rect.h / 2,
        hitRect: rect,
        priority: 1,
      });
      continue;
    }

    if (def.type === 'split') {
      const [a, b] = def.coveredNumbers;
      // Zero / Double-Zero splits
      if (a === 0 || a === '00' || b === 0 || b === '00') {
        if ((a === 0 && b === '00') || (a === '00' && b === 0)) {
          const yMid = feltOrigin.y + (cellH * 3) / 2;
          hotspots.push({
            def,
            x: feltOrigin.x + zeroWidth / 2,
            y: yMid,
            hitRadius: 13,
            priority: 3,
          });
        } else {
          const isZero = a === 0 || b === 0;
          const num = a === 0 || a === '00' ? b : a;
          if (typeof num !== 'number') continue;
          const rect = getPocketCellRect(num, variant);
          let y = rect.y + rect.h / 2;
          if (variant === 'american' && num === 2) {
            y = isZero ? rect.y + rect.h * 0.72 : rect.y + rect.h * 0.28;
          }
          hotspots.push({
            def,
            x: gridLeft,
            y,
            hitRadius: 12,
            priority: 3,
          });
        }
        continue;
      }

      // 1..36 orthogonal splits
      const rectA = getPocketCellRect(a, variant);
      const rectB = getPocketCellRect(b, variant);
      const cx = (rectA.x + rectA.w / 2 + rectB.x + rectB.w / 2) / 2;
      const cy = (rectA.y + rectA.h / 2 + rectB.y + rectB.h / 2) / 2;
      hotspots.push({
        def,
        x: cx,
        y: cy,
        hitRadius: 12,
        priority: 3,
      });
      continue;
    }

    if (def.type === 'street') {
      const nums = def.coveredNumbers
        .filter((n): n is number => typeof n === 'number')
        .toSorted((x, y) => x - y);
      const bottomNum = nums[0]; // 1, 4, 7... on bottom row
      const rect = getPocketCellRect(bottomNum, variant);
      hotspots.push({
        def,
        x: rect.x + rect.w / 2,
        y: gridBottom,
        hitRadius: 12,
        priority: 3,
      });
      continue;
    }

    if (def.type === 'corner') {
      const nums = def.coveredNumbers
        .filter((n): n is number => typeof n === 'number')
        .toSorted((x, y) => x - y);
      // Center of the 4 cells
      const rects = nums.map((n) => getPocketCellRect(n, variant));
      const cx = rects.reduce((s, r) => s + r.x + r.w / 2, 0) / 4;
      const cy = rects.reduce((s, r) => s + r.y + r.h / 2, 0) / 4;
      hotspots.push({
        def,
        x: cx,
        y: cy,
        hitRadius: 13,
        priority: 4,
      });
      continue;
    }

    if (def.type === 'trio') {
      // On the line between 2 and 3, between 1 and 2, or where 0 and 00 meet
      const row = def.coveredNumbers.includes(3) ? 1 : def.coveredNumbers.includes(1) ? 2 : 1.5;
      const y = feltOrigin.y + cellH * row;
      hotspots.push({
        def,
        x: gridLeft,
        y,
        hitRadius: 13,
        priority: 4,
      });
      continue;
    }

    if (def.type === 'basket' || def.type === 'first_four') {
      // Bottom-left corner of the grid, where 0 and 1 meet
      hotspots.push({
        def,
        x: gridLeft,
        y: gridBottom,
        hitRadius: 14,
        priority: 4,
      });
      continue;
    }

    if (def.type === 'six_line') {
      const nums = def.coveredNumbers
        .filter((n): n is number => typeof n === 'number')
        .toSorted((x, y) => x - y);
      const firstRect = getPocketCellRect(nums[0], variant);
      hotspots.push({
        def,
        x: firstRect.x + firstRect.w,
        y: gridBottom,
        hitRadius: 13,
        priority: 4,
      });
      continue;
    }

    if (def.type === 'column') {
      const colIdx = def.id === 'column-3' ? 0 : def.id === 'column-2' ? 1 : 2;
      const rect: Rect = {
        x: gridRight,
        y: feltOrigin.y + colIdx * cellH,
        w: colBoxW,
        h: cellH,
      };
      hotspots.push({
        def,
        x: rect.x + rect.w / 2,
        y: rect.y + rect.h / 2,
        hitRect: rect,
        priority: 1,
      });
      continue;
    }

    if (def.type === 'dozen') {
      const dozIdx = def.id === 'dozen-1' ? 0 : def.id === 'dozen-2' ? 1 : 2;
      const w = cellW * 4;
      const rect: Rect = {
        x: gridLeft + dozIdx * w,
        y: gridBottom,
        w,
        h: outsideRowH,
      };
      hotspots.push({
        def,
        x: rect.x + rect.w / 2,
        y: rect.y + rect.h / 2,
        hitRect: rect,
        priority: 1,
      });
      continue;
    }

    // Even-money row (6 boxes spanning 2 columns each)
    const evenMoneyOrder = ['low-1-18', 'even', 'red', 'black', 'odd', 'high-19-36'];
    const emIdx = evenMoneyOrder.indexOf(def.id);
    if (emIdx !== -1) {
      const w = cellW * 2;
      const rect: Rect = {
        x: gridLeft + emIdx * w,
        y: gridBottom + outsideRowH,
        w,
        h: outsideRowH,
      };
      hotspots.push({
        def,
        x: rect.x + rect.w / 2,
        y: rect.y + rect.h / 2,
        hitRect: rect,
        priority: 1,
      });
    }
  }

  return hotspots;
}

export function hitTestHotspots(
  px: number,
  py: number,
  hotspots: readonly CanvasHotspot[]
): CanvasHotspot | null {
  let best: CanvasHotspot | null = null;
  let bestScore = -Infinity;

  for (const h of hotspots) {
    if (h.hitRadius !== undefined) {
      const dx = px - h.x;
      const dy = py - h.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= h.hitRadius) {
        // Higher priority and closer center win
        const score = h.priority * 100 - dist;
        if (score > bestScore) {
          bestScore = score;
          best = h;
        }
      }
    } else if (h.hitRect) {
      const r = h.hitRect;
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
        const score = h.priority * 100;
        if (score > bestScore) {
          bestScore = score;
          best = h;
        }
      }
    }
  }

  return best;
}

/**
 * Converts a pointer position to table coordinates. The table keeps its aspect ratio inside
 * the canvas element (object-fit: contain), so there can be empty space on two sides.
 */
export function clientToTablePoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
): { x: number; y: number } {
  const { canvasW, canvasH } = TABLE_METRICS;
  const scale = Math.min(rect.width / canvasW, rect.height / canvasH);
  const offsetX = (rect.width - canvasW * scale) / 2;
  const offsetY = (rect.height - canvasH * scale) / 2;
  return {
    x: (clientX - rect.left - offsetX) / scale,
    y: (clientY - rect.top - offsetY) / scale,
  };
}

export type Direction = 'left' | 'right' | 'up' | 'down';

/** Finds the closest bet spot in a direction, preferring spots straight ahead. */
export function findNextHotspot(
  from: CanvasHotspot,
  direction: Direction,
  hotspots: readonly CanvasHotspot[]
): CanvasHotspot | null {
  let best: CanvasHotspot | null = null;
  let bestDistance = Infinity;
  for (const h of hotspots) {
    const dx = h.x - from.x;
    const dy = h.y - from.y;
    const ahead = { left: -dx, right: dx, up: -dy, down: dy }[direction];
    const aside = Math.abs(direction === 'left' || direction === 'right' ? dy : dx);
    if (ahead < 1) continue;
    const distance = ahead + aside * 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = h;
    }
  }
  return best;
}
