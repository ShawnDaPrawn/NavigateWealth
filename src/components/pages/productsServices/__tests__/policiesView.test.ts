/**
 * How the Policies page groups a client's holdings and adds them up.
 */
import { describe, it, expect } from 'vitest';
import type { ProductHolding } from '../../portfolio/api';
import type { ClientChangeRequest } from '../changeRequestApi';
import {
  buildPoliciesView,
  holdingPremiumText,
  holdingValueText,
  holdingsWithOpenRequests,
  moduleForHolding,
} from '../policiesView';

function holding(id: string, category: string, value: number, premium: number, status = 'Active') {
  return {
    id,
    category,
    provider: 'Provider',
    product: id,
    policyNumber: `P-${id}`,
    value,
    premium,
    status,
  } satisfies ProductHolding;
}

describe('buildPoliciesView', () => {
  const view = buildPoliciesView([
    holding('tfsa', 'investment', 240_000, 400),
    holding('ra', 'retirement', 1_310_000, 1500),
    holding('life1', 'life', 3_000_000, 1480),
    holding('life2', 'life', 1_200_000, 670),
    holding('car', 'shortTerm', 0, 900),
    holding('old', 'investment', 50_000, 0, 'Archived'),
  ]);

  it('groups holdings by area in the order Home uses, with the rest under Other policies', () => {
    expect(view.sections.map((s) => s.title)).toEqual([
      'Protection',
      'Retirement',
      'Investments',
      'Other policies',
    ]);
    expect(view.sections[0].holdings.map((h) => h.id)).toEqual(['life1', 'life2']);
    expect(view.sections[3].module).toBeNull();
  });

  it('labels savings by value and contribution, cover by cover and premium', () => {
    const [risk, retirement] = view.sections;
    expect([risk.valueHeading, risk.premiumHeading]).toEqual(['Cover', 'Premium']);
    expect([retirement.valueHeading, retirement.premiumHeading]).toEqual(['Value', 'Contribution']);
  });

  it('lists the areas held nothing in, leaving out archived policies', () => {
    const notHeld = view.notHeld.map((m) => m.id);
    expect(notHeld).toContain('medical-aid');
    expect(notHeld).toContain('tax-planning');
    expect(notHeld).not.toContain('risk-management');
  });

  it('adds up premiums, life cover and savings across live policies', () => {
    expect(view.totals).toEqual({
      count: 5,
      premiums: 400 + 1500 + 1480 + 670 + 900,
      life: { value: 4_200_000, count: 2 },
      retirement: { value: 1_310_000, count: 1 },
      investments: { value: 240_000, count: 1 },
    });
  });
});

describe('holding text', () => {
  it('shows money whole, and says when nothing is recorded or paid', () => {
    expect(holdingValueText(holding('a', 'life', 3_000_000, 0))).toBe('R\u00a03\u00a0000\u00a0000');
    expect(holdingValueText(holding('a', 'life', 0, 500))).toBe('On file');
    expect(holdingPremiumText(holding('a', 'life', 0, 1480))).toBe('R\u00a01\u00a0480');
    expect(holdingPremiumText(holding('a', 'investment', 400_000, 0))).toBe('None');
  });

  it('labels recurring protection and keeps it out of lump-sum cover', () => {
    const income = { ...holding('ip', 'life', 0, 450), monthlyIncomeCover: 15_000 };
    expect(holdingValueText(income)).toMatch(/15.000 pm$/);
    expect(buildPoliciesView([income]).totals.life.value).toBe(0);
  });

  it('shows guaranteed capital only when no current valuation is available', () => {
    const fixed = { ...holding('deposit', 'investment', 0, 0), guaranteedCapital: 250_000 };
    expect(holdingValueText(fixed)).toMatch(/250.000 guaranteed/);
    expect(buildPoliciesView([fixed]).totals.investments.value).toBe(250_000);
    const valued = { ...fixed, value: 260_000 };
    expect(holdingValueText(valued)).not.toContain('guaranteed');
    expect(buildPoliciesView([valued]).totals.investments.value).toBe(260_000);
  });

  it('finds the area a holding belongs to', () => {
    expect(moduleForHolding(holding('a', 'medicalAid', 0, 0))?.id).toBe('medical-aid');
    expect(moduleForHolding(holding('a', 'shortTerm', 0, 0))).toBeNull();
  });
});

describe('holdingsWithOpenRequests', () => {
  it('counts only requests the practice has not closed', () => {
    const request = (holdingId: string, status: ClientChangeRequest['status']) =>
      ({ id: holdingId, holdingId, status }) as ClientChangeRequest;
    const open = holdingsWithOpenRequests([
      request('a', 'new'),
      request('b', 'pending'),
      request('c', 'completed'),
      request('d', 'archived'),
    ]);
    expect([...open].sort()).toEqual(['a', 'b']);
    expect(holdingsWithOpenRequests(undefined).size).toBe(0);
  });
});
