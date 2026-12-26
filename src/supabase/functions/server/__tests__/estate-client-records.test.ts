import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();

vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  mget: vi.fn(async (keys: string[]) => keys.map((k) => store.get(k) ?? null)),
  set: vi.fn(),
  del: vi.fn(),
  getByPrefix: vi.fn(async () => []),
}));

import {
  estateAssetsFromProfile,
  estateDependantsFromProfile,
  estateLiabilitiesFromProfile,
  estateRecordsFromPolicies,
  loadEstateClientRecords,
  unwrapPolicyRegister,
} from '../estate-client-records.ts';

const clientId = '8c4158a6-d7ea-43bf-8386-af0cabda8eee';

it('imports named dependants by either flag, using their age on the local date', () => {
  const child = {
    relationship: 'child',
    fullName: 'Sam Example',
    dateOfBirth: '2008-06-04',
    isFinanciallyDependent: true,
    isIncludedInEstatePlanning: false,
  };
  const family = [
    child,
    {
      ...child,
      relationship: 'Child',
      fullName: 'Lee',
      isFinanciallyDependent: false,
      isIncludedInEstatePlanning: true,
      specialNeeds: true,
    },
    { ...child, isFinanciallyDependent: false },
    { ...child, dateOfBirth: 'invalid' },
    { ...child, dateOfBirth: '2030-01-01' },
    null,
  ];
  expect(estateDependantsFromProfile(family, '2026-06-03')).toEqual([
    { name: 'Sam Example', age: 17, relationship: 'child', specialNeeds: false },
    { name: 'Lee', age: 17, relationship: 'Child', specialNeeds: true },
  ]);
  expect(estateDependantsFromProfile([child], '2026-06-04')[0].age).toBe(18);
});

describe('estateAssetsFromProfile', () => {
  it('maps Assets & liabilities rows to estate assets', () => {
    const assets = estateAssetsFromProfile([
      {
        id: 'a1',
        name: 'Unit 29 Pebble Creek',
        type: 'Property',
        value: 2100000,
        ownershipType: 'Sole',
      },
      { id: 'a2', name: 'Beach flat', type: 'Property', value: 900000, ownershipType: 'Joint' },
      { id: 'a3', name: 'Call account', type: 'Cash', value: '15 000', ownershipType: 'Sole' },
      { id: 'a4', name: 'Family trust farm', type: 'Property', value: 5, ownershipType: 'Trust' },
      { id: 'a5', name: 'Painting', type: 'Collectibles', value: 1000 },
    ]);

    expect(assets.map((a) => [a.type, a.subType])).toEqual([
      ['property', 'primary_residence'],
      ['property', 'rental'],
      ['financial', 'cash'],
      ['property', 'rental'],
      ['personal', 'art'],
    ]);
    expect(assets[0]).toMatchObject({
      description: 'Unit 29 Pebble Creek',
      currentValue: 2100000,
      ownership: 'sole',
      liquidity: 'illiquid',
      includeInEstate: true,
    });
    expect(assets[1]).toMatchObject({ ownership: 'joint', ownershipPercentage: 50 });
    expect(assets[2]).toMatchObject({ currentValue: 15000, liquidity: 'liquid' });
    expect(assets[3].includeInEstate).toBe(false);
  });

  it('carries the purchase price so the estate FNA can work out CGT', () => {
    const [withBaseCost, withoutBaseCost] = estateAssetsFromProfile([
      { id: 'a1', name: 'Home', type: 'Property', value: 2100000, purchasePrice: 1250000 },
      { id: 'a2', name: 'Flat', type: 'Property', value: 900000 },
    ]);
    expect(withBaseCost).toMatchObject({ purchasePrice: 1250000, unrealisedGain: 0 });
    expect(withoutBaseCost.purchasePrice).toBe(0);
  });

  it('skips empty rows and survives non-arrays', () => {
    expect(estateAssetsFromProfile([{}, null, { name: '', value: 0 }])).toEqual([]);
    expect(estateAssetsFromProfile(undefined)).toEqual([]);
  });
});

describe('estateLiabilitiesFromProfile', () => {
  it('maps liability rows with their balance and creditor', () => {
    expect(
      estateLiabilitiesFromProfile([
        {
          id: 'l1',
          name: 'Credit Card',
          type: 'Credit Card',
          provider: 'Nedbank',
          outstandingBalance: 1100000,
          monthlyPayment: 5000,
        },
        { id: 'l2', name: 'Studies', type: 'Student Loan', outstandingBalance: 40000 },
      ]),
    ).toEqual([
      {
        id: 'l1',
        type: 'credit_card',
        description: 'Credit Card',
        outstandingBalance: 1100000,
        securedAgainst: '',
        lifeCoverCeded: false,
        creditorName: 'Nedbank',
      },
      expect.objectContaining({ id: 'l2', type: 'personal_loan', outstandingBalance: 40000 }),
    ]);
  });
});

