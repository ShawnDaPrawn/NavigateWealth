/**
 * vasco-client-record.ts — a client's record as Vasco reads it.
 *
 * The points worth holding: figures carry their names, identifiers never
 * leave the platform, and one unreadable section does not lose the rest.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
const portfolio = vi.hoisted(() => ({
  getPortfolioSummary: vi.fn(async () => ({ netWorth: 1_000_000, idNumber: '8001015009087' })),
}));
vi.mock('../client-portal-service.ts', () => portfolio);
vi.mock('../client-management-service.ts', () => ({ ClientsService: class {} }));

import { kvStore } from './helpers/contract-harness.ts';
import {
  CLIENT_RECORD_SECTIONS,
  compact,
  isClientRecordSection,
  loadClientRecord as load,
  loadClientSnapshot,
  type ClientRecordSection,
} from '../vasco-client-record.ts';

/** The staff view. What the client's own chat may read: vasco-client-view.test.ts. */
const loadClientRecord = (clientId: string, sections: ClientRecordSection[]) =>
  load(clientId, sections, 'staff');

const CLIENT = 'c1';
const NOW = new Date('2026-12-05T10:00:00Z');

beforeEach(() => {
  kvStore.clear();
  portfolio.getPortfolioSummary.mockClear();
  kvStore.set('config:schema:risk_planning', {
    fields: [
      { id: 'rp_1', keyId: 'risk_life_cover', name: 'Life cover' },
      { id: 'rp_2', keyId: 'risk_disability', name: 'Disability cover' },
      { id: 'rp_3', keyId: 'risk_temporary_icb', name: 'Income protection' },
    ],
  });
  kvStore.set('config:schema:retirement_pre', {
    fields: [{ id: 'r_1', keyId: 'retirement_fund_value', name: 'Fund value' }],
  });
});

describe('compacting', () => {
  it('drops empties and keeps the shape', () => {
    expect(
      compact({ a: '', b: null, c: [], d: {}, e: '  kept ', f: 0, g: false, h: [null, 'x'] }),
    ).toEqual({ e: 'kept', f: 0, g: false, h: ['x'] });
    expect(compact({})).toBeUndefined();
    expect(compact('   ')).toBeUndefined();
  });

  it('withholds identity and banking identifiers at any depth', () => {
    expect(
      compact({
        firstName: 'Lerato',
        idNumber: '8806010123081',
        taxNumber: '123',
        bankAccounts: [{ accountNumber: '62000000001' }],
        employer: { name: 'Acme', passportNumber: 'A1' },
        banking: { accountNumber: '1', bank: 'FNB' },
      }),
    ).toEqual({ firstName: 'Lerato', employer: { name: 'Acme' }, banking: { bank: 'FNB' } });
  });

  it('cuts very long text and stops at a sane depth', () => {
    const long = compact('x'.repeat(2_000)) as string;
    expect(long.length).toBeLessThan(700);
    expect(long.endsWith('…')).toBe(true);

    let deep: Record<string, unknown> = { leaf: 'value' };
    for (let i = 0; i < 10; i++) deep = { child: deep };
    expect(compact(deep)).toBeUndefined();
  });
});

