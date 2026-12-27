/** The key inspector never says "nothing" about values it could not read. */
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api, APIError } from '@/utils/api/client';
import type { Client } from '../../types';
import { KeyInspectorTab } from '../KeyInspectorTab';

vi.mock('@/utils/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const get = vi.spyOn(api, 'get');
const open = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <KeyInspectorTab selectedClient={{ id: 'c1', firstName: 'Maya', lastName: 'N' } as Client} />
    </QueryClientProvider>,
  );
const nothing = () => screen.queryByText('No Key Data Available');

afterEach(() => get.mockReset());

it('tells staff who may not see the values that they may not', async () => {
  get.mockRejectedValue(new APIError('Super admin access required', 403));
  open();
  expect(await screen.findByText(/don't have access to client key values/)).toBeTruthy();
  expect(screen.getByText(/Only a super admin/)).toBeTruthy();
  expect(nothing()).toBeNull();
});

it('offers another try when the values did not load', async () => {
  get.mockRejectedValueOnce(new APIError('Failed to fetch value', 500));
  get.mockResolvedValueOnce({ value: { medical_aid_total_premium: 3500 } });
  open();
  expect(nothing()).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('This client has 1 active key in 1 category')).toBeTruthy();
  // When they were worked out is not stored, so no time is shown for it.
  expect(screen.queryByText('Last Updated')).toBeNull();
});

it('says there is nothing only when the client has no values', async () => {
  get.mockRejectedValue(new APIError('Key not found', 404));
  open();
  expect(nothing()).toBeNull();
  expect(await screen.findByText('No Key Data Available')).toBeTruthy();
});
