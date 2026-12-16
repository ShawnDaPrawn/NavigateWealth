/**
 * Field settings a structure keeps (slice 5c-2): units and unit price for a
 * Funds field, an ID number and the heading for a Beneficiaries field. The
 * values they add are kept wherever a policy's rows are read and saved.
 */
import { describe, expect, it } from 'vitest';
import { fieldSettings, headingKindOf, withSetting } from '../fieldSettings';
import { beneficiaryHeading, categoryHeadingKind } from '../beneficiaryHeading';
import { cleanBeneficiaryValues, cleanFundValues } from '../policyFormModel';
import {
  beneficiaryCellValue,
  formatBeneficiaryText,
  parseBeneficiaries,
} from '@/shared/beneficiaries';
import { parseFundHoldings, unitsValue } from '@/shared/funds/holdings';

describe('fieldSettings', () => {
  it('reads what was stored, and nothing it does not know', () => {
    expect(fieldSettings({})).toEqual({});
    expect(fieldSettings(undefined)).toEqual({});
    expect(fieldSettings({ settings: 'units' })).toEqual({});
    expect(
      fieldSettings({ settings: { units: true, idNumber: 'yes', heading: 'trustees' } }),
    ).toEqual({ units: true });
    expect(fieldSettings({ settings: { idNumber: true, heading: 'direct' } })).toEqual({
      idNumber: true,
      heading: 'direct',
    });
  });

  it('keeps only what is on and belongs to the field’s type', () => {
    const funds = { type: 'fund_table' };
    expect(withSetting(funds, 'units', true)).toEqual({ units: true });
    expect(withSetting({ ...funds, settings: { units: true } }, 'units', false)).toBeUndefined();
    expect(withSetting(funds, 'idNumber', true)).toBeUndefined();
    const benes = { type: 'beneficiary_table', settings: { idNumber: true } };
    expect(withSetting(benes, 'heading', 'nominated')).toEqual({
      idNumber: true,
      heading: 'nominated',
    });
  });

  it('finds the heading a structure chose', () => {
    expect(headingKindOf([{ id: 'a' }, { id: 'b', settings: { heading: 'nominated' } }])).toBe(
      'nominated',
    );
    expect(headingKindOf([{ id: 'a' }])).toBeUndefined();
  });
});

describe('beneficiaryHeading with a chosen heading', () => {
  it('follows the category when nothing was chosen', () => {
    expect(categoryHeadingKind('retirement_pre')).toBe('nominated');
    expect(categoryHeadingKind('employee_benefits_risk')).toBe('direct');
    expect(beneficiaryHeading({ categoryId: 'employee_benefits_risk' }).title).toBe(
      'Beneficiaries',
    );
  });

  it('uses the structure’s choice over the category', () => {
    const groupLife = beneficiaryHeading({
      categoryId: 'employee_benefits_risk',
      kind: 'nominated',
    });
    expect(groupLife.title).toBe('Nominated beneficiaries');
    expect(groupLife.note).toMatch(/Section 37C/);
    expect(beneficiaryHeading({ categoryId: 'retirement_pre', kind: 'direct' }).title).toBe(
      'Beneficiaries',
    );
  });

  it('keeps a living annuity’s and business cover’s headings, whatever was chosen', () => {
    expect(
      beneficiaryHeading({
        categoryId: 'retirement_pre',
        kind: 'nominated',
        productType: 'Living Annuity',
      }).title,
    ).toBe('Beneficiaries');
    expect(
      beneficiaryHeading({ categoryId: 'risk_planning', kind: 'nominated', business: true }).title,
    ).toBe('Proceeds paid to');
  });
});

describe('ID numbers on beneficiary rows', () => {
  const rows = [
    { name: 'Thandi Mokoena', relationship: 'Spouse', share: 60, idNumber: '8203150123087' },
    { name: 'Lerato Mokoena', relationship: 'Daughter', share: 40 },
  ];

  it('are kept when rows are read and saved', () => {
    expect(parseBeneficiaries(rows).rows).toEqual(rows);
    expect(parseBeneficiaries(JSON.stringify(rows)).rows).toEqual(rows);
    expect(cleanBeneficiaryValues({ b: rows }, [{ id: 'b', type: 'beneficiary_table' }])).toEqual({
      b: rows,
    });
    // A row with only an ID number is still a row.
    expect(
      parseBeneficiaries([{ name: '', relationship: '', share: null, idNumber: ' 123 ' }]).rows,
    ).toEqual([{ name: '', relationship: '', share: null, idNumber: '123' }]);
  });

  it('stay out of the one-line text, and a spreadsheet keeps them as JSON', () => {
    expect(formatBeneficiaryText(rows)).toBe(
      'Thandi Mokoena, Spouse, 60%; Lerato Mokoena, Daughter, 40%',
    );
    const cell = beneficiaryCellValue(rows);
    expect(parseBeneficiaries(cell).rows).toEqual(rows);
    // Rows without one still read as text.
    expect(beneficiaryCellValue([rows[1]])).toBe('Lerato Mokoena, Daughter, 40%');
  });
});

describe('units on fund rows', () => {
  it('are kept when given, and left off a row saved without them', () => {
    const value = {
      asAt: '2026-11-30',
      holdings: [
        {
          fundId: 'bal',
          name: 'Balanced',
          value: 750000,
          contribution: 60,
          units: 30000,
          unitPrice: 25,
        },
        { fundId: 'eq', name: 'Equity', value: 250000, contribution: 40 },
      ],
    };
    expect(parseFundHoldings(value)).toEqual(value);
    expect(cleanFundValues({ f: value }, [{ id: 'f', type: 'fund_table' }])).toEqual({ f: value });
    expect(Object.keys(parseFundHoldings(value).holdings[1])).not.toContain('units');
  });

  it('give the value: units times the price, to the cent', () => {
    expect(unitsValue({ units: 1234.5678, unitPrice: 18.4521 })).toBe(22780.37);
    expect(unitsValue({ units: 100, unitPrice: null })).toBeNull();
    expect(unitsValue({})).toBeNull();
  });
});