describe('sections', () => {
  it('knows its own section names', () => {
    expect(isClientRecordSection('policies')).toBe(true);
    expect(isClientRecordSection('passwords')).toBe(false);
    expect(isClientRecordSection(3)).toBe(false);
    expect(CLIENT_RECORD_SECTIONS).toContain('needs_analyses');
  });

  it('reads policies under their field names, with totals, leaving archived ones out', async () => {
    kvStore.set(`policies:client:${CLIENT}`, [
      {
        id: 'p1',
        categoryId: 'risk_planning',
        providerName: 'Discovery',
        updatedAt: '2026-11-01',
        data: { rp_1: 2_000_000, rp_2: '', unknown_field: 'kept as is' },
      },
      { id: 'p2', categoryId: 'retirement_pre', data: { r_1: 750_000 } },
      { id: 'p3', categoryId: 'risk_planning', data: { rp_1: 5 }, archived: true },
    ]);

    const { policies } = (await loadClientRecord(CLIENT, ['policies'])) as {
      policies: {
        totals: Record<string, number>;
        policies: Array<Record<string, unknown>>;
        archivedPolicies: number;
      };
    };

    expect(policies.policies).toEqual([
      {
        type: 'Risk cover',
        provider: 'Discovery',
        lastUpdated: '2026-11-01',
        details: { 'Life cover': 2_000_000, unknown_field: 'kept as is' },
      },
      {
        type: 'Retirement savings',
        provider: undefined,
        lastUpdated: undefined,
        details: { 'Fund value': 750_000 },
      },
    ]);
    expect(policies.totals).toMatchObject({
      lifeCover: 2_000_000,
      retirementAssets: 750_000,
      assetsUnderManagement: 750_000,
    });
    expect(policies.archivedPolicies).toBe(1);
  });

  it('says so when no policies are captured, rather than returning nothing', async () => {
    const { policies } = await loadClientRecord(CLIENT, ['policies']);
    expect(policies).toMatchObject({ policies: [], note: expect.stringContaining('No policies') });
  });

  it('reads the profile without the identifiers', async () => {
    kvStore.set(`user_profile:${CLIENT}:personal_info`, {
      firstName: 'Lerato',
      idNumber: '8806010123081',
      bankAccounts: [{ accountNumber: '62' }],
    });
    kvStore.set(`user_profile:${CLIENT}:client_keys`, { risk_life_cover: 2_000_000 });

    const { profile } = await loadClientRecord(CLIENT, ['profile']);

    expect(profile).toMatchObject({
      profile: { firstName: 'Lerato' },
      productTotals: { risk_life_cover: 2_000_000 },
    });
    expect(JSON.stringify(profile)).not.toContain('8806010123081');
  });

  it('tells whether the client smokes only once somebody has answered', async () => {
    const smokes = async (answers: Record<string, unknown>) => {
      kvStore.set(`user_profile:${CLIENT}:personal_info`, { firstName: 'Lerato', ...answers });
      const record = (await loadClientRecord(CLIENT, ['profile'])) as {
        profile: { profile: Record<string, unknown> };
      };
      return record.profile.profile.smokerStatus;
    };
    expect(await smokes({ smokerStatus: false })).toBeUndefined();
    expect(await smokes({ smokerStatus: false, formerSmoker: false })).toBe(false);
    expect(await smokes({ smokerStatus: true })).toBe(true);
  });

  it('gives the published needs analysis per area, from where each area keeps it', async () => {
    // Risk and retirement: records by id, a per-client id list and a pointer
    // to the last published one. These were read from namespaces that never
    // held them, so Vasco said a client with a published risk analysis had none.
    kvStore.set(`risk_planning_fna:${CLIENT}:list`, ['a', 'b']);
    kvStore.set(`risk_planning_fna:${CLIENT}:latest`, {
      id: 'b',
      publishedAt: '2026-06-01',
      status: 'published',
    });
    kvStore.set(`retirement_fna:${CLIENT}:list`, ['c']);
    // New-style medical keys were missed too.
    kvStore.set(`medical-fna:client_${CLIENT}_v1`, {
      id: 'm1',
      status: 'published',
      publishedAt: '2026-03-01',
    });
    kvStore.set(`tax-planning-fna:client:${CLIENT}:t1`, {
      id: 't1',
      status: 'draft',
      secret: 'wip',
    });
    kvStore.set('tax-planning-fna:client:someone-else:z', { id: 'z', status: 'published' });

    const { needs_analyses } = (await loadClientRecord(CLIENT, ['needs_analyses'])) as {
      needs_analyses: {
        analyses: Array<{ area: string; saved: number; published: boolean; latest?: unknown }>;
      };
    };

    expect(
      needs_analyses.analyses.map((entry) => [entry.area, entry.saved, entry.published]),
    ).toEqual([
      ['risk', 2, true],
      ['medical', 1, true],
      ['retirement', 1, false],
      ['tax', 1, false],
    ]);
    expect((needs_analyses.analyses[0].latest as { id: string }).id).toBe('b');
    expect((needs_analyses.analyses[1].latest as { id: string }).id).toBe('m1');
    // A draft is counted, never quoted.
    expect(JSON.stringify(needs_analyses)).not.toContain('wip');

    const none = await loadClientRecord('nobody', ['needs_analyses']);
    expect(none.needs_analyses).toMatchObject({ analyses: [], note: expect.any(String) });
  });

  it('tells a client no recommendation that the adviser left out of their report', async () => {
    kvStore.set(`tax-planning-fna:client:${CLIENT}:t1`, {
      id: 't1',
      status: 'published',
      recommendations: [
        { title: 'Use the tax-free allowance', status: 'accepted' },
        { title: 'Sell the flat', status: 'rejected' },
      ],
    });
    const told = JSON.stringify(await load(CLIENT, ['needs_analyses'], 'client'));
    expect(told).toContain('Use the tax-free allowance');
    expect(told).not.toContain('Sell the flat');

    const staff = JSON.stringify(await load(CLIENT, ['needs_analyses'], 'staff'));
    expect(staff).toContain('Sell the flat');
  });

  it('includes documents uploaded through the tax and estate planning modules', async () => {
    kvStore.set(`doc:${CLIENT}:1`, { name: 'Will.pdf', uploadDate: '2026-10-01' });
    kvStore.set(`tax_doc:${CLIENT}:t1`, { name: 'IRP5 2026.pdf', uploadDate: '2026-08-01' });
    kvStore.set(`estate_doc:${CLIENT}:e1`, { name: 'Trust deed.pdf', uploadDate: '2026-07-01' });
    kvStore.set('tax_doc:someone-else:t9', { name: 'Not theirs.pdf' });

    const record = await loadClientRecord(CLIENT, ['documents']);
    const names = (record.documents as { onFile: Array<{ name: string }> }).onFile.map(
      (document) => document.name,
    );

    expect(names.sort()).toEqual(['IRP5 2026.pdf', 'Trust deed.pdf', 'Will.pdf']);
  });

  it('reads documents, signatures, messages, beneficiaries and the risk profile', async () => {
    kvStore.set(`doc:${CLIENT}:1`, { name: 'Will.pdf', uploadDate: '2026-10-01' });
    kvStore.set(`document:${CLIENT}:2`, { name: 'Old statement.pdf', uploadDate: '2025-01-01' });
    // The client's row is a list of envelope ids; each envelope has its own row.
    kvStore.set(`esign:client:${CLIENT}:envelopes`, ['e1', 'e2', 'e3', 'gone']);
    kvStore.set('esign:envelope:e1', {
      title: 'Record of advice',
      status: 'sent',
      created_at: '2026-11-01',
    });
    kvStore.set('esign:envelope:e2', { title: 'Not sent yet', status: 'draft' });
    kvStore.set('esign:envelope:e3', {
      title: 'Deleted',
      status: 'sent',
      deleted_at: '2026-11-02',
    });
    kvStore.set(`communication_log:${CLIENT}:m1`, { subject: 'Welcome', sentAt: '2026-09-01' });
    kvStore.set(`client:${CLIENT}:beneficiary:b1`, { name: 'Sipho', share: 100, idNumber: '1' });
    // The questionnaire is kept on the profile.
    kvStore.set(`user_profile:${CLIENT}:personal_info`, {
      riskAssessment: { totalScore: 18, riskCategory: 'Moderate' },
    });

    const record = await loadClientRecord(CLIENT, [
      'documents',
      'communications',
      'beneficiaries',
      'risk_profile',
      'portfolio',
    ]);

    expect(record.documents).toEqual({
      onFile: [
        { name: 'Will.pdf', uploadDate: '2026-10-01' },
        { name: 'Old statement.pdf', uploadDate: '2025-01-01' },
      ],
      forSignature: [{ title: 'Record of advice', status: 'sent', created_at: '2026-11-01' }],
    });
    expect(record.communications).toEqual({
      recent: [{ subject: 'Welcome', sentAt: '2026-09-01' }],
    });
    expect(record.beneficiaries).toEqual({ beneficiaries: [{ name: 'Sipho', share: 100 }] });
    expect(record.risk_profile).toEqual({ totalScore: 18, riskCategory: 'Moderate' });
    expect(record.portfolio).toEqual({ netWorth: 1_000_000 });
  });

  it('notes a missing risk profile', async () => {
    // What the profile page saves before the questionnaire is answered.
    kvStore.set(`user_profile:${CLIENT}:personal_info`, {
      riskAssessment: { question1: 0, totalScore: 0, riskCategory: '', dateCompleted: '' },
    });
    const { risk_profile } = await loadClientRecord(CLIENT, ['risk_profile']);
    expect(risk_profile).toEqual({ note: 'No risk profile has been captured.' });
  });

  it('reports one failed section in place and still returns the others', async () => {
    portfolio.getPortfolioSummary.mockRejectedValueOnce(new Error('boom'));
    kvStore.set(`user_profile:${CLIENT}:personal_info`, {
      riskAssessment: { riskCategory: 'Moderate' },
    });

    const record = await loadClientRecord(CLIENT, ['portfolio', 'risk_profile', 'portfolio']);

    expect(record.portfolio).toEqual({ error: expect.stringContaining('could not be loaded') });
    expect(record.risk_profile).toEqual({ riskCategory: 'Moderate' });
    // A section asked for twice is read once.
    expect(portfolio.getPortfolioSummary).toHaveBeenCalledTimes(1);
  });

  it('trims a long list to fit and says how much was left out', async () => {
    kvStore.set(
      `policies:client:${CLIENT}`,
      Array.from({ length: 60 }, (_, index) => ({
        id: `p${index}`,
        categoryId: 'risk_planning',
        data: { rp_1: 1_000, note: 'n'.repeat(500) },
      })),
    );

    const { policies } = (await loadClientRecord(CLIENT, ['policies'])) as {
      policies: { policies: unknown[]; omitted: number; totals: { lifeCover: number } };
    };

    expect(policies.policies.length).toBeLessThan(60);
    expect(policies.policies.length + policies.omitted).toBe(60);
    // The totals still count every policy, including the ones not listed.
    expect(policies.totals.lifeCover).toBe(60_000);
  });
});

