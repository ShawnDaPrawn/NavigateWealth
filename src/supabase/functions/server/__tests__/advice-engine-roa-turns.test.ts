// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { callResponses } from '../ai-model-config.ts';
import {
  validateRoAModuleContract,
  type RoAModuleConversation,
} from '../advice-engine/advice-engine-roa-contract-types.ts';
import { AdviceEngineRoAService } from '../advice-engine/advice-engine-roa-service.ts';
import {
  AdviceEngineRoAConversationService,
  sanitiseConversationRecord,
} from '../advice-engine/advice-engine-roa-conversation.ts';
import { downloadRoABlob, uploadRoABlob } from '../advice-engine/advice-engine-roa-storage.ts';

// Exercise draft persistence, evidence validation and response parsing together.
// Isolate only the external stores, model transport and logs.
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
vi.mock(import('../advice-engine/advice-engine-roa-storage.ts'), async (original) => ({
  ...(await original()),
  uploadRoABlob: vi.fn(),
  downloadRoABlob: vi.fn(),
}));

const adviser = { id: 'adviser-test' };
const draftId = 'draft-test';
const moduleId = 'life_cover';
const drafts = new AdviceEngineRoAService();
const conversations = new AdviceEngineRoAConversationService();
const model = vi.mocked(callResponses);

function contract(options: Partial<RoAModuleConversation> = {}) {
  return validateRoAModuleContract({
    id: moduleId,
    title: 'Life cover',
    status: 'active',
    category: 'Risk',
    description: 'Review the insurance shortfall.',
    authoringMode: 'conversation',
    conversation: {
      instructions: 'Check the client needs before making a recommendation.',
      openingMessage: '  What is the monthly shortfall?  ',
      narrativeSections: [
        { id: 'advice', title: 'Advice', order: 20, required: true },
        { id: 'need', title: 'Need', order: 10, required: true },
      ],
      uploads: [],
      completion: { mode: 'ai-signal' },
      ...options,
    },
    output: { normalizedKey: 'cover', fields: [] },
  });
}

const sections = [
  { id: 'advice', markdown: 'Obtain a quote.' },
  { id: 'need', markdown: 'R1,000 a month.' },
];

function response(overrides: Record<string, unknown> = {}) {
  return {
    text: JSON.stringify({
      reply: 'Ready for review.',
      isComplete: true,
      narrative: { sections },
      ...overrides,
    }),
    model: 'test',
    raw: {},
  };
}

beforeEach(async () => {
  kvStore.clear();
  vi.resetAllMocks();
  model.mockResolvedValue(response());
  await drafts.saveDraft({ id: draftId, selectedModules: [moduleId] }, adviser);
});

describe('record of advice conversation lifecycle', () => {
  it('rejects a locked draft before creating a transcript or changing its index', async () => {
    const locked = await drafts.saveDraft({ id: draftId, lockedAt: '2026-01-02' }, adviser);
    await expect(conversations.startConversations(draftId, [contract()], adviser)).rejects.toThrow(
      /locked/,
    );
    expect(await conversations.getConversation(draftId, moduleId)).toBeNull();
    expect(await drafts.getDraft(draftId)).toEqual(locked);
  });

  it('reserves manual completion for the adviser even if the model signals readiness', async () => {
    const contracts = [contract({ completion: { mode: 'manual' } })];
    const result = await conversations.sendMessage(draftId, moduleId, 'R1,000', contracts, adviser);
    expect(result.isComplete).toBe(false);
    expect((await conversations.getProgress(draftId, contracts)).allComplete).toBe(false);
    expect(result.record.narrative?.sections[0].markdown).toBe('R1,000 a month.');

    model.mockResolvedValueOnce(response({ isComplete: false, reply: 'Finalised.' }));
    const { record } = await conversations.complete(draftId, moduleId, contracts, adviser);
    expect(model.mock.lastCall?.[0].messages.at(-1)?.content).toContain('Please finalise');
    expect(record.status).toBe('complete');
    expect(record.messages.at(-1)?.content).toBe('Finalised.');
    expect((await conversations.getProgress(draftId, contracts)).allComplete).toBe(true);
  });
});

