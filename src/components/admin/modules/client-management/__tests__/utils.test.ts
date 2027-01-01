// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import type { Client } from '../types';
import {
  calcDTI,
  deriveDTIStatus,
  calcEmergencyFundMonths,
  deriveEmergencyFundStatus,
  calcInsuranceCoverageRatio,
  deriveInsuranceCoverageStatus,
  calcRetirementProgress,
  deriveRetirementProgressStatus,
  deriveSavingsRateStatus,
  deriveNetWorthStatus,
  calculateGrowthStats,
  deriveAccountStatus,
  countByStatus,
  filterClients,
  isStaffTestProfile,
  generateClientCSV,
  readClientNumber,
} from '../utils';
import { UTF8_MARK } from '../../../../../shared/formatting/csv';
import { CONFIG } from '../constants';

const makeClient = (overrides: Partial<Client> = {}): Client => ({
  id: 'c1',
  firstName: 'John',
  lastName: 'Smith',
  email: 'john@example.com',
  preferredName: 'John',
  createdAt: new Date().toISOString(),
  applicationStatus: 'approved',
  deleted: false,
  suspended: false,
  ...overrides,
});

// ── calcDTI ──────────────────────────────────────────────────────────────────

describe('calcDTI', () => {
  it('returns null when gross income is 0', () => {
    expect(calcDTI(5000, 0)).toBeNull();
  });

  it('returns null when gross income is negative', () => {
    expect(calcDTI(5000, -1000)).toBeNull();
  });

  it('calculates DTI correctly', () => {
    expect(calcDTI(3600, 10000)).toBeCloseTo(36, 1);
    expect(calcDTI(1800, 10000)).toBeCloseTo(18, 1);
  });
});

// ── deriveDTIStatus ──────────────────────────────────────────────────────────

describe('deriveDTIStatus', () => {
  it('returns no-data for null', () => {
    expect(deriveDTIStatus(null)).toBe('no-data');
  });

  it('returns good for DTI < 36', () => {
    expect(deriveDTIStatus(35)).toBe('good');
    expect(deriveDTIStatus(0)).toBe('good');
  });

  it('returns caution for DTI 36–50', () => {
    expect(deriveDTIStatus(36)).toBe('caution');
    expect(deriveDTIStatus(50)).toBe('caution');
  });

  it('returns gap for DTI > 50', () => {
    expect(deriveDTIStatus(51)).toBe('gap');
    expect(deriveDTIStatus(100)).toBe('gap');
  });
});

// ── calcEmergencyFundMonths ──────────────────────────────────────────────────

describe('calcEmergencyFundMonths', () => {
  it('returns null when monthlyExpenses is 0 or negative', () => {
    expect(calcEmergencyFundMonths([], 0)).toBeNull();
    expect(calcEmergencyFundMonths([], -1)).toBeNull();
  });

  it('returns 0 when no liquid assets', () => {
    const assets = [{ type: 'property', value: 1_000_000 }];
    expect(calcEmergencyFundMonths(assets, 10000)).toBe(0);
  });

  it('calculates months from liquid assets', () => {
    const assets = [
      { type: 'savings', value: 60000 },
      { type: 'property', value: 500000 },
    ];
    expect(calcEmergencyFundMonths(assets, 10000)).toBe(6);
  });

  it('recognises all liquid asset keywords', () => {
    const types = [
      'savings',
      'money_market',
      'cash',
      'bank',
      'deposit',
      'emergency',
      'money market',
      'savings account',
      'call deposit',
    ];
    types.forEach((type) => {
      const assets = [{ type, value: 10000 }];
      const result = calcEmergencyFundMonths(assets, 10000);
      expect(result).toBeGreaterThan(0);
    });
  });

  it('treats missing value as 0', () => {
    const assets = [{ type: 'savings' }];
    expect(calcEmergencyFundMonths(assets, 10000)).toBe(0);
  });

  it('leaves out what is locked in until retirement', () => {
    // "Retirement Savings" is a choice on both profile forms.
    const assets = [
      { type: 'Retirement Savings', value: 900_000 },
      { type: 'Pension Savings Pot', value: 100_000 },
      { type: 'Cash', value: 20_000 },
    ];
    expect(calcEmergencyFundMonths(assets, 10_000)).toBe(2);
  });

  it('reads the kind somebody typed for an asset of another type', () => {
    const assets = [
      { type: 'Other', customType: 'Fixed deposit', value: 40_000 },
      { type: 'Other', customType: 'Krugerrands', value: 500_000 },
      { type: 'Other', value: 500_000 },
    ];
    expect(calcEmergencyFundMonths(assets, 10_000)).toBe(4);
  });

  it('counts what the client says is set aside, once', () => {
    expect(calcEmergencyFundMonths([], 10_000, 60_000)).toBe(6);
    expect(calcEmergencyFundMonths([{ type: 'Property', value: 900_000 }], 10_000, 60_000)).toBe(6);
    // The same account in both places: the larger figure, not the two together.
    expect(calcEmergencyFundMonths([{ type: 'Cash', value: 50_000 }], 10_000, 60_000)).toBe(6);
    expect(calcEmergencyFundMonths([{ type: 'Cash', value: 80_000 }], 10_000, 60_000)).toBe(8);
  });

  it('knows nothing while there is neither an asset nor an answer', () => {
    expect(calcEmergencyFundMonths([], 10_000)).toBeNull();
    expect(calcEmergencyFundMonths([], 10_000, 0)).toBeNull();
  });
});

