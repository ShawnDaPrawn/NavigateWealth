/**
 * The client overview counts the client's own cover, not business cover
 * (owner, 2026-12-12): a key person or buy and sell policy pays a business,
 * not the client's family. Its premium is still part of what the client pays.
 */
import { describe, expect, it } from 'vitest';
import { normalizePolicyData, ownCover, personalRiskCover } from '../clientOverview/policyFields';
import { deriveCategoryKPIs } from '../overview/CategoryPolicyKPIs';

const policy = (id: string, data: Record<string, unknown>) => ({
  id,
  providerName: 'Discovery',
  categoryId: 'risk_planning',
  updatedAt: '2026-12-01',
  data,
});

const personal = policy('p1', {
  risk_policy_purpose: 'Personal',
  risk_life_cover: 4000000,
  risk_disability: 1000000,
  risk_monthly_premium: 2000,
});
const unmarked = policy('p2', { risk_life_cover: 500000, risk_monthly_premium: 300 });
const buyAndSell = policy('b1', {
  risk_policy_purpose: 'Buy and sell',
  risk_life_cover: 3000000,
  risk_disability: 3000000,
  risk_monthly_premium: 1500,
});
const onDefaultId = policy('b2', { rp_purpose: 'Key person', risk_life_cover: 2000000 });

describe('personalRiskCover', () => {
  it('keeps personal and unmarked cover, and drops business cover', () => {
    expect(
      personalRiskCover([personal, unmarked, buyAndSell, onDefaultId]).map((p) => p.id),
    ).toEqual(['p1', 'p2']);
  });

  it("sums the client's own cover across one or more fields", () => {
    const all = [personal, unmarked, buyAndSell, onDefaultId];
    expect(ownCover(all, 'risk_life_cover')).toBe(4500000);
    expect(ownCover(all, 'risk_life_cover', 'risk_disability')).toBe(5500000);
  });
});

describe('deriveCategoryKPIs — risk', () => {
  it('totals personal cover only, and every premium', () => {
    const [risk] = deriveCategoryKPIs({
      riskPolicies: [personal, unmarked, buyAndSell],
      medicalPolicies: [],
      retirementPolicies: [],
      investmentPolicies: [],
      employeePolicies: [],
      estatePolicies: [],
      sumField: (pols, field) => pols.reduce((s, p) => s + (Number(p.data[field]) || 0), 0),
      dependantCount: 0,
    });
    expect(risk.headlineValue).toBe(`R ${(4500000).toLocaleString('en-ZA')}`);
    expect(risk.metrics[0].value).toBe(`R ${(1000000).toLocaleString('en-ZA')}`);
    expect(risk.monthlyPremium).toBe(3800);
    expect(risk.policyCount).toBe(3);
  });
});

describe('a purpose field found by its name, with no key', () => {
  // The Policies tab and the server read a field named "Purpose" or "Policy
  // purpose" as the purpose whatever its key; the overview must too.
  it('reads it as the purpose, so its business cover is left out', () => {
    const fields = [
      { id: 'custom_purpose', name: 'Policy purpose', type: 'dropdown' },
      { id: 'life', name: 'Life Cover', type: 'currency', keyId: 'risk_life_cover' },
    ];
    const keyPerson = policy('k1', {
      ...normalizePolicyData({ custom_purpose: 'Key person', life: 3000000 }, fields),
    });
    expect(keyPerson.data.risk_policy_purpose).toBe('Key person');
    expect(ownCover([personal, keyPerson], 'risk_life_cover')).toBe(4000000);
  });

  it('leaves a purpose the key already carries alone', () => {
    const fields = [
      { id: 'a', name: 'Purpose', type: 'dropdown' },
      { id: 'b', name: 'Business purpose', type: 'dropdown', keyId: 'risk_policy_purpose' },
    ];
    expect(
      normalizePolicyData({ a: 'Personal', b: 'Key person' }, fields).risk_policy_purpose,
    ).toBe('Key person');
  });
});
