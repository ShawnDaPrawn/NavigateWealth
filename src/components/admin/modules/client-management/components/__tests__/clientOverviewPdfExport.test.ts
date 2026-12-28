/** What the printed client overview is given about the person and the family. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadClientOverviewPDF } from '../overview/clientOverviewPdfExport';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/utils/api/client', () => ({ api: { get } }));
vi.mock('@/utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
  }),
}));

const send = vi.fn();
beforeEach(() => {
  get.mockResolvedValue({ success: true, snapshots: [] });
  send.mockReset().mockResolvedValue({ ok: true, blob: async () => new Blob(['%PDF-']) });
  vi.stubGlobal('fetch', send);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  URL.createObjectURL = vi.fn(() => 'blob:overview');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Params = Parameters<typeof downloadClientOverviewPDF>[0];

async function printed(profile: Record<string, unknown>) {
  const nothing = {
    allPolicies: [],
    categories: [],
    gapAnalysis: [],
    fnaStatuses: [],
    actionItems: [],
    kpiValues: [],
    cashflowData: {},
    insuranceCoverageItems: [],
    assetAllocationData: { assets: [] },
    categoryKPIs: [],
    documentChecklist: [],
  };
  const client = { id: 'c1', firstName: 'Thandi', lastName: 'Mokoena', email: 't@example.com' };
  await downloadClientOverviewPDF({ ...nothing, client, profile, age: 46 } as unknown as Params);
  return JSON.parse(send.mock.calls[0][1].body as string);
}

it('names every member of the family, with the relationship in words', async () => {
  const report = await printed({
    familyMembers: [
      { fullName: 'Sipho Mokoena', relationship: 'Spouse', dateOfBirth: '1984-03-02' },
      { fullName: 'Lerato Mokoena', relationship: 'child', isFinanciallyDependent: true },
    ],
  });
  expect(report.dependants).toEqual([
    {
      name: 'Sipho Mokoena',
      relationship: 'Spouse',
      dateOfBirth: '1984-03-02',
      isFinanciallyDependent: false,
    },
    { name: 'Lerato Mokoena', relationship: 'Child', isFinanciallyDependent: true },
  ]);
});

it('prints the answers of the record in words', async () => {
  const report = await printed({
    gender: 'female',
    maritalStatus: 'married',
    maritalRegime: 'in_community',
    employmentStatus: 'contract',
    residentialCity: 'Durban',
    residentialProvince: 'kwazulu-natal',
  });
  expect(report.profile).toMatchObject({
    gender: 'Female',
    maritalStatus: 'Married',
    maritalRegime: 'In Community of Property',
    employmentStatus: 'Contract Worker',
    address: 'Durban, KwaZulu-Natal',
  });
});

it('leaves out the regime of a marriage that has ended', async () => {
  const report = await printed({ maritalStatus: 'Divorced', maritalRegime: 'in_community' });
  expect(report.profile.maritalStatus).toBe('Divorced');
  expect(report.profile).not.toHaveProperty('maritalRegime');
});