// ── deriveEmergencyFundStatus ────────────────────────────────────────────────

describe('deriveEmergencyFundStatus', () => {
  it('returns no-data for null', () => {
    expect(deriveEmergencyFundStatus(null)).toBe('no-data');
  });

  it('returns good for >= 6 months', () => {
    expect(deriveEmergencyFundStatus(6)).toBe('good');
    expect(deriveEmergencyFundStatus(12)).toBe('good');
  });

  it('returns caution for 3–5 months', () => {
    expect(deriveEmergencyFundStatus(3)).toBe('caution');
    expect(deriveEmergencyFundStatus(5)).toBe('caution');
  });

  it('returns gap for < 3 months', () => {
    expect(deriveEmergencyFundStatus(0)).toBe('gap');
    expect(deriveEmergencyFundStatus(2.9)).toBe('gap');
  });
});

// ── calcInsuranceCoverageRatio ───────────────────────────────────────────────

describe('calcInsuranceCoverageRatio', () => {
  it('returns null when recommended is 0', () => {
    expect(calcInsuranceCoverageRatio(100000, 0)).toBeNull();
  });

  it('calculates ratio correctly', () => {
    expect(calcInsuranceCoverageRatio(1000000, 1000000)).toBe(100);
    expect(calcInsuranceCoverageRatio(800000, 1000000)).toBe(80);
  });
});

// ── deriveInsuranceCoverageStatus ────────────────────────────────────────────

describe('deriveInsuranceCoverageStatus', () => {
  it('returns no-data for null', () => {
    expect(deriveInsuranceCoverageStatus(null)).toBe('no-data');
  });

  it('returns good for >= 100%', () => {
    expect(deriveInsuranceCoverageStatus(100)).toBe('good');
    expect(deriveInsuranceCoverageStatus(120)).toBe('good');
  });

  it('returns caution for 80–99%', () => {
    expect(deriveInsuranceCoverageStatus(80)).toBe('caution');
    expect(deriveInsuranceCoverageStatus(99)).toBe('caution');
  });

  it('returns gap for < 80%', () => {
    expect(deriveInsuranceCoverageStatus(79)).toBe('gap');
    expect(deriveInsuranceCoverageStatus(0)).toBe('gap');
  });
});

// ── calcRetirementProgress ───────────────────────────────────────────────────

describe('calcRetirementProgress', () => {
  it('returns null when required is 0', () => {
    expect(calcRetirementProgress(100000, 0)).toBeNull();
  });

  it('calculates retirement progress', () => {
    expect(calcRetirementProgress(900000, 1000000)).toBe(90);
    expect(calcRetirementProgress(600000, 1000000)).toBe(60);
  });
});

// ── deriveRetirementProgressStatus ──────────────────────────────────────────

describe('deriveRetirementProgressStatus', () => {
  it('returns no-data for null', () => {
    expect(deriveRetirementProgressStatus(null)).toBe('no-data');
  });

  it('returns good for >= 90%', () => {
    expect(deriveRetirementProgressStatus(90)).toBe('good');
    expect(deriveRetirementProgressStatus(100)).toBe('good');
  });

  it('returns caution for 60–89%', () => {
    expect(deriveRetirementProgressStatus(60)).toBe('caution');
    expect(deriveRetirementProgressStatus(89)).toBe('caution');
  });

  it('returns gap for < 60%', () => {
    expect(deriveRetirementProgressStatus(59)).toBe('gap');
    expect(deriveRetirementProgressStatus(0)).toBe('gap');
  });
});

// ── deriveSavingsRateStatus ──────────────────────────────────────────────────

describe('deriveSavingsRateStatus', () => {
  it('returns no-data for 0 or negative', () => {
    expect(deriveSavingsRateStatus(0)).toBe('no-data');
    expect(deriveSavingsRateStatus(-5)).toBe('no-data');
  });

  it('returns good for >= 15%', () => {
    expect(deriveSavingsRateStatus(15)).toBe('good');
    expect(deriveSavingsRateStatus(25)).toBe('good');
  });

  it('returns caution for 10–14%', () => {
    expect(deriveSavingsRateStatus(10)).toBe('caution');
    expect(deriveSavingsRateStatus(14)).toBe('caution');
  });

  it('returns gap for < 10%', () => {
    expect(deriveSavingsRateStatus(5)).toBe('gap');
    expect(deriveSavingsRateStatus(1)).toBe('gap');
  });
});

