/**
 * What a Record of Advice says of its client, what it says it rests on, and what
 * the assistant that writes it with the adviser is told.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { callResponses } from '../ai-model-config.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock(import('../ai-model-config.ts'), async (original) => ({
  ...(await original()),
  callResponses: vi.fn(),
}));

import { buildCanonicalRoACompilation } from '../advice-engine/advice-engine-roa-compilation.ts';
import {
  DEFAULT_ROA_MODULE_CONTRACTS,
  type RoAModuleContract,
} from '../advice-engine/advice-engine-roa-contract-types.ts';
import { AdviceEngineRoAConversationService } from '../advice-engine/advice-engine-roa-conversation.ts';
import type { RoADraftRecord } from '../advice-engine/advice-engine-roa-draft-types.ts';
import { AdviceEngineRoAService } from '../advice-engine/advice-engine-roa-service.ts';
import { buildClientContext } from '../advice-engine/advice-engine-roa-service-helpers.ts';
import { renderTemplate } from '../advice-engine/advice-engine-roa-utils.ts';

const CLIENT = 'client-1';
const ADVISER = { id: 'adviser-1', email: 'thandi@example.test' };
const LIFE = 'new_life_assurance_proposal';

/** A file as clients really have one: the block from the day of sign-up was never updated. */
const FILE = {
  title: 'Mr',
  firstName: 'Bongani',
  lastName: 'Nkosi',
  dateOfBirth: '1985-06-15',
  idNumber: '8506155012089',
  taxNumber: '0123456789',
  nationality: 'South African',
  maritalStatus: 'married',
  maritalRegime: 'out_community_accrual',
  email: 'bongani@example.test',
  phoneNumber: '+27821234567',
  residentialAddressLine1: '12 Jakaranda Street',
  residentialAddressLine2: 'Unit 7',
  residentialSuburb: 'Hatfield',
  residentialCity: 'Pretoria',
  residentialProvince: 'gauteng',
  residentialPostalCode: '0083',
  residentialCountry: 'South Africa',
  employmentStatus: 'employed',
  employers: [
    { id: 'a', jobTitle: 'Cook', employerName: 'Old Kitchen' },
    { id: 'b', jobTitle: 'Teacher', employerName: 'Made-Up School', isPrimary: true },
  ],
  grossMonthlyIncome: 62500.5,
  netMonthlyIncome: 45000,
  bankAccounts: [{ bankName: 'Made-Up Bank', accountNumber: '62000000001' }],
  familyMembers: [
    {
      fullName: 'Naledi Nkosi',
      relationship: 'child',
      dateOfBirth: '2015-03-01',
      idNumber: '1503015082085',
      isFinanciallyDependent: true,
    },
  ],
  liabilities: [{ type: 'Home loan', provider: 'Made-Up Bank', outstandingBalance: 900000 }],
  riskAssessment: { question1: 3, totalScore: 24, riskCategory: 'Moderate' },
  _applicationMeta: { financialGoals: 'Stop working at 60' },
  personalInformation: {
    firstName: 'Bongani',
    email: 'from-2019@example.test',
    cellphone: '0800000000',
    maritalStatus: 'single',
    grossIncome: 0,
    netIncome: 0,
  },
};

const seed = (file: object) => kvStore.set(`user_profile:${CLIENT}:personal_info`, file);

async function draftFor(
  moduleId: string,
  changes: Partial<RoADraftRecord> = {},
): Promise<RoADraftRecord> {
  const { clientSnapshot, adviserSnapshot } = await buildClientContext(CLIENT, ADVISER);
  return {
    id: 'draft-1',
    clientId: CLIENT,
    selectedModules: [moduleId],
    moduleData: {},
    status: 'draft',
    version: 1,
    clientSnapshot,
    adviserSnapshot,
    ...changes,
  } as unknown as RoADraftRecord;
}

const builtIn = (id: string) => DEFAULT_ROA_MODULE_CONTRACTS.find((one) => one.id === id)!;
const asForm = (id: string): RoAModuleContract => ({ ...builtIn(id), authoringMode: 'form' });

