/** Financial needs analyses and editable Record of Advice contracts, using an in-memory KV. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { AdviceEngineService } from '../advice-engine/advice-engine-service.ts';
import { AdviceEngineRoAContractService } from '../advice-engine/advice-engine-roa-contract-service.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const today = new Date(2026, 4, 15, 12);
const clientId = 'client-1';
const adviser = { id: 'adviser-1' };
const populate = { clientId, autoPopulate: true };

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(today);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('financial needs analyses', () => {
  const service = new AdviceEngineService();
  it('counts only supported dependants and computes ages at the local birthday boundary', async () => {
    const child = {
      fullName: 'Alex',
      dateOfBirth: '2018-05-15T00:00:00',
      relationship: 'child',
      isFinanciallyDependent: true,
    };
    kvStore.set('profile:' + clientId, {
      firstName: 'Ann',
      dateOfBirth: '1991-05-16T00:00:00',
      hasSpouse: true,
      spouseDateOfBirth: '1990-01-13',
      familyMembers: [
        child,
        { ...child, fullName: 'Lee', dateOfBirth: '2015-10-05', expectedSupportEndAge: 21 },
        { ...child, isFinanciallyDependent: false },
      ],
      monthlyIncome: 30000,
      monthlyExpenses: 5000,
    });
    const result = await service.createFNA('medical', adviser.id, populate);
    expect(result.inputs).toMatchObject({
      clientName: 'Ann',
      clientAge: 34,
      spouseAge: 36,
      monthlyIncome: 30000,
      monthlyExpenses: 5000,
      numberOfBeneficiaries: 4,
      dependants: [
        { name: 'Alex', age: 8, expectedSupportEndAge: 25 },
        { name: 'Lee', age: 10, expectedSupportEndAge: 21 },
      ],
    });
    expect(kvStore.get('medical-fna:' + result.id)).toEqual(result);
  });

  it('totals assets, annualises income and maps partial liabilities for a legacy profile', async () => {
    const loan = {
      outstandingBalance: 4200,
      monthlyPayment: 450,
      interestRate: 7,
      remainingTerm: 10,
    };
    kvStore.set('profile:' + clientId, {
      name: 'Bee',
      date_of_birth: '1980-11-13',
      monthlyIncome: 20000,
      assets: [{ currentValue: 100000 }, { currentValue: 30000 }, {}],
      liabilities: [loan, { id: 'new' }],
    });
    const estate = await service.createFNA('estate', adviser.id, populate);
    expect(estate.inputs).toMatchObject({
      clientName: 'Bee',
      clientAge: 45,
      estateValue: 130000,
      liabilities: [
        loan,
        { id: 'new', outstandingBalance: 0, monthlyPayment: 0, interestRate: 0, remainingTerm: 0 },
      ],
    });
    const tax = await service.createFNA('tax', adviser.id, populate);
    expect(tax).toMatchObject({
      version: 1,
      inputs: { taxableIncome: 240000, deductions: [], taxCredits: [] },
    });
  });

  it.each([
    ['risk', { currentLifeCover: 0, currentDisabilityCover: 0 }],
    ['medical', { currentPremium: 0, numberOfBeneficiaries: 1 }],
    ['investment', { investmentHorizon: 10, riskTolerance: 'moderate' }],
    ['retirement', { desiredRetirementAge: 65, monthlyContribution: 0 }],
    ['estate', { estateValue: 0, beneficiaries: [] }],
    ['tax', { taxableIncome: 0 }],
  ] as const)('provides %s defaults without a profile', async (type, defaults) => {
    const row = await service.createFNA(type, adviser.id, populate);
    expect(row).toMatchObject({
      status: 'draft',
      clientId,
      advisorId: adviser.id,
      inputs: { ...defaults, dependants: [], clientAge: 0 },
    });
  });

  it('falls back to a usable draft when the profile is unavailable', async () => {
    vi.mocked(kv.get).mockRejectedValueOnce(new Error('Profile unavailable'));
    const row = await service.createFNA('medical', adviser.id, populate);
    expect(row.inputs).toMatchObject({ numberOfBeneficiaries: 1, monthlyExpenses: 0 });
    const updated = await service.updateFNA('medical', row.id, {
      inputs: { ...row.inputs, monthlyExpenses: 9200 },
    });
    expect(await service.getFNAById('medical', row.id)).toEqual(updated);
    expect(updated.inputs.monthlyExpenses).toBe(9200);
  });

  it('allocates the next version beyond the first page, ignoring gaps, malformed rows and other clients', async () => {
    const prefix = 'fna:client:' + clientId + ':';
    for (let i = 1; i <= 200; i++) kvStore.set(prefix + 'v' + i + ':old-' + i, 'old-' + i);
    kvStore.set(prefix + 'invalid', 'orphan');
    kvStore.set(prefix + 'v999', 'original');
    kvStore.set('fna:original', { id: 'original', version: 999 });
    kvStore.set('fna:client:other:v1200', 'other');
    const created = await service.createFNA('risk', adviser.id, {
      clientId,
      inputs: { monthlyIncome: 123 },
      outputs: { gap: 450 },
      recommendations: [],
    });
    expect(created).toMatchObject({
      version: 1000,
      inputs: { monthlyIncome: 123 },
      outputs: { gap: 450 },
    });
    expect(kvStore.get(prefix + 'v1000:' + created.id)).toBe(created.id);
    expect(kvStore.get(prefix + 'v999')).toBe('original');
    const history = await service.getClientFNAs('risk', clientId);
    expect(history.map((row) => row.id)).toEqual([created.id, 'original']);
    expect(await service.getClientFNAs('tax', clientId)).toEqual([]);
  });

  it('rejects missing clients and prevents changes or republication once published', async () => {
    await expect(service.createFNA('risk', adviser.id, { clientId: '' })).rejects.toThrow(
      'Client ID is required',
    );
    await expect(service.publishFNA('risk', 'absent', 'admin')).rejects.toThrow('FNA not found');
    expect(kvStore.size).toBe(0);
    kvStore.set('profile:' + clientId, { firstName: 'Ana' });
    const draft = await service.createFNA('risk', adviser.id, populate);
    expect(draft.inputs).toMatchObject({ clientAge: 0, clientName: 'Ana' });
    const published = await service.publishFNA('risk', draft.id, 'admin');
    expect(published).toMatchObject({
      status: 'published',
      publishedBy: 'admin',
      publishedAt: today.toISOString(),
    });
    await expect(service.updateFNA('risk', draft.id, { status: 'draft' })).rejects.toThrow(
      'Cannot update published',
    );
    await expect(service.publishFNA('risk', draft.id, 'other')).rejects.toThrow(
      'already published',
    );
    expect(await service.getFNAById('risk', draft.id)).toEqual(published);
  });
});

describe('editable Record of Advice modules', () => {
  const registry = new AdviceEngineRoAContractService();
  const amount = {
    key: 'amount',
    label: 'Amount',
    type: 'currency',
    required: true,
    source: 'moduleInput',
    validation: { min: 0 },
  };
  const section = {
    id: 'request',
    title: 'Request',
    fields: [amount, { key: 'quote', label: 'Quote', type: 'file', source: 'documentUpload' }],
  };
  const summary = { id: 'summary', title: 'Summary', template: '{{module.amount | currency}}' };
  const input = {
    id: 'savings_plan',
    title: 'Savings plan',
    description: 'Savings review',
    category: 'Investment',
    output: { normalizedKey: 'savings' },
    formSchema: { sections: [section] },
    documentSections: [summary],
  };
  const publisher = { id: '', email: 'publisher@example.com' };
  const history = () =>
    [...kvStore]
      .filter(([key]) => key.startsWith('roa:module-contract-history:' + input.id + ':'))
      .map(([, row]) => row);

  it('keeps immutable revisions and only exposes active contracts to the legacy wizard', async () => {
    const draft = await registry.saveContract({ ...input, version: 27 }, adviser);
    expect(draft).toMatchObject({
      version: 1,
      status: 'draft',
      createdBy: adviser.id,
      compileOrder: ['summary'],
      validation: { requiredFields: ['amount'] },
    });
    expect(await registry.listContracts({ status: 'draft' })).toEqual([draft]);
    const findModule = async () =>
      (await registry.listLegacyModules()).find((m) => m.id === input.id);
    expect(await findModule()).toBeUndefined();
    vi.setSystemTime(new Date(2026, 5, 1));
    const active = await registry.publishContract(draft.id, publisher);
    expect(active).toMatchObject({
      version: 2,
      createdBy: adviser.id,
      createdAt: draft.createdAt,
      updatedBy: publisher.email,
      publishedAt: new Date().toISOString(),
    });
    expect((await findModule())?.fields).toMatchObject([
      { key: 'amount', type: 'number', validation: { min: 0 } },
      { key: 'quote', type: 'text' },
    ]);
    const archived = await registry.archiveContract(input.id, adviser);
    expect(archived).toMatchObject({
      version: 3,
      status: 'archived',
      publishedAt: active.publishedAt,
    });
    expect(await findModule()).toBeUndefined();
    expect(await registry.listContracts({ includeArchived: true, status: 'archived' })).toEqual([
      archived,
    ]);
    expect(history()).toEqual([draft, active, archived]);
  });

  it('versions a seeded module in place without duplicating or mutating the default', async () => {
    const seed = structuredClone(await registry.getContract('new_investment_proposal'));
    const saved = await registry.saveContract({ ...seed, title: 'Edited' }, adviser);
    expect(saved).toMatchObject({
      version: seed.version + 1,
      createdBy: seed.createdBy,
      title: 'Edited',
    });
    expect((await registry.listContracts()).filter((row) => row.id === seed.id)).toEqual([saved]);
    await expect(registry.getContract('missing')).rejects.toThrow('contract not found');
    kvStore.clear();
    expect(await registry.getContract(seed.id)).toEqual(seed);
  });

  it.each([
    ['{{other.value}}', 'unsupported token'],
    ['{{module.amount | unknown}}', 'unsupported filter'],
    ['{{evidence}}', 'unknown evidence token'],
    ['{{evidence.unknown.label}}', 'unknown evidence token'],
    ['{{evidence.schedule.content}}', 'unknown evidence token'],
  ])('preserves the draft when publishing with %s fails', async (template, message) => {
    const draft = await registry.saveContract(
      {
        ...input,
        documentSections: [{ ...summary, template }],
        evidence: {
          requirements: [{ id: 'schedule', label: 'Schedule', type: 'policy_schedule' }],
        },
      },
      adviser,
    );
    await expect(registry.publishContract(input.id, publisher)).rejects.toThrow(message);
    expect(await registry.getContract(input.id)).toEqual(draft);
    expect(history()).toEqual([draft]);
  });

  it('derives conversation sections and preserves upload requirements already present in evidence', async () => {
    const item = {
      id: 'proof',
      label: 'Proof',
      required: true,
      acceptedMimeTypes: ['application/pdf', null],
    };
    const saved = await registry.saveContract(
      {
        ...input,
        formSchema: undefined,
        documentSections: undefined,
        authoringMode: 'conversation',
        evidence: { requirements: [{ id: 'quote', type: 'quote', label: 'Original quote' }] },
        conversation: {
          instructions: '  Gather details  ',
          narrativeSections: [{ id: 'goals', title: 'Goals' }],
          uploads: [item, { id: 'quote', label: 'Updated' }],
          completion: { mode: 'manual', minTurns: 2.8 },
        },
      },
      adviser,
    );
    expect(saved.conversation).toMatchObject({
      instructions: 'Gather details',
      completion: { mode: 'manual', minTurns: 2 },
    });
    expect(saved.documentSections).toMatchObject([
      { id: 'goals', title: 'Goals', order: 10, required: true },
    ]);
    expect(saved.evidence.requirements).toMatchObject([
      { id: 'quote', label: 'Original quote' },
      { ...item, acceptedMimeTypes: ['application/pdf'] },
    ]);
  });

  it.each([
    [null, 'must be an object'],
    [{ ...input, formSchema: { sections: [null] } }, 'fields must include'],
    [
      { ...input, formSchema: { sections: [{ ...section, fields: [null] }] } },
      'field 0 key is required',
    ],
    [{ ...input, authoringMode: 'conversation' }, 'conversation block is required'],
    [{ ...input, authoringMode: 'conversation', conversation: {} }, 'instructions is required'],
    [{ ...input, compilerHints: true }, 'compilerHints must be an object'],
    [{ ...input, compilerHints: { includeReplacementAnalysis: 'yes' } }, 'must be a boolean'],
  ] as const)(
    'rejects malformed configuration without writing a revision (case %#)',
    async (raw, reason) => {
      await expect(registry.saveContract(raw, adviser)).rejects.toThrow(reason);
      expect(kvStore.size).toBe(0);
    },
  );
});
