/**
 * The `advice-records` function's Hono app: Records of Advice.
 *
 *   GET    /advice-records/health         liveness, no session
 *   GET    /advice-records/contracts      the advice contracts, for picking topics
 *   GET    /advice-records                the list: ?q= ?client= ?offset=
 *   POST   /advice-records                start one: the clients and the topics
 *   GET    /advice-records/:id            one record, with its versions
 *   PUT    /advice-records/:id            save a draft
 *   DELETE /advice-records/:id            delete a draft
 *   GET    /advice-records/:id/pdf        the document: as it stands, or as it was issued
 *   POST   /advice-records/:id/finish     lock it and put it with the clients' documents
 *   POST   /advice-records/:id/version    correct a finished one: a new draft
 *   POST   /advice-records/:id/files      add a file it is made from, with its text
 *   GET    /advice-records/:id/files/:file    that file
 *   DELETE /advice-records/:id/files/:file    take it out of a draft
 *   POST   /advice-records/:id/write      have the assistant write what is empty
 *
 * WHY A FUNCTION OF ITS OWN
 * -------------------------
 * The main function is at its deploy size limit (docs/STATUS.md, "Standing
 * constraints"). Nothing under `../server` may import this folder
 * (`advice-records-function-graph.test.ts`).
 *
 * WHO MAY CALL IT
 * ---------------
 * Staff with the Advice Engine module (`admin-modules.ts`). An adviser works
 * with the clients assigned to them and sees the records they made or advise
 * on; a paraplanner sees theirs; a platform admin and compliance see all.
 * `supabase/config.toml` leaves the gateway's JWT check off for this function,
 * as for the others, so these checks are the boundary.
 *
 * NOTHING BLOCKS A RECORD
 * -----------------------
 * A record with open questions can be finished. They are printed on it, with
 * what they mean for the advice (`gaps.ts`).
 *
 * @module advice-records/app
 */
import type { Context, Hono, MiddlewareHandler } from 'npm:hono';

import type { AdviceContract } from '../../../shared/advice-records/contract.ts';
import { ADVICE_CONTRACTS } from '../../../shared/advice-records/contracts/index.ts';
import { adviceDocument } from '../../../shared/advice-records/document.ts';
import { recordGaps } from '../../../shared/advice-records/gaps.ts';
import {
  emptyOverview,
  recordReference,
  topicsFor,
  type AdviceRecordContent,
} from '../../../shared/advice-records/record.ts';
import { AdminAuditService } from '../server/admin-audit-service.ts';
import { aiUsageLimit } from '../server/ai-usage-limit.ts';
import { requireAuth } from '../server/auth-mw.ts';
import { requireClientAccess } from '../server/client-access.ts';
import { attachmentHeader } from '../server/file-name-header.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import { getErrMsg } from '../server/shared-logger-utils.ts';
import { createModuleLogger } from '../server/stderr-logger.ts';
import { createClient } from '../server/supabase-sdk.ts';
import { ask as askModel, type Ask } from './ask.ts';
import { personNow } from './client-facts.ts';
import { mergeContent } from './merge.ts';
import { people as storedPeople, type People } from './people.ts';
import {
  createSupabaseRecordFiles,
  fileWithClients,
  ownPath,
  sha256,
  type RecordFiles,
} from './record-files.ts';
import { renderRecordPdf } from './record-pdf.ts';
import {
  createSupabaseRecordStore,
  recordFileName,
  RecordChangedError,
  type RecordStore,
  type StoredRecord,
} from './record-store.ts';
import { CreateSchema, FinishSchema, SaveSchema, SentSchema, WriteSchema } from './schemas.ts';
import { envelopes as storedEnvelopes, type EnvelopeRead, type Envelopes } from './signing.ts';
import {
  createSupabaseSourceFiles,
  SOURCE_FILE_MAX_BYTES,
  SOURCE_FILES_MAX,
  SOURCE_TEXT_MAX,
  SOURCE_TYPES,
  type SourceFileStore,
} from './source-files.ts';
import { writeRecord } from './write.ts';

const log = createModuleLogger('advice-records');

/** Reported by the health probe. */
export const ADVICE_RECORDS_VERSION = '1.0.0';