describe('conversation records and drafting', () => {
  it('resumes a completed module without duplicating its opening or creating transcripts for form and unavailable modules', async () => {
    const form = { ...contract(), id: 'legacy', title: 'Legacy', authoringMode: 'form' as const };
    const contracts = [contract(), form];
    await drafts.saveDraft(
      { id: draftId, selectedModules: ['legacy', moduleId, 'retired'] },
      adviser,
    );
    const { progress } = await conversations.startConversations(draftId, contracts, adviser);
    expect(progress).toEqual({
      allComplete: false,
      modules: [
        { moduleId: 'legacy', title: 'Legacy', status: 'pending' },
        { moduleId, title: 'Life cover', status: 'pending' },
        { moduleId: 'retired', title: 'retired', status: 'pending' },
      ],
    });
    for (const id of ['retired', 'legacy'])
      expect(await conversations.getConversation(draftId, id)).toBeNull();
    const { record } = await conversations.sendMessage(
      draftId,
      moduleId,
      ' R1,000 ',
      contracts,
      adviser,
    );
    expect(record.messages.map((m) => [m.role, m.content])).toEqual([
      ['assistant', 'What is the monthly shortfall?'],
      ['user', 'R1,000'],
      ['assistant', 'Ready for review.'],
    ]);
    const resumed = await conversations.startConversations(draftId, contracts, adviser);
    expect(resumed.progress.allComplete).toBe(true);
    expect(await conversations.getConversation(draftId, moduleId)).toEqual(record);
    expect(await drafts.listDrafts({})).toHaveLength(1);
    expect(await drafts.getDraft(draftId)).not.toHaveProperty('messages');
    expect(conversations.summariseProgress(['legacy'], contracts, {}).allComplete).toBe(false);
  });

  it('uses the pinned client snapshot, adviser reference, brand voice and contract section order in the model request', async () => {
    kvStore.set('user_profile:client:personal_info', {
      firstName: 'Kea',
      lastName: 'Example',
      internalNote: 'unrelated-note',
    });
    kvStore.set('personnel:profile:adviser-test', { firstName: 'Ana', fspReference: 'FSP123' });
    kvStore.set('brand:guidelines:voice', {
      tone: 'Plain language',
      terminology: 'life cover',
      notes: '',
    });
    await drafts.saveDraft({ id: draftId, clientId: 'client' }, adviser);
    kvStore.set('user_profile:client:personal_info', { firstName: 'Changed' });
    await conversations.sendMessage(draftId, moduleId, 'Quote please', [contract()], adviser);
    const { messages, jsonSchema } = model.mock.calls[0][0];
    expect(messages[0].role).toBe('system');
    const prompt = messages[0].content;
    expect(prompt).toContain('Kea Example');
    expect(prompt).not.toContain('Changed');
    expect(prompt).not.toContain('unrelated-note');
    expect(prompt).toContain('Ana (adviser), FSP ref FSP123');
    expect(prompt).toContain('Tone: Plain language');
    expect(prompt).toMatch(/\[need\].*required[\s\S]*\[advice\]/);
    expect(jsonSchema).toMatchObject({
      strict: true,
      schema: {
        additionalProperties: false,
        properties: {
          narrative: {
            properties: {
              sections: { items: { properties: { id: { enum: ['advice', 'need'] } } } },
            },
          },
        },
      },
    });
  });

  it('synchronises adviser edits, preserves additional sections and blocks compilation on a missing required section', async () => {
    const contracts = [contract()];
    await conversations.sendMessage(draftId, moduleId, 'Confirmed', contracts, adviser);
    const { narrative } = await conversations.saveNarrative(
      draftId,
      moduleId,
      [
        { id: 'advice', markdown: 'Confirm premiums.' },
        { id: 'notes', markdown: 'Check again in May.' },
      ],
      contracts,
      adviser,
    );
    expect(narrative).toMatchObject({
      moduleId,
      editedBy: adviser.id,
      editedAt: expect.any(String),
      sections: [
        { id: 'need', title: 'Need', markdown: '' },
        { id: 'advice', title: 'Advice', markdown: 'Confirm premiums.' },
        { id: 'notes', title: 'notes', markdown: 'Check again in May.' },
      ],
    });
    const draft = await drafts.getDraft(draftId);
    expect(draft.moduleNarratives?.[moduleId]).toEqual(narrative);
    expect((await conversations.getConversation(draftId, moduleId))?.narrative).toEqual(narrative);
    expect(drafts.validateDraftWithContracts(draft, contracts).blocking).toContainEqual(
      expect.objectContaining({ id: 'life_cover:narrative:need' }),
    );
  });
});

