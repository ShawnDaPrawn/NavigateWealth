// @vitest-environment node
import { createHash } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context } from 'npm:hono';

const h = vi.hoisted(() => ({
  documents: new Map<string, Record<string, unknown>>(),
  audited: [] as Array<Record<string, unknown>>,
  kv: new Map<string, unknown>(),
}));
vi.mock('../../server/kv_store.tsx', () => ({
  get: async (key: string) => h.kv.get(key) ?? null,
  mget: async (keys: string[]) => keys.map((key) => h.kv.get(key)),
}));
vi.mock('../../server/admin-audit-service.ts', () => ({
  AdminAuditService: { record: async (entry: Record<string, unknown>) => h.audited.push(entry) },
}));
vi.mock('../../server/repositories/client-documents-repository.ts', () => ({
  CLIENT_DOCUMENTS_BUCKET: 'documents',
  clientDocuments: {
    get: async (client: string, id: string) => h.documents.get(`${client}/${id}`) ?? null,
    put: async (document: Record<string, unknown>) =>
      void h.documents.set(`${document.userId}/${document.id}`, document),
  },
}));

vi.stubGlobal('Deno', { env: { get: () => undefined } });

const { createAdviceRecordsApp } = await import('../app.ts');
const { memoryContracts, memorySources, memoryStore, NOW } = await import('./memory.ts');
import type { Ask } from '../ask.ts';
import type { AdviceContract, ContractEntry } from '../../../../shared/advice-records/contract.ts';
import { namesOf, type AdviceRecordContent } from '../../../../shared/advice-records/record.ts';
import { person } from '../../../../shared/advice-records/__tests__/sampleRecord.ts';
import { readPdfPages } from '../../../../test/pdfText.ts';

const people = new Map([
  ['cedar', person({ clientId: 'cedar' })],
  ['maple', person({ clientId: 'maple', name: 'Maple Example', firstName: 'Maple' })],
]);

function setup(ask?: Ask) {
  const memory = memoryStore();
  const stored = new Map<string, Uint8Array>();
  let who = { id: 'adviser', role: 'adviser' };
  const files = {
    put: vi.fn(async (path: string, bytes: Uint8Array) => void stored.set(path, bytes)),
    get: async (path: string) => stored.get(path)!,
    remove: async (paths: string[]) => paths.forEach((path) => stored.delete(path)),
  };
  const { sources, kept } = memorySources();
  const charged = vi.fn();
  const app = createAdviceRecordsApp({
    guard: async (c, next) => {
      c.set('userId' as never, who.id as never);
      c.set('userRole' as never, who.role as never);
      await next();
    },
    clientAccess: async (c: Context, clientId: string) =>
      clientId === 'maple' && who.id === 'stranger' ? c.json({ error: 'no' }, 403) : null,
    store: memory.store,
    ...{ files, sources, ask, contracts: memoryContracts() },
    usageLimit: async (_c, next) => {
      charged();
      await next();
    },
    people: {
      client: async (id) => structuredClone(people.get(id) ?? null),
      adviser: async (id) =>
        id.startsWith('adviser')
          ? {
              userId: id,
              name: 'Avery Adviser',
              jobTitle: 'Financial adviser',
              email: 'a@x.invalid',
            }
          : null,
      adviserOf: async () => 'adviser',
    },
    now: () => NOW,
  });
  const call = async (method: string, path: string, body?: unknown) =>
    await app.fetch(
      new Request(`https://edge.example.invalid/advice-records${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  const upload = async (id: string, file: File, text = '') => {
    const body = new FormData();
    body.set('file', file);
    body.set('text', text);
    return await app.fetch(
      new Request(`https://edge.example.invalid/advice-records/${id}/files`, {
        ...{ method: 'POST', body },
      }),
    );
  };
  const start = async (over: object = {}) => {
    const answer = await call('POST', '', { clientId: 'cedar', topics: ['gap-cover'], ...over });
    expect(answer.status).toBe(201);
    return (await answer.json()).record as { id: string; content: AdviceRecordContent };
  };
  return {
    ...{ ...memory, app, stored, files, call, start, upload, kept, charged },
    as: (id: string, role: string) => void (who = { id, role }),
  };
}

