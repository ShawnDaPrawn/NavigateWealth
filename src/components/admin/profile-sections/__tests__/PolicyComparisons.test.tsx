import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeTestQueryClient } from '@/test/utils';
import { PolicyComparisonPanel } from '../PolicyComparisonPanel';
import { ExtractionComparisonDialog } from '../ExtractionComparisonDialog';
import { PolicyOverviewTab } from '../PolicyOverviewTab';

const { get, latest } = vi.hoisted(() => ({ get: vi.fn(), latest: vi.fn() }));
vi.mock('@/utils/api', () => ({ api: { get } }));
vi.mock('../fna-config', () => ({
  hasFNASupport: (id: string) => ['investments', 'risk-planning'].includes(id),
  getFNAConfig: (id: string) => ({ getLatestPublished: () => latest(id) }),
}));

beforeEach(() => {
  get.mockReset();
  latest.mockReset();
});

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
function visible(...labels: string[]) {
  for (const label of labels) expect(screen.getByText(label)).toBeTruthy();
}
const beneficiaries = [{ name: 'Lee', relationship: 'Sibling', share: 100 }];
const policy = (id: string, categoryId: string, fields: Record<string, unknown> = {}) => ({
  id,
  providerName: id,
  categoryId,
  categoryLabel: categoryId,
  hasDocument: false,
  hasExtraction: false,
  lockedFieldCount: 0,
  keyFields: Object.entries(fields).map(([label, value]) => ({ label, value })),
});

describe('Cross-policy comparison', () => {
  const toggle = () => click('Compare All Policies');
  it('loads on demand, normalizes fields and keeps portfolio totals in both views', async () => {
    get.mockResolvedValue({
      policies: [
        {
          ...policy('Alpha', 'risk_planning', {
            Beneficiaries: beneficiaries,
            Premium: 35,
            'Policy Number': 'A/1',
          }),
          hasDocument: true,
          hasExtraction: true,
          extractionConfidence: 0.846,
          lockedFieldCount: 2,
        },
        policy('Bravo', 'risk_planning', { Premium: 48, Beneficiaries: [], 'Policy Number': null }),
        {
          ...policy('Charlie', 'legacy', { Premium: 'pending', Status: '' }),
          categoryLabel: '',
          hasExtraction: true,
        },
      ],
    });
    render(<PolicyComparisonPanel clientId="one & two" />);
    expect(get).not.toHaveBeenCalled();
    toggle();
    expect(await screen.findByText('3 policies')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/integrations/policies/compare?clientId=one%20%26%20two');
    expect(screen.getAllByRole('table')).toHaveLength(2);
    visible('legacy', '2 policies', '1 policy');
    expect(screen.getByLabelText('Document attached')).toBeTruthy();
    expect(screen.getByLabelText('AI extracted (85%)')).toBeTruthy();
    expect(screen.getByLabelText('2 locked fields')).toBeTruthy();
    const checkRows = () => {
      const alpha = within(screen.getByRole('row', { name: /Alpha/ }));
      expect(alpha.getByText('Lee, Sibling, 100%')).toBeTruthy();
      expect(alpha.getByText('R35')).toBeTruthy();
      expect(screen.getByText('R83')).toBeTruthy();
      expect(screen.getByRole('row', { name: /Bravo/ }).textContent).toContain('—');
      expect(screen.getByText('pending')).toBeTruthy();
    };
    checkRows();
    click('Flat View');
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.getByRole('columnheader', { name: 'Category' })).toBeTruthy();
    checkRows();
    click('Group by Category');
    toggle();
    expect(screen.queryByText('Portfolio Totals')).toBeNull();
    toggle();
    expect(get).toHaveBeenCalledTimes(1);
    expect(screen.getByText('R83')).toBeTruthy();
  });

  it('recognizes the parent categories when checking coverage gaps after refresh', async () => {
    const covered = [policy('Life', 'risk_planning'), policy('Health', 'medical_aid')];
    const policies = [
      ...covered,
      policy('Pension', 'retirement_planning'),
      policy('Fund', 'investments'),
    ];
    get.mockResolvedValueOnce({ policies: covered }).mockResolvedValueOnce({ policies });
    render(<PolicyComparisonPanel clientId="client" />);
    toggle();
    expect(await screen.findByText('Coverage Gaps')).toBeTruthy();
    visible('Pre-Retirement', 'Voluntary Investments');
    expect(screen.queryByText('Portfolio Totals')).toBeNull();
    click('Refresh comparison');
    expect(await screen.findByText('4 policies')).toBeTruthy();
    expect(screen.queryByText('Coverage Gaps')).toBeNull();
  });

  it('allows an empty comparison to be retried on reopening', async () => {
    get
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ policies: [policy('New', 'medical_aid')] });
    render(<PolicyComparisonPanel clientId="client" />);
    toggle();
    expect(await screen.findByText('No active policies found')).toBeTruthy();
    toggle();
    toggle();
    expect(await screen.findByText('New')).toBeTruthy();
  });
});