// ── deriveNetWorthStatus ─────────────────────────────────────────────────────

describe('deriveNetWorthStatus', () => {
  it('returns no-data when hasData is false', () => {
    expect(deriveNetWorthStatus(100000, false)).toBe('no-data');
  });

  it('returns good for positive net worth', () => {
    expect(deriveNetWorthStatus(1, true)).toBe('good');
    expect(deriveNetWorthStatus(1000000, true)).toBe('good');
  });

  it('returns caution for zero net worth', () => {
    expect(deriveNetWorthStatus(0, true)).toBe('caution');
  });

  it('returns gap for negative net worth', () => {
    expect(deriveNetWorthStatus(-100, true)).toBe('gap');
  });
});

// ── deriveAccountStatus ──────────────────────────────────────────────────────

describe('deriveAccountStatus', () => {
  it('returns active by default', () => {
    expect(deriveAccountStatus(makeClient())).toBe('active');
  });

  it('returns closed when deleted flag is set', () => {
    expect(deriveAccountStatus(makeClient({ deleted: true }))).toBe('closed');
  });

  it('returns closed when accountStatus is closed', () => {
    expect(deriveAccountStatus(makeClient({ accountStatus: 'closed' }))).toBe('closed');
  });

  it('returns suspended when suspended flag is set', () => {
    expect(deriveAccountStatus(makeClient({ suspended: true }))).toBe('suspended');
  });

  it('returns suspended when accountStatus is suspended', () => {
    expect(deriveAccountStatus(makeClient({ accountStatus: 'suspended' }))).toBe('suspended');
  });

  it('prioritises deleted over suspended', () => {
    expect(deriveAccountStatus(makeClient({ deleted: true, suspended: true }))).toBe('closed');
  });
});

// ── countByStatus ────────────────────────────────────────────────────────────

describe('countByStatus', () => {
  it('counts correctly across statuses', () => {
    const clients = [
      makeClient(),
      makeClient({ deleted: true }),
      makeClient({ suspended: true }),
      makeClient(),
    ];
    const result = countByStatus(clients);
    expect(result.active).toBe(2);
    expect(result.closed).toBe(1);
    expect(result.suspended).toBe(1);
  });

  it('returns all zeros for empty list', () => {
    const result = countByStatus([]);
    expect(result).toEqual({ active: 0, suspended: 0, closed: 0 });
  });
});

// ── filterClients ────────────────────────────────────────────────────────────

describe('filterClients', () => {
  const clients = [
    makeClient({ id: 'c1', firstName: 'Alice', lastName: 'Wonder', email: 'alice@test.com' }),
    makeClient({ id: 'c2', firstName: 'Bob', lastName: 'Builder', email: 'bob@test.com' }),
    makeClient({
      id: 'c3',
      firstName: 'Charlie',
      lastName: 'Brown',
      email: 'charlie@test.com',
      suspended: true,
    }),
  ];

  it('returns all non-rejected clients when no filters', () => {
    const result = filterClients(clients, {});
    expect(result).toHaveLength(3);
  });

  it('filters by account status', () => {
    const result = filterClients(clients, { accountStatus: 'suspended' });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('c3');
  });

  it('filters active clients only', () => {
    const result = filterClients(clients, { accountStatus: 'active' });
    expect(result).toHaveLength(2);
  });

  it('filters by search term (first name)', () => {
    const result = filterClients(clients, { search: 'alice' });
    expect(result).toHaveLength(1);
    expect(result[0].firstName).toBe('Alice');
  });

  it.each(['Alice Wonder', 'wonder ali', ' alice '])('finds a client by "%s"', (search) => {
    expect(filterClients(clients, { search }).map((c) => c.firstName)).toEqual(['Alice']);
  });

  it('filters by search term (email)', () => {
    const result = filterClients(clients, { search: 'bob@test' });
    expect(result).toHaveLength(1);
    expect(result[0].firstName).toBe('Bob');
  });

  it('finds a client on a shared mailbox by what they sign in with, too', () => {
    const child = makeClient({
      id: 'c4',
      email: 'family@test.com',
      signInEmail: 'family+zoe@test.com',
    });
    expect(filterClients([...clients, child], { search: '+zoe' })).toEqual([child]);
    expect(filterClients([...clients, child], { search: 'family@' })).toEqual([child]);
  });

  it("knows the owner's test profile from a relative whose mail goes to the owner", () => {
    const owner = makeClient({ email: CONFIG.SUPER_ADMIN_EMAIL });
    expect(isStaffTestProfile(owner)).toBe(true);
    expect(isStaffTestProfile({ ...owner, signInEmail: CONFIG.SUPER_ADMIN_EMAIL })).toBe(true);
    expect(isStaffTestProfile({ ...owner, signInEmail: 'owner+child@test.com' })).toBe(false);
  });

  it('finds a client by client number, whole or by its digits', () => {
    const numbered = [
      ...clients,
      makeClient({
        id: 'c5',
        firstName: 'Eve',
        email: 'eve@test.com',
        clientNumber: 'NAV-ZA-0042',
      }),
    ];
    expect(filterClients(numbered, { search: 'NAV-ZA-0042' }).map((c) => c.id)).toEqual(['c5']);
    expect(filterClients(numbered, { search: 'nav-za-0042' }).map((c) => c.id)).toEqual(['c5']);
    expect(filterClients(numbered, { search: '0042' }).map((c) => c.id)).toEqual(['c5']);
  });

  it('returns empty when search has no matches', () => {
    const result = filterClients(clients, { search: 'xyz_not_found' });
    expect(result).toHaveLength(0);
  });

  it('excludes declined/rejected clients', () => {
    const withRejected = [
      ...clients,
      makeClient({ id: 'c4', firstName: 'Dave', applicationStatus: 'declined' }),
    ];
    const result = filterClients(withRejected, {});
    expect(result.find((c) => c.id === 'c4')).toBeUndefined();
  });
});