/** The document's own sections, each by its id. */
function printed(draft: RoADraftRecord, contracts = DEFAULT_ROA_MODULE_CONTRACTS) {
  const compiled = buildCanonicalRoACompilation({
    draft,
    contracts,
    now: '2026-12-29T03:31:00.000Z',
  });
  return {
    compiled,
    says: Object.fromEntries(compiled.documentSections.map(({ id, content }) => [id, content])),
  };
}

beforeEach(() => {
  kvStore.clear();
  vi.mocked(callResponses).mockReset();
  seed(FILE);
  kvStore.set('personnel:profile:adviser-1', {
    firstName: 'Thandi',
    lastName: 'Adviser',
    role: 'super_admin',
    fscaStatus: 'active',
  });
});

describe('the client in the document', () => {
  it('is the one on file today, in words', async () => {
    const { says } = printed(await draftFor(LIFE));
    // Income and occupation were left out, although they are on file.
    expect(says.client_family_employment.split('\n')).toEqual([
      'Family members or dependants: 1 recorded',
      'Employment status: Employed',
      'Occupation or employer: Teacher, Made-Up School',
      'Gross monthly income: R62,500.50',
      'Net monthly income: R45,000',
    ]);
    expect(says.client_personal_details.split('\n')).toEqual([
      'Client: Bongani Nkosi',
      'ID or passport: 8506155012089',
      'Date of birth: 15 Jun 1985',
      'Nationality: South African',
      'Marital status: Married',
      'Email: bongani@example.test',
      'Cellphone: +27821234567',
      'Residential address: 12 Jakaranda Street, Unit 7, Hatfield, Pretoria, Gauteng, 0083, South Africa',
    ]);
    expect(says.client_financial_position).toBe(
      [
        'Assets recorded: 0',
        'Liabilities recorded: 1',
        'Policies recorded: 0',
        'Risk profile: Moderate',
        'Goals or objectives: Stop working at 60',
      ].join('\n'),
    );
    expect(says.needs_and_objectives).toContain('- Stop working at 60');
  });

  it('has the identity number that stands only in the block from the day of sign-up', async () => {
    const { idNumber, ...file } = FILE;
    const firstDay = { ...FILE.personalInformation, idNumber, passportNumber: 'M00000001' };
    seed({ ...file, personalInformation: firstDay });
    const { clientSnapshot } = await draftFor(LIFE);
    expect(clientSnapshot?.personalInformation).toMatchObject({
      idNumber,
      passportNumber: 'M00000001',
    });
    // An answer given since then is the newer one, a blank one too.
    seed({ ...FILE, passportNumber: '', personalInformation: { ...firstDay, idNumber: 'old' } });
    expect((await draftFor(LIFE)).clientSnapshot?.personalInformation).toMatchObject({
      idNumber,
      passportNumber: '',
    });
  });

  it.each([
    [
      'their own business',
      {
        employmentStatus: 'self-employed',
        selfEmployedDescription: 'Bakes bread for schools',
        selfEmployedCompanyName: 'Kremetart Bakery',
      },
      'Bakes bread for schools, Kremetart Bakery',
    ],
    ['only an employer', { employers: [{ employerName: 'Made-Up School' }] }, 'Made-Up School'],
  ])('says what the client lives from when that is %s', async (_, answers, expected) => {
    seed({ ...FILE, employers: [], ...answers });
    const { says } = printed(await draftFor(LIFE));
    expect(says.client_family_employment).toContain(`Occupation or employer: ${expected}\n`);
  });

  it('leaves out what is not on file, and tells the adviser so', async () => {
    seed({
      firstName: 'Bongani',
      lastName: 'Nkosi',
      email: 'bongani@example.test',
      grossMonthlyIncome: 0,
      // Begun, not finished.
      riskAssessment: { question1: 3, riskCategory: '' },
    });
    const { dataQuality } = await buildClientContext(CLIENT, ADVISER);
    expect(dataQuality.missing).toEqual([
      'ID or passport number',
      'Date of birth',
      'Cellphone number',
      'Residential address',
      'Employment or occupation',
      'Risk profile',
    ]);
    const { says } = printed(await draftFor(LIFE));
    expect(says.client_personal_details).toBe('Client: Bongani Nkosi\nEmail: bongani@example.test');
    expect(says.client_family_employment).toBe('Family members or dependants: None recorded');
  });

  it('says who advised, and when, without codes', async () => {
    const { says } = printed(await draftFor(LIFE));
    expect(says.adviser_details).toContain('Role: Super admin\n');
    expect(says.adviser_details).toContain('FSCA status: Active');
    expect(says.document_control).toContain('Status: Draft\n');
    expect(says.document_control).toContain('Generated at: 29 Dec 2026, 05:31\n');
  });
});

