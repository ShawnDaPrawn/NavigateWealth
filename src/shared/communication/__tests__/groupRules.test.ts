import { describe, expect, it } from 'vitest';
import { filledRules, handPickedClientIds, hasRules } from '../groupRules';

const none = [
  null,
  undefined,
  {},
  { ageFilters: [], genderFilters: [] },
  { ageFilters: [{}] },
  { productFilters: [{ provider: undefined, type: '' }] },
  // Nothing looks at these when it decides who belongs to a group.
  { hasAssetsFilter: true },
  { somethingNewer: ['x'] } as object,
];

describe('the rules of a client group', () => {
  it.each(none)('has none when nothing is filled in: %j', (config) => {
    expect(hasRules(config)).toBe(false);
    expect(filledRules(config)).toEqual({});
  });

  it('keeps what was filled in, a zero included, and drops the blank rows', () => {
    const config = {
      dependantCountFilters: [{ min: 0 }, {}],
      netWorthFilters: [{}, { min: undefined }],
      countryFilters: ['South Africa'],
      productFilters: [{ type: 'risk_planning' }],
    };
    expect(hasRules(config)).toBe(true);
    expect(filledRules(config)).toEqual({
      dependantCountFilters: [{ min: 0 }],
      countryFilters: ['South Africa'],
      productFilters: [{ type: 'risk_planning' }],
    });
  });

  it('tells the clients an admin chose from the ones the rules add', () => {
    const group = { clientIds: ['a', 'b'], manualClientIds: ['a'] };
    expect(handPickedClientIds({ ...group, filterConfig: { ageFilters: [{ min: 60 }] } })).toEqual([
      'a',
    ]);
    expect(handPickedClientIds({ ...group, filterConfig: { ageFilters: [{}] } })).toEqual([
      'a',
      'b',
    ]);
    expect(handPickedClientIds(null)).toEqual([]);
  });
});
