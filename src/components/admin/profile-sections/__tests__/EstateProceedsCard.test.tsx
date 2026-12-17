/**
 * Proceeds on death in the Estate planning category (design: Estate): the
 * four totals, a warning when the estate receives money and no signed will is
 * on file, and every policy's payout, from the reports function.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, within } from '@/test/utils';
import type { EstateProceeds } from '../../../../utils/reports/reportsApi';

const proceedsOnDeath = vi.fn();
vi.mock('../../../../utils/reports/reportsApi', () => ({
  reportsApi: { proceedsOnDeath: (id: string) => proceedsOnDeath(id) },
}));

const { EstateProceedsCard } = await import('../EstateProceedsCard');

const row = (over: Partial<EstateProceeds['proceeds'][number]>) => ({
  policyId: 'p',
  policy: 'BrightRock life cover · 700056377',
  section: 'Risk planning',
  purpose: 'Personal',
  paidTo: 'Maria Francisco, spouse',
  share: 60,
  amount: 2992973.4,
  destination: 'beneficiary' as const,
  ...over,
});

const estate = (signed: boolean): EstateProceeds => ({
  wills: {
    last: signed
      ? { state: 'Signed', label: 'Signed', day: '2026-01-01', signed: true }
      : { state: 'Draft, not signed', label: 'Updated', day: '2026-12-02', signed: false },
    living: null,
  },
  proceeds: [
    row({}),
    row({ paidTo: 'Noah Francisco, son', share: 40, amount: 1995315.6 }),
    row({
      policyId: 'om',
      policy: 'Old Mutual life cover · 014277831',
      purpose: 'Buy and sell',
      paidTo: 'Co-shareholders',
      share: 100,
      amount: 3000000,
      destination: 'business',
    }),
    row({
      policyId: 'no',
      policy: 'Ninety One unit trust · NO-88213',
      section: 'Investments',
      purpose: '',
      paidTo: 'The estate',
      share: 100,
      amount: 184250,
      destination: 'estate',
    }),
    row({
      policyId: 'h',
      policy: 'Hollard life cover · 7445565',
      paidTo: 'No beneficiary on record',
      share: null,
      amount: 500000,
      destination: 'none',
    }),
  ],
  totals: { beneficiary: 4988289, estate: 184250, business: 3000000, none: 500000, all: 8672539 },
  businessPurposes: ['Buy and sell'],
  policyCounts: { beneficiary: 1, estate: 1, business: 1, none: 1 },
});

beforeEach(() => proceedsOnDeath.mockReset());

describe('EstateProceedsCard', () => {
  it('shows where each policy pays and warns when the estate has no signed will', async () => {
    proceedsOnDeath.mockResolvedValue(estate(false));
    const onOpenWills = vi.fn();
    renderWithQueryClient(<EstateProceedsCard clientId="c1" onOpenWills={onOpenWills} />);

    const card = await screen.findByRole('region', { name: 'Proceeds on death' });
    await within(card).findAllByText('Total paid on death');
    expect(proceedsOnDeath).toHaveBeenCalledWith('c1');
    expect(card.textContent).toContain('1 policy, outside the estate');
    expect(card.textContent).toContain('1 policy, under the will');
    expect(card.textContent).toContain('1 policy, buy and sell');
    expect(card.textContent).toContain('1 policy not paid to anyone on record');
    // The summary's "No beneficiary on record" reads "Not captured" here.
    // In the table, and in the phone's stacked list (6 policies and the total).
    expect(
      within(card).getAllByText('Not captured', { selector: 'span.text-nw-amber-700' }),
    ).toHaveLength(2);
    expect(within(card).getByRole('list', { name: 'Proceeds by policy' }).children).toHaveLength(6);
    expect(within(card).getAllByRole('row')).toHaveLength(7);

    const notice = within(card).getByRole('status');
    expect(notice.textContent).toContain('and there is no signed will on file.');
    fireEvent.click(within(notice).getByRole('button', { name: 'Open wills' }));
    expect(onOpenWills).toHaveBeenCalledTimes(1);
  });

  it('marks a benefit whose shares add up to more than the whole as not captured, and says why', async () => {
    const base = estate(false);
    proceedsOnDeath.mockResolvedValue({
      ...base,
      proceeds: base.proceeds.map((r) =>
        r.policyId === 'h' ? { ...r, paidTo: 'Shares on record add up to 200%' } : r,
      ),
    });
    renderWithQueryClient(<EstateProceedsCard clientId="c1" onOpenWills={vi.fn()} />);
    const card = await screen.findByRole('region', { name: 'Proceeds on death' });
    await within(card).findAllByText('Total paid on death');
    expect(
      within(card).getAllByText('Not captured: shares on record add up to 200%', {
        selector: 'span.text-nw-amber-700',
      }),
    ).toHaveLength(2);
  });

  it('does not warn when a signed will is on file', async () => {
    proceedsOnDeath.mockResolvedValue(estate(true));
    renderWithQueryClient(<EstateProceedsCard clientId="c1" onOpenWills={vi.fn()} />);
    await screen.findAllByText('Total paid on death');
    expect(screen.queryByRole('button', { name: 'Open wills' })).toBeNull();
  });

  it('says so when nothing pays out on death', async () => {
    proceedsOnDeath.mockResolvedValue({ ...estate(false), proceeds: [] });
    renderWithQueryClient(<EstateProceedsCard clientId="c1" onOpenWills={vi.fn()} />);
    expect(await screen.findByText('No policy pays out on death yet')).toBeTruthy();
  });

  it('offers a retry when the figures cannot load', async () => {
    proceedsOnDeath
      .mockRejectedValueOnce(new Error('Request failed (500)'))
      .mockResolvedValue(estate(true));
    renderWithQueryClient(<EstateProceedsCard clientId="c2" onOpenWills={vi.fn()} />);
    expect(await screen.findByText("Couldn't work out the proceeds on death")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findAllByText('Total paid on death')).toBeTruthy();
  });
});