beforeEach(() => {
  h.documents.clear();
  h.kv.clear();
  h.audited.length = 0;
});

describe('starting a record', () => {
  it('fills in the clients, the adviser and the topics, and asks for nothing else', async () => {
    const { start } = setup();
    const { content } = await start({ secondClientId: 'maple', topics: ['gap-cover', 'nonsense'] });
    expect(namesOf(content)).toBe('Cedar Example and Maple Example');
    expect(content.adviser.name).toBe('Avery Adviser');
    expect(content.topics.map(({ id }) => id)).toEqual(['gap-cover']);
  });

  it('starts without a single topic', async () => {
    expect((await setup().start({ topics: [] })).content.topics).toEqual([]);
  });

  it('refuses an unknown client, the same client twice, and a client of somebody else', async () => {
    const { call, as } = setup();
    const post = async (body: object) => (await call('POST', '', { topics: [], ...body })).status;
    expect(await post({})).toBe(400);
    expect(await post({ clientId: 'oak' })).toBe(400);
    expect(await post({ clientId: 'cedar', secondClientId: 'cedar' })).toBe(400);
    as('stranger', 'adviser');
    expect(await post({ clientId: 'cedar', secondClientId: 'maple' })).toBe(403);
  });
});

describe('who sees a record', () => {
  it('shows an adviser their own, and compliance and admins every one', async () => {
    const { start, call, as, store } = setup();
    const { id } = await start();
    for (const [who, role, status] of [
      ['adviser', 'adviser', 200],
      ['stranger', 'adviser', 404],
      ['stranger', 'paraplanner', 404],
      ['officer', 'compliance', 200],
      ['boss', 'super_admin', 200],
      ['cedar', 'client', 403],
      ['viewer', 'viewer', 403],
    ] as const) {
      as(who, role);
      expect((await call('GET', `/${id}`)).status, role).toBe(status);
      expect((await call('GET', `/${id}/pdf`)).status, role).toBe(status);
    }
    as('stranger', 'adviser');
    await call('GET', '?q=cedar');
    expect(store.page).toHaveBeenLastCalledWith({
      ...{ query: 'cedar', userId: 'stranger', clientId: null, offset: 0 },
    });
    as('boss', 'admin');
    await call('GET', '?offset=50&client=cedar');
    expect(store.page).toHaveBeenLastCalledWith({
      ...{ query: '', userId: null, clientId: 'cedar', offset: 50 },
    });
  });
});

describe('saving a draft', () => {
  it('keeps the adviser’s words, and not what a request says of the client or a contract', async () => {
    const { start, call, rows } = setup();
    const { id, content } = await start();
    const sent = structuredClone(content);
    sent.overview.request = 'You asked about gap cover.';
    sent.people[0].name = 'Somebody Else';
    sent.people[0].facts[0].value = '47';
    sent.topics[0].contract.disclosures = ['Nothing to disclose.'];
    sent.adviser.name = 'Somebody Else';
    const answer = await call('PUT', `/${id}`, { revision: 0, content: sent });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ revision: 1 });
    const saved = rows.get(id)!.content;
    expect(saved.overview.request).toBe('You asked about gap cover.');
    expect(saved.people[0].facts[0].value).toBe('47');
    expect(saved.people[0].name).toBe('Cedar Example');
    expect(saved.adviser.name).toBe('Avery Adviser');
    expect(saved.topics[0].contract).toEqual(content.topics[0].contract);
  });

  it('refuses a save on an older revision, so nobody overwrites a colleague unseen', async () => {
    const { start, call } = setup();
    const { id, content } = await start();
    await call('PUT', `/${id}`, { revision: 0, content });
    const late = await call('PUT', `/${id}`, { revision: 0, content });
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ code: 'RECORD_CHANGED' });
  });

  it('reads the client’s file again while it is a draft, and leaves the adviser’s facts', async () => {
    const { start, call } = setup();
    const { id, content } = await start();
    content.people[0].facts[0].value = '47';
    content.people[0].facts[1].value = '';
    await call('PUT', `/${id}`, { revision: 0, content });
    const { record } = await (await call('GET', `/${id}`)).json();
    expect(record.content.people[0].facts[0].value).toBe('47');
    expect(record.content.people[0].facts[1].value).toBe(people.get('cedar')!.facts[1].value);
  });

  it('deletes a draft', async () => {
    const { start, call, rows } = setup();
    const { id } = await start();
    expect((await call('DELETE', `/${id}`)).status).toBe(200);
    expect(rows.size).toBe(0);
  });
});

