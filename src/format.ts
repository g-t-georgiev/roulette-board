const wholeDollars = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const dollarsAndCents = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Formats play money the same way in every browser language, e.g. $1,000 or $2.50. */
export function formatMoney(amount: number): string {
  const format = Number.isInteger(amount) ? wholeDollars : dollarsAndCents;
  return `$${format.format(amount)}`;
}

/** Shows the sign of a win or loss, e.g. +$25 or -$10. */
export function formatProfit(amount: number): string {
  if (amount === 0) return formatMoney(0);
  return `${amount > 0 ? '+' : '-'}${formatMoney(Math.abs(amount))}`;
}
