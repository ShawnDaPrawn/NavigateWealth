// @vitest-environment node
/**
 * The files of a Record of Advice: evidence going into storage, documents
 * coming back out, and what an adviser is told when storage does not answer.
 * The service and its storage module are real; the store, the file service and
 * the PDF and Word generators are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

const files = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return {
    kept: new Map<string, Uint8Array>(),
    buckets: [] as Array<{ name: string; public?: boolean }>,
    failure: null as object | null,
    /** What happens while a file is on its way into storage. */
    meanwhile: null as (() => Promise<unknown>) | null,
  };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    storage: {
      listBuckets: async () => ({ data: files.buckets }),
      createBucket: async (name: string, options: object) => {
        files.buckets.push({ name, ...options });
        return { error: null };
      },
      from: () => ({
        upload: async (path: string, bytes: Uint8Array) => {
          const { meanwhile } = files;
          files.meanwhile = null;
          await meanwhile?.();
          if (!files.failure) files.kept.set(path, bytes);
          return { error: files.failure };
        },
        download: async (path: string) => {
          if (files.failure) return { data: null, error: files.failure };
          const bytes = files.kept.get(path);
          return bytes
            ? { data: new Blob([bytes as BlobPart]), error: null }
            : {
                data: null,
                error: { message: 'Object not found', status: 400, statusCode: '404' },
              };
        },
        remove: async (paths: string[]) => {
          paths.forEach((path) => files.kept.delete(path));
          return { error: null };
        },
      }),
    },
  }),
}));
vi.mock('../advice-engine/advice-engine-roa-document-gen.ts', () => ({
  createCanonicalRoAPdf: async () => new Uint8Array([1, 2, 3]),
  createCanonicalRoADocx: async () => new Uint8Array([4, 5, 6]),
}));

import { AdviceEngineRoAService } from '../advice-engine/advice-engine-roa-service.ts';
import { createDocumentArtifacts } from '../advice-engine/advice-engine-roa-service-helpers.ts';

const service = new AdviceEngineRoAService();
const ADVISER = { id: 'adviser-1' };
const CONTRACTS = [
  {
    id: 'risk',
    title: 'Risk cover',
    version: 1,
    evidence: {
      requirements: [
        { id: 'quote', label: 'Quote', type: 'document', acceptedMimeTypes: ['application/pdf'] },
        { id: 'schedule', label: 'Schedule', type: 'document' },
      ],
    },
  },
] as never;

const newDraft = () =>
  service.saveDraft({ clientId: 'client-1', selectedModules: ['risk'] }, ADVISER);
const attach = (draftId: string, text: string, over: object = {}) =>
  service.uploadEvidence(
    draftId,
    {
      moduleId: 'risk',
      requirementId: 'quote',
      fileName: 'quote.pdf',
      mimeType: 'application/pdf',
      bytesBase64: btoa(text),
      ...over,
    } as never,
    CONTRACTS,
    ADVISER,
  );
const evidenceRows = () =>
  [...kvStore].filter(([key]) => key.startsWith('roa:evidence:')).map(([, row]) => row as object);

beforeEach(() => {
  kvStore.clear();
  files.kept.clear();
  files.failure = null;
  files.meanwhile = null;
  for (const client of ['client-1', 'client-2']) {
    kvStore.set(`user_profile:${client}:personal_info`, {
      firstName: 'Invented',
      lastName: 'Person',
      email: `${client}@example.com`,
    });
  }
});