describe('evidence and completion safeguards', () => {
  const quote = {
    id: 'quote',
    label: 'Provider quote',
    required: true,
    visionEligible: true,
    acceptedMimeTypes: ['application/pdf'],
  };
  const upload = {
    uploadId: 'quote',
    fileName: 'quote.pdf',
    mimeType: 'application/pdf',
    bytesBase64: btoa('quote'),
  };

  it('counts only adviser turns and waits for mandatory evidence even when the model signals completion', async () => {
    const contracts = [
      contract({
        uploads: [quote],
        completion: { mode: 'ai-signal', minTurns: 2, requireAllUploads: true },
      }),
    ];
    await conversations.startConversations(draftId, contracts, adviser);
    const send = (text: string) =>
      conversations.sendMessage(draftId, moduleId, text, contracts, adviser);
    expect((await send('R1,000')).isComplete).toBe(false);
    expect((await send('Confirmed')).isComplete).toBe(false);
    const { upload: ref } = await conversations.uploadFile(
      draftId,
      moduleId,
      upload,
      contracts,
      adviser,
    );
    expect(ref.storagePath).toBe(`roa/evidence/no_client/${draftId}/${ref.evidenceId}.pdf`);
    expect(uploadRoABlob).toHaveBeenCalledWith(
      ref.storagePath,
      new TextEncoder().encode('quote'),
      'application/pdf',
    );
    vi.mocked(downloadRoABlob).mockResolvedValueOnce(new TextEncoder().encode('quote'));
    const completed = await send('Quote attached');
    expect(completed.isComplete).toBe(true);
    expect(completed.record.messages.at(-2)?.attachments).toEqual([ref]);
    expect(model.mock.lastCall?.[0].messages.at(-1)?.content).toEqual([
      { type: 'text', text: 'Quote attached\n\n[Attached: quote.pdf]' },
      {
        type: 'file',
        filename: 'quote.pdf',
        dataBase64: btoa('quote'),
        mimeType: 'application/pdf',
      },
    ]);
    const saved = await drafts.getDraft(draftId);
    expect(saved.moduleEvidence?.[moduleId].quote.id).toBe(ref.evidenceId);
    expect(saved.moduleConversationStatus?.[moduleId]).toBe('complete');
    expect(JSON.stringify(sanitiseConversationRecord(completed.record))).not.toContain(
      upload.bytesBase64,
    );
  });

  it('excludes private uploads from vision and sends eligible image bytes on exactly one turn', async () => {
    const contracts = [
      contract({
        uploads: [
          { ...quote, visionEligible: false },
          { id: 'scan', label: 'Statement', required: false, visionEligible: true },
        ],
      }),
    ];
    await conversations.startConversations(draftId, contracts, adviser);
    const { record } = await conversations.uploadFile(
      draftId,
      moduleId,
      upload,
      contracts,
      adviser,
    );
    expect(record.status).toBe('in_progress');
    const { upload: scan } = await conversations.uploadFile(
      draftId,
      moduleId,
      {
        uploadId: 'scan',
        fileName: 'scan.png',
        mimeType: 'image/png',
        bytesBase64: btoa('image'),
      },
      contracts,
      adviser,
    );
    vi.mocked(downloadRoABlob).mockResolvedValue(new TextEncoder().encode('image'));
    model.mockResolvedValue(response({ isComplete: false, narrative: null }));
    await conversations.sendMessage(draftId, moduleId, 'First', contracts, adviser);
    expect(model.mock.lastCall?.[0].messages.at(-1)?.content).toEqual([
      { type: 'text', text: 'First\n\n[Attached: quote.pdf, scan.png]' },
      { type: 'image', dataBase64: btoa('image'), mimeType: 'image/png' },
    ]);
    const { record: next } = await conversations.sendMessage(
      draftId,
      moduleId,
      'Next',
      contracts,
      adviser,
    );
    expect(downloadRoABlob).toHaveBeenCalledExactlyOnceWith(scan.storagePath);
    expect(next.messages.at(-2)?.attachments).toBeUndefined();
    expect(model.mock.lastCall?.[0].messages.every((m) => typeof m.content === 'string')).toBe(
      true,
    );
  });

  it('rejects a disallowed MIME type before storing bytes or a reference', async () => {
    const contracts = [contract({ uploads: [quote] })];
    await expect(
      conversations.uploadFile(
        draftId,
        moduleId,
        { ...upload, mimeType: 'image/png' },
        contracts,
        adviser,
      ),
    ).rejects.toThrow(/accepted file types/);
    expect(uploadRoABlob).not.toHaveBeenCalled();
    expect(await conversations.getConversation(draftId, moduleId)).toBeNull();
  });

  it('rejects a premature signal with one adviser turn even after the opening message', async () => {
    const contracts = [contract({ completion: { mode: 'ai-signal', minTurns: 2 } })];
    await conversations.startConversations(draftId, contracts, adviser);
    const send = () =>
      conversations.sendMessage(draftId, moduleId, 'Confirmed', contracts, adviser);
    expect((await send()).isComplete).toBe(false);
    expect((await send()).isComplete).toBe(true);
  });

  it('says what is still missing when a module is finished by hand, and asks the model nothing', async () => {
    const completion = { mode: 'manual', minTurns: 1, requireAllUploads: true } as const;
    const contracts = [contract({ uploads: [quote], completion })];
    await conversations.startConversations(draftId, contracts, adviser);
    const finish = () => conversations.complete(draftId, moduleId, contracts, adviser);
    await expect(finish()).rejects.toThrow('Write at least 1 message in this conversation first.');
    await conversations.sendMessage(draftId, moduleId, 'R1,000', contracts, adviser);
    model.mockClear();
    await expect(finish()).rejects.toThrow('Attach this first: Provider quote.');
    expect(model).not.toHaveBeenCalled();
    await conversations.uploadFile(draftId, moduleId, upload, contracts, adviser);
    expect((await finish()).record.status).toBe('complete');
  });

  it('cannot force completion without usable prose', async () => {
    const contracts = [contract({ openingMessage: '' })];
    await conversations.startConversations(draftId, contracts, adviser);
    model.mockResolvedValueOnce(
      response({ reply: '', narrative: { sections: [{ id: 'need', markdown: '  ' }] } }),
    );
    const { record } = await conversations.complete(draftId, moduleId, contracts, adviser);
    expect(record.status).toBe('in_progress');
    expect(record.messages).toEqual([]);
  });
});

