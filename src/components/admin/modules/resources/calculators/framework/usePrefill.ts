import { useEffect, useRef, useState } from 'react';
import { ageOnDate } from '@/shared/client-profile/age';
import { saToday } from '@/shared/compliance/calendar';
import { TAX_YEAR_END } from '@/shared/tax/taxPeriod';
import { useQuery } from '@tanstack/react-query';
import type {
  CalculatorDefinition,
  CalculatorValues,
} from '../../../../../../shared/calculators/types';
import { resourceKeys } from '../../../../../../utils/queryKeys';
import { calculatorPrefillApi } from '../../api';
import type { CalculatorClient } from './subject';

/** Whole years since a date of birth, or undefined when it cannot be read. */
export function ageFromDateOfBirth(value: unknown, today: Date): number | undefined {
  const age = ageOnDate(typeof value === 'string' ? value : undefined, saToday(today));
  return age && age < 120 ? age : undefined;
}

export type PrefillState =
  | { status: 'idle' | 'loading' | 'error' }
  /**
   * `fields` are the labels of the inputs that were filled. `found` counts the
   * inputs the profile had a figure for, so "nothing on the profile" can be
   * told from "the adviser had already set them".
   */
  | { status: 'filled'; fields: string[]; found: number };

/**
 * When a client is chosen, fills the calculator's inputs from what the system
 * holds about them: once per client, and only the fields the profile has.
 *
 * The figures arrive after the screen is usable, so `apply` decides which of
 * them still belong on it (the workspace keeps anything the adviser has set
 * or opened in the meantime) and returns the keys it took.
 */
export function usePrefill(
  calculator: CalculatorDefinition<CalculatorValues>,
  client: CalculatorClient | null,
  apply: (values: Partial<CalculatorValues>) => string[],
): PrefillState & { retry: () => void; reapply: () => void } {
  const prefill = calculator.prefill;
  const clientId = client?.id ?? '';
  const query = useQuery({
    queryKey: resourceKeys.calculatorPrefill(prefill?.source ?? 'none', clientId),
    queryFn: () => calculatorPrefillApi[prefill!.source](clientId),
    enabled: Boolean(prefill && clientId),
    staleTime: 5 * 60 * 1000,
  });

  const [filled, setFilled] = useState<{
    clientId: string;
    fields: string[];
    found: number;
  } | null>(null);
  const appliedFor = useRef('');
  // Raised to fill the same client's figures in again, after a reset.
  const [round, setRound] = useState(0);
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    if (!prefill || !client || !query.data || appliedFor.current === client.id) return;
    appliedFor.current = client.id;
    const personal = (client.profile?.personalInformation ?? {}) as Record<string, unknown>;
    const birth = client.profile?.dateOfBirth ?? personal.dateOfBirth;
    const mapped = prefill.map({
      ...query.data,
      ageFromDateOfBirth:
        prefill.source === 'tax' && typeof birth === 'string'
          ? ageOnDate(birth, TAX_YEAR_END)
          : ageFromDateOfBirth(birth, new Date()),
    });
    const taken = applyRef.current(mapped as Partial<CalculatorValues>);
    setFilled({
      clientId: client.id,
      fields: calculator.fields
        .filter((field) => taken.includes(field.key))
        .map((field) => field.label),
      found: Object.keys(mapped).length,
    });
  }, [prefill, client, query.data, calculator.fields, round]);

  useEffect(() => {
    if (!clientId) appliedFor.current = '';
  }, [clientId]);

  const retry = () => void query.refetch();
  const reapply = () => {
    appliedFor.current = '';
    setRound((current) => current + 1);
  };
  if (!prefill || !client) return { status: 'idle', retry, reapply };
  if (query.isError) return { status: 'error', retry, reapply };
  if (filled?.clientId === client.id) {
    return { status: 'filled', fields: filled.fields, found: filled.found, retry, reapply };
  }
  return { status: 'loading', retry, reapply };
}
