import { describe, expect, it } from 'vitest';
import { DEFAULT_SCHEMAS } from '../default-schemas';
import { normalizePolicyDataForStructure, type ProductField } from '../policyFormModel';

const preRetirementFields = DEFAULT_SCHEMAS.retirement_pre.fields as ProductField[];

describe('normalizePolicyDataForStructure — retired Retirement Planning field ids', () => {
  // Retirement Planning is only a heading now and has no schema, but policies
  // captured under it still carry its field ids. Their values must still land
  // on the matching Pre-Retirement fields.
  it('carries the old parent-schema values onto the Pre-Retirement fields', () => {
    const normalized = normalizePolicyDataForStructure(
      { ret_1: 'RA-100', ret_2: 'Retirement Annuity', ret_3: 250000, ret_6: 1500 },
      preRetirementFields,
    );

    expect(normalized.ret_pre_2).toBe('Retirement Annuity');
    expect(normalized.ret_pre_3).toBe(250000);
    expect(normalized.ret_pre_6).toBe(1500);
    expect(normalized.ret_pre_1).toBe('RA-100');
  });

  it('does not overwrite a Pre-Retirement value that is already set', () => {
    const normalized = normalizePolicyDataForStructure(
      { ret_3: 250000, ret_pre_3: 300000 },
      preRetirementFields,
    );

    expect(normalized.ret_pre_3).toBe(300000);
  });
});

describe('normalizePolicyDataForStructure — retired Investments field ids', () => {
  const voluntaryFields = DEFAULT_SCHEMAS.investments_voluntary.fields as ProductField[];

  // Investments is only a heading now too; a portal run staged under it wrote
  // its inv_* ids onto a Voluntary Investments policy.
  it('carries the old parent-schema values onto the Voluntary Investments fields', () => {
    const normalized = normalizePolicyDataForStructure(
      {
        inv_1: 'INV-9',
        inv_2: 'Unit Trust',
        inv_3: 120000,
        inv_4: 180000,
        inv_5: '2035-01-01',
        inv_6: 2000,
        inv_8: 9,
        inv_9: 5,
      },
      voluntaryFields,
    );

    expect(normalized.inv_vol_1).toBe('INV-9');
    expect(normalized.inv_vol_2).toBe('Unit Trust');
    expect(normalized.inv_vol_3).toBe(120000);
    expect(normalized.inv_vol_4).toBe(180000);
    expect(normalized.inv_vol_5).toBe('2035-01-01');
    expect(normalized.inv_vol_6).toBe(2000);
    expect(normalized.inv_vol_8).toBe(9);
    expect(normalized.inv_vol_9).toBe(5);
  });
});