describe('what the advice rests on', () => {
  const INVESTMENT = 'new_investment_proposal';

  it('names a needs analysis only when one is published, with its day', async () => {
    const without = printed(await draftFor(INVESTMENT)).says.information_relied_upon;
    expect(without).not.toMatch(/needs analysis|Policy register|required source/);
    expect(without).toMatch(/^- Client profile as on \d\d \w{3} \d{4}, \d\d:\d\d\n/);
    expect(without).toContain('\n- Client risk profile');

    kvStore.set(`investment-ina:client:${CLIENT}:i1`, {
      id: 'i1',
      status: 'published',
      publishedAt: '2026-11-12T23:30:00.000Z',
      updatedAt: '2026-12-01T08:00:00.000Z',
    });
    kvStore.set(`policies:client:${CLIENT}`, [
      { id: 'p1', categoryId: 'risk_planning', data: {} },
      { id: 'p2', categoryId: 'risk_planning', data: {}, archived: true },
    ]);
    const rests = printed(
      await draftFor(INVESTMENT, {
        moduleEvidence: {
          [INVESTMENT]: { proposal: { label: 'Investment proposal', fileName: 'proposal.pdf' } },
        } as unknown as RoADraftRecord['moduleEvidence'],
      }),
    ).says.information_relied_upon.split('\n');
    expect(rests).toContain('- Policy register (1 active policy)');
    expect(rests).toContain(
      '- New Investment Proposal: Investment needs analysis, published 13 Nov 2026',
    );
    expect(rests).toContain('- Investment proposal: proposal.pdf');
  });
});

describe('a module in short', () => {
  const written = (sections: Array<{ id: string; title: string; markdown: string }>) => ({
    moduleNarratives: { [LIFE]: { moduleId: LIFE, sections } },
  });
  const summaryOf = async (markdown: string) =>
    printed(
      await draftFor(
        LIFE,
        written([
          { id: 'need', title: 'Identified Need', markdown: 'His cover is R2 million short.' },
          { id: 'recommendation', title: 'Recommendation', markdown },
        ]) as Partial<RoADraftRecord>,
      ),
    );

  it('is its recommendation, not its first section, and says the title once', async () => {
    const { compiled, says } = await summaryOf(
      '## Our advice\n\nWe recommend **R2 million** of long-term cover:\n1. Life cover\n2. Severe-illness cover\n\n| Cover | Premium |\n|---|---|\n| Life | R450 |\n\nReview it yearly.',
    );
    const text =
      'We recommend R2 million of long-term cover: Life cover; Severe-illness cover; Life, R450. Review it yearly.';
    expect(compiled.recommendationSummary[0].summary).toBe(text);
    expect(says.recommendation_summary).toBe(`New Life Assurance Proposal: ${text}`);
  });

  it('ends with a whole sentence, or with a whole word', async () => {
    const sentence = 'We recommend cover of R2,000,000 with a premium of R1,250.75 a month. ';
    const { compiled } = await summaryOf(sentence.repeat(5));
    expect(compiled.recommendationSummary[0].summary).toBe(sentence.repeat(3).trim());

    const long = await summaryOf(`We recommend ${'R2,000,000 of cover and '.repeat(20)}more.`);
    const cut = long.compiled.recommendationSummary[0].summary;
    expect(cut.length).toBeLessThanOrEqual(261);
    expect(cut).toMatch(/ (R2,000,000|of|cover|and)…$/);
  });

  it('takes the first section when none is named a recommendation', async () => {
    const { compiled } = printed(
      await draftFor(
        LIFE,
        written([
          { id: 'need', title: 'Need', markdown: '' },
          { id: 'why', title: 'Why', markdown: 'He asked for it.' },
        ]) as Partial<RoADraftRecord>,
      ),
    );
    expect(compiled.recommendationSummary[0].summary).toBe('He asked for it.');
  });

  it('says a form’s answers by the kind of their field', async () => {
    const id = 'new_investment_proposal';
    const { compiled, says } = printed(
      await draftFor(id, {
        moduleData: {
          [id]: { investment_amount: 1250000, platform: 'Made-Up Platform', rationale: '' },
        },
      }),
      [asForm(id)],
    );
    expect(compiled.modules[0].outputValues).toEqual([
      { label: 'Investment amount', value: 'R1,250,000' },
      { label: 'Platform', value: 'Made-Up Platform' },
      expect.objectContaining({ value: 'Not recorded' }),
      expect.objectContaining({ value: 'Not recorded' }),
    ]);
    expect(says.recommendation_summary).toBe(
      'New Investment Proposal: Investment amount: R1,250,000; Platform: Made-Up Platform.',
    );
  });
});

