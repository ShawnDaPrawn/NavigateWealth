/**
 * What the portal's own Vasco may read of a client's record.
 *
 * Every row here is stored the way its writer stores it, with the parts staff
 * keep to themselves and one invented new field marked `STAFF`. Nothing marked
 * may reach the client's chat: a field is told to the client because the list
 * in `vasco-client-view.ts` names it, never because nobody thought to stop it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../vasco-rag-service.ts', () => ({ retrieveContext: vi.fn(async () => []) }));
vi.mock('../repositories/operating-manual.ts', () => ({ searchManual: vi.fn() }));
vi.mock('../client-portal-service.ts', () => ({ getPortfolioSummary: vi.fn(async () => ({})) }));
vi.mock('../client-management-service.ts', () => ({
  ClientsService: class {
    getAllClients = async () => [{ id: 'c1', email: 'client@example.co.za', name: 'Test Client' }];
  },
}));

import { kvStore } from './helpers/contract-harness.ts';
import { CLIENT_RECORD_SECTIONS } from '../vasco-client-record.ts';
import { clientRecordTool, ownRecordTool } from '../vasco-tools.ts';

const CLIENT = 'c1';
const STAFF = 'STAFF ONLY';
const isNew = { aNewField: STAFF };

type Section = Record<string, Record<string, unknown>>;

const portal = async (sections: string[], subject: 'you' | 'client' = 'you') =>
  (await ownRecordTool(CLIENT, subject).run({ sections })) as Section;

beforeEach(() => {
  kvStore.clear();
  kvStore.set(`user_profile:${CLIENT}:personal_info`, {
    userId: CLIENT,
    title: 'Ms',
    firstName: 'Test',
    personalInformation: { lastName: 'Client', taxNumber: '0000000000', ...isNew },
    familyMembers: [
      { id: 'f1', fullName: 'Child Client', idPassportNumber: '0001010000000', ...isNew },
    ],
    riskAssessment: { question1: 2, totalScore: 18, riskCategory: 'Moderate', ...isNew },
    // The firm's own half of the compliance record. The profile route strips it
    // from everything the client is sent.
    complianceReview: { riskRating: 'high', riskRatingReason: STAFF, notes: STAFF },
    amlRiskScore: STAFF,
    kycStatus: STAFF,
    tags: [STAFF],
    adviserId: STAFF,
    ...isNew,
  });
  kvStore.set(`user_profile:${CLIENT}:client_keys`, { risk_total_premium: 900, ...isNew });
  kvStore.set(`document:${CLIENT}:d1`, {
    id: 'd1',
    userId: CLIENT,
    type: 'document',
    title: 'Policy schedule',
    uploadDate: '2026-10-01',
    productCategory: 'Life',
    uploadedBy: STAFF,
    filePath: STAFF,
    ...isNew,
  });
  // How a message's attachment is filed: the portal's own list leaves it out.
  kvStore.set(`document:${CLIENT}:d2`, { id: 'd2', title: STAFF, isHidden: true });
  kvStore.set(`tax_doc:${CLIENT}:t1`, {
    id: 't1',
    title: 'IRP5',
    documentType: 'irp5',
    taxYear: '2026',
    notes: STAFF,
    filePath: STAFF,
    uploadedBy: STAFF,
    uploadedAt: '2026-08-01',
    ...isNew,
  });
  kvStore.set(`communication_log:${CLIENT}:m1`, {
    id: 'm1',
    sender_id: STAFF,
    sender_name: 'Navigate Wealth',
    subject: 'Your annual review',
    content: '<p>It is time for your review.</p>',
    category: 'General',
    created_at: '2026-11-01',
    read: false,
    email_status: 'failed',
    email_error: STAFF,
    cc: [STAFF],
    attachments: [{ name: 'a.pdf', url: STAFF }],
    ...isNew,
  });
  kvStore.set(`esign:client:${CLIENT}:envelopes`, ['e1']);
  kvStore.set('esign:envelope:e1', {
    id: 'e1',
    title: 'Record of advice',
    status: 'sent',
    sent_at: '2026-11-02',
    created_by_user_id: STAFF,
    ...isNew,
  });
  kvStore.set(`client:${CLIENT}:beneficiary:b1`, { name: 'Child Client', share: 100, ...isNew });
  kvStore.set('config:schema:risk_planning', {
    fields: [
      { id: 'rp_1', keyId: 'risk_life_cover', name: 'Life cover', type: 'currency' },
      { id: 'rp_7', name: 'Notes', type: 'long_text' },
      { id: 'rp_8', name: 'A new kind of field', type: 'a_new_type' },
    ],
  });
  kvStore.set(`policies:client:${CLIENT}`, [
    {
      id: 'p1',
      categoryId: 'risk_planning',
      providerName: 'Test Insurer',
      data: { rp_1: 2_000_000, rp_7: STAFF, rp_8: STAFF, a_removed_field: STAFF },
    },
  ]);
  kvStore.set(`risk_planning_fna:${CLIENT}:latest`, {
    id: 'r1',
    status: 'published',
    publishedAt: '2026-06-01',
    publishedBy: STAFF,
    inputData: { grossMonthlyIncome: 50_000, ...isNew },
    adjustments: { life: { overrideValue: 1, reason: STAFF } },
    finalNeeds: [
      { label: 'Life cover', finalRecommendedCover: 3_000_000, advisorOverride: { reason: STAFF } },
    ],
    ...isNew,
  });
  kvStore.set(`investment-ina:client:${CLIENT}:i1`, {
    id: 'i1',
    status: 'published',
    publishedAt: '2026-06-01',
    inputs: {
      currentAge: 40,
      adviserAdjustments: { reason: STAFF },
      adviserNotes: STAFF,
    },
    results: { portfolioSummary: { totalGoals: 1 } },
  });
});

describe("the portal's own Vasco", () => {
  it.each(['you', 'client'] as const)(
    'is given nothing staff keep to themselves, and no field nobody listed (%s)',
    async (subject) => {
      // Staff who open the chat from the client's profile save it in the
      // client's own history, so they are answered from the same view.
      const record = await portal([...CLIENT_RECORD_SECTIONS], subject);

      expect(Object.keys(record).sort()).toEqual([...CLIENT_RECORD_SECTIONS].sort());
      for (const [section, value] of Object.entries(record)) {
        expect(JSON.stringify(value), section).not.toContain(STAFF);
        expect(value, section).not.toHaveProperty('error');
      }
      expect(JSON.stringify(record)).not.toMatch(/complianceReview|riskRating|0001010000000/);
    },
  );

  it('still reads what the portal shows the client', async () => {
    const record = await portal(['profile', 'policies', 'documents', 'communications']);
    const { risk_profile } = await portal(['risk_profile']);

    expect(record.profile.profile).toEqual({
      title: 'Ms',
      firstName: 'Test',
      personalInformation: { lastName: 'Client' },
      familyMembers: [{ fullName: 'Child Client' }],
      riskAssessment: { riskCategory: 'Moderate', totalScore: 18 },
    });
    expect(record.policies.policies).toEqual([
      {
        type: 'Risk cover',
        provider: 'Test Insurer',
        lastUpdated: undefined,
        details: { 'Life cover': 2_000_000 },
      },
    ]);
    expect(record.documents.onFile).toEqual([
      {
        type: 'document',
        title: 'Policy schedule',
        uploadDate: '2026-10-01',
        productCategory: 'Life',
      },
      { title: 'IRP5', documentType: 'irp5', taxYear: '2026', uploadedAt: '2026-08-01' },
    ]);
    expect(record.documents.forSignature).toEqual([
      { title: 'Record of advice', status: 'sent', sent_at: '2026-11-02' },
    ]);
    expect(risk_profile).toEqual({ riskCategory: 'Moderate', totalScore: 18 });
    expect(record.communications.recent).toEqual([
      {
        subject: 'Your annual review',
        content: '<p>It is time for your review.</p>',
        category: 'General',
        created_at: '2026-11-01',
        sender_name: 'Navigate Wealth',
        read: false,
      },
    ]);
  });

  it('still reads a published analysis: its results, and what they were worked out from', async () => {
    const { needs_analyses } = await portal(['needs_analyses']);
    const analyses = needs_analyses.analyses as Array<{ area: string; latest: unknown }>;

    expect(analyses.map(({ area, latest }) => [area, latest])).toEqual([
      [
        'risk',
        {
          publishedAt: '2026-06-01',
          finalNeeds: [{ label: 'Life cover', finalRecommendedCover: 3_000_000 }],
          inputData: { grossMonthlyIncome: 50_000 },
        },
      ],
      [
        'investment',
        {
          publishedAt: '2026-06-01',
          results: { portfolioSummary: { totalGoals: 1 } },
          inputs: { currentAge: 40 },
        },
      ],
    ]);
  });
});

describe("the team's Vasco", () => {
  it('keeps the full record, without the identity numbers of the family', async () => {
    const record = (await clientRecordTool().run({
      clientId: CLIENT,
      sections: ['profile', 'documents'],
    })) as Section;

    expect(record.profile.profile).toMatchObject({ complianceReview: { riskRating: 'high' } });
    expect(JSON.stringify(record.documents)).toContain(STAFF);
    expect(JSON.stringify(record.profile)).not.toContain('0001010000000');
  });
});