/** Supabase routes every request to this function under its name. */
export const ADVICE_RECORDS_PREFIX = '/advice-records';

/** A record is text; a long one with twelve topics stays far below this. */
export const ADVICE_RECORDS_BODY_LIMIT_BYTES = 1024 * 1024;

const SEES_ALL = new Set(['admin', 'super_admin', 'super-admin', 'compliance']);
const WORKS_HERE = new Set([...SEES_ALL, 'adviser', 'paraplanner']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AdviceRecordsAppOptions {
  guard?: MiddlewareHandler;
  /** Whether the caller may see this client; null when they may. */
  clientAccess?: (c: Context, clientId: string) => Promise<Response | null>;
  store?: RecordStore;
  files?: RecordFiles;
  sources?: SourceFileStore;
  people?: People;
  envelopes?: Envelopes;
  ask?: Ask;
  /** How often one colleague may have the assistant write. */
  usageLimit?: MiddlewareHandler;
  contracts?: () => Promise<readonly AdviceContract[]>;
  now?: () => Date;
}

const supabase = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const userOf = (c: Context) => (c.get('userId' as never) as string | undefined) ?? '';
const roleOf = (c: Context) => (c.get('userRole' as never) as string | undefined) ?? '';

const bodyOf = async (c: Context): Promise<unknown> => {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
};

const notFound = (c: Context) =>
  c.json({ error: 'No such Record of Advice', code: 'NOT_FOUND' }, 404);
const invalid = (c: Context, error: string) => c.json({ error, code: 'VALIDATION_FAILED' }, 400);
const changed = (c: Context) =>
  c.json(
    {
      error: 'This record was changed somewhere else. Open it again to see the newest version.',
      code: 'RECORD_CHANGED',
    },
    409,
  );
const finished = (c: Context) =>
  c.json(
    {
      error: 'This record is finished. Start a new version to change it.',
      code: 'RECORD_FINAL',
    },
    409,
  );

export function createAdviceRecordsApp(options: AdviceRecordsAppOptions = {}): Hono {
  const app = createFunctionShell({
    service: 'advice-records',
    prefix: ADVICE_RECORDS_PREFIX,
    version: ADVICE_RECORDS_VERSION,
    // A file comes with the text that was read in it, and a form around both.
    bodyLimitBytes: (path) =>
      /\/files\/?$/.test(path)
        ? SOURCE_FILE_MAX_BYTES + ADVICE_RECORDS_BODY_LIMIT_BYTES
        : ADVICE_RECORDS_BODY_LIMIT_BYTES,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE'],
    logTag: '[ADVICE-RECORDS]',
    exposeHeaders: ['Content-Disposition'],
  });

  const store = options.store ?? createSupabaseRecordStore(supabase);
  const files = options.files ?? createSupabaseRecordFiles(supabase);
  const sources = options.sources ?? createSupabaseSourceFiles(supabase);
  const people = options.people ?? storedPeople;
  const envelopes = options.envelopes ?? storedEnvelopes;
  const ask = options.ask ?? askModel;
  const usageLimit = options.usageLimit ?? aiUsageLimit({ surface: 'advice-records' });
  const clientAccess = options.clientAccess ?? requireClientAccess;
  const contracts = options.contracts ?? (async () => ADVICE_CONTRACTS);
  const now = options.now ?? (() => new Date());

  // Everything registered from here on is behind the session guard.
  app.use(`${ADVICE_RECORDS_PREFIX}/*`, options.guard ?? requireAuth);
  app.use(`${ADVICE_RECORDS_PREFIX}/*`, async (c, next) => {
    if (!WORKS_HERE.has(roleOf(c)) || !userOf(c)) {
      return c.json({ error: 'You do not have access to this', code: 'FORBIDDEN_ADVICE' }, 403);
    }
    c.header('Cache-Control', 'no-store');
    await next();
  });

  const audit = (
    c: Context,
    action: string,
    summary: string,
    record: StoredRecord,
    more: Record<string, unknown> = {},
  ) =>
    void AdminAuditService.record({
      ...{ actorId: userOf(c), actorRole: roleOf(c), category: 'compliance', action, summary },
      entityType: 'advice_record',
      entityId: record.id,
      metadata: { reference: recordReference(record.number), version: record.version, ...more },
    });

  /** The first client an adviser may not see, as the answer to give; null when they may see all. */
  async function outOfReach(c: Context, clientIds: string[]): Promise<Response | null> {
    if (roleOf(c) !== 'adviser') return null;
    for (const clientId of clientIds) {
      const denied = await clientAccess(c, clientId);
      if (denied) return denied;
    }
    return null;
  }

  /** The record in the address, when the caller may see it. */
  async function opened(c: Context): Promise<StoredRecord | null> {
    const id = c.req.param('id') ?? '';
    const record = UUID.test(id) ? await store.get(id) : null;
    if (!record) return null;
    const user = userOf(c);
    const mine = record.adviserId === user || record.createdBy === user;
    return SEES_ALL.has(roleOf(c)) || mine ? record : null;
  }

  /** A draft names its clients as their files do today. A finished record never changes. */
  async function upToDate<R extends StoredRecord>(record: R): Promise<R> {
    if (record.status === 'final') return record;
    const fresh = await Promise.all(
      record.content.people.map(async (kept) => {
        const read = await people.client(kept.clientId, now());
        return read ? personNow(kept, read) : kept;
      }),
    );
    return { ...record, content: { ...record.content, people: fresh } };
  }

  const shown = async (record: StoredRecord) => {
    const final = record.status === 'final';
    const [versions, sent] = await Promise.all([
      store.versions(record.number),
      final && record.envelopeId ? envelopes.get(record.envelopeId) : null,
    ]);
    return {
      record: {
        ...{ id: record.id, number: record.number, version: record.version, status: record.status },
        ...{ clientId: record.clientId, secondClientId: record.secondClientId },
        ...{ clientNames: record.clientNames, adviserName: record.adviserName },
        ...{ topics: record.topics, updatedAt: record.updatedAt, finalisedAt: record.finalisedAt },
        ...{ revision: record.revision, content: record.content, createdAt: record.createdAt },
      },
      filed: record.filedAt !== null,
      /** Where each person signs on the issued document. */
      places: final ? record.places : [],
      signing: sent?.signing ?? null,
      versions,
      files: (await sources.list(versions.map(({ id }) => id))).map(
        ({ id, recordId, name, bytes, createdAt, read }) => ({
          ...{ id, name, bytes, createdAt, read },
          /** One of an earlier version stays with that version. */
          removable: record.status === 'draft' && recordId === record.id,
        }),
      ),
    };
  };

  app.get(`${ADVICE_RECORDS_PREFIX}/contracts`, async (c) =>
    c.json({ contracts: await contracts() }),
  );

  app.get(ADVICE_RECORDS_PREFIX, async (c) => {
    const offset = Number.parseInt(c.req.query('offset') ?? '0', 10);
    const clientId = c.req.query('client') ?? '';
    const { items, more } = await store.page({
      query: (c.req.query('q') ?? '').slice(0, 200),
      userId: SEES_ALL.has(roleOf(c)) ? null : userOf(c),
      clientId: clientId ? clientId.slice(0, 64) : null,
      offset: Number.isFinite(offset) ? Math.min(Math.max(offset, 0), 100_000) : 0,
    });
    const sent = await store.envelopesOf(
      items.filter(({ status }) => status === 'final').map(({ id }) => id),
    );
    const states = await envelopes.states([...sent.values()]);
    return c.json({
      items: items.map((item) => ({
        ...item,
        signing: states.get(sent.get(item.id) ?? '') ?? null,
      })),
      more,
    });
  });

  app.post(ADVICE_RECORDS_PREFIX, async (c) => {
    const sent = CreateSchema.safeParse(await bodyOf(c));
    if (!sent.success) return invalid(c, 'Choose a client first');
    const { clientId, secondClientId, topics, notes } = sent.data;
    const clientIds = [clientId, ...(secondClientId ? [secondClientId] : [])];
    const denied = await outOfReach(c, clientIds);
    if (denied) return denied;

    const read = await Promise.all(clientIds.map((id) => people.client(id, now())));
    const found = read.flatMap((person) => (person ? [person] : []));
    if (found.length < clientIds.length) return invalid(c, 'That client was not found');

    const library = new Map((await contracts()).map((contract) => [contract.id, contract]));
    const assigned = await people.adviserOf(clientId);
    const adviser =
      (assigned ? await people.adviser(assigned) : null) ?? (await people.adviser(userOf(c)));
    const content: AdviceRecordContent = {
      people: found,
      adviser: adviser ?? { userId: userOf(c), name: '', jobTitle: '', email: '' },
      overview: emptyOverview(),
      topics: topicsFor(topics.flatMap((id) => library.get(id) ?? [])),
      decision: { kind: 'open', note: '' },
      notes: notes ?? '',
      toCheck: [],
    };
    const record = await store.create(content, userOf(c));
    audit(c, 'advice_record_started', 'Started a Record of Advice', record);
    return c.json(await shown(record), 201);
  });

  app.get(`${ADVICE_RECORDS_PREFIX}/:id`, async (c) => {
    const record = await opened(c);
    return record ? c.json(await shown(await upToDate(record))) : notFound(c);
  });

  app.put(`${ADVICE_RECORDS_PREFIX}/:id`, async (c) => {
    const record = await opened(c);
    if (!record) return notFound(c);
    if (record.status === 'final') return finished(c);
    const sent = SaveSchema.safeParse(await bodyOf(c));
    if (!sent.success) {
      return invalid(c, 'A text in this record is too long to save. Shorten it and try again.');
    }
    const { revision, content } = sent.data;
    const { adviser } = record.content;
    const chosen =
      content.adviser.userId === adviser.userId
        ? adviser
        : ((await people.adviser(content.adviser.userId)) ?? adviser);
    const merged = mergeContent(record.content, content, {
      adviser: chosen,
      library: await contracts(),
    });
    try {
      const saved = await store.save(record.id, revision, merged, userOf(c));
      return c.json({ revision: saved.revision, updatedAt: saved.updatedAt });
    } catch (error) {
      if (error instanceof RecordChangedError) return changed(c);
      throw error;
    }
  });

  app.delete(`${ADVICE_RECORDS_PREFIX}/:id`, async (c) => {
    const record = await opened(c);
    if (!record) return notFound(c);
    if (record.status === 'final') {
      return c.json(
        {
          error: 'A finished Record of Advice is kept and cannot be deleted.',
          code: 'RECORD_FINAL',
        },
        409,
      );
    }
    const own = (await sources.list([record.id])).map(({ path }) => path);
    await store.remove(record.id);
    await files.remove(own).catch((error: unknown) => {
      log.error('The files of a deleted draft were not removed', { error: getErrMsg(error) });
    });
    audit(c, 'advice_record_deleted', 'Deleted a draft Record of Advice', record);
    return c.json({ deleted: true });
  });

  app.get(`${ADVICE_RECORDS_PREFIX}/:id/pdf`, async (c) => {
    const record = await opened(c);
    if (!record) return notFound(c);
    const bytes =
      record.status === 'final' && record.pdfPath
        ? await files.get(record.pdfPath)
        : renderRecordPdf(adviceDocument(await upToDate(record), now())).bytes;
    const name = recordFileName(recordReference(record.number), record.version, record.content);
    return new Response(bytes as Uint8Array<ArrayBuffer>, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': attachmentHeader(
          record.status === 'final' ? name : name.replace(/\.pdf$/, '_DRAFT.pdf'),
        ),
        'Cache-Control': 'no-store',
      },
    });
  });

  app.post(`${ADVICE_RECORDS_PREFIX}/:id/finish`, async (c) => {
    const draft = await opened(c);
    if (!draft) return notFound(c);
    let record = draft;
    if (draft.status === 'draft') {
      const sent = FinishSchema.safeParse(await bodyOf(c));
      if (!sent.success) return invalid(c, 'The record could not be finished. Try again.');
      if (sent.data.revision !== draft.revision) return changed(c);
      const at = now();
      const final: StoredRecord = { ...(await upToDate(draft)), status: 'final' };
      const { bytes, places } = renderRecordPdf(adviceDocument(final, at));
      const fingerprint = await sha256(bytes);
      const path = ownPath(draft.id, fingerprint);
      await files.put(path, bytes);
      try {
        record = await store.finish(draft.id, draft.revision, {
          content: final.content,
          pdf: { path, sha256: fingerprint, bytes: bytes.byteLength, places },
          by: userOf(c),
          at: at.toISOString(),
        });
      } catch (error) {
        if (error instanceof RecordChangedError) return changed(c);
        throw error;
      }
      audit(
        c,
        'advice_record_finished',
        `Finished a Record of Advice with ${recordGaps(record.content).length} open points`,
        record,
      );
    }
    // Asked again, this only puts the document where it is still missing.
    if (!record.filedAt && record.pdfPath) {
      try {
        await fileWithClients(files, record, await files.get(record.pdfPath), userOf(c));
        const filedAt = now().toISOString();
        await store.filed(record.id, filedAt);
        record = { ...record, filedAt };
      } catch (error) {
        log.error('A finished record was not put with the client documents', {
          recordId: record.id,
          error: getErrMsg(error),
        });
      }
    }
    return c.json(await shown(record));
  });

  const envelopeOf = (record: StoredRecord) =>
    record.envelopeId ? envelopes.get(record.envelopeId) : Promise.resolve(null);
  /**
   * A record goes out in one envelope, so that nobody is asked twice. One that is
   * prepared and has not gone out is given back, to be sent in place of the new one.
   */
  const alreadyIn = async (c: Context, record: StoredRecord, sent: EnvelopeRead | null) => {
    if (sent?.signing.state === null) return c.json(await shown(record));
    const error =
      sent?.signing.state === 'signed'
        ? 'This record is signed already.'
        : 'This record is out for signature already.';
    return c.json({ error, code: 'RECORD_SENT' }, 409);
  };
  // The browser sends the document with the e-signature module's own routes,
  // and says here in which envelope: before it goes out, so that a document
  // that is out can never be one this record knows nothing of.
  app.post(`${ADVICE_RECORDS_PREFIX}/:id/envelope`, async (c) => {
    const record = await opened(c);
    if (!record) return notFound(c);
    const sent = SentSchema.safeParse(await bodyOf(c));
    if (!sent.success) return invalid(c, 'The document could not be sent. Try again.');
    if (record.status !== 'final') return invalid(c, 'Finish the record before you send it');
    const { envelopeId } = sent.data;
    const clients = record.content.people.map((person) => person.clientId);
    const { envelope } = (await envelopes.get(envelopeId)) ?? {};
    if (envelope?.status !== 'draft' || !clients.includes(envelope.client_id)) {
      return invalid(c, 'The document could not be sent. Try again.');
    }
    const before = await envelopeOf(record);
    if (before && before.signing.state !== 'stopped') return alreadyIn(c, record, before);
    if (!(await store.sentIn(record.id, envelopeId, record.envelopeId))) {
      // Another window was first, a moment ago.
      const now = (await store.get(record.id)) ?? record;
      return alreadyIn(c, now, await envelopeOf(now));
    }
    audit(c, 'advice_record_signature', 'Put a Record of Advice up for signature', record, {
      envelopeId,
    });
    return c.json(await shown({ ...record, envelopeId }));
  });

  app.post(`${ADVICE_RECORDS_PREFIX}/:id/files`, async (c) => {
    const record = await opened(c);
    if (!record) return notFound(c);
    if (record.status === 'final') return finished(c);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File) || file.size === 0) return invalid(c, 'Choose a file first');
    const ending = SOURCE_TYPES[file.type];
    if (!ending) return invalid(c, 'Add a PDF, a Word document, or a JPG or PNG picture');
    if (file.size > SOURCE_FILE_MAX_BYTES) return invalid(c, 'A file can be 15 MB at most');
    if ((await sources.list([record.id])).length >= SOURCE_FILES_MAX) {
      return invalid(c, `A record takes ${SOURCE_FILES_MAX} files at most`);
    }
    const sent = form?.get('text');
    const path = `advice-records/${record.id}/files/${crypto.randomUUID()}.${ending}`;
    await files.put(path, new Uint8Array(await file.arrayBuffer()), file.type);
    await sources.add({
      recordId: record.id,
      name: file.name.trim().slice(0, 300) || `File.${ending}`,
      ...{ mediaType: file.type, bytes: file.size, path, by: userOf(c) },
      // The database refuses a text with a null character in it, and some PDFs have them.
      text: (typeof sent === 'string' ? sent : '')
        .replaceAll('\u0000', '')
        .trim()
        .slice(0, SOURCE_TEXT_MAX),
    });
    return c.json(await shown(record), 201);
  });

  app.get(`${ADVICE_RECORDS_PREFIX}/:id/files/:file`, async (c) => {
    const record = await opened(c);
    const versions = record ? await store.versions(record.number) : [];
    const file = (await sources.list(versions.map(({ id }) => id))).find(
      ({ id }) => id === c.req.param('file'),
    );
    if (!file) return c.json({ error: 'No such file', code: 'NOT_FOUND' }, 404);
    return new Response((await files.get(file.path)) as Uint8Array<ArrayBuffer>, {
      status: 200,
      headers: {
        'Content-Type': file.mediaType,
        'Content-Disposition': attachmentHeader(file.name),
        'Cache-Control': 'no-store',
      },
    });
  });

  app.delete(`${ADVICE_RECORDS_PREFIX}/:id/files/:file`, async (c) => {
    const record = await opened(c);
    if (!record) return notFound(c);
    if (record.status === 'final') return finished(c);
    const file = (await sources.list([record.id])).find(({ id }) => id === c.req.param('file'));
    if (file) {
      await sources.remove(file.id);
      await files.remove([file.path]);
    }
    return c.json(await shown(record));
  });

  app.post(`${ADVICE_RECORDS_PREFIX}/:id/write`, usageLimit, async (c) => {
    const record = await opened(c);
    if (!record) return notFound(c);
    if (record.status === 'final') return finished(c);
    const sent = WriteSchema.safeParse((await bodyOf(c)) ?? {});
    if (!sent.success) return invalid(c, 'The record could not be written. Try again.');
    const versions = await store.versions(record.number);
    const written = await writeRecord((await upToDate(record)).content, {
      ...{ files: await sources.texts(versions.map(({ id }) => id)), ask },
      ...{ parts: sent.data.parts, again: sent.data.again ?? false },
      onError: (part, error) => {
        log.error('A part of a record was not written', {
          ...{ recordId: record.id, part, error: getErrMsg(error) },
        });
      },
    });
    if (written.failed.length > 0 && written.models.length === 0) {
      return c.json(
        {
          error:
            'The assistant could not write this record just now. Your notes and files are kept. Try again in a minute.',
          code: 'AI_UNAVAILABLE',
        },
        502,
      );
    }
    // Whatever was saved meanwhile is kept: the assistant's text goes into the newest version.
    let newest: StoredRecord | null = record;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!newest || newest.status === 'final') return changed(c);
      try {
        const content = written.into((await upToDate(newest)).content);
        const saved = await store.save(newest.id, newest.revision, content, userOf(c));
        audit(c, 'advice_record_written', 'Had the assistant write a Record of Advice', saved, {
          models: written.models,
        });
        return c.json({ ...(await shown(saved)), failed: written.failed });
      } catch (error) {
        if (!(error instanceof RecordChangedError)) throw error;
        newest = await store.get(record.id);
      }
    }
    return changed(c);
  });

  app.post(`${ADVICE_RECORDS_PREFIX}/:id/version`, async (c) => {
    const record = await opened(c);
    if (!record) return notFound(c);
    const all = await store.versions(record.number);
    const open = all.find(({ status }) => status === 'draft');
    if (open) {
      const draft = await store.get(open.id);
      return draft ? c.json(await shown(await upToDate(draft))) : changed(c);
    }
    const next = { ...record.content, decision: { kind: 'open' as const, note: '' } };
    try {
      const draft = await store.create(next, userOf(c), {
        ...{ number: record.number, version: all[0].version + 1, id: record.id },
      });
      audit(c, 'advice_record_version', 'Started a new version of a Record of Advice', draft);
      return c.json(await shown(await upToDate(draft)), 201);
    } catch (error) {
      if (error instanceof RecordChangedError) return changed(c);
      throw error;
    }
  });

  return app;
}