describe('a placeholder in a module’s own text', () => {
  const says = (template: string) =>
    renderTemplate(template, {
      module: { amount: 1250000, typed: 'R1 200.50', fee: 1.5, day: '2027-01-31', none: '' },
    });

  it('shows an amount, a share and a day as the app writes them', () => {
    expect(says('{{module.amount | currency}}, {{module.typed | currency}}')).toBe(
      'R1,250,000, R1,200.50',
    );
    expect(says('{{module.fee | percent}} from {{module.day | date}}')).toBe(
      '1.5% from 31 Jan 2027',
    );
  });

  it('says so when nothing was entered, and never R0', () => {
    for (const filter of ['currency', 'percentage', 'date']) {
      expect(says(`{{module.none | ${filter}}}`), filter).toBe('Not recorded');
    }
  });
});

describe('what the assistant is told', () => {
  const told = async () => {
    vi.mocked(callResponses).mockResolvedValue({
      text: JSON.stringify({ reply: 'Thank you.', isComplete: false, narrative: null }),
    } as Awaited<ReturnType<typeof callResponses>>);
    await new AdviceEngineRoAService().saveDraft(
      { id: 'draft-1', clientId: CLIENT, selectedModules: [LIFE] },
      ADVISER,
    );
    await new AdviceEngineRoAConversationService().sendMessage(
      'draft-1',
      LIFE,
      'Cover please',
      DEFAULT_ROA_MODULE_CONTRACTS,
      ADVISER,
    );
    return String(vi.mocked(callResponses).mock.calls[0][0].messages[0].content);
  };

  it('names every figure of a policy', async () => {
    kvStore.set(`policies:client:${CLIENT}`, [
      {
        id: 'p1',
        categoryId: 'risk_planning',
        providerName: 'Made-Up Life',
        data: { rp_1: 'POL-778', rp_2: '2000000' },
      },
    ]);
    const prompt = await told();
    // It read `"rp_2": "2000000"`, and had to guess what that is.
    expect(prompt).not.toMatch(/"rp_\d"/);
    expect(prompt).toMatch(/"Life Cover[^"]*": "2000000"/);
    expect(prompt).toContain('Made-Up Life');
  });

  it('holds what an advice text needs', async () => {
    const prompt = await told();
    for (const fact of [
      '"name": "Bongani Nkosi"',
      '"occupation": "Teacher, Made-Up School"',
      '"grossMonthlyIncome": "R62,500.50"',
      '"goals": "Stop working at 60"',
      '"riskProfile": "Moderate"',
      '"maritalStatus": "Married"',
      '"name": "Naledi Nkosi"',
      '"outstandingBalance": 900000',
      '"policies": "None on file."',
    ]) {
      expect(prompt).toContain(fact);
    }
    expect(prompt).toMatch(/"age": 4\d,/);
  });

  it('holds no number, address or account it does not need', async () => {
    const prompt = await told();
    for (const secret of [
      FILE.idNumber,
      FILE.taxNumber,
      FILE.familyMembers[0].idNumber,
      FILE.bankAccounts[0].accountNumber,
      FILE.email,
      FILE.phoneNumber,
      FILE.personalInformation.email,
      FILE.residentialAddressLine1,
      FILE.dateOfBirth,
    ]) {
      expect(prompt, secret).not.toContain(secret);
    }
    expect(prompt).toContain('Do not ask for them.');
  });
});
