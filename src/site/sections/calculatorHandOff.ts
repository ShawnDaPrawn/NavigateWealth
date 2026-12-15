/**
 * "Take this further" between the public calculators: the links from one
 * calculator's answer to the next public calculator, and the figures they
 * carry.
 *
 * The links are the definitions' own `handOffs`, the ones the admin follows,
 * kept to those that open another public calculator. The figures are handed
 * over in this module's memory, not in the address, the browser's storage or
 * the history entry, so they live only as long as the page does and are never
 * sent anywhere (§23.4). The next page takes them once, when it opens.
 *
 * Pure apart from that one parcel: no React.
 */
import {
  findPublicCalculator,
  type PublicCalculator,
} from '../../shared/calculators/publicCatalogue';
import type { CalculatorResult, CalculatorValues } from '../../shared/calculators/types';

export interface PublicHandOff {
  to: PublicCalculator;
  label: string;
  values: CalculatorValues;
}

/** The links this answer offers to other public calculators, with what each carries. */
export function publicHandOffs(
  calculator: PublicCalculator,
  values: CalculatorValues,
  result: CalculatorResult | null,
): PublicHandOff[] {
  if (!result) return [];
  return (calculator.definition.handOffs ?? []).flatMap((handOff) => {
    const to = findPublicCalculator(handOff.to);
    if (!to || to.id === calculator.id) return [];
    const carried = handOff.carry(values, result);
    return carried && Object.keys(carried).length > 0
      ? [{ to, label: handOff.label, values: carried }]
      : [];
  });
}

export interface Arrival {
  from: PublicCalculator;
  values: CalculatorValues;
}

let parcel: { from: string; to: string; values: CalculatorValues } | null = null;

/** Holds the figures for the calculator the visitor is about to open. */
export function handOver(from: string, handOff: PublicHandOff): void {
  parcel = { from, to: handOff.to.id, values: { ...handOff.values } };
}

/**
 * The figures handed to this calculator, if the visitor came by "Take this
 * further". Only reads: `settleArrival` lets them go once the page has them.
 */
export function arrivalFor(id: string): Arrival | null {
  if (!parcel || parcel.to !== id) return null;
  const from = findPublicCalculator(parcel.from);
  return from ? { from, values: parcel.values } : null;
}

/** Forgets the figures handed to this calculator: the page that took them holds them now. */
export function settleArrival(id: string): void {
  if (parcel?.to === id) parcel = null;
}
