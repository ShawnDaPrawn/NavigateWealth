import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { TreasuryManagerPanel } from '../TreasuryManagerPanel';
import type { BankDetails, PlatformBalance, TreasuryBalance, TreasuryTransaction } from '../types';

// Keep the dialogs, query invalidation, and API request construction real.
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('@/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const balance = { currency: 'gbp', cash: 10301, inboundPending: 50, outboundPending: 600 };
const bank: BankDetails = {
  type: 'gb_bank_account',
  currency: 'gbp',
  bankName: 'Example Bank',
  accountHolderName: null,
  status: 'active',
  routingNumber: '01-23-45',
  accountNumberLast4: '6789',
  accountNumber: null,
  supportedNetworks: ['faster_payments'],
};

function serve({
  accountError,
  bankDetails = [],
  treasury = balance,
  platform = { available: [], pending: [] },
  transactions = [],
}: {
  accountError?: Error;
  bankDetails?: BankDetails[];
  treasury?: TreasuryBalance;
  platform?: PlatformBalance;
  transactions?: TreasuryTransaction[];
} = {}) {
  api.get.mockImplementation(async (path: string) => {
    switch (path) {
      case '/treasury/financial-account':
        if (accountError) throw accountError;
        return {
          account: {
            status: 'open',
            currency: 'gbp',
            accountHolderName: 'Test Company',
            bankDetails,
          },
        };
      case '/treasury/balance':
        return { balance: treasury };
      case '/treasury/platform-balance':
        return { balance: platform };
      case '/treasury/transactions?limit=25':
        return { transactions };
      default:
        throw new Error('Unexpected query ' + path);
    }
  });
}

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function fill(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function openDialog(action: 'Deposit' | 'Send') {
  renderWithQueryClient(<TreasuryManagerPanel />);
  await waitFor(() => expect(button(action).disabled).toBe(false));
  fireEvent.click(button(action));
  return within(screen.getByRole('dialog'));
}

beforeEach(() => {
  vi.resetAllMocks();
  serve();
});

describe('Treasury account', () => {
  it('blocks both money movements when account lookup fails even if balances load', async () => {
    serve({ accountError: new Error('Account suspended') });
    renderWithQueryClient(<TreasuryManagerPanel />);
    await screen.findByText(/Failed to load the financial account: Account suspended/);
    await screen.findByText('£103.01');
    expect(button('Deposit').disabled).toBe(true);
    expect(button('Send').disabled).toBe(true);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('keeps cash and each kind of pending balance separate for each currency', async () => {
    serve({
      treasury: {
        ...balance,
        perCurrency: [
          balance,
          { currency: 'usd', cash: 808, inboundPending: 101, outboundPending: 0 },
        ],
      },
      platform: {
        available: [{ currency: 'eur', amount: 34567 }],
        pending: [{ currency: 'eur', amount: 200 }],
      },
    });
    renderWithQueryClient(<TreasuryManagerPanel />);
    await screen.findByText('£103.01 · $8.08');
    screen.getByText('Pending in: £0.50 · $1.01');
    screen.getByText('Pending out: £6.00 · $0.00');
    await screen.findByText('€345.67');
    screen.getByText('Pending: €2.00');
  });

  it('labels UK and SEPA bank details correctly and shows the masked number if only the last four are available', async () => {
    serve({
      bankDetails: [
        bank,
        {
          ...bank,
          type: 'sepa_bank_account',
          currency: 'eur',
          accountHolderName: 'Euro Company',
          routingNumber: 'EXAMPLE1',
          accountNumber: 'DE00EXAMPLE',
          accountNumberLast4: null,
          supportedNetworks: ['sepa'],
        },
      ],
    });
    renderWithQueryClient(<TreasuryManagerPanel />);
    await screen.findByText('Sort code');
    screen.getByText('Test Company');
    screen.getByText('•••• 6789');
    screen.getByText('Euro Company');
    screen.getByText('BIC / SWIFT');
    screen.getByText('IBAN');
    screen.getByText('DE00EXAMPLE');
    expect(screen.queryByText('Routing number')).toBeNull();
  });
});

describe('Deposit', () => {
  it('requires a positive amount and a nonblank origin, and discards a cancelled deposit', async () => {
    await openDialog('Deposit');
    fill('Amount', '0.00');
    fill('Origin payment method', 'pm_bank');
    expect(button('Deposit').disabled).toBe(true);
    fill('Origin payment method', '   ');
    fill('Amount', '10');
    expect(button('Deposit').disabled).toBe(true);
    fill('Origin payment method', 'pm_bank');
    fireEvent.click(button('Cancel'));
    fireEvent.click(button('Deposit'));
    expect(screen.getByLabelText<HTMLInputElement>('Amount').value).toBe('');
    expect(screen.getByLabelText<HTMLInputElement>('Origin payment method').value).toBe('');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('retains a failed deposit for retry and refreshes balances on success', async () => {
    const transfer = Promise.withResolvers<unknown>();
    api.post.mockRejectedValueOnce(new Error('Bank offline')).mockReturnValueOnce(transfer.promise);
    const dialog = await openDialog('Deposit');
    fill('Amount', '12.04');
    fill('Origin payment method', ' pm_bank ');
    fill(/Description/, ' Top up ');
    dialog.getByText('£12.04');
    fireEvent.click(button('Deposit'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Deposit failed', { description: 'Bank offline' }),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>('Amount').value).toBe('12.04');
    fireEvent.click(await dialog.findByRole('button', { name: 'Deposit' }));
    const pending = await dialog.findByRole<HTMLButtonElement>('button', { name: 'Processing' });
    expect(pending.disabled).toBe(true);
    fireEvent.click(pending);
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post).toHaveBeenLastCalledWith(
      '/treasury/deposit',
      {
        amount: 1204,
        currency: 'gbp',
        originPaymentMethod: 'pm_bank',
        description: 'Top up',
        idempotencyKey: expect.stringMatching(/.+/),
      },
      { retryTransientFailures: true },
    );
    // A manual resubmission is a new action, distinct from transport retries.
    expect(api.post.mock.calls[0][1].idempotencyKey).not.toBe(
      api.post.mock.calls[1][1].idempotencyKey,
    );
    serve({ treasury: { ...balance, inboundPending: 1254 } });
    transfer.resolve({ transfer: { id: 'transfer_1', amount: 1204, status: 'processing' } });
    await screen.findByText('Pending in: £12.54');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toast.success).toHaveBeenCalledWith('Deposit initiated');
  });
});

describe('Send payment', () => {
  it('requires a recipient and makes no payment on review, back or cancel', async () => {
    await openDialog('Send');
    fill('Amount', '9.30');
    fill('Destination payment method', '  ');
    expect(button('Continue').disabled).toBe(true);
    fill('Destination payment method', 'pm_vendor');
    fireEvent.click(button('Continue'));
    screen.getByText(/cannot be undone/);
    expect(screen.queryByText('Customer')).toBeNull();
    fireEvent.click(button('Back'));
    fireEvent.click(button('Cancel'));
    fireEvent.click(button('Send'));
    expect(screen.getByLabelText<HTMLInputElement>('Destination payment method').value).toBe('');
    expect(button('Continue').disabled).toBe(true);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('sends only the reviewed, updated amount once and refreshes transaction history', async () => {
    const payment = Promise.withResolvers<unknown>();
    api.post.mockReturnValue(payment.promise);
    const dialog = await openDialog('Send');
    fill('Amount', '150');
    fill('Destination payment method', ' pm_vendor ');
    fill(/Customer ID/, ' cus_1 ');
    fill(/Description/, ' Invoice 7 ');
    fireEvent.click(button('Continue'));
    dialog.getByText('£150.00');
    fireEvent.click(button('Back'));
    fill('Amount', '15.05');
    fireEvent.click(button('Continue'));
    dialog.getByText('£15.05');
    dialog.getByText('pm_vendor');
    dialog.getByText('cus_1');
    dialog.getByText('Invoice 7');
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(button('Confirm & send'));
    const pending = await dialog.findByRole<HTMLButtonElement>('button', { name: 'Sending' });
    expect(pending.disabled).toBe(true);
    expect(button('Back').disabled).toBe(true);
    fireEvent.click(pending);
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      '/treasury/send',
      {
        amount: 1505,
        currency: 'gbp',
        destinationPaymentMethod: 'pm_vendor',
        customer: 'cus_1',
        description: 'Invoice 7',
        idempotencyKey: expect.stringMatching(/.+/),
      },
      { retryTransientFailures: true },
    );
    serve({
      treasury: { ...balance, cash: 8796 },
      transactions: [
        {
          id: 'txn_1',
          amount: -1505,
          currency: 'gbp',
          status: 'posted',
          created: 1750000000,
          description: 'Invoice 7',
          flowType: 'outbound_payment',
        },
      ],
    });
    payment.resolve({ payment: { id: 'payment_1', amount: 1505, status: 'posted' } });
    await screen.findByText('£87.96');
    const row = await screen.findByRole('listitem');
    within(row).getByText('Invoice 7');
    within(row).getByText('-£15.05');
    expect(toast.success).toHaveBeenCalledWith('Payment sent');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the confirmation open on a failed payment so it can be corrected', async () => {
    api.post.mockRejectedValue(new Error('Insufficient funds'));
    await openDialog('Send');
    fill('Amount', '500');
    fill('Destination payment method', 'pm_vendor');
    fireEvent.click(button('Continue'));
    fireEvent.click(button('Confirm & send'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Payment failed', {
        description: 'Insufficient funds',
      }),
    );
    await waitFor(() => expect(button('Back').disabled).toBe(false));
    fireEvent.click(button('Back'));
    expect(screen.getByLabelText<HTMLInputElement>('Amount').value).toBe('500');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
