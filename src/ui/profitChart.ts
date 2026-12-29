import { formatProfit } from '../format';
import { type SeatStatistics } from '../game/statistics';
import { createElement, createSvg } from './dom';

const WIDTH = 560;
const HEIGHT = 170;
const PLOT = { left: 64, right: 548, top: 12, bottom: 158 } as const;

/** A round step of 1, 2, or 5 that gives about three grid lines. */
function getGridStep(range: number): number {
  const rough = range / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((factor) => factor * power >= rough) ?? 10;
  return Math.max(1, step * power);
}

/** The profit after every round, starting at zero. */
export function createProfitChart(rounds: SeatStatistics['rounds']): HTMLElement {
  const totals = [0, ...rounds.map((round) => round.total)];
  const step = getGridStep(Math.max(1, Math.max(...totals) - Math.min(...totals)));
  const low = Math.floor(Math.min(...totals) / step) * step;
  const high = Math.max(low + step, Math.ceil(Math.max(...totals) / step) * step);
  const getX = (i: number) => PLOT.left + ((PLOT.right - PLOT.left) * i) / (totals.length - 1);
  const getY = (value: number) =>
    PLOT.bottom - ((PLOT.bottom - PLOT.top) * (value - low)) / (high - low);

  const grid: SVGElement[] = [];
  for (let i = 0; i <= Math.round((high - low) / step); i += 1) {
    const value = low + i * step;
    const y = getY(value);
    grid.push(
      createSvg('line', {
        class: value === 0 ? 'chart-zero' : 'chart-grid',
        x1: PLOT.left,
        x2: PLOT.right,
        y1: y,
        y2: y,
      }),
      createSvg('text', { x: PLOT.left - 10, y }, formatProfit(value))
    );
  }

  const cursor = createSvg('line', { class: 'chart-cursor', y1: PLOT.top, y2: PLOT.bottom });
  const dot = createSvg('circle', { class: 'chart-dot', r: 5 });
  const svg = createSvg(
    'svg',
    {
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      role: 'img',
      'aria-label': `Profit over ${rounds.length} rounds, now ${formatProfit(totals.at(-1) ?? 0)}`,
    },
    ...grid,
    createSvg('polyline', {
      class: 'chart-line',
      points: totals.map((total, i) => `${getX(i).toFixed(1)},${getY(total).toFixed(1)}`).join(' '),
    }),
    cursor,
    dot
  );
  const tooltip = createElement('div', 'chart-tooltip');
  const chart = createElement('div', 'profit-chart', tooltip);
  chart.prepend(svg);

  chart.addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * WIDTH;
    const share = (x - PLOT.left) / (PLOT.right - PLOT.left);
    const i = Math.min(totals.length - 1, Math.max(0, Math.round(share * (totals.length - 1))));
    cursor.setAttribute('x1', String(getX(i)));
    cursor.setAttribute('x2', String(getX(i)));
    dot.setAttribute('cx', String(getX(i)));
    dot.setAttribute('cy', String(getY(totals[i])));
    tooltip.replaceChildren(
      createElement('strong', '', formatProfit(totals[i])),
      i === 0 ? 'Start' : `Round ${i}, result ${rounds[i - 1].pocket}`
    );
    // Stays inside the chart at both ends
    const position = getX(i) / WIDTH;
    tooltip.style.left = `${position * 100}%`;
    tooltip.style.transform = `translateX(${position > 0.5 ? 'calc(-100% - 10px)' : '10px'})`;
    chart.classList.add('is-active');
  });
  chart.addEventListener('pointerleave', () => chart.classList.remove('is-active'));
  return chart;
}