describe('the snapshot a conversation starts from', () => {
  it('says there is no profile when there is none', async () => {
    expect(await loadClientSnapshot('nobody', NOW)).toEqual({
      exists: false,
      firstName: '',
      fullName: '',
      summary: '',
    });
  });

  it('summarises who the client is and what they hold', async () => {
    kvStore.set(`user_profile:${CLIENT}:personal_info`, {
      personalInformation: { firstName: 'Lerato', lastName: 'Mokoena', dateOfBirth: '1988-06-01' },
      maritalStatus: 'Married',
      familyMembers: [{}, {}],
      employmentStatus: 'Employed',
      grossAnnualIncome: 600_000,
      idNumber: '8806010123081',
    });
    kvStore.set(`policies:client:${CLIENT}`, [
      {
        id: 'p1',
        categoryId: 'risk_planning',
        data: { rp_1: 2_000_000, rp_2: 1_000_000, rp_3: 25_000 },
      },
      { id: 'p2', categoryId: 'risk_planning', data: { rp_1: 500_000 } },
      { id: 'p3', categoryId: 'retirement_pre', data: { r_1: 750_000 } },
    ]);

    const snapshot = await loadClientSnapshot(CLIENT, NOW);

    expect(snapshot).toMatchObject({
      exists: true,
      firstName: 'Lerato',
      fullName: 'Lerato Mokoena',
    });
    expect(snapshot.summary.split('\n')).toEqual([
      'Name: Lerato Mokoena',
      'Age: 38',
      'Marital status: Married',
      'Family members on record: 2',
      'Employment: Employed',
      'Gross monthly income: R50 000',
      'Policies captured on the platform: 2 × Risk cover, 1 × Retirement savings',
      'Life cover: R2 500 000',
      'Disability cover: R1 000 000',
      'Income protection: R25 000 a month',
      'Retirement assets: R750 000',
    ]);
    expect(snapshot.summary).not.toContain('8806010123081');
  });

  it('says plainly when nothing has been captured yet', async () => {
    kvStore.set(`user_profile:${CLIENT}:personal_info`, {
      firstName: 'Lerato',
      surname: 'Mokoena',
    });

    const snapshot = await loadClientSnapshot(CLIENT, NOW);

    expect(snapshot.fullName).toBe('Lerato Mokoena');
    expect(snapshot.summary).toContain('Policies captured on the platform: none yet');
  });
});