const field = (f: string, v: unknown, c: number, n = f) => ({ f, k: f, n, v, c });
type Snapshot = ReturnType<typeof field>[];
const entry = (id: string, confidence: number, fieldMappingsSnapshot?: Snapshot) => ({
  id,
  confidence,
  fieldMappingsSnapshot,
  extractedAt: '2026-01-02T10:00:00Z',
  status: 'completed' as const,
  fieldsMapped: fieldMappingsSnapshot?.length ?? 0,
  warningCount: 0,
  wasApplied: false,
});
const props = { policyId: 'p/2', clientId: 'c 1', isOpen: true, onClose: vi.fn() };

describe('Extraction comparisons', () => {
  it('prefers the server comparison, explains an empty filter and resets it on close', async () => {
    const entries = {
      leftEntry: entry('before+', 0.9, [field('ignored', 1, 1)]),
      rightEntry: { ...entry('after&', 0.7), model: 'Model B', wasApplied: true },
    };
    const insured = {
      fieldName: 'Insured',
      schemaFieldId: 'insured',
      leftValue: 'Alex',
      rightValue: 'Alex',
      leftConfidence: 0.9,
      rightConfidence: 0.88,
      changed: false,
      confidenceDelta: -0.02,
    };
    get.mockResolvedValue({ fields: [insured] });
    const dialog = (isOpen: boolean) => (
      <ExtractionComparisonDialog {...props} {...entries} isOpen={isOpen} />
    );
    const { rerender } = render(dialog(true));
    expect(await screen.findByText('Insured')).toBeTruthy();
    expect(get).toHaveBeenCalledWith(
      '/integrations/policy-extraction/compare?policyId=p%2F2&clientId=c%201&leftId=before%2B&rightId=after%26',
    );
    expect(screen.queryByText('ignored')).toBeNull();
    visible('Applied', '-20%');
    click('Changed');
    expect(screen.getByText(/No fields match/)).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalled();
    rerender(dialog(false));
    rerender(dialog(true));
    expect(await screen.findByText('Insured')).toBeTruthy();
  });

  it('compares the readings that are picked now, also when the pair before answers last', async () => {
    const before = Promise.withResolvers<unknown>();
    const compared = (fieldName: string) => ({
      fields: [{ fieldName, schemaFieldId: fieldName, changed: false, confidenceDelta: 0 }],
    });
    get.mockImplementation(async (path: string) =>
      path.includes('leftId=first') ? before.promise : compared('Premium'),
    );
    const pair = (left: string, isOpen = true) => (
      <ExtractionComparisonDialog
        {...props}
        isOpen={isOpen}
        leftEntry={entry(left, 0.9)}
        rightEntry={entry('newest', 0.9)}
      />
    );
    const { rerender } = render(pair('first'));
    rerender(pair('first', false));
    rerender(pair('second'));
    await screen.findByText('Premium');
    await act(async () => before.resolve(compared('Escalation')));
    expect(screen.getByText('Premium')).toBeTruthy();
    expect(screen.queryByText('Escalation')).toBeNull();
  });

  it('merges snapshots by field id and filters value changes separately from confidence changes', async () => {
    get.mockResolvedValue({ fields: [] });
    const leftEntry = {
      ...entry('old', 0.4, [
        field('Plan', 'Base', 0.4),
        field('Fee', 10, 0.9),
        field('Retired', 'Yes', 0.9),
      ]),
      wasApplied: true,
      model: 'Model A',
    };
    const rightEntry = entry('new', 0.9, [
      field('Plan', 'Base', 0.9),
      field('Fee', 15, 0.88, 'Premium'),
      field('Dependants', beneficiaries, 0.7, ''),
    ]);
    render(<ExtractionComparisonDialog {...props} leftEntry={leftEntry} rightEntry={rightEntry} />);
    expect(await screen.findByText('4 fields total')).toBeTruthy();
    visible('3 changed', '2 improved', '1 degraded', '1 unchanged');
    visible('+50%', 'R10', 'R15', 'Lee, Sibling, 100%');
    click('Changed');
    expect(screen.queryByText('Plan')).toBeNull();
    expect(screen.getByText('Premium')).toBeTruthy();
    click('Improved');
    visible('Plan', 'Dependants');
    expect(screen.queryByText('Premium')).toBeNull();
    click('Degraded');
    expect(screen.getByText('Retired')).toBeTruthy();
    expect(screen.queryByText('Plan')).toBeNull();
    click('All');
    expect(screen.getByText('Plan')).toBeTruthy();
  });

  it.each(['left', 'right'])(
    'keeps the available %s snapshot and marks missing values',
    async (side) => {
      get.mockResolvedValue({});
      const fields = [field('Cover', 85, 0.8)];
      const leftEntry = entry('a', 0.7, side === 'left' ? fields : undefined);
      const rightEntry = entry('b', 0.7, side === 'right' ? fields : undefined);
      render(
        <ExtractionComparisonDialog {...props} leftEntry={leftEntry} rightEntry={rightEntry} />,
      );
      expect(await screen.findByText('R85')).toBeTruthy();
      expect(screen.getByText('—')).toBeTruthy();
      expect(screen.getByText(side === 'left' ? '1 degraded' : '1 improved')).toBeTruthy();
    },
  );
  it('explains missing snapshot history without reporting changes', async () => {
    get.mockResolvedValue({ fields: [], message: 'No snapshot' });
    const entries = { leftEntry: entry('a', 0.5), rightEntry: entry('b', 0.5) };
    render(<ExtractionComparisonDialog {...props} {...entries} />);
    expect(await screen.findByText(/Field-level comparison data is unavailable/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Changed' })).toBeNull();
  });
});

function overview(policies: object[], schemas: object) {
  get.mockImplementation(async (url: string) =>
    url === '/integrations/schemas/batch' ? { schemas } : { policies },
  );
  render(
    <QueryClientProvider client={makeTestQueryClient()}>
      <PolicyOverviewTab clientId="client" variant="embedded" />
    </QueryClientProvider>,
  );
}
const currency = (id: string, name: string) => ({ id, name, type: 'currency' });

it('compares policy totals to published requirements without counting non-currency columns', async () => {
  latest.mockResolvedValue({
    results: {
      needs: { lifeCover: 100, disability: 200, severeIllness: 300, incomeProtection: 400 },
    },
  });
  overview(
    [
      { id: 'a', categoryId: 'risk_planning', data: { a: 10, b: 15 } },
      { id: 'b', categoryId: 'risk_planning', data: { a: '25', c: 40 } },
    ],
    {
      risk_planning: {
        fields: [
          currency('a', 'Life assurance'),
          currency('b', 'Disability cover'),
          currency('c', 'Critical illness'),
          currency('d', 'Income protection benefit'),
          { id: 'type', type: 'text', name: 'Plan' },
        ],
      },
    },
  );
  const values = (name: RegExp) =>
    within(screen.getByRole('row', { name }))
      .getAllByRole('cell')
      .slice(1)
      .map((c) => c.textContent);
  await screen.findByText('REQUIRED (FNA)');
  expect(values(/REQUIRED/)).toEqual(['R100', 'R200', 'R300', 'R400', '']);
  expect(values(/TOTALS/)).toEqual(['R35', 'R15', 'R40', 'R0', '']);
});

it('shows additional contributions only for investments with a goal shortfall', async () => {
  const goals = ['Home', 'Tuition'].map((id) => ({
    id,
    goalName: id,
    linkedInvestmentIds: [id],
    goalAmountToday: 890,
    targetDate: '2035-04-01',
  }));
  latest.mockResolvedValue({
    inputs: { goals },
    results: {
      goalResults: [
        {
          goalId: 'Home',
          goalStatus: 'slight-shortfall',
          requiredContributions: { requiredAdditionalMonthly: 42.1 },
        },
        { goalId: 'Tuition', goalStatus: 'on-track' },
      ],
    },
  });
  const fields = [
    currency('p', 'Premium'),
    currency('v', 'Estimated Maturity Value'),
    { id: 'd', type: 'date', name: 'Maturity Date' },
  ];
  overview(
    [
      { id: 'Home', categoryId: 'investments_voluntary', providerName: 'A', data: { p: 100 } },
      { id: 'Tuition', categoryId: 'investments_guaranteed', providerName: 'B', data: { p: 200 } },
    ],
    { investments_voluntary: { fields }, investments_guaranteed: { fields } },
  );
  expect(await screen.findByText('Linked: Home')).toBeTruthy();
  const home = within(screen.getByRole('row', { name: /Linked: Home/ }));
  expect(home.getByText('Shortfall')).toBeTruthy();
  expect(home.getByText('+R42 /pm')).toBeTruthy();
  expect(home.getByText('R890')).toBeTruthy();
  expect(home.getByText('Target Date')).toBeTruthy();
  const tuition = within(screen.getByRole('row', { name: /Linked: Tuition/ }));
  expect(tuition.getByText('On Track')).toBeTruthy();
  expect(tuition.queryByText('Shortfall')).toBeNull();
  expect(screen.getByText('REQUIRED (GOALS)')).toBeTruthy();
});