// ── client numbers ───────────────────────────────────────────────────────────

describe('readClientNumber', () => {
  it('reads the number the database copied onto the raw profile', () => {
    expect(readClientNumber({ firstName: 'A', clientNumber: 'NAV-ZA-0001' })).toBe('NAV-ZA-0001');
    expect(readClientNumber({ clientNumber: 'NAV-GB-12345' })).toBe('NAV-GB-12345');
  });

  it('ignores anything that is not a client number', () => {
    expect(readClientNumber(undefined)).toBeUndefined();
    expect(readClientNumber(null)).toBeUndefined();
    expect(readClientNumber('NAV-ZA-0001')).toBeUndefined();
    expect(readClientNumber({})).toBeUndefined();
    expect(readClientNumber({ clientNumber: 42 })).toBeUndefined();
    expect(readClientNumber({ clientNumber: 'nav-za-0001' })).toBeUndefined();
    expect(readClientNumber({ clientNumber: 'NAV-ZA-1' })).toBeUndefined();
    expect(
      readClientNumber({ clientNumber: '8c4158a6-d7ea-43bf-8386-af0cabda8eee' }),
    ).toBeUndefined();
  });
});

describe('generateClientCSV', () => {
  it('puts the client number first, blank when none is issued', async () => {
    let blob: Blob | undefined;
    const create = vi.spyOn(window.URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:test';
    });
    const revoke = vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      generateClientCSV([
        makeClient({ clientNumber: 'NAV-ZA-0007' }),
        makeClient({ id: 'c2', clientNumber: undefined }),
        makeClient({ id: 'c3', firstName: '=HYPERLINK("http://x")', lastName: '"PJ" Botha' }),
      ]);
      const lines = (await blob!.text()).replace(UTF8_MARK, '').split('\n');
      expect(lines[0]).toMatch(/^"Client number","Name",/);
      expect(lines[1]).toMatch(/^"NAV-ZA-0007","John Smith",/);
      expect(lines[2]).toMatch(/^"","John Smith",/);
      // People type their own names when they sign up.
      expect(lines[3]).toContain(`"'=HYPERLINK(""http://x"") ""PJ"" Botha"`);
    } finally {
      create.mockRestore();
      revoke.mockRestore();
      click.mockRestore();
    }
  });
});

// ── calculateGrowthStats ─────────────────────────────────────────────────────

describe('calculateGrowthStats', () => {
  it('returns total count', () => {
    const clients = [makeClient(), makeClient()];
    const result = calculateGrowthStats(clients);
    expect(result.total).toBe(2);
  });

  it('counts clients created this month', () => {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const thisMonthDate = new Date(startOfMonth.getTime() + 1000).toISOString();
    const lastMonthDate = new Date(startOfMonth.getTime() - 86400000).toISOString();

    const clients = [
      makeClient({ createdAt: thisMonthDate }),
      makeClient({ createdAt: thisMonthDate }),
      makeClient({ createdAt: lastMonthDate }),
    ];
    const result = calculateGrowthStats(clients);
    expect(result.newCount).toBe(2);
  });

  it('shows 100% growth when starting from 0', () => {
    const now = new Date();
    const thisMonthDate = new Date(now.getFullYear(), now.getMonth(), 2).toISOString();
    const result = calculateGrowthStats([makeClient({ createdAt: thisMonthDate })]);
    expect(result.growthRate).toBe('100.0');
  });
});
