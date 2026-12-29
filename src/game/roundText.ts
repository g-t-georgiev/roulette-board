import { type LuckyNumber } from '../engine/luckyNumbers';
import {
  getPocketColor,
  type Player,
  type PocketValue,
  type RoundSettlementSummary,
} from '../engine/rouletteEngine';
import { formatMoney } from '../format';

export function describePocket(pocket: PocketValue): string {
  const color = getPocketColor(pocket);
  if (pocket === 0 || pocket === '00') return `${pocket} ${color}`;
  return `${pocket} ${color}, ${pocket % 2 === 0 ? 'even' : 'odd'}, ${pocket <= 18 ? 'low' : 'high'}`;
}

export function describeLuckyNumbers(numbers: readonly LuckyNumber[]): string {
  const list = numbers.map(({ pocket, multiplier }) => `${pocket} pays ${multiplier} to 1`);
  return `Lucky: ${list.join(', ')}`;
}

/** Says what each player gained or lost overall, not only what was paid back. */
export function describeResults(
  players: readonly Player[],
  summary: RoundSettlementSummary
): string {
  return players
    .flatMap((player) => {
      const waiting = summary.results
        .filter((res) => res.imprisoned && res.bet.playerId === player.id)
        .reduce((sum, res) => sum + res.bet.stake, 0);
      const inPrison = waiting > 0 ? [`${player.name} has ${formatMoney(waiting)} in prison`] : [];
      const totals = summary.playerTotals[player.id];
      if (!totals || totals.wagered === 0) return inPrison;
      const { net, returned } = totals;
      if (net > 0) return [`${player.name} won ${formatMoney(net)}`, ...inPrison];
      if (net === 0) return [`${player.name} broke even`, ...inPrison];
      const lost = `${player.name} lost ${formatMoney(-net)}`;
      return [returned > 0 ? `${lost} and got ${formatMoney(returned)} back` : lost, ...inPrison];
    })
    .join(', ');
}
