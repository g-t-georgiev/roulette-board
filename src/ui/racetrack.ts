import { getNeighbours, WHEEL_SECTIONS, type WheelSection } from '../engine/announcedBets';
import {
  getPocketColor,
  getWheelSequence,
  type PocketValue,
  type RouletteGameEngine,
} from '../engine/rouletteEngine';
import { getElement } from './dom';

export interface RacetrackEvents {
  /** Bets on a number and its neighbours on both sides. */
  neighboursPicked: (pocket: PocketValue, count: number) => void;
  sectionPicked: (section: WheelSection) => void;
}

export interface Racetrack {
  /** Closes the racetrack when betting ends. */
  sync: () => void;
  destroy: () => void;
}

interface Point {
  x: number;
  y: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** The track is a rectangle with round ends. All sizes in units of the drawing. */
const HALF_STRAIGHT = 250;
const OUTER_R = 128;
const INNER_R = 84;
const CENTER = { x: 390, y: 134 };
const CELL_STEPS = 6;

/** A point on the track. The turn goes from 0 to 1, clockwise from the right end. */
function getTrackPoint(turn: number, radius: number): Point {
  const middleR = (OUTER_R + INNER_R) / 2;
  const straight = HALF_STRAIGHT * 2;
  const bend = Math.PI * middleR;
  // From the middle of the right bend
  let rest = (((turn % 1) + 1) % 1) * (straight + bend) * 2;
  const onBend = (side: 1 | -1, angle: number) => ({
    x: CENTER.x + side * HALF_STRAIGHT + Math.cos(angle) * radius,
    y: CENTER.y + Math.sin(angle) * radius,
  });
  if (rest <= bend / 2) return onBend(1, rest / middleR);
  rest -= bend / 2;
  if (rest <= straight) return { x: CENTER.x + HALF_STRAIGHT - rest, y: CENTER.y + radius };
  rest -= straight;
  if (rest <= bend) return onBend(-1, Math.PI / 2 + rest / middleR);
  rest -= bend;
  if (rest <= straight) return { x: CENTER.x - HALF_STRAIGHT + rest, y: CENTER.y - radius };
  rest -= straight;
  return onBend(1, -Math.PI / 2 + rest / middleR);
}

function getEdge(from: number, to: number, radius: number): Point[] {
  const steps = Math.ceil((to - from) * 37) * CELL_STEPS;
  return Array.from({ length: steps + 1 }, (_, i) =>
    getTrackPoint(from + ((to - from) * i) / steps, radius)
  );
}

function toPath(points: readonly Point[]): string {
  return `M${points.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
}

function createSvg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
  ...children: (Node | string)[]
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
  el.append(...children);
  return el;
}

/** The balance point of an area, a good place for its label. */
function getCentroid(points: readonly Point[]): Point {
  let area = 0;
  let x = 0;
  let y = 0;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
  });
  return { x: x / (area * 3), y: y / (area * 3) };
}

function createSpot(
  className: string,
  label: string,
  pick: () => void,
  ...children: Node[]
): SVGGElement {
  const spot = createSvg(
    'g',
    { class: className, role: 'button', tabindex: 0, 'aria-label': label },
    ...children
  );
  spot.addEventListener('click', pick);
  spot.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    pick();
  });
  return spot;
}

/** The wheel laid out flat, for bets on neighbours and wheel sections. */
export function createRacetrack(engine: RouletteGameEngine, events: RacetrackEvents): Racetrack {
  const dialog = getElement('racetrack-dialog', HTMLDialogElement);
  const btnOpen = getElement('btn-racetrack', HTMLButtonElement);
  const btnClose = getElement('btn-close-racetrack', HTMLButtonElement);
  const track = getElement('racetrack', HTMLElement);
  const countControl = getElement('neighbour-count', HTMLElement);
  const countButtons = Array.from(countControl.querySelectorAll<HTMLButtonElement>('.seg-btn'));
  let count = 2;

  const canBet = () => {
    const player = engine.activePlayer;
    const isDone = engine.config.turnMode === 'sequential' && player.confirmed;
    return engine.roundState === 'BETTING_OPEN' && !player.isBot && !isDone;
  };

  function draw(): void {
    const { variant } = engine.config;
    const sequence = getWheelSequence(variant);
    const cell = 1 / sequence.length;
    // The zero, the middle of Voisins, sits at the right end
    const getStart = (pocket: PocketValue) => (sequence.indexOf(pocket) - 0.5) * cell;

    const cells = new Map<PocketValue, SVGGElement>();
    const highlight = (pocket: PocketValue | null) => {
      const marked = pocket === null ? [] : getNeighbours(pocket, count, variant);
      cells.forEach((el, p) => el.classList.toggle('is-marked', marked.includes(p)));
    };
    for (const pocket of sequence) {
      const start = getStart(pocket);
      const shape = [
        ...getEdge(start, start + cell, OUTER_R),
        ...getEdge(start, start + cell, INNER_R).toReversed(),
      ];
      const middle = getTrackPoint(start + cell / 2, (OUTER_R + INNER_R) / 2);
      const spot = createSpot(
        `track-cell is-${getPocketColor(pocket)}`,
        `${pocket} and neighbours`,
        () => events.neighboursPicked(pocket, count),
        createSvg('path', { d: toPath(shape) }),
        createSvg('text', { x: middle.x, y: middle.y }, String(pocket))
      );
      spot.addEventListener('pointerenter', () => highlight(pocket));
      spot.addEventListener('pointerleave', () => highlight(null));
      spot.addEventListener('focus', () => highlight(pocket));
      spot.addEventListener('blur', () => highlight(null));
      cells.set(pocket, spot);
    }

    const sections: SVGGElement[] = [];
    if (variant === 'european') {
      for (const section of ['voisins', 'orphelins', 'tiers'] as const) {
        const { label, arcs } = WHEEL_SECTIONS[section];
        const shape = arcs.flatMap(([first, last]) => {
          const start = getStart(first);
          let end = getStart(last) + cell;
          if (end < start) end += 1;
          return getEdge(start, end, INNER_R - 4);
        });
        sections.push(
          createSpot(
            'track-section',
            label,
            () => events.sectionPicked(section),
            createSvg('path', { d: toPath(shape) }),
            createSvg('text', { ...getCentroid(shape) }, label)
          )
        );
      }
    }

    track.replaceChildren(
      createSvg(
        'svg',
        { viewBox: `0 0 ${CENTER.x * 2} ${CENTER.y * 2}`, role: 'group', 'aria-label': 'Wheel' },
        ...sections,
        ...cells.values()
      )
    );
  }

  function syncCount(): void {
    for (const btn of countButtons) {
      const isActive = Number(btn.dataset.count) === count;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  btnOpen.addEventListener(
    'click',
    () => {
      if (!canBet() || dialog.open) return;
      draw();
      dialog.showModal();
    },
    { signal }
  );
  btnClose.addEventListener('click', () => dialog.close(), { signal });
  for (const btn of countButtons) {
    btn.addEventListener(
      'click',
      () => {
        count = Number(btn.dataset.count);
        syncCount();
      },
      { signal }
    );
  }
  syncCount();

  return {
    sync: () => {
      btnOpen.disabled = !canBet();
      if (!canBet() && dialog.open) dialog.close();
    },
    destroy: () => listeners.abort(),
  };
}
