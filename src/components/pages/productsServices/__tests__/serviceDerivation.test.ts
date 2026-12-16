/**
 * The Policies page's search, category filter and counts.
 */
import { describe, expect, it } from 'vitest';
import { filterServices, serviceStats, type EnrichedService } from '../serviceDerivation';
import { SERVICE_MODULES } from '../serviceModules';

const derived = (status: 'active' | 'assessed' | 'available', policyCount: number) =>
  ({ status, policyCount }) as EnrichedService['derived'];

const services: EnrichedService[] = SERVICE_MODULES.map((mod, i) => ({
  ...mod,
  derived:
    i === 0 ? derived('active', 2) : i === 1 ? derived('active', 1) : derived('available', 0),
}));

describe('filterServices', () => {
  it('matches title or description, in any case, within a category', () => {
    const risk = services[0];
    expect(filterServices(services, risk.title.toUpperCase(), 'All')).toContain(risk);
    expect(filterServices(services, risk.description.slice(0, 12), 'All')).toContain(risk);
    expect(
      filterServices(services, '', risk.category).every((s) => s.category === risk.category),
    ).toBe(true);
    expect(filterServices(services, 'no such service', 'All')).toEqual([]);
  });
});

describe('serviceStats', () => {
  it('counts modules, active modules and policies held', () => {
    expect(serviceStats(services)).toEqual({
      total: services.length,
      active: 2,
      available: services.length - 2,
      totalPolicies: 3,
    });
  });
});
