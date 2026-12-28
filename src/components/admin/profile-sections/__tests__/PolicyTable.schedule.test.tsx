/**
 * PolicyTable — the banded group, its summary and a schedule per policy
 * ====================================================================
 *
 * The approved layout (owner, 2026-12-13, "Direction 1"). Earlier the policies
 * of a group were one wide table, a column per schema field: a life policy
 * without income protection still showed the column as "R0", the table ran off
 * the page, and beneficiaries typed into Notes were squeezed into a cell. Then
 * a summary picked a few amount columns so it looked tidy, and the owner asked
 * what happened to every other field.
 *
 * Pinned here: every field of the structure has a place. Policy number,
 * inception, where the values came from and the premium are the heading strip;
 * amounts are a table (with how each benefit is paid, for cover); the other
 * fields are details; beneficiaries and notes sit on the right. The summary
 * appears once there is more than one active policy, has a column for every
 * field somebody holds, totals only the amounts, and never shows R0.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@/test/utils';
import { PolicyTable, type PolicyRecord, type SchemaField } from '../PolicyTable';

// The bundled logos are stubbed to nothing under Vitest, so give two providers
// a logo here and leave the rest to fall back to their names.
vi.mock('../../../shared/assets/provider-logos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../shared/assets/provider-logos')>()),
  providerLogoForName: (name: string) =>
    name === 'BrightRock' || name === 'Hollard' ? `/logos/${name}.png` : undefined,
}));

const structure: SchemaField[] = [
  { id: 'num', name: 'Policy number', type: 'text' },
  { id: 'start', name: 'Date of Inception', type: 'text' },
  { id: 'life', name: 'Life Cover', type: 'currency' },
  { id: 'illness', name: 'Severe Illness', type: 'currency' },
  { id: 'icb', name: 'Temporary ICB', type: 'currency' },
  { id: 'wait', name: 'ICB Waiting Period', type: 'dropdown' },
  { id: 'funeral', name: 'Funeral Cover', type: 'currency' },
  { id: 'premium', name: 'Premium', type: 'currency' },
  { id: 'notes', name: 'Notes', type: 'long_text' },
];

const full: PolicyRecord = {
  id: 'p-full',
  providerName: 'BrightRock',
  data: {
    num: '700056377',
    start: '1 Mar 2021',
    life: 4988289,
    illness: 2851522,
    icb: 28515,
    wait: '1 - Month',
    premium: 2486,
    notes: 'Premium escalates at 6% a year.\nReviewed in November.',
  },
};
const lifeOnly: PolicyRecord = {
  id: 'p-life',
  providerName: 'Hollard',
  // An absent benefit is stored as 0 or left empty; neither is a line.
  data: { num: '7445565', life: 500000, illness: 0, icb: '', premium: 312 },
};

const money = (field: SchemaField, value: unknown) =>
  field.type === 'currency' ? `R${Number(value)}` : String(value ?? '');

function renderGroup(
  policies: PolicyRecord[],
  over: Partial<Parameters<typeof PolicyTable>[0]> = {},
) {
  return render(
    <PolicyTable
      title=""
      policies={policies}
      structure={structure}
      clientId="client-1"
      onEdit={vi.fn()}
      onArchive={vi.fn()}
      onReinstate={vi.fn()}
      onDelete={vi.fn()}
      formatFieldValue={money}
      amountsHeading="Benefits"
      {...over}
    />,
  );
}

describe('PolicyTable — the schedule of one policy', () => {
  it('lists only the benefits the policy has, and never R0', () => {
    renderGroup([lifeOnly]);
    const schedule = screen.getByRole('article', { name: 'Hollard 7445565' });
    expect(within(schedule).getByText('Life Cover')).toBeTruthy();
    expect(within(schedule).getByText('R500000')).toBeTruthy();
    expect(within(schedule).queryByText('Severe Illness')).toBeNull();
    expect(within(schedule).queryByText('Temporary ICB')).toBeNull();
    expect(within(schedule).queryByText('Funeral Cover')).toBeNull();
    expect(schedule.textContent).not.toContain('R0');
    // Nothing to say under Details or Notes, so neither heading is there.
    expect(within(schedule).queryByText('Details')).toBeNull();
    expect(within(schedule).queryByText('Notes')).toBeNull();
  });

  it('puts the policy number, inception, provenance and premium in the heading strip', () => {
    renderGroup([full]);
    const schedule = screen.getByRole('article', { name: 'BrightRock 700056377' });
    const strip = schedule.querySelector('header') as HTMLElement;
    expect(within(strip).getByText('Policy number')).toBeTruthy();
    expect(within(strip).getByText('700056377')).toBeTruthy();
    expect(within(strip).getByText('Inception')).toBeTruthy();
    expect(within(strip).getByText('1 Mar 2021')).toBeTruthy();
    expect(within(strip).getByText('Entered by hand')).toBeTruthy();
    expect(within(strip).getByText('Premium')).toBeTruthy();
    expect(within(strip).getByText('R2486')).toBeTruthy();
    // Each is said once: not repeated as a line of the body.
    expect(within(schedule).getAllByText('700056377')).toHaveLength(1);
    expect(within(schedule).getAllByText('R2486')).toHaveLength(1);
    expect(within(schedule).queryByText('Date of Inception')).toBeNull();
  });

  it('shows the provider logo, or the name where there is no logo', () => {
    renderGroup([full, { ...lifeOnly, id: 'p-91', providerName: 'Ninety One' }]);
    expect(screen.getAllByRole('img', { name: 'BrightRock' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('img', { name: 'Ninety One' })).toBeNull();
    expect(screen.getAllByText('Ninety One').length).toBeGreaterThan(0);
  });

  it('says how each benefit is paid, folding the waiting period into income benefits', () => {
    renderGroup([full]);
    const schedule = screen.getByRole('article', { name: 'BrightRock 700056377' });
    const rows = within(schedule)
      .getAllByRole('row')
      .map((row) => row.textContent);
    expect(rows).toContain('BenefitCoverPaid as');
    expect(rows).toContain('Life CoverR4988289Lump sum');
    expect(rows).toContain('Temporary ICBR28515Monthly, after 1 month');
    // The waiting period is said with the benefit, not again as a detail.
    expect(within(schedule).queryByText('ICB Waiting Period')).toBeNull();
  });

  it('reads a generic cover amount by the benefit type, and does not guess', () => {
    // The employee benefits risk structure keeps every benefit under one
    // "Cover Amount"; whether it pays monthly is in "Benefit Type".
    const groupRisk: SchemaField[] = [
      { id: 'num', name: 'Policy Number', type: 'text' },
      { id: 'type', name: 'Benefit Type', type: 'dropdown' },
      { id: 'cover', name: 'Cover Amount', type: 'currency' },
    ];
    const policy = (id: string, type: string): PolicyRecord => ({
      id,
      providerName: 'Ninety One',
      data: { num: id, type, cover: 100000 },
    });
    renderGroup(
      [
        policy('ip', 'Group Income Protection'),
        policy('gl', 'Group Life'),
        policy('gd', 'Group Disability'),
      ],
      { structure: groupRisk },
    );
    const coverRow = (id: string) =>
      within(screen.getByRole('article', { name: `Ninety One ${id}` }))
        .getAllByRole('row')
        .map((row) => row.textContent)
        .find((text) => text?.startsWith('Cover Amount'));
    expect(coverRow('ip')).toBe('Cover AmountR100000Monthly');
    expect(coverRow('gl')).toBe('Cover AmountR100000Lump sum');
    // Group disability can pay either way: the schedule leaves it unsaid.
    expect(coverRow('gd')).toBe('Cover AmountR100000—');
  });

  it('gives notes a paragraph of their own', () => {
    renderGroup([full]);
    const schedule = screen.getByRole('article', { name: 'BrightRock 700056377' });
    const notes = within(schedule).getByText(/Premium escalates at 6%/);
    expect(notes.tagName).toBe('P');
    expect(notes.className).toContain('whitespace-pre-line');
  });

  it('has no summary for a single policy: the schedule is the summary', () => {
    renderGroup([full]);
    expect(screen.queryByRole('table', { name: 'Policy summary' })).toBeNull();
  });
});

describe('PolicyTable — beneficiaries', () => {
  const withBeneficiaries: SchemaField[] = [
    ...structure,
    { id: 'benes', name: 'Beneficiaries', type: 'long_text' },
  ];

  it('shows the beneficiaries on the right, apart from the notes', () => {
    renderGroup([{ ...full, data: { ...full.data, benes: 'Maria Francisco (spouse) 100%' } }], {
      structure: withBeneficiaries,
    });
    const schedule = screen.getByRole('article', { name: 'BrightRock 700056377' });
    expect(within(schedule).getByText('Beneficiaries')).toBeTruthy();
    expect(within(schedule).getByText('Maria Francisco (spouse) 100%')).toBeTruthy();
    expect(within(schedule).getByText('Notes')).toBeTruthy();
  });

  it('says when a product that records beneficiaries has none, and offers to add them', () => {
    const onEdit = vi.fn();
    renderGroup([full], { structure: withBeneficiaries, onEdit });
    const schedule = screen.getByRole('article', { name: 'BrightRock 700056377' });
    expect(within(schedule).getByText('No beneficiaries captured')).toBeTruthy();
    within(schedule).getByRole('button', { name: 'Add beneficiaries' }).click();
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 'p-full' }));
  });

  it('has no beneficiaries section when the product does not record them', () => {
    renderGroup([full]);
    expect(screen.queryByText('Beneficiaries')).toBeNull();
    expect(screen.queryByText('No beneficiaries captured')).toBeNull();
  });
});

describe('PolicyTable — the summary of a group', () => {
  it('has a column for every field somebody holds, a dash where a policy lacks it, and totals the amounts', () => {
    renderGroup([full, lifeOnly]);
    const table = screen.getByRole('table', { name: 'Policy summary' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent);
    // Nobody has funeral cover, so it is not a column. The waiting period is a
    // field like any other here. Number, inception and notes are not columns.
    expect(headers).toEqual([
      'Policy',
      'Life Cover',
      'Severe Illness',
      'Temporary ICB',
      'ICB WaitingPeriod',
      'Premium',
    ]);
    const rows = within(table).getAllByRole('row');
    const cells = (row: HTMLElement) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    // The policy cell is the logo (an image) and the policy number.
    expect(within(rows[1]).getByRole('img', { name: 'BrightRock' })).toBeTruthy();
    expect(cells(rows[1])).toEqual([
      '700056377',
      'R4988289',
      'R2851522',
      'R28515',
      '1 - Month',
      'R2486',
    ]);
    expect(cells(rows[2])).toEqual(['7445565', 'R500000', '–', '–', '–', 'R312']);
    // Only amounts are totalled.
    expect(cells(rows[3])).toEqual(['Total', 'R5488289', 'R2851522', 'R28515', '', 'R2798']);
    expect(table.textContent).not.toContain('R0');
  });

  it('does not total archived policies', () => {
    renderGroup([
      { ...full, archived: true, archivedReason: 'Lapsed' },
      { ...lifeOnly, archived: true, archivedReason: 'Replaced' },
    ]);
    expect(screen.queryByRole('table', { name: 'Policy summary' })).toBeNull();
    expect(screen.getByText('Archived: Lapsed')).toBeTruthy();
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });
});

describe('PolicyTable — the banded group', () => {
  it('heads a named group with its name and how many policies it holds', () => {
    renderGroup([full, lifeOnly], { title: 'Pre-retirement' });
    const group = screen.getByRole('region', { name: 'Pre-retirement' });
    expect(within(group).getByRole('heading', { name: /Pre-retirement/ })).toBeTruthy();
    expect(within(group).getByText('2 policies')).toBeTruthy();
    expect(within(group).getByRole('table', { name: 'Pre-retirement summary' })).toBeTruthy();
  });

  it('adds no band for the single group under the card heading', () => {
    renderGroup([full]);
    expect(screen.queryByRole('region')).toBeNull();
  });
});

// Codex review on the pull request that introduced the schedules: hiding an
// empty value must not hide what the linked goal says about it.
describe('PolicyTable — a linked goal on an investment', () => {
  const investment: SchemaField[] = [
    { id: 'num', name: 'Policy number', type: 'text' },
    { id: 'value', name: 'Current Value', type: 'currency' },
    { id: 'invest_premium', name: 'Premium', type: 'currency' },
    { id: 'invest_maturity_value', name: 'Estimated Maturity Value', type: 'currency' },
  ];
  const noPremium: PolicyRecord = {
    id: 'inv-1',
    providerName: 'Ninety One',
    data: { num: 'AGRA678002', value: 569366 },
  };

  function renderLinked(goal: { requiredMonthly?: number; targetAmount?: number }) {
    return render(
      <PolicyTable
        title=""
        policies={[noPremium]}
        structure={investment}
        clientId="client-1"
        onEdit={vi.fn()}
        onArchive={vi.fn()}
        onReinstate={vi.fn()}
        onDelete={vi.fn()}
        formatFieldValue={money}
        linkedGoals={{ 'inv-1': { name: 'Education', status: 'At Risk', ...goal } }}
      />,
    );
  }

  it('keeps the premium, as a dash, to say what the goal still needs each month', () => {
    renderLinked({ requiredMonthly: 500, targetAmount: 1000000 });
    const schedule = screen.getByRole('article', { name: 'Ninety One AGRA678002' });
    expect(within(schedule).getByText('Linked: Education')).toBeTruthy();
    expect(within(schedule).getByText('Premium')).toBeTruthy();
    expect(within(schedule).getByText('+R500 /pm req')).toBeTruthy();
    // The goal's target shows against a maturity value that was never captured.
    expect(within(schedule).getByText('Estimated Maturity Value')).toBeTruthy();
    expect(within(schedule).getByText(`R${Number(1000000).toLocaleString()}`)).toBeTruthy();
    expect(schedule.textContent).not.toContain('R0');
    expect(schedule.textContent).not.toContain('RNaN');
  });

  it('leaves the maturity line out when the policy has no linked goal', () => {
    render(
      <PolicyTable
        title=""
        policies={[noPremium]}
        structure={investment}
        clientId="client-1"
        onEdit={vi.fn()}
        onArchive={vi.fn()}
        onReinstate={vi.fn()}
        onDelete={vi.fn()}
        formatFieldValue={money}
      />,
    );
    const schedule = screen.getByRole('article', { name: 'Ninety One AGRA678002' });
    expect(within(schedule).queryByText('Estimated Maturity Value')).toBeNull();
    expect(within(schedule).queryByText('+R500 /pm req')).toBeNull();
  });
});

describe('formatFieldValue — dates', () => {
  it('writes a date the way the firm does, whatever the locale', async () => {
    const { formatFieldValue } = await import('../policyTables');
    expect(formatFieldValue({ type: 'date' }, '2014-03-01')).toBe('1 Mar 2014');
    expect(formatFieldValue({ type: 'date' }, '2026-09-05T10:00:00Z')).toBe('5 Sep 2026');
    // Text that is not a date is shown as it was captured, never "Invalid Date".
    expect(formatFieldValue({ type: 'date' }, 'on maturity')).toBe('on maturity');
  });
});
