/**
 * The client reads their own needs analyses as reviews ("Your Medical Aid
 * review"); the adviser keeps the working name ("Medical Aid FNA").
 */
import { describe, expect, it, vi } from 'vitest';
import { type ActionItemsInputs, deriveActionItems } from '../clientOverview/actionItems';

const Icon = () => null;
const base: ActionItemsInputs = {
  fnaStatuses: [{ key: 'medical', name: 'Medical Aid FNA', status: 'draft', loading: false }],
  gapAnalysis: [],
  allPolicies: [],
  grossMonthly: 50000,
  profile: {
    emergencyContactName: 'Jane',
    taxNumber: '123',
    familyMembers: [{}],
    assets: [{}],
    liabilities: [],
  },
  dependants: [{}],
  isClient: false,
  icons: Object.fromEntries(
    [
      'ClipboardCheck',
      'PlayCircle',
      'Clock',
      'FileText',
      'Shield',
      'AlertTriangle',
      'Calendar',
      'DollarSign',
      'Phone',
      'Users',
      'Scale',
    ].map((name) => [name, Icon]),
  ) as unknown as ActionItemsInputs['icons'],
};

describe('deriveActionItems wording', () => {
  it('calls a needs analysis a review for the client, and keeps "FNA" for the adviser', () => {
    const titleOf = (isClient: boolean) =>
      deriveActionItems({ ...base, isClient }).find((i) => i.id === 'fna-draft-medical')?.title;
    expect(titleOf(true)).toBe('Your Medical Aid review is being worked on');
    expect(titleOf(false)).toBe('Medical Aid FNA — draft in progress');
  });
});

it('keeps today’s renewal visible through the end of the local day', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const policy = {
      id: 'p1',
      providerName: 'Test',
      categoryId: 'risk_planning',
      updatedAt: '2021-12-23',
      data: { rp_inception: '2021-12-23T12:00:00' },
    };
    const renewal = () =>
      deriveActionItems({ ...base, allPolicies: [policy] }).find(
        (item) => item.id === 'renewal-p1',
      );
    vi.setSystemTime(new Date(2026, 11, 23, 23, 59));
    expect(renewal()?.detail).toContain('(today)');
    vi.setSystemTime(new Date(2026, 11, 24));
    expect(renewal()).toBeUndefined();
  } finally {
    vi.useRealTimers();
  }
});

describe.each([true, false])('action priorities with client view %s', (isClient) => {
  it('keeps overdue reviews urgent and puts submitted work in the adviser queue', () => {
    const nextReviewDue = '2001-02-10';
    const fnaStatuses = [
      { key: 'medical', name: 'Medical FNA', status: 'published', nextReviewDue },
      { key: 'tax', name: 'Tax FNA', status: 'client_draft', nextReviewDue },
      { key: 'risk', name: 'Risk FNA', status: 'submitted' },
      { key: 'pending', name: 'Other', status: 'published', nextReviewDue, loading: true },
    ];
    const items = deriveActionItems({ ...base, isClient, fnaStatuses });
    expect(items.filter((item) => item.category === 'fna')).toMatchObject([
      {
        id: 'fna-overdue-medical',
        priority: 'urgent',
        title: expect.stringContaining(isClient ? 'refresh' : 'review overdue'),
      },
      {
        id: 'fna-overdue-tax',
        priority: 'urgent',
        title: expect.stringContaining(isClient ? 'check-up' : 'review overdue'),
      },
      {
        id: 'fna-client-draft-tax',
        priority: 'attention',
        title: expect.stringContaining(isClient ? 'Continue' : 'draft in progress'),
      },
      {
        id: 'fna-submitted-risk',
        priority: isClient ? 'recommended' : 'attention',
        detail: expect.stringContaining(isClient ? 'Submitted for review' : 'intake queue'),
      },
    ]);
  });

  it('prioritises critical shortfalls over smaller gaps and preserves the adviser explanation', () => {
    const amounts = { current: 'R 800', recommended: 'R 1000' };
    const items = deriveActionItems({
      ...base,
      isClient,
      fnaStatuses: [],
      gapAnalysis: [
        { ...amounts, label: 'Medical', status: 'caution', detail: 'Check premium' },
        { ...amounts, label: 'Retirement', status: 'caution' },
        { ...amounts, label: 'Life Cover', status: 'gap' },
        { ...amounts, label: 'Investments', status: 'gap' },
      ],
    });
    expect(items[0]).toMatchObject({
      id: 'gap-life-cover',
      priority: 'urgent',
      detail: expect.stringContaining(isClient ? 'R 800' : 'R 1000'),
    });
    expect(items.find((x) => x.id === 'gap-investments')?.priority).toBe('attention');
    expect(items.find((x) => x.id === 'gap-caution-medical')?.detail).toContain(
      isClient ? 'small tweak' : 'Check premium',
    );
    expect(items.find((x) => x.id === 'gap-caution-retirement')?.detail).toContain(
      isClient ? 'small tweak' : 'Just under',
    );
  });

  it('uses valid inception dates and limits renewal reminders to 90 days', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 0, 1));
      const allPolicies = [
        { rp_inception: '2022-01-01T12:00:00' },
        { rp_inception: 'bad', custom_inception: '2022-01-15T12:00:00' },
        { ma_inception: '2020-04-01T12:00:00' },
        { ma_inception: '2020-04-02T12:00:00' },
        { note: 'none', inception: 'invalid' },
      ].map((data, i) => ({
        id: String(i),
        providerName: 'Fund',
        categoryId: 'risk',
        updatedAt: '2025-06-01',
        data,
      }));
      const items = deriveActionItems({ ...base, isClient, allPolicies });
      expect(items.filter((x) => x.category === 'renewal')).toMatchObject([
        { id: 'renewal-0', priority: 'urgent', detail: expect.stringContaining('today') },
        { id: 'renewal-1', priority: 'urgent', detail: expect.stringContaining('14 days') },
        { id: 'renewal-2', priority: 'attention', detail: expect.stringContaining('90 days') },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});