describe('estateRecordsFromPolicies', () => {
  const register = [
    {
      id: 'p1',
      categoryId: 'retirement_pre',
      providerName: 'Allan Gray',
      data: { ret_pre_1: 'RA123', ret_pre_2: 'Retirement Annuity', ret_pre_3: 581466.77 },
    },
    {
      id: 'p2',
      categoryId: 'investments_voluntary',
      providerName: 'Allan Gray',
      data: { inv_vol_1: 'AGLP398635', inv_vol_2: 'Unit Trust', inv_vol_3: '345444' },
    },
    { id: 'p3', categoryId: 'risk_planning', providerName: 'Brightrock', data: { rp_2: 3000000 } },
    // No cover amount recorded: nothing to count.
    { id: 'p4', categoryId: 'risk_planning', providerName: 'Hollard', data: { rp_6: 400 } },
    {
      id: 'p5',
      categoryId: 'investments_voluntary',
      archived: true,
      data: { inv_vol_3: 100 },
    },
    { id: 'p6', categoryId: 'medical_aid', data: { ma_6: 3000 } },
  ];

  const cover = (data: Record<string, unknown>, categoryId = 'risk_planning') =>
    estateRecordsFromPolicies([{ id: 'cover', categoryId, data: { rp_2: 1_000_000, ...data } }])
      .lifePolicies;

  it('keeps the nominated benefit out of estate cash and carries no ID numbers', () => {
    const child = { name: 'First child', relationship: 'Child', share: 100, idNumber: 'private' };
    const [policy] = cover({ rp_purpose: 'Personal', rp_beneficiaries: [child] });
    expect(policy).toMatchObject({
      payableToEstate: false,
      beneficiaryType: 'nominated',
      sumAssured: 1_000_000,
    });
    expect(policy.beneficiaries).toEqual([
      { name: child.name, relationship: 'Child', percentage: 100 },
    ]);
    expect(cover({ rp_beneficiaries: 'Legacy nomination' })[0].payableToEstate).toBe(false);
    expect(cover({ rp_beneficiaries: 'Partner, Spouse, 100%' })[0].beneficiaryType).toBe('spouse');
    expect(
      cover({ rp_beneficiaries: 'Partner, Spouse, 60%; Child, Child, 40%' })[0].beneficiaryType,
    ).toBe('nominated');
  });

  it.each(['Key person', 'Buy and sell', 'Contingent liability', 'Other business cover'])(
    'excludes %s from the personal estate',
    (rp_purpose) => {
      expect(cover({ rp_purpose })).toEqual([]);
    },
  );

  it('honours an explicit estate payee and keeps group life outside the estate', () => {
    expect(cover({ rp_beneficiaries: 'Estate', rp_purpose: 'Key person' })[0].payableToEstate).toBe(
      true,
    );
    expect(cover({ eb_risk_4: 50_000 }, 'employee_benefits_risk')[0]).toMatchObject({
      payableToEstate: false,
      beneficiaryType: 'nominated',
      sumAssured: 50_000,
    });
  });

  it('turns funds into assets and risk cover into life policies', () => {
    const { assets, lifePolicies } = estateRecordsFromPolicies(register);
    expect(assets).toEqual([
      expect.objectContaining({
        type: 'retirement',
        subType: 'ra',
        description: 'Allan Gray Retirement Annuity',
        currentValue: 581466.77,
      }),
      expect.objectContaining({
        type: 'financial',
        subType: 'unit_trust',
        currentValue: 345444,
        liquidity: 'liquid',
      }),
    ]);
    expect(lifePolicies).toEqual([
      expect.objectContaining({
        policyType: 'life_cover',
        sumAssured: 3000000,
        payableToEstate: true,
      }),
    ]);
  });
});

describe('unwrapPolicyRegister', () => {
  it('reads every stored shape', () => {
    const row = { id: 'x' };
    expect(unwrapPolicyRegister([row])).toEqual([row]);
    expect(unwrapPolicyRegister({ policies: [row] })).toEqual([row]);
    expect(unwrapPolicyRegister({ value: [row] })).toEqual([row]);
    expect(unwrapPolicyRegister({ a: [row], b: [row] })).toEqual([row, row]);
    expect(unwrapPolicyRegister(null)).toEqual([]);
  });
});

