/** Editable Record of Advice contracts, using an in-memory KV. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { AdviceEngineRoAContractService } from '../advice-engine/advice-engine-roa-contract-service.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const today = new Date(2026, 4, 15, 12);
const adviser = { id: 'adviser-1' };

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(today);
});
afterEach(() => {
  vi.useRealTimers();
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