describe('finishing a record', () => {
  it('can be done with every question open, and puts the same PDF with both clients', async () => {
    const { start, call, stored, rows } = setup();
    const { id } = await start({ secondClientId: 'maple' });
    const draft = await call('GET', `/${id}/pdf`);
    expect(draft.headers.get('Content-Disposition')).toContain('_DRAFT.pdf');

    const answer = await call('POST', `/${id}/finish`, { revision: 0 });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ filed: true, record: { status: 'final' } });
    expect(rows.get(id)!.places).toHaveLength(7);

    const document = new Uint8Array(await (await call('GET', `/${id}/pdf`)).arrayBuffer());
    for (const client of ['cedar', 'maple']) {
      const filed = h.documents.get(`${client}/doc_roa_${id}`)!;
      expect(filed).toMatchObject({
        title: 'Record of Advice RoA-0001',
        fileName: 'Record_of_Advice_RoA-0001_Cedar_Example_and_Maple_Example.pdf',
        fileSize: document.byteLength,
      });
      expect(String(filed.filePath).startsWith(`${client}/`)).toBe(true);
      expect(stored.get(String(filed.filePath))).toEqual(document);
    }
    const printed = (await readPdfPages(document.buffer)).join(' ');
    expect(printed).toContain('What we did not know');
    expect(printed).not.toMatch(/draft/i);
  });

  it('then never changes: no save, no delete, no second finish', async () => {
    const { start, call, files } = setup();
    const { id, content } = await start();
    await call('POST', `/${id}/finish`, { revision: 0 });
    const puts = files.put.mock.calls.length;
    expect((await call('PUT', `/${id}`, { revision: 1, content })).status).toBe(409);
    expect((await call('DELETE', `/${id}`)).status).toBe(409);
    expect((await call('POST', `/${id}/finish`, { revision: 0 })).status).toBe(200);
    expect(files.put).toHaveBeenCalledTimes(puts);
    expect(h.documents.size).toBe(1);
  });

  it('keeps the very document it fingerprinted when two colleagues finish at once', async () => {
    const { start, call, store, rows, stored } = setup();
    const { id } = await start();
    const finish = vi.spyOn(store, 'finish');
    const answers = await Promise.all([
      call('POST', `/${id}/finish`, { revision: 0 }),
      call('POST', `/${id}/finish`, { revision: 0 }),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const { pdfPath } = rows.get(id)!;
    const issued = finish.mock.calls
      .map(([, , { pdf }]) => pdf)
      .find(({ path }) => path === pdfPath)!;
    const kept = createHash('sha256').update(stored.get(pdfPath!)!).digest('hex');
    expect(kept).toBe(issued.sha256);
  });

  it('stays finished when the client’s documents fail, and files it when asked again', async () => {
    const { start, call, files } = setup();
    const { id } = await start();
    files.put.mockImplementationOnce(files.put.getMockImplementation()!);
    files.put.mockRejectedValueOnce(new Error('storage is down'));
    const first = await (await call('POST', `/${id}/finish`, { revision: 0 })).json();
    expect(first).toMatchObject({ filed: false, record: { status: 'final' } });
    const again = await (await call('POST', `/${id}/finish`, {})).json();
    expect(again.filed).toBe(true);
    expect(h.documents.size).toBe(1);
  });

  it('corrects a finished record with a new version, one at a time', async () => {
    const { start, call } = setup();
    const { id } = await start();
    await call('POST', `/${id}/finish`, { revision: 0 });
    const made = await call('POST', `/${id}/version`);
    expect(made.status).toBe(201);
    const { record, versions } = await made.json();
    expect(record).toMatchObject({ number: 1, version: 2, status: 'draft' });
    expect(versions.map((version: { version: number }) => version.version)).toEqual([2, 1]);
    const again = await (await call('POST', `/${id}/version`)).json();
    expect(again.record.id).toBe(record.id);
  });

  it('writes each step to the audit trail, without a name in it', async () => {
    const { start, call } = setup();
    const { id } = await start();
    await call('POST', `/${id}/finish`, { revision: 0 });
    await call('POST', `/${id}/version`);
    expect(h.audited.map(({ action }) => action)).toEqual([
      ...['advice_record_started', 'advice_record_finished', 'advice_record_version'],
    ]);
    expect(JSON.stringify(h.audited)).not.toContain('Cedar');
  });
});

