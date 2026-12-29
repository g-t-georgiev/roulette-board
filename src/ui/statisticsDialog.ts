import { getPocketColor, type RouletteGameEngine } from '../engine/rouletteEngine';
import { formatMoney, formatProfit } from '../format';
import { MAX_ROUNDS, type Statistics } from '../game/statistics';
import { createElement, getElement } from './dom';
import { createProfitChart } from './profitChart';

const FIRST_ROWS = 5;

function createFigure(label: string, value: string): HTMLElement {
  return createElement(
    'div',
    'figure',
    createElement('span', 'field-label', label),
    createElement('strong', '', value)
  );
}

/** Results and profit of each seat. Returns a function that removes its listeners. */
export function createStatisticsDialog(
  engine: RouletteGameEngine,
  statistics: Statistics,
  events: { opened: () => void; closed: () => void }
): () => void {
  const dialog = getElement('statistics-dialog', HTMLDialogElement);
  const btnOpen = getElement('btn-statistics', HTMLButtonElement);
  const btnClose = getElement('btn-close-statistics', HTMLButtonElement);
  const btnClear = getElement('btn-clear-statistics', HTMLButtonElement);
  const seatSelect = getElement('statistics-seat', HTMLSelectElement);
  const content = getElement('statistics-content', HTMLElement);
  const clearLabel = btnClear.textContent;
  let isClearing = false;
  let showAll = false;

  function createTable(rounds: ReturnType<Statistics['getSeat']>['rounds']): HTMLElement {
    const rows = rounds
      .toReversed()
      .slice(0, showAll ? MAX_ROUNDS : FIRST_ROWS)
      .map(({ pocket, bet, profit }) =>
        createElement(
          'tr',
          '',
          createElement(
            'td',
            '',
            createElement('span', `result-badge is-${getPocketColor(pocket)}`, String(pocket))
          ),
          createElement('td', '', formatMoney(bet)),
          createElement('td', '', formatProfit(profit))
        )
      );
    const head = ['Result', 'Bet', 'Profit'].map((label) => createElement('th', '', label));
    return createElement(
      'table',
      'rounds-table',
      createElement('thead', '', createElement('tr', '', ...head)),
      createElement('tbody', '', ...rows)
    );
  }

  function draw(): void {
    btnClear.textContent = isClearing ? 'Clear for All Seats?' : clearLabel;
    const { rounds, profit, totalBet, biggestWin } = statistics.getSeat(seatSelect.value);
    const { red, black, green } = statistics.countColors();
    btnClear.disabled = red + black + green === 0;
    if (rounds.length === 0) {
      content.replaceChildren(createElement('p', 'field-label', 'No rounds played yet.'));
      return;
    }
    content.replaceChildren(
      createElement(
        'div',
        'figures',
        createFigure('Profit', formatProfit(profit)),
        createFigure('Rounds', String(rounds.length)),
        createFigure('Total Bet', formatMoney(totalBet)),
        createFigure('Biggest Win', formatMoney(biggestWin))
      ),
      createProfitChart(rounds),
      createElement(
        'div',
        'figures',
        createFigure('Red', String(red)),
        createFigure('Black', String(black)),
        createFigure('Zero', String(green))
      ),
      createTable(rounds)
    );
    if (rounds.length > FIRST_ROWS && !showAll) {
      const btnMore = createElement('button', 'btn-secondary', 'Show More');
      btnMore.type = 'button';
      btnMore.addEventListener('click', () => {
        showAll = true;
        draw();
      });
      content.append(btnMore);
    }
  }

  function open(): void {
    if (dialog.open) return;
    isClearing = false;
    showAll = false;
    seatSelect.replaceChildren(
      ...engine.players.map(({ id, name }) => {
        const option = createElement('option', '', name);
        option.value = id;
        return option;
      })
    );
    seatSelect.value = (engine.players.find((p) => !p.isBot) ?? engine.players[0]).id;
    seatSelect.hidden = engine.players.length === 1;
    draw();
    dialog.showModal();
    events.opened();
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  btnOpen.addEventListener('click', open, { signal });
  btnClose.addEventListener('click', () => dialog.close(), { signal });
  dialog.addEventListener('close', events.closed, { signal });
  seatSelect.addEventListener('change', draw, { signal });
  btnClear.addEventListener(
    'click',
    () => {
      // The second click clears, because nothing can bring the numbers back
      if (isClearing) statistics.clear();
      isClearing = !isClearing;
      draw();
    },
    { signal }
  );

  return () => listeners.abort();
}
