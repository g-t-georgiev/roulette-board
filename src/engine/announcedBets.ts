import {
  generateAllBetHotspots,
  getWheelSequence,
  type BetInput,
  type PocketValue,
  type WheelVariant,
} from './rouletteEngine';

/** Bets on a part of the European wheel. The croupier spreads the chips over the table. */
export type WheelSection = 'voisins' | 'tiers' | 'orphelins';

export const WHEEL_SECTIONS: Record<
  WheelSection,
  {
    label: string;
    /** The parts of the wheel in clockwise order, each from its first to its last pocket. */
    arcs: readonly (readonly [number, number])[];
    /** The numbers of each bet, and its chips. */
    bets: readonly { numbers: readonly number[]; chips: number }[];
  }
> = {
  voisins: {
    label: 'Voisins',
    arcs: [[22, 25]],
    bets: [
      { numbers: [0, 2, 3], chips: 2 },
      { numbers: [4, 7], chips: 1 },
      { numbers: [12, 15], chips: 1 },
      { numbers: [18, 21], chips: 1 },
      { numbers: [19, 22], chips: 1 },
      { numbers: [25, 26, 28, 29], chips: 2 },
      { numbers: [32, 35], chips: 1 },
    ],
  },
  tiers: {
    label: 'Tiers',
    arcs: [[27, 33]],
    bets: [
      { numbers: [5, 8], chips: 1 },
      { numbers: [10, 11], chips: 1 },
      { numbers: [13, 16], chips: 1 },
      { numbers: [23, 24], chips: 1 },
      { numbers: [27, 30], chips: 1 },
      { numbers: [33, 36], chips: 1 },
    ],
  },
  orphelins: {
    label: 'Orphelins',
    arcs: [
      [17, 6],
      [1, 9],
    ],
    bets: [
      { numbers: [1], chips: 1 },
      { numbers: [6, 9], chips: 1 },
      { numbers: [14, 17], chips: 1 },
      { numbers: [17, 20], chips: 1 },
      { numbers: [31, 34], chips: 1 },
    ],
  },
};

function toBetInput(
  numbers: readonly PocketValue[],
  stake: number,
  variant: WheelVariant
): BetInput {
  const spot = generateAllBetHotspots(variant).find(
    ({ coveredNumbers }) =>
      coveredNumbers.length === numbers.length && numbers.every((n) => coveredNumbers.includes(n))
  );
  if (!spot) throw new Error(`No bet covers exactly ${numbers.join(', ')}`);
  const { type, coveredNumbers, label, id } = spot;
  return { type, coveredNumbers, label, hotspotId: id, stake };
}

/** The wheel sections exist only on the European wheel. */
export function getSectionBets(section: WheelSection, chip: number): BetInput[] {
  return WHEEL_SECTIONS[section].bets.map(({ numbers, chips }) =>
    toBetInput(numbers, chip * chips, 'european')
  );
}

/** A pocket and its neighbours on both sides of the wheel, in clockwise order. */
export function getNeighbours(
  pocket: PocketValue,
  count: number,
  variant: WheelVariant
): PocketValue[] {
  const sequence = getWheelSequence(variant);
  const center = sequence.indexOf(pocket);
  return Array.from({ length: count * 2 + 1 }, (_, i) => {
    const idx = center - count + i;
    return sequence[(idx + sequence.length) % sequence.length];
  });
}

export function getNeighbourBets(
  pocket: PocketValue,
  count: number,
  chip: number,
  variant: WheelVariant
): BetInput[] {
  return getNeighbours(pocket, count, variant).map((n) => toBetInput([n], chip, variant));
}