describe('the practice’s own contracts', () => {
  const keeper = () => {
    const made = setup();
    made.as('boss', 'super_admin');
    const entry = async (id: string) =>
      (await (await made.call('GET', '/contracts/all')).json()).contracts.find(
        (one: ContractEntry) => one.contract.id === id,
      ) as ContractEntry | undefined;
    const offered = async () =>
      (await (await made.call('GET', '/contracts')).json()).contracts as AdviceContract[];
    return { ...made, entry, offered };
  };

  it('take the place of the library’s for new records only, until they are undone', async () => {
    const { call, entry, offered, start } = keeper();
    const before = await start();
    const { contract, version } = (await entry('gap-cover'))!;
    const [first, second] = contract.questions;
    // As long as the field in the editor lets it be.
    const longer = { ...second, ask: 'x'.repeat(1000) };
    const questions = [first, longer, { label: 'Pets', ask: '' }];
    const sent = { ...contract, questions, disclosures: ['  Our own words. ', ' '] };
    const saved = await call('PUT', '/contracts/gap-cover', {
      ...{ version, hidden: false, contract: sent },
    });
    expect(saved.status).toBe(200);
    const mine = (await entry('gap-cover'))!;
    expect(mine).toMatchObject({ from: 'changed', version: 1 });
    expect(mine.contract.disclosures).toEqual(['Our own words.']);
    expect(mine.contract.questions.at(-1)).toEqual({ id: 'pets', label: 'Pets', ask: 'Pets' });
    expect(mine.contract.questions.slice(0, 2)).toEqual([first, longer]);

    expect((await start()).content.topics[0].contract.disclosures).toEqual(['Our own words.']);
    const old = (await (await call('GET', `/${before.id}`)).json()).record as typeof before;
    expect(old.content.topics[0].contract.disclosures).toEqual(contract.disclosures);

    expect((await call('DELETE', '/contracts/gap-cover?version=0')).status).toBe(409);
    expect((await call('DELETE', '/contracts/gap-cover')).status).toBe(409);
    await call('DELETE', '/contracts/gap-cover?version=1');
    expect(await entry('gap-cover')).toEqual({
      ...{ contract, version: 2, hidden: false, from: 'library' },
    });
    expect((await offered()).find(({ id }) => id === 'gap-cover')).toEqual(contract);
  });

  it('can be added, hidden and deleted', async () => {
    const { call, entry, offered } = keeper();
    const { contract } = (await entry('gap-cover'))!;
    const add = async () =>
      (
        await (
          await call('POST', '/contracts/new', {
            ...{ version: 0, hidden: false, contract: { ...contract, title: 'Gap cover' } },
          })
        ).json()
      ).id;
    expect(await add()).toBe('gap-cover-2');
    expect(await add()).toBe('gap-cover-3');
    const ids = async () => (await offered()).map(({ id }) => id);
    expect(await ids()).toContain('gap-cover-2');
    await call('PUT', '/contracts/gap-cover-2', { version: 1, hidden: true, contract });
    expect(await ids()).not.toContain('gap-cover-2');
    expect(await entry('gap-cover-2')).toMatchObject({ from: 'own', hidden: true });
    await call('DELETE', '/contracts/gap-cover-3?version=1');
    expect(await entry('gap-cover-3')).toBeUndefined();
    expect(await add()).toBe('gap-cover-4');
  });

  it('are not overwritten by somebody who has an older version open', async () => {
    const { call, entry } = keeper();
    const { contract } = (await entry('gap-cover'))!;
    const sent = { version: 0, hidden: false, contract };
    expect((await call('PUT', '/contracts/gap-cover', sent)).status).toBe(200);
    expect((await call('PUT', '/contracts/gap-cover', sent)).status).toBe(409);
    const nameless = { ...sent, version: 1, contract: { ...contract, title: ' ' } };
    const refused = await call('PUT', '/contracts/gap-cover', nameless);
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe('Give the contract a name');
    const long = { ...sent, version: 1, contract: { ...contract, rules: ['x'.repeat(9000)] } };
    const tooLong = await call('PUT', '/contracts/gap-cover', long);
    expect(tooLong.status).toBe(400);
    expect((await tooLong.json()).error).toContain('too long');
    expect((await call('PUT', '/contracts/no-such', sent)).status).toBe(404);
  });

  it('are a super admin’s to change', async () => {
    const { call, as } = keeper();
    for (const role of ['admin', 'adviser', 'compliance']) {
      as('somebody', role);
      expect((await call('GET', '/contracts/all')).status, role).toBe(403);
      expect((await call('DELETE', '/contracts/gap-cover')).status, role).toBe(403);
      expect((await call('POST', '/contracts/new', {})).status, role).toBe(403);
      expect((await call('GET', '/contracts')).status, role).toBe(200);
    }
  });
});