describe('evidence', () => {
  it('goes to a private bucket, and into the client’s files', async () => {
    const draft = await newDraft();
    await attach(draft.id, 'the quote');
    expect(files.buckets).toMatchObject([{ public: false }]);
    expect([...files.kept.values()].map((bytes) => new TextDecoder().decode(bytes))).toEqual([
      'the quote',
    ]);
    expect(evidenceRows()).toMatchObject([{ draftId: draft.id, fileName: 'quote.pdf' }]);
    expect(JSON.stringify(evidenceRows())).not.toContain(btoa('the quote'));
    expect(await service.listClientFiles('client-1')).toMatchObject([
      { itemType: 'evidence', title: 'Risk cover: Quote', draftId: draft.id },
    ]);
  });

  it('is added to the draft as it is by then, not as it was before the file was stored', async () => {
    const { id } = await newDraft();
    const moduleData = { risk: { insurer: 'Made-up Life' } };
    files.meanwhile = async () => {
      await service.saveDraft({ id, moduleData }, ADVISER);
      await attach(id, 'the schedule', { requirementId: 'schedule', fileName: 'schedule.pdf' });
    };
    const draft = await attach(id, 'the quote');
    expect(draft).toEqual(await service.getDraft(id));
    expect(draft.moduleData).toEqual(moduleData);
    expect(draft.moduleEvidence).toMatchObject({
      risk: { quote: { fileName: 'quote.pdf' }, schedule: { fileName: 'schedule.pdf' } },
    });
  });

  it.each([
    [
      'finalised',
      (id: string) => {
        const row = kvStore.get(`roa:draft:${id}`) as object;
        kvStore.set(`roa:draft:${id}`, { ...row, lockedAt: '2026-02-02T08:00:00.000Z' });
      },
      /locked/,
    ],
    [
      'given to another client',
      (id: string) => service.saveDraft({ id, clientId: 'client-2' }, ADVISER),
      /another client/,
    ],
  ])('is refused by a draft that was %s meanwhile', async (_what, change, answer) => {
    const { id } = await newDraft();
    files.meanwhile = async () => change(id);
    await expect(attach(id, 'the quote')).rejects.toThrow(answer);
    expect((await service.getDraft(id)).moduleEvidence).toBeUndefined();
  });

  it('is still kept when the bucket refuses it', async () => {
    const draft = await newDraft();
    files.failure = { message: 'bucket unavailable', status: 503 };
    await attach(draft.id, 'the quote');
    expect(evidenceRows()).toMatchObject([{ bytesBase64: btoa('the quote') }]);
  });

  it.each([
    ['an empty file', { bytesBase64: '' }],
    ['a file type the module does not take', { mimeType: 'image/png' }],
    ['a file that did not arrive whole', { size: 9999 }],
    ['a module that is not part of the draft', { moduleId: 'estate' }],
  ])('refuses %s, and keeps nothing', async (_what, over) => {
    const draft = await newDraft();
    await expect(attach(draft.id, 'the quote', over)).rejects.toMatchObject({ statusCode: 400 });
    expect(files.kept.size).toBe(0);
    expect(evidenceRows()).toEqual([]);
  });

  it('goes with the draft when that is deleted, a file that was replaced included', async () => {
    const draft = await newDraft();
    await attach(draft.id, 'the wrong quote');
    await attach(draft.id, 'the right quote');
    await service.deleteDraft(draft.id, ADVISER);
    expect(files.kept.size).toBe(0);
    expect(evidenceRows()).toEqual([]);
    expect(await service.listClientFiles('client-1')).toEqual([]);
  });
});

describe('a generated document', () => {
  const generate = async (now: string) => {
    const draft = await newDraft();
    const compiledOutput = {
      id: 'c-1',
      hash: 'h',
      documentControl: { moduleContractVersions: {} },
    };
    const [document] = await createDocumentArtifacts(
      { ...draft, compiledOutput } as never,
      ['pdf'],
      ADVISER,
      'draft',
      now,
    );
    return document;
  };

  it('can be downloaded again later, also while storage is down', async () => {
    const { id } = await generate('2026-07-01T08:00:00.000Z');
    files.failure = { message: 'Service unavailable', status: 503 };
    expect(await service.getGeneratedDocument(id)).toMatchObject({
      id,
      format: 'pdf',
      downloadBase64: btoa('\u0001\u0002\u0003'),
    });
    await expect(service.getGeneratedDocument('gone')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('carries the day it was made in South Africa', async () => {
    const { fileName } = await generate('2026-06-30T22:30:00.000Z');
    expect(fileName).toContain('_2026-07-01_');
  });
});
