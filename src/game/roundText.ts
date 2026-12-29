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

/** Says what each player gained or lost overall, not only what was paid back. */
export function describeResults(
  players: readonly Player[],
  summary: RoundSettlementSummary
): string {
  return players
    .flatMap((player) => {
      const totals = summary.playerTotals[player.id];
      if (!totals || totals.wagered === 0) return [];
      const { net, returned } = totals;
      if (net > 0) return [`${player.name} won ${formatMoney(net)}`];
      if (net === 0) return [`${player.name} broke even`];
      const lost = `${player.name} lost ${formatMoney(-net)}`;
      return [returned > 0 ? `${lost} and got ${formatMoney(returned)} back` : lost];
    })
    .join(', ');
}
