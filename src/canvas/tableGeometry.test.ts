import { describe, it, expect } from 'vite-plus/test';
import { validateBetDefinition } from '../engine/rouletteEngine';
import { buildCanvasHotspots, hitTestHotspots } from './tableGeometry';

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
});