describe('loadEstateClientRecords', () => {
  beforeEach(() => store.clear());

  it('reads family members from the current profile before a nested legacy copy', async () => {
    const child = {
      relationship: 'Child',
      fullName: 'Lee Example',
      dateOfBirth: '2018-02-01',
      isFinanciallyDependent: true,
    };
    const personalInformation = { familyMembers: [child] };
    const key = 'user_profile:' + clientId + ':personal_info';
    store.set(key, { personalInformation });
    expect((await loadEstateClientRecords(clientId)).dependants).toEqual([
      expect.objectContaining({ name: 'Lee Example' }),
    ]);
    store.set(key, { personalInformation, familyMembers: [] });
    expect((await loadEstateClientRecords(clientId)).dependants).toEqual([]);
  });

  it('reads the profile and the policy register, not the old asset: keys', async () => {
    store.set(`user_profile:${clientId}:personal_info`, {
      assets: [{ id: 'a1', name: 'Unit 29 Pebble Creek', type: 'Property', value: 2100000 }],
      liabilities: [{ id: 'l1', name: 'Bond', type: 'Home Loan', outstandingBalance: 800000 }],
    });
    store.set(`policies:client:${clientId}`, [
      { id: 'p3', categoryId: 'risk_planning', data: { rp_2: 3000000 } },
      { id: 'p2', categoryId: 'investments_voluntary', data: { inv_vol_3: 345444 } },
    ]);

    const records = await loadEstateClientRecords(clientId);
    expect(records.assets.map((a) => a.currentValue)).toEqual([2100000, 345444]);
    expect(records.liabilities).toEqual([
      expect.objectContaining({ type: 'home_loan', outstandingBalance: 800000 }),
    ]);
    expect(records.lifePolicies).toHaveLength(1);
  });

  it('reads configured amounts exactly once, including zero in place of an older value', async () => {
    store.set('config:schema:investments_voluntary', {
      fields: [
        { id: 'marketValue', keyId: 'invest_current_value' },
        { id: 'product', keyId: 'invest_product_type' },
      ],
    });
    store.set('config:schema:retirement_pre', {
      fields: [{ id: 'fund', keyId: 'retirement_fund_value' }],
    });
    store.set(`policies:client:${clientId}`, [
      {
        id: 'new',
        categoryId: 'investments_voluntary',
        data: { marketValue: 'R 2 000 000,50', product: 'Endowment' },
      },
      {
        id: 'dual',
        categoryId: 'investments_voluntary',
        data: { marketValue: 200, inv_vol_3: 100 },
      },
      {
        id: 'closed',
        categoryId: 'investments_voluntary',
        data: { marketValue: 0, inv_vol_3: 100 },
      },
      { id: 'old', categoryId: 'investments_voluntary', data: { inv_vol_3: 100 } },
      { id: 'ra', categoryId: 'retirement_pre', data: { fund: 300 } },
    ]);
    const { assets } = await loadEstateClientRecords(clientId);
    expect(assets.map((asset) => asset.currentValue)).toEqual([2_000_000.5, 200, 100, 300]);
    expect(assets[0].subType).toBe('endowment');
  });

  it('respects custom risk fields, including purpose and beneficiary tables', async () => {
    store.set('config:schema:risk_planning', {
      fields: [
        { id: 'life', keyId: 'risk_life_cover' },
        { id: 'why', name: 'Policy purpose' },
        { id: 'payees', type: 'beneficiary_table' },
      ],
    });
    store.set(`policies:client:${clientId}`, [
      { categoryId: 'risk_planning', data: { life: 500_000, why: 'Key person' } },
      {
        categoryId: 'risk_planning',
        data: { life: 100_000, payees: '[{"name":"Alex","share":100}]' },
      },
    ]);
    const { lifePolicies } = await loadEstateClientRecords(clientId);
    expect(lifePolicies).toHaveLength(1);
    expect(lifePolicies[0]).toMatchObject({
      sumAssured: 100_000,
      payableToEstate: false,
      beneficiaries: [{ name: 'Alex', relationship: 'Not recorded', percentage: 100 }],
    });
  });

  it('returns empty lists for a client with no records', async () => {
    expect(await loadEstateClientRecords(clientId)).toEqual({
      assets: [],
      liabilities: [],
      lifePolicies: [],
      dependants: [],
    });
  });
});

it.each(['Company', 'Trust'])(
  'a %s asset cannot displace the first eligible home',
  (ownershipType) => {
    const rows = estateAssetsFromProfile(
      [ownershipType, 'Sole', 'Sole'].map((ownershipType) => ({
        type: 'Property',
        ownershipType,
        value: 3000000,
      })),
    );
    expect(rows.map((row) => row.subType)).toEqual(['rental', 'primary_residence', 'rental']);
    expect(rows[0].includeInEstate).toBe(false);
  },
);
