/**
 * The structure editor (design PM-Structure): what each field fills in the
 * client's record in plain words, options as a count, a Funds or
 * Beneficiaries field's details under its row, and the preview of the real
 * policy layout before the structure is saved.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithQueryClient } from '@/test/utils';

vi.mock('@/utils/funds/fundsApi', () => ({
  fundsApi: {
    list: vi.fn().mockResolvedValue({ funds: [], truncated: false }),
    byIds: vi.fn().mockResolvedValue({ funds: [] }),
  },
}));

import { SchemaEditor } from '../SchemaEditor';
import { plainKeyName } from '../../structureFields';
import { StructurePreviewDialog } from '../StructurePreviewDialog';
import { previewPageId, previewPolicy } from '../../structurePreview';
import type { ProductField } from '../../types';

const fields: ProductField[] = [
  { id: 'n', name: 'Policy Number', type: 'text', required: true },
  {
    id: 'v',
    name: 'Current Value',
    type: 'currency',
    required: true,
    keyId: 'retirement_current_value',
  },
  {
    id: 't',
    name: 'Product Type',
    type: 'dropdown',
    required: false,
    options: ['RA', 'Pension', 'Provident', 'Preservation', 'Other'],
  },
  { id: 'f', name: 'Funds', type: 'fund_table', required: false },
  { id: 'b', name: 'Beneficiaries', type: 'beneficiary_table', required: false },
];

describe('plainKeyName', () => {
  it('reads a key name in sentence case and keeps acronyms', () => {
    expect(plainKeyName('Fund Value')).toBe('Fund value');
    expect(plainKeyName('Assumed Growth Rate (%)')).toBe('Assumed growth rate (%)');
    expect(plainKeyName('ICB Monthly Benefit')).toBe('ICB monthly benefit');
  });
});

describe('SchemaEditor', () => {
  const renderEditor = (updateFields = vi.fn()) => {
    renderWithQueryClient(
      <SchemaEditor
        currentFields={fields}
        updateFields={updateFields}
        selectedCategoryId="retirement_pre"
      />,
    );
    return updateFields;
  };

  it('has the PM-Structure columns', () => {
    renderEditor();
    for (const column of ['Field', 'Type', 'Fills the client’s', 'Options', 'Required']) {
      expect(screen.getByText(column)).toBeTruthy();
    }
    expect(screen.queryByText('Linked key')).toBeNull();
  });

  it('counts a dropdown’s options', () => {
    renderEditor();
    expect(screen.getByRole('button', { name: /5 options/ })).toBeTruthy();
  });

  it('says what a field fills in the client’s record, or None', () => {
    renderEditor();
    const fills = (name: string) =>
      screen.getByRole('combobox', { name: `What ${name} fills in the client’s record` });
    expect(fills('Current Value').textContent).toBe('Current value');
    expect(fills('Policy Number').textContent).toBe('None');
  });

  it('marks a field required with a checkbox', () => {
    const updateFields = renderEditor();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Funds is required' }));
    const next = updateFields.mock.calls[0][0] as ProductField[];
    expect(next.find((field) => field.id === 'f')?.required).toBe(true);
  });

  it('shows what a Funds and a Beneficiaries field capture, check and show', () => {
    renderEditor();
    expect(screen.getByText('Captured for each fund')).toBeTruthy();
    expect(screen.getByText('Shares of new contributions add up to 100%')).toBeTruthy();
    expect(screen.getByText('Asset mix, looking through the funds')).toBeTruthy();
    expect(screen.getByText('Captured for each person')).toBeTruthy();
    // A pre-retirement fund's beneficiaries are nominations under section 37C.
    const nominated = screen.getByRole('radio', { name: /^Nominated beneficiaries/ });
    expect(nominated.getAttribute('aria-checked')).toBe('true');
  });

  it('turns on units and unit price for a Funds field', () => {
    const updateFields = renderEditor();
    fireEvent.click(screen.getByRole('checkbox', { name: /Units and unit price/ }));
    const next = updateFields.mock.calls[0][0] as ProductField[];
    expect(next.find((field) => field.id === 'f')?.settings).toEqual({ units: true });
  });

  it('turns on ID numbers and chooses the heading for a Beneficiaries field', () => {
    const updateFields = renderEditor();
    fireEvent.click(screen.getByRole('checkbox', { name: /ID number/ }));
    expect(
      (updateFields.mock.calls[0][0] as ProductField[]).find((f) => f.id === 'b')?.settings,
    ).toEqual({ idNumber: true });
    fireEvent.click(screen.getByRole('radio', { name: /^Beneficiaries/ }));
    expect(
      (updateFields.mock.calls[1][0] as ProductField[]).find((f) => f.id === 'b')?.settings,
    ).toEqual({ heading: 'direct' });
  });

  it('shows the settings a field already has', () => {
    renderWithQueryClient(
      <SchemaEditor
        currentFields={fields.map((field) =>
          field.id === 'b' ? { ...field, settings: { heading: 'direct', idNumber: true } } : field,
        )}
        updateFields={vi.fn()}
        selectedCategoryId="retirement_pre"
      />,
    );
    expect(screen.getByRole('radio', { name: /^Beneficiaries/ }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('checkbox', { name: /ID number/ }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });
});

describe('previewPolicy', () => {
  it('gives every field a value, and fund rows that add up', () => {
    const policy = previewPolicy({
      id: 'retirement_pre',
      fields,
      providerName: 'Allan Gray',
      funds: [
        { id: 'fund-1', name: 'Balanced' },
        { id: 'fund-2', name: 'Equity' },
      ],
      asAt: '2026-12-01',
    });
    expect(policy.categoryId).toBe('retirement_pre');
    expect(policy.data.n).toBe('PRV-1042817');
    expect(policy.data.t).toBe('RA');
    const funds = policy.data.f as { holdings: { fundId: string; contribution: number }[] };
    expect(funds.holdings.map((row) => row.fundId)).toEqual(['fund-1', 'fund-2']);
    expect(funds.holdings.reduce((sum, row) => sum + row.contribution, 0)).toBe(100);
    // The funds add up to the policy's value, as on a real policy.
    const values = funds.holdings as unknown as { value: number }[];
    expect(values.reduce((sum, row) => sum + row.value, 0)).toBe(policy.data.v);
  });

  it('follows the settings: units that make the values, and ID numbers', () => {
    const policy = previewPolicy({
      id: 'retirement_pre',
      fields: fields.map((field) =>
        field.id === 'f'
          ? { ...field, settings: { units: true } }
          : field.id === 'b'
            ? { ...field, settings: { idNumber: true } }
            : field,
      ),
      providerName: 'Allan Gray',
      funds: [],
      asAt: '2026-12-01',
    });
    const funds = policy.data.f as {
      holdings: { value: number; units: number; unitPrice: number }[];
    };
    for (const row of funds.holdings) expect(row.units * row.unitPrice).toBe(row.value);
    const benes = policy.data.b as { idNumber?: string }[];
    expect(benes.every((row) => /^\d{13}$/.test(row.idNumber ?? ''))).toBe(true);
  });

  it('shows a child structure on its parent’s page', () => {
    expect(previewPageId('retirement_pre')).toBe('retirement_planning');
    expect(previewPageId('risk_planning')).toBe('risk_planning');
  });
});

describe('StructurePreviewDialog', () => {
  it('shows the structure in the real policy layout, with its buttons off', async () => {
    renderWithQueryClient(
      <StructurePreviewDialog
        open
        onOpenChange={() => {}}
        id="retirement_pre"
        name="Pre-retirement"
        fields={fields}
        providerName="Allan Gray"
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Pre-retirement on a policy')).toBeTruthy();
    expect(within(dialog).getByText('PRV-1042817')).toBeTruthy();
    expect(within(dialog).getByText('Thandi Mokoena')).toBeTruthy();
    expect(within(dialog).getByText('Nominated beneficiaries')).toBeTruthy();
    const edit = within(dialog).getByRole('button', { name: 'Edit' });
    expect(edit.closest('fieldset')?.disabled).toBe(true);
  });
});