describe('normalizePolicyDataForStructure — retired Employee Benefits field ids', () => {
  // The general Employee Benefits structure is retired (owner, 2026-12-15). A
  // policy captured under it opens under the product chosen for it, with each
  // value on the field of the same meaning. The schema a session actually gets
  // is the server's; the frontend fallback numbers its fields differently.
  // The server's fields (server/default-schemas-employee-benefits.ts), as served by
  // /integrations/schemas: ids, names and dropdown options only.
  const field = (id: string, name: string, options?: string[]): ProductField => ({
    id,
    name,
    type: options ? 'dropdown' : 'text',
    required: false,
    options,
  });
  const server = {
    employee_benefits_risk: {
      fields: [
        field('eb_risk_1', 'Policy Number'),
        field('eb_risk_inception', 'Date of Inception'),
        field('eb_risk_2', 'Employer'),
        field('eb_risk_3', 'Benefit Type', [
          'Group Life',
          'Group Disability',
          'Group Income Protection',
          'Funeral Cover',
        ]),
        field('eb_risk_4', 'Life Cover'),
        field('eb_risk_5', 'Disability Cover'),
        field('eb_risk_6', 'Income Protection'),
        field('eb_risk_7', 'Monthly Premium'),
        field('eb_risk_beneficiaries', 'Beneficiaries'),
        field('eb_risk_8', 'Notes'),
      ],
    },
    employee_benefits_retirement: {
      fields: [
        field('eb_ret_1', 'Policy Number'),
        field('eb_ret_inception', 'Date of Inception'),
        field('eb_ret_2', 'Employer'),
        field('eb_ret_3', 'Fund Type', ['Pension Fund', 'Provident Fund', 'Umbrella Fund']),
        field('eb_ret_4', 'Fund Value'),
        field('eb_ret_5', 'Employee Contribution'),
        field('eb_ret_6', 'Employer Contribution'),
        field('eb_ret_beneficiaries', 'Beneficiaries'),
        field('eb_ret_funds', 'Funds'),
        field('eb_ret_7', 'Notes'),
      ],
    },
  };
  const general = {
    eb_1: 'EB-1',
    eb_inception: '2020-01-01',
    eb_2: 'Acme',
    eb_3: 'Group Life',
    eb_4: 500000,
    eb_5: 350,
    eb_6: 'Note',
  };

  it('puts a contribution on the premium, not on disability cover (server schema)', () => {
    const normalized = normalizePolicyDataForStructure(
      general,
      server.employee_benefits_risk.fields,
    );
    expect(normalized.eb_risk_1).toBe('EB-1');
    expect(normalized.eb_risk_inception).toBe('2020-01-01');
    expect(normalized.eb_risk_2).toBe('Acme');
    expect(normalized.eb_risk_3).toBe('Group Life');
    expect(normalized.eb_risk_4).toBe(500000); // Life Cover
    expect(normalized.eb_risk_5).toBeUndefined(); // Disability Cover
    expect(normalized.eb_risk_6).toBeUndefined(); // Income Protection
    expect(normalized.eb_risk_7).toBe(350); // Monthly Premium
    expect(normalized.eb_risk_8).toBe('Note'); // Notes
  });

  it('carries a pension fund onto the retirement product (server schema)', () => {
    const normalized = normalizePolicyDataForStructure(
      { ...general, eb_3: 'Pension Fund', eb_4: undefined },
      server.employee_benefits_retirement.fields,
    );
    expect(normalized.eb_ret_1).toBe('EB-1');
    expect(normalized.eb_ret_inception).toBe('2020-01-01');
    expect(normalized.eb_ret_2).toBe('Acme');
    expect(normalized.eb_ret_3).toBe('Pension Fund'); // Fund Type
    expect(normalized.eb_ret_7).toBe('Note'); // Notes
    // A total contribution is not guessed into employee or employer contributions.
    expect(normalized.eb_ret_5).toBeUndefined();
    expect(normalized.eb_ret_6).toBeUndefined();
  });

  it('puts a type only where the dropdown offers it', () => {
    const risk = normalizePolicyDataForStructure(
      { eb_3: 'Pension Fund' },
      server.employee_benefits_risk.fields,
    );
    expect(risk.eb_risk_3).toBeUndefined();
  });

  it('follows the shorter names of the structures saved in production', () => {
    const risk = [
      field('eb_risk_1', 'Policy Number'),
      field('5avuov0fs', 'Type', ['Approved', 'Unapproved']),
      field('eb_risk_7', 'Premium'),
    ];
    const retirement = [
      field('eb_ret_3', 'Fund Type', ['Pension Fund', 'Provident Fund']),
      field('eb_ret_5', 'Employee Contribution'),
      field('qxcp9it81', 'Contribution'),
    ];
    const onRisk = normalizePolicyDataForStructure(general, risk);
    expect(onRisk.eb_risk_7).toBe(350);
    // "Group Life" is not an approved/unapproved type.
    expect(onRisk['5avuov0fs']).toBeUndefined();

    const onRetirement = normalizePolicyDataForStructure(
      { ...general, eb_3: 'Provident Fund' },
      retirement,
    );
    expect(onRetirement.eb_ret_3).toBe('Provident Fund');
    // The total goes to the total, never to the employee's share.
    expect(onRetirement.qxcp9it81).toBe(350);
    expect(onRetirement.eb_ret_5).toBeUndefined();
  });

  it('follows the names on the frontend fallback too', () => {
    const fields = DEFAULT_SCHEMAS.employee_benefits_risk.fields as ProductField[];
    const normalized = normalizePolicyDataForStructure(general, fields);
    expect(normalized.eb_risk_4).toBe(500000); // Cover Amount
    expect(normalized.eb_risk_5).toBe(350); // Monthly Contribution
    expect(normalized.eb_risk_6).toBe('Note'); // Notes
  });
});
