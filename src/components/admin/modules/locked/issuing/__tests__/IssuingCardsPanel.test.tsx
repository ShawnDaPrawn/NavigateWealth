import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { IssuingCardsPanel } from '../IssuingCardsPanel';
import type { IssuingCard } from '../types';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('@/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const holder = { id: 'holder_1', name: 'Test Company', type: 'company' };
const card: IssuingCard = {
  id: 'card_1',
  last4: '0001',
  brand: 'Visa',
  expMonth: 3,
  expYear: 2030,
  currency: 'usd',
  cardholderId: holder.id,
  cardholderName: holder.name,
  status: 'active',
  created: 1750000000,
};

function serve({
  cards = [],
  cardholders = [holder],
}: {
  cards?: IssuingCard[];
  cardholders?: (typeof holder)[];
} = {}) {
  api.get.mockImplementation(async (path: string) => {
    if (path === '/issuing/cardholders') return { cardholders };
    if (path === '/issuing/cards') return { cards };
    throw new Error('Unexpected query ' + path);
  });
}

// Radix scrolls the selected option into view when opening the menu.
const scrollIntoView = Element.prototype.scrollIntoView;
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterAll(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
});

beforeEach(() => {
  vi.resetAllMocks();
  serve();
});

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

async function select(trigger: HTMLElement, name: string) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}

async function startCard() {
  renderWithQueryClient(<IssuingCardsPanel onNewCardholder={vi.fn()} />);
  await waitFor(() => expect(button('Create card').disabled).toBe(false));
  fireEvent.click(button('Create card'));
  expect(button('Create card').disabled).toBe(true);
  await select(screen.getByLabelText('Cardholder'), 'Test Company (company)');
}

describe('Virtual card issuance', () => {
  it('requires a cardholder and offers a way to create one', async () => {
    serve({ cardholders: [] });
    const onNewCardholder = vi.fn();
    renderWithQueryClient(<IssuingCardsPanel onNewCardholder={onNewCardholder} />);
    await screen.findByText(/No virtual cards yet/);
    expect(button('Create card').disabled).toBe(true);
    fireEvent.click(button('New cardholder'));
    expect(onNewCardholder).toHaveBeenCalledOnce();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('rejects a zero limit, sends the selected interval and cents, then lists the new card', async () => {
    const creation = Promise.withResolvers<unknown>();
    api.post.mockReturnValueOnce(creation.promise);
    await startCard();
    const limit = screen.getByLabelText(/Spending limit/);
    fireEvent.change(limit, { target: { value: '0' } });
    screen.getByText('Enter a valid positive amount.');
    expect(button('Create card').disabled).toBe(true);
    fireEvent.change(limit, { target: { value: '124.05' } });
    screen.getByText('$124.05 monthly');
    await select(screen.getByText('Monthly', { selector: 'span' }), 'Weekly');
    screen.getByText('$124.05 weekly');
    fireEvent.click(button('Create card'));
    const pending = await screen.findByRole<HTMLButtonElement>('button', { name: 'Creating' });
    expect(pending.disabled).toBe(true);
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/issuing/cards', {
      cardholderId: holder.id,
      spendingLimitAmount: 12405,
      spendingLimitInterval: 'weekly',
    });
    serve({ cards: [card] });
    creation.resolve({ card });
    await screen.findByText('•••• •••• •••• 0001');
    screen.getByText('Test Company · 03/30 · Visa');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toast.success).toHaveBeenCalledWith('Virtual card created');
  });

  it('omits a blank limit and keeps the selected holder on failure', async () => {
    api.post.mockRejectedValueOnce(new Error('Issuing unavailable'));
    await startCard();
    fireEvent.click(button('Create card'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to create card', {
        description: 'Issuing unavailable',
      }),
    );
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/issuing/cards', { cardholderId: holder.id });
    const form = within(screen.getByRole('dialog'));
    await form.findByRole('button', { name: 'Create card' });
    expect(form.getByLabelText('Cardholder').textContent).toBe('Test Company (company)');
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('Virtual card details', () => {
  it('fetches details only on explicit reveal and hides them again on reopen', async () => {
    serve({ cards: [card] });
    const secrets = {
      number: 'test-number-0001',
      cvc: '123',
      expMonth: 3,
      expYear: 2030,
      last4: '0001',
    };
    api.post.mockResolvedValueOnce({ secrets });
    renderWithQueryClient(<IssuingCardsPanel onNewCardholder={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'View details' }));
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.queryByText(secrets.number)).toBeNull();
    fireEvent.click(button('Reveal card number'));
    await screen.findByText(secrets.number);
    screen.getByText(secrets.cvc);
    screen.getByText('03 / 2030');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(button('View details'));
    expect(screen.queryByText(secrets.number)).toBeNull();
    expect(screen.queryByText(secrets.cvc)).toBeNull();
    expect(button('Reveal card number').disabled).toBe(false);
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/issuing/cards/card_1/secrets');
  });

  it('keeps data hidden after a rejected reveal and allows a second request', async () => {
    serve({ cards: [card] });
    api.post.mockRejectedValueOnce(new Error('Action denied'));
    renderWithQueryClient(<IssuingCardsPanel onNewCardholder={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'View details' }));
    fireEvent.click(button('Reveal card number'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to reveal card', {
        description: 'Action denied',
      }),
    );
    await waitFor(() => expect(button('Reveal card number').disabled).toBe(false));
    expect(screen.queryByRole('button', { name: 'Copy CVC' })).toBeNull();
  });
});
