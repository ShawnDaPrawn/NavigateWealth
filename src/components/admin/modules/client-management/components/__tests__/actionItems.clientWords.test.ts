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
