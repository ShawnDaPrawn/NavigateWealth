/**
 * PolicyTable — a summary and a schedule per policy
 * =================================================
 *
 * The policies of a group used to be one wide table, a column per schema
 * field. A life policy without income protection still showed the column, as
 * "R0"; the table ran off the page; and beneficiaries typed into Notes were
 * squeezed into a cell (owner, 2026-12-12).
 *
 * Pinned here: a policy's schedule lists only what that policy holds; the
 * summary appears once there is more than one policy, has a column only for an
 * amount somebody holds, shows a dash (never R0) where a policy lacks it, and
 * totals the active policies; notes are a paragraph of their own; and the
 * policy number is in the heading, not repeated as a detail.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@/test/utils';
import { PolicyTable, type PolicyRecord, type SchemaField } from '../PolicyTable';

const structure: SchemaField[] = [
  { id: 'num', name: 'Policy number', type: 'text' },
  { id: 'start', name: 'Date of Inception', type: 'text' },
  { id: 'life', name: 'Life Cover', type: 'currency' },
  { id: 'illness', name: 'Severe Illness', type: 'currency' },
  { id: 'icb', name: 'Temporary ICB', type: 'currency' },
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
    premium: 2486,
    notes: 'Beneficiaries: Maria 60%\nNoah 40%',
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

function renderGroup(policies: PolicyRecord[]) {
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
    />,
  );
}

describe('PolicyTable — the schedule of one policy', () => {
  it('lists only the benefits the policy has, and never R0', () => {
    renderGroup([lifeOnly]);
    const schedule = screen.getByRole('article', { name: 'Hollard 7445565' });
    expect(within(schedule).getByText('Life Cover')).toBeTruthy();
    expect(within(schedule).getByText('R500000')).toBeTruthy();
    expect(within(schedule).getByText('Premium')).toBeTruthy();
    expect(within(schedule).queryByText('Severe Illness')).toBeNull();
    expect(within(schedule).queryByText('Temporary ICB')).toBeNull();
    expect(within(schedule).queryByText('Funeral Cover')).toBeNull();
    expect(schedule.textContent).not.toContain('R0');
    // Nothing to say under Details or Notes, so neither heading is there.
    expect(within(schedule).queryByText('Details')).toBeNull();
    expect(within(schedule).queryByText('Notes')).toBeNull();
  });

  it('gives notes a paragraph of their own and keeps the policy number in the heading', () => {
    renderGroup([full]);
    const schedule = screen.getByRole('article', { name: 'BrightRock 700056377' });
    expect(within(schedule).getByText('Benefits')).toBeTruthy();
    const notes = within(schedule).getByText(/Beneficiaries: Maria 60%/);
    expect(notes.tagName).toBe('P');
    expect(notes.className).toContain('whitespace-pre-line');
    expect(within(schedule).getByText('Date of Inception')).toBeTruthy();
    // The number is in the heading once, not a "Policy number" line as well.
    expect(within(schedule).queryByText('Policy number')).toBeNull();
    expect(within(schedule).getAllByText('700056377')).toHaveLength(1);
  });

  it('has no summary for a single policy: the schedule is the summary', () => {
    renderGroup([full]);
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('PolicyTable — the summary of a group', () => {
  it('has a column only for an amount somebody holds, a dash where a policy lacks it, and totals', () => {
    renderGroup([full, lifeOnly]);
    const table = screen.getByRole('table', { name: 'Policy summary' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent);
    // Nobody has funeral cover, so it is not a column.
    expect(headers).toEqual(['Policy', 'Life Cover', 'Severe Illness', 'Temporary ICB', 'Premium']);
    const rows = within(table).getAllByRole('row');
    const cells = (row: HTMLElement) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    expect(cells(rows[1])).toEqual([
      'BrightRock700056377',
      'R4988289',
      'R2851522',
      'R28515',
      'R2486',
    ]);
    expect(cells(rows[2])).toEqual(['Hollard7445565', 'R500000', '–', '–', 'R312']);
    expect(cells(rows[3])).toEqual(['Total', 'R5488289', 'R2851522', 'R28515', 'R2798']);
    expect(table.textContent).not.toContain('R0');
  });

  it('does not total archived policies', () => {
    renderGroup([
      { ...full, archived: true, archivedReason: 'Lapsed' },
      { ...lifeOnly, archived: true, archivedReason: 'Replaced' },
    ]);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Archived: Lapsed')).toBeTruthy();
    expect(screen.getAllByRole('article')).toHaveLength(2);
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

  it('keeps the premium line, as a dash, to say what the goal still needs each month', () => {
    renderLinked({ requiredMonthly: 500, targetAmount: 1000000 });
    const schedule = screen.getByRole('article', { name: 'Ninety One AGRA678002' });
    expect(within(schedule).getByText('Linked: Education')).toBeTruthy();
    expect(within(schedule).getByText('Premium')).toBeTruthy();
    expect(within(schedule).getByText('+500 /pm req')).toBeTruthy();
    // The goal's target shows against a maturity value that was never captured.
    expect(within(schedule).getByText('Estimated Maturity Value')).toBeTruthy();
    expect(within(schedule).getByText(`R${Number(1000000).toLocaleString()}`)).toBeTruthy();
    expect(schedule.textContent).not.toContain('R0');
    expect(schedule.textContent).not.toContain('RNaN');
  });

  it('leaves those lines out when the policy has no linked goal', () => {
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
    expect(within(schedule).queryByText('Premium')).toBeNull();
    expect(within(schedule).queryByText('Estimated Maturity Value')).toBeNull();
  });
});