describe('the signatures of a finished record', () => {
  const ENVELOPE = '11111111-1111-4111-8111-111111111111';
  const LATER = '22222222-2222-4222-8222-222222222222';
  /** The e-signature module's own records, as it keeps them. */
  const envelope = (id: string, status: string, client_id = 'cedar') => {
    h.kv.set(`esign:envelope:${id}`, { id, status, client_id });
    h.kv.set(`esign:envelope:${id}:signers`, [`${id}-2`, `${id}-1`]);
    h.kv.set(`esign:signer:${id}-1`, { name: 'Cedar Example', order: 1, status: 'viewed' });
    h.kv.set(`esign:signer:${id}-2`, { name: 'Avery Adviser', order: 2, status: 'pending' });
  };
  const finished = async () => {
    const made = setup();
    const { id } = await made.start();
    await made.call('POST', `/${id}/finish`, { revision: 0 });
    return { ...made, id };
  };

  it('are read from the e-signature module each time, for the page and the list', async () => {
    const { call, id } = await finished();
    envelope(ENVELOPE, 'draft');
    const linked = await (await call('POST', `/${id}/envelope`, { envelopeId: ENVELOPE })).json();
    expect(linked.signing).toMatchObject({ envelopeId: ENVELOPE, state: null });

    envelope(ENVELOPE, 'completed');
    const signed = { status: 'signed', signed_at: '2026-06-02T08:00:00.000Z' };
    h.kv.set(`esign:signer:${ENVELOPE}-1`, { name: 'Cedar Example', order: 1, ...signed });
    h.kv.set(`esign:envelope:${ENVELOPE}:fields`, ['f1', 'f2']);
    h.kv.set('esign:field:f1', { type: 'signature', value: 'data:image/png;base64,AA' });
    h.kv.set('esign:field:f2', { type: 'radio', value: 'I do not want to go ahead now.' });
    const { signing, places } = await (await call('GET', `/${id}`)).json();
    expect(places.length).toBeGreaterThan(3);
    expect(signing).toEqual({
      ...{ envelopeId: ENVELOPE, state: 'signed', decision: 'I do not want to go ahead now.' },
      people: [
        { name: 'Cedar Example', state: 'signed', at: '2026-06-02T08:00:00.000Z' },
        { name: 'Avery Adviser', state: 'waiting', at: null },
      ],
    });
    expect((await (await call('GET', '')).json()).items[0].signing).toBe('signed');
  });

  it('are asked for once: a document that is out or signed is not put up again', async () => {
    const { call, id } = await finished();
    envelope(ENVELOPE, 'draft');
    envelope(LATER, 'draft');
    const put = async (envelopeId: string) =>
      (await call('POST', `/${id}/envelope`, { envelopeId })).status;
    expect(await put(ENVELOPE)).toBe(200);
    for (const status of ['sent', 'partially_signed', 'completed']) {
      envelope(ENVELOPE, status);
      expect(await put(LATER), status).toBe(409);
    }
    envelope(ENVELOPE, 'declined');
    expect(await put(LATER)).toBe(200);
  });

  it('are asked for in one envelope when two windows send at the same moment', async () => {
    const { call, id } = await finished();
    envelope(ENVELOPE, 'draft');
    envelope(LATER, 'draft');
    const put = async (envelopeId: string): Promise<string> =>
      (await (await call('POST', `/${id}/envelope`, { envelopeId })).json()).signing.envelopeId;
    const [first, second] = await Promise.all([put(ENVELOPE), put(LATER)]);
    expect(second).toBe(first);
    // Also later, for as long as the first one has not gone out.
    expect(await put(first === ENVELOPE ? LATER : ENVELOPE)).toBe(first);
  });

  it('cannot be another client’s document, one that is out already, or a draft’s', async () => {
    const { call, start, id } = await finished();
    envelope(ENVELOPE, 'draft', 'somebody-else');
    envelope(LATER, 'sent');
    for (const envelopeId of [ENVELOPE, LATER, crypto.randomUUID(), 'nothing']) {
      expect((await call('POST', `/${id}/envelope`, { envelopeId })).status).toBe(400);
    }
    envelope(ENVELOPE, 'draft');
    const draft = await start();
    const answer = await call('POST', `/${draft.id}/envelope`, { envelopeId: ENVELOPE });
    expect(answer.status).toBe(400);
  });
});

