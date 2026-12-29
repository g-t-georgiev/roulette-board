import { describe, it, expect } from 'vite-plus/test';
import { validateBetDefinition } from '../engine/rouletteEngine';
import {
  buildCanvasHotspots,
  clientToTablePoint,
  findNextHotspot,
  hitTestHotspots,
} from './tableGeometry';

describe('Canvas Table Geometry & Interactive Hotspot Hit-Testing', () => {
  it('maps every European and American hotspot to a valid bet definition', () => {
    for (const variant of ['european', 'american'] as const) {
      const hotspots = buildCanvasHotspots(variant);
      expect(hotspots.length).toBeGreaterThan(130);

      for (const h of hotspots) {
        const check = validateBetDefinition(h.def.type, h.def.coveredNumbers, variant);
        expect(check.valid, `Invalid canvas hotspot ${h.def.id} (${variant})`).toBe(true);

        // Hit-testing at the hotspot center must resolve to this hotspot
        const hit = hitTestHotspots(h.x, h.y, hotspots);
        expect(hit?.def.id, `Expected ${h.def.id} at (${h.x}, ${h.y})`).toBe(h.def.id);
      }
    }
  });

  it('prioritizes Split, Street, Corner, Trio, Basket, and Six Line over Straight Up at shared boundaries', () => {
    const euHotspots = buildCanvasHotspots('european');
    const find = (id: string) => euHotspots.find((h) => h.def.id === id)!;

    const corner = find('corner-14-15-17-18');
    expect(hitTestHotspots(corner.x, corner.y, euHotspots)?.def.id).toBe('corner-14-15-17-18');

    const split = find('split-14-17');
    expect(hitTestHotspots(split.x, split.y, euHotspots)?.def.id).toBe('split-14-17');

    const street = find('street-13-14-15');
    expect(hitTestHotspots(street.x, street.y, euHotspots)?.def.id).toBe('street-13-14-15');

    const sixLine = find('sixline-13-18');
    expect(hitTestHotspots(sixLine.x, sixLine.y, euHotspots)?.def.id).toBe('sixline-13-18');

    const trio = find('trio-0-2-3');
    expect(hitTestHotspots(trio.x, trio.y, euHotspots)?.def.id).toBe('trio-0-2-3');

    const usHotspots = buildCanvasHotspots('american');
    const basket = usHotspots.find((h) => h.def.id === 'basket-0-00-1-2-3')!;
    expect(hitTestHotspots(basket.x, basket.y, usHotspots)?.def.id).toBe('basket-0-00-1-2-3');
  });

  it('finds the clicked cell when the canvas has empty space around the table', () => {
    const hotspots = buildCanvasHotspots('european');
    const cell36 = hotspots.find((h) => h.def.id === 'straight-36')!;
    // 1225x430 is the canvas in a 1280x640 window, 1400x900 has space above and below
    for (const rect of [
      { left: 20, top: 73, width: 1225, height: 430 },
      { left: 0, top: 10, width: 1400, height: 900 },
    ]) {
      const scale = Math.min(rect.width / 1400, rect.height / 600);
      const clientX = rect.left + (rect.width - 1400 * scale) / 2 + cell36.x * scale;
      const clientY = rect.top + (rect.height - 600 * scale) / 2 + cell36.y * scale;
      const point = clientToTablePoint(clientX, clientY, rect);
      expect(hitTestHotspots(point.x, point.y, hotspots)?.def.id).toBe('straight-36');
    }
  });

  it('reaches every bet spot with the arrow keys', () => {
    for (const variant of ['european', 'american'] as const) {
      const hotspots = buildCanvasHotspots(variant);
      const reached = new Set([hotspots.find((h) => h.def.id === 'straight-1')!]);
      for (const spot of reached) {
        for (const direction of ['left', 'right', 'up', 'down'] as const) {
          const next = findNextHotspot(spot, direction, hotspots);
          if (next) reached.add(next);
        }
      }
      const missed = hotspots.filter((h) => !reached.has(h)).map((h) => h.def.id);
      expect(missed).toEqual([]);
    }
  });
});