describe('refused and interrupted turns', () => {
  it.each([
    ['blank', '   ', /cannot be empty/],
    ['oversized', 'a'.repeat(8001), /max 8000/],
  ] as const)('rejects %s input before invoking the model', async (_label, message, error) => {
    await expect(
      conversations.sendMessage(draftId, moduleId, message, [contract()], adviser),
    ).rejects.toThrow(error);
    expect(model).not.toHaveBeenCalled();
    expect(await conversations.getConversation(draftId, moduleId)).toBeNull();
  });

  it('rejects unselected, inactive or form modules and refuses to complete or edit a missing transcript', async () => {
    const contracts = [contract()];
    await expect(
      conversations.sendMessage(draftId, 'unknown', 'Start', contracts, adviser),
    ).rejects.toThrow(/not part/);
    await expect(
      conversations.sendMessage(draftId, moduleId, 'Start', [], adviser),
    ).rejects.toThrow(/not active/);
    await expect(
      conversations.sendMessage(
        draftId,
        moduleId,
        'Start',
        [{ ...contract(), authoringMode: 'form' }],
        adviser,
      ),
    ).rejects.toThrow(/not configured/);
    await expect(conversations.complete(draftId, moduleId, contracts, adviser)).rejects.toThrow(
      /No conversation/,
    );
    await expect(
      conversations.saveNarrative(draftId, moduleId, sections, contracts, adviser),
    ).rejects.toThrow(/No conversation/);
    expect(model).not.toHaveBeenCalled();
  });

  it('keeps the last persisted turn intact after a provider error or invalid JSON, then records the retry once', async () => {
    const contracts = [contract()];
    await conversations.startConversations(draftId, contracts, adviser);
    const before = await conversations.getConversation(draftId, moduleId);
    model
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ...response(), text: 'invalid' });
    const send = () =>
      conversations.sendMessage(draftId, moduleId, 'a'.repeat(8000), contracts, adviser);
    await expect(send()).rejects.toThrow(/AI conversation failed: offline/);
    await expect(send()).rejects.toThrow(/AI conversation failed/);
    expect(await conversations.getConversation(draftId, moduleId)).toEqual(before);
    expect((await drafts.getDraft(draftId)).moduleConversationStatus).toEqual({
      [moduleId]: 'pending',
    });
    const { record } = await send();
    expect(record.messages.map((m) => m.role)).toEqual(['assistant', 'user', 'assistant']);
  });
});
