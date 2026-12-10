import { useEffect, useRef, useState } from 'react';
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
  if (typeof value !== 'string' || !value) return undefined;
  const born = new Date(value);
  if (Number.isNaN(born.getTime())) return undefined;
  let age = today.getFullYear() - born.getFullYear();
  const beforeBirthday =
    today.getMonth() < born.getMonth() ||
    (today.getMonth() === born.getMonth() && today.getDate() < born.getDate());
  if (beforeBirthday) age -= 1;
  return age > 0 && age < 120 ? age : undefined;
}

export type PrefillState =
  | { status: 'idle' | 'loading' | 'error' }
  /** The labels of the fields that were filled; empty when the profile had nothing. */
  | { status: 'filled'; fields: string[] };

/**
 * When a client is chosen, fills the calculator's inputs from what the system
 * holds about them: once per client, and only the fields the profile has.
 */
export function usePrefill(
  calculator: CalculatorDefinition<CalculatorValues>,
  client: CalculatorClient | null,
  apply: (values: Partial<CalculatorValues>) => void,
): PrefillState & { retry: () => void } {
  const prefill = calculator.prefill;
  const clientId = client?.id ?? '';
  const query = useQuery({
    queryKey: resourceKeys.calculatorPrefill(prefill?.source ?? 'none', clientId),
    queryFn: () => calculatorPrefillApi[prefill!.source](clientId),
    enabled: Boolean(prefill && clientId),
    staleTime: 5 * 60 * 1000,
  });

  const [filled, setFilled] = useState<{ clientId: string; fields: string[] } | null>(null);
  const appliedFor = useRef('');
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    if (!prefill || !client || !query.data || appliedFor.current === client.id) return;
    appliedFor.current = client.id;
    const personal = (client.profile?.personalInformation ?? {}) as Record<string, unknown>;
    const mapped = prefill.map({
      ...query.data,
      ageFromDateOfBirth: ageFromDateOfBirth(personal.dateOfBirth, new Date()),
    });
    applyRef.current(mapped as Partial<CalculatorValues>);
    setFilled({
      clientId: client.id,
      fields: calculator.fields.filter((field) => field.key in mapped).map((field) => field.label),
    });
  }, [prefill, client, query.data, calculator.fields]);

  useEffect(() => {
    if (!clientId) appliedFor.current = '';
  }, [clientId]);

  const retry = () => void query.refetch();
  if (!prefill || !client) return { status: 'idle', retry };
  if (query.isError) return { status: 'error', retry };
  if (filled?.clientId === client.id) return { status: 'filled', fields: filled.fields, retry };
  return { status: 'loading', retry };
}