describe('the files a record is made from', () => {
  const quote = () => new File(['%PDF a quote'], 'Quote.pdf', { type: 'application/pdf' });

  it('are kept with the record, given back as they were, and taken out again', async () => {
    const { start, call, upload, stored } = setup();
    const { id } = await start();
    const added = await upload(id, quote(), 'Cover R4,400,000\u0000');
    expect(added.status).toBe(201);
    const [file] = (await added.json()).files;
    expect(file).toMatchObject({ name: 'Quote.pdf', read: true, removable: true });
    const opened = await call('GET', `/${id}/files/${file.id}`);
    expect(await opened.text()).toBe('%PDF a quote');
    expect(opened.headers.get('Content-Disposition')).toContain('Quote.pdf');
    expect((await (await call('DELETE', `/${id}/files/${file.id}`)).json()).files).toEqual([]);
    expect(stored.size).toBe(0);
  });

  it('may have no text in them, and say so', async () => {
    const { start, upload } = setup();
    const { id } = await start();
    const scan = new File(['x'], 'scan.jpg', { type: 'image/jpeg' });
    expect((await (await upload(id, scan)).json()).files[0]).toMatchObject({ read: false });
  });

  it('are refused when they are of another kind or the record is finished', async () => {
    const { start, call, upload } = setup();
    const { id } = await start();
    const script = new File(['x'], 'x.html', { type: 'text/html' });
    expect((await upload(id, script)).status).toBe(400);
    await call('POST', `/${id}/finish`, { revision: 0 });
    expect((await upload(id, quote())).status).toBe(409);
  });

  it('go with a deleted draft, and stay with a finished record and its correction', async () => {
    const { start, call, upload, stored } = setup();
    const gone = await start();
    await upload(gone.id, quote());
    await call('DELETE', `/${gone.id}`);
    expect(stored.size).toBe(0);

    const { id } = await start();
    await upload(id, quote(), 'text');
    await call('POST', `/${id}/finish`, { revision: 0 });
    const { record, files } = await (await call('POST', `/${id}/version`)).json();
    expect(files).toMatchObject([{ name: 'Quote.pdf', removable: false }]);
    const refused = await call('DELETE', `/${record.id}/files/${files[0].id}`);
    expect((await refused.json()).files).toHaveLength(1);
  });

  it('stay when somebody finishes the record in the moment it is deleted', async () => {
    const { start, call, upload, stored, store, rows } = setup();
    const { id } = await start();
    await upload(id, quote());
    const { remove } = store;
    store.remove = async (one) => {
      await call('POST', `/${id}/finish`, { revision: 0 });
      return remove(one);
    };
    expect((await call('DELETE', `/${id}`)).status).toBe(409);
    expect(rows.get(id)?.status).toBe('final');
    expect([...stored.keys()].filter((path) => path.includes('/files/'))).toHaveLength(1);
  });

  it('are not there for somebody who may not see the record', async () => {
    const { start, call, upload, as } = setup();
    const { id } = await start();
    const [file] = (await (await upload(id, quote())).json()).files;
    as('adviser-2', 'adviser');
    expect((await call('GET', `/${id}/files/${file.id}`)).status).toBe(404);
    expect((await upload(id, quote())).status).toBe(404);
  });
});

