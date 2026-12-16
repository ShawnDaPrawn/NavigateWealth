/**
 * Beneficiaries on a policy schedule (owner, 2026-12-13).
 *
 * Beneficiaries are rows of name, relationship and share. What they are
 * called depends on how the benefit is paid: a retirement fund's are
 * nominations under section 37C, a living annuity's and risk cover's are paid
 * directly, and business cover's proceeds are paid to a business.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test/utils';
import { PolicyTable, type PolicyRecord, type SchemaField } from '../PolicyTable';
import { formatFieldValue } from '../policyTables';
import { beneficiaryHeading } from '../beneficiaryHeading';

const retirement: SchemaField[] = [
  { id: 'num', name: 'Policy Number', type: 'text' },
  { id: 'type', name: 'Product Type', type: 'dropdown', keyId: 'retirement_fund_type' },
  { id: 'value', name: 'Current Value', type: 'currency' },
  { id: 'benes', name: 'Beneficiaries', type: 'beneficiary_table' },
];

const rows = [
  { name: 'Thandi Mokoena', relationship: 'Spouse', share: 60 },
  { name: 'Sipho Mokoena', relationship: 'Son', share: 40 },
];

function renderSchedule(policies: PolicyRecord[], structure = retirement, onEdit = vi.fn()) {
  return render(
    <PolicyTable
      title=""
      policies={policies}
      structure={structure}
      onEdit={onEdit}
      onArchive={vi.fn()}
      onDelete={vi.fn()}
      formatFieldValue={formatFieldValue}
    />,
  );
}

describe('beneficiaries on the schedule', () => {
  it('lists a retirement fund’s nominations as a table, with the section 37C note', () => {
    renderSchedule([
      {
        id: 'ra',
        categoryId: 'retirement_pre',
        providerName: 'Allan Gray',
        data: { num: 'RA1', type: 'Retirement Annuity', value: 850000, benes: rows },
      },
    ]);
    expect(screen.getByText('Nominated beneficiaries')).toBeTruthy();
    expect(screen.getByText(/section 37c applies/i)).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Nominated beneficiaries' });
    const body = within(table)
      .getAllByRole('row')
      .map((row) => row.textContent);
    expect(body).toEqual([
      'NameRelationshipShare',
      'Thandi MokoenaSpouse60%',
      'Sipho MokoenaSon40%',
      'Total100%',
    ]);
  });

  it('calls a living annuity’s beneficiaries what they are: paid directly', () => {
    renderSchedule([
      {
        id: 'la',
        categoryId: 'retirement_pre',
        data: { num: 'LA1', type: 'Living Annuity', value: 1200000, benes: rows },
      },
    ]);
    expect(screen.getByText('Beneficiaries')).toBeTruthy();
    expect(screen.getByText(/paid to them directly/i)).toBeTruthy();
    expect(screen.queryByText(/37c/i)).toBeNull();
  });

  it('says when the shares do not add up to 100%', () => {
    renderSchedule([
      {
        id: 'ra',
        categoryId: 'retirement_pre',
        data: { num: 'RA1', value: 1, benes: [rows[0], { ...rows[1], share: 30 }] },
      },
    ]);
    expect(screen.getByText('Shares do not add up to 100%')).toBeTruthy();
    expect(screen.getByText('90%')).toBeTruthy();
  });

  it('shows beneficiaries written as text exactly as they were written', () => {
    renderSchedule([
      {
        id: 'ra',
        categoryId: 'retirement_pre',
        data: { num: 'RA1', value: 1, benes: 'My wife and\nthe children equally' },
      },
    ]);
    expect(screen.queryByRole('table', { name: 'Nominated beneficiaries' })).toBeNull();
    expect(screen.getByText(/my wife and/i).textContent).toBe('My wife and\nthe children equally');
  });

  it('reads a long-text field written as "Name, relationship, share" as rows', () => {
    renderSchedule(
      [
        {
          id: 'r1',
          categoryId: 'risk_planning',
          data: { num: 'R1', benes: 'Thandi Mokoena, Spouse, 100%' },
        },
      ],
      [
        { id: 'num', name: 'Policy Number', type: 'text' },
        { id: 'benes', name: 'Beneficiaries', type: 'long_text' },
      ],
    );
    const table = screen.getByRole('table', { name: 'Beneficiaries' });
    expect(within(table).getByText('Thandi Mokoena')).toBeTruthy();
  });

  it('asks for beneficiaries when there are none, and opens the policy to add them', () => {
    const onEdit = vi.fn();
    renderSchedule(
      [{ id: 'ra', categoryId: 'retirement_pre', data: { num: 'RA1', value: 1, benes: [] } }],
      retirement,
      onEdit,
    );
    expect(screen.getByText('No beneficiaries captured')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add beneficiaries' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('keeps beneficiaries out of the summary columns', () => {
    renderSchedule([
      { id: 'a', categoryId: 'retirement_pre', data: { num: 'A', value: 1, benes: rows } },
      { id: 'b', categoryId: 'retirement_pre', data: { num: 'B', value: 2, benes: rows } },
    ]);
    const summary = screen.getByRole('table', { name: 'Policy summary' });
    expect(within(summary).queryByText('Beneficiaries')).toBeNull();
  });
});

describe('beneficiaryHeading', () => {
  it('names nominations for retirement funds, and nothing else', () => {
    for (const categoryId of [
      'retirement_pre',
      'retirement_planning',
      'employee_benefits_retirement',
    ]) {
      expect(beneficiaryHeading({ categoryId, productType: 'Pension Fund' }).title).toBe(
        'Nominated beneficiaries',
      );
    }
    expect(
      beneficiaryHeading({ categoryId: 'retirement_pre', productType: 'Living Annuity' }).title,
    ).toBe('Beneficiaries');
    expect(beneficiaryHeading({ categoryId: 'retirement_post' }).title).toBe('Beneficiaries');
    expect(beneficiaryHeading({ categoryId: 'investments_guaranteed' }).title).toBe(
      'Beneficiaries',
    );
    expect(beneficiaryHeading({ categoryId: 'risk_planning' }).title).toBe('Beneficiaries');
  });

  it('says business cover is paid to a business, without a note', () => {
    expect(beneficiaryHeading({ categoryId: 'risk_planning', business: true })).toEqual({
      title: 'Proceeds paid to',
      note: '',
      empty: 'No one captured to receive the proceeds',
      addLabel: 'Add who is paid',
    });
  });
});

describe('formatFieldValue', () => {
  it('writes a list of beneficiaries as one line, never as [object Object]', () => {
    expect(formatFieldValue({ type: 'beneficiary_table' }, rows)).toBe(
      'Thandi Mokoena, Spouse, 60%; Sipho Mokoena, Son, 40%',
    );
    expect(formatFieldValue({ type: 'text' }, rows)).toBe(
      'Thandi Mokoena, Spouse, 60%; Sipho Mokoena, Son, 40%',
    );
    expect(formatFieldValue({ type: 'beneficiary_table' }, [])).toBe('-');
  });
});

describe('a structure’s beneficiary settings on the schedule', () => {
  it('uses the heading the structure chose, and shows ID numbers', () => {
    const groupLife: SchemaField[] = [
      { id: 'num', name: 'Policy Number', type: 'text' },
      { id: 'cover', name: 'Life Cover', type: 'currency' },
      {
        id: 'benes',
        name: 'Beneficiaries',
        type: 'beneficiary_table',
        settings: { heading: 'nominated', idNumber: true },
      },
    ];
    renderSchedule(
      [
        {
          id: 'gl',
          categoryId: 'employee_benefits_risk',
          data: {
            num: 'GL1',
            cover: 2000000,
            benes: [{ ...rows[0], share: 100, idNumber: '8203150123087' }],
          },
        },
      ],
      groupLife,
    );
    const table = screen.getByRole('table', { name: 'Nominated beneficiaries' });
    expect(
      within(table)
        .getAllByRole('row')
        .map((row) => row.textContent),
    ).toEqual(['NameID numberRelationshipShare', 'Thandi Mokoena8203150123087Spouse100%']);
  });
});
