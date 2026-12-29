import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CalculatorDefinition, CalculatorValues } from '@/shared/calculators/types';
import { ageFromDateOfBirth, usePrefill } from '../framework/usePrefill';

vi.mock('../../api', () => ({ calculatorPrefillApi: { tax: async () => ({}) } }));

const calculator = {
  fields: [{ key: 'age', label: 'Age' }],
  prefill: {
    source: 'tax',
    map: (data: Record<string, unknown>) =>
      data.ageFromDateOfBirth ? { age: data.ageFromDateOfBirth } : {},
  },
} as unknown as CalculatorDefinition<CalculatorValues>;

it.each([
  ['on the profile itself', { dateOfBirth: '1980-05-05' }],
  ['in the block from sign-up', { personalInformation: { dateOfBirth: '1980-05-05' } }],
])('fills the age in from a date of birth %s', async (_where, profile) => {
  const apply = vi.fn((values: Partial<CalculatorValues>) => Object.keys(values));
  const client = { id: 'c1', firstName: 'Ada', lastName: 'Example', email: '', profile };
  const { result } = renderHook(() => usePrefill(calculator, client, apply), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    ),
  });
  await waitFor(() => expect(result.current.status).toBe('filled'));
  expect(apply).toHaveBeenCalledWith({ age: ageFromDateOfBirth('1980-05-05', new Date()) });
  expect(result.current).toMatchObject({ fields: ['Age'], found: 1 });
});
