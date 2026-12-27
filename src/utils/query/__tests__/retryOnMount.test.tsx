import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { retryOnMount } from '../retryOnMount';

const read = vi.fn();
const usePeople = () => useQuery({ queryKey: ['people'], queryFn: read });

/** Always there while the list is, like the dialogs beside a list. */
function Dialog() {
  usePeople();
  return null;
}

function List() {
  const people = usePeople();
  if (people.isLoading) return <p>Loading</p>;
  return (
    <>
      <p>{people.isError ? 'Could not be loaded' : 'The people'}</p>
      <Dialog />
    </>
  );
}

let client: QueryClient;
const open = () =>
  render(
    <QueryClientProvider client={client}>
      <List />
    </QueryClientProvider>,
  );
/** In small steps, so that the screen is drawn in between. */
async function wait(ms: number) {
  for (let i = 0; i < 20; i++) await act(() => vi.advanceTimersByTimeAsync(ms / 20));
}

beforeEach(() => {
  vi.useFakeTimers();
  read.mockReset();
  // Fails after a moment, as a request does.
  read.mockImplementation(
    () => new Promise((_, reject) => setTimeout(() => reject(new Error('No')), 10)),
  );
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000, retryOnMount } },
  });
});

afterEach(() => {
  client.clear();
  vi.useRealTimers();
});

it('asks once and says that it failed, though a part of the screen reads the same thing', async () => {
  open();
  await wait(1_000);
  expect(read).toHaveBeenCalledTimes(1);
  screen.getByText('Could not be loaded');
});

it('asks again when the screen is opened later', async () => {
  const first = open();
  await wait(1_000);
  first.unmount();
  await wait(60_000);
  read.mockResolvedValue(['A person']);
  open();
  await wait(1_000);
  expect(read).toHaveBeenCalledTimes(2);
  screen.getByText('The people');
});