describe('having the assistant write', () => {
  const answers: Ask = async ({ purpose }) => ({
    value: purpose === 'overview' ? { summary: 'In short' } : { recommendation: 'We advise this' },
    model: 'a-model',
  });

  it('reads the notes and the files, saves what it wrote and counts as one use', async () => {
    const ask = vi.fn(answers);
    const { start, call, upload, rows, charged } = setup(ask);
    const { id } = await start({ notes: 'Cheaper cover' });
    await upload(id, new File(['x'], 'Quote.pdf', { type: 'application/pdf' }), 'Premium R1,312');
    const answer = await call('POST', `/${id}/write`);
    expect(answer.status).toBe(200);
    const { record, failed } = await answer.json();
    expect(failed).toEqual([]);
    expect(record.content.topics[0].recommendation).toBe('We advise this');
    expect(rows.get(id)).toMatchObject({
      revision: 1,
      content: { overview: { summary: 'In short' } },
    });
    expect(ask.mock.calls[0][0].user).toContain('Cheaper cover');
    expect(ask.mock.calls[0][0].user).toContain('Premium R1,312');
    expect(charged).toHaveBeenCalledTimes(1);
    expect(h.audited.at(-1)).toMatchObject({
      ...{ action: 'advice_record_written', metadata: { models: ['a-model'] } },
    });
  });

  it('keeps what was saved while it was writing', async () => {
    let meanwhile = async () => {};
    const { start, call, rows } = setup(async (question) => {
      if (question.purpose === 'overview') await meanwhile();
      return await answers(question);
    });
    const { id, content } = await start();
    meanwhile = async () => {
      const typed = structuredClone(content);
      typed.topics[0].need = 'Typed meanwhile';
      expect((await call('PUT', `/${id}`, { revision: 0, content: typed })).status).toBe(200);
    };
    expect((await call('POST', `/${id}/write`)).status).toBe(200);
    expect(rows.get(id)!.content.topics[0]).toMatchObject({
      ...{ need: 'Typed meanwhile', recommendation: 'We advise this' },
    });
  });

  it('says so when the assistant cannot be reached, and changes nothing', async () => {
    const { start, call, rows } = setup(async () => {
      throw new Error('down');
    });
    const { id } = await start();
    const answer = await call('POST', `/${id}/write`);
    expect(answer.status).toBe(502);
    expect((await answer.json()).code).toBe('AI_UNAVAILABLE');
    expect(rows.get(id)!.revision).toBe(0);
  });

  it('does not touch a finished record', async () => {
    const ask = vi.fn(answers);
    const { start, call } = setup(ask);
    const { id } = await start();
    await call('POST', `/${id}/finish`, { revision: 0 });
    expect((await call('POST', `/${id}/write`)).status).toBe(409);
    expect(ask).not.toHaveBeenCalled();
  });

  it('lets the adviser tick an amount off, and not add one', async () => {
    const { start, call, rows } = setup(async ({ purpose }) => ({
      value: purpose === 'overview' ? {} : { recommendation: 'R999 and R888' },
      model: 'a-model',
    }));
    const { id } = await start();
    const { record } = await (await call('POST', `/${id}/write`)).json();
    expect(record.content.toCheck).toHaveLength(2);
    const content = {
      ...record.content,
      toCheck: [record.content.toCheck[1], { topicId: null, figure: 'R1' }],
    };
    await call('PUT', `/${id}`, { revision: 1, content });
    expect(rows.get(id)!.content.toCheck).toEqual([{ topicId: 'gap-cover', figure: 'R888' }]);
  });
});

describe('the contracts', () => {
  it('are served to staff', async () => {
    const { contracts } = await (await setup().call('GET', '/contracts')).json();
    expect(contracts.length).toBeGreaterThan(25);
  });
});
