// @vitest-environment node
// pdf.js and pdf-lib both want Node's typed arrays, not jsdom's.
/**
 * POST /wills/drafts/:id/issue and GET /wills/drafts/:id/document.pdf: who may
 * issue a will, what is stored when they do, and that it is stored once.
 *
 * Run: npx vitest run src/supabase/functions/wills/__tests__/issue-route.test.ts
 */
import { createHash } from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import { describe, expect, it } from 'vitest';

import { assessWill, planWill, writeWill, type WrittenWill } from '../../../../shared/wills/index';
import { simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';
import type { AuditLogInput } from '../../server/admin-audit-service';
import { registerIssueRoutes, VERIFY_AT } from '../issue-route';
import { IssueUnconfirmedError, type DraftResult } from '../store';
import { VERIFICATION_CODE } from '../verification-code';
import { memoryFiles, memoryStore } from './memory-store';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER_CLIENT = '22222222-2222-4222-8222-222222222222';
const ADMIN = '99999999-9999-4999-8999-999999999999';
const NOW = Date.parse('2026-12-12T08:00:00Z');

const signedInAs =
  (userId: string, role = 'client'): MiddlewareHandler =>
  async (c, next) => {
    c.set('userId', userId);
    c.set('userRole', role);
    await next();
  };
const client = signedInAs(CLIENT);
const admin = signedInAs(ADMIN, 'admin');

function writtenWill(): WrittenWill {
  const answers = simpleWill();
  const plan = planWill(answers, assessWill(answers, TODAY));
  const drafted = new Map<string, string[]>();
  for (const clause of plan.clauses) {
    if (clause.kind !== 'drafted') continue;
    for (const item of clause.items) {
      drafted.set(item.id, [`I leave my estate to ${item.requiredTokens.join(' and ')}.`]);
    }
  }
  return writeWill(answers, plan, drafted);
}

const READY: DraftResult = { status: 'ready', will: writtenWill() };
const HELD: DraftResult = { status: 'held_for_review', will: writtenWill() };

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Each page's text, the way a viewer reads it. */
async function pagesOf(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 })
    .promise;
  const pages: string[] = [];
  for (let number = 1; number <= doc.numPages; number += 1) {
    const content = await (await doc.getPage(number)).getTextContent();
    pages.push((content.items as Array<{ str: string }>).map((item) => item.str).join(' '));
  }
  return pages;
}

interface Issued {
  id: string;
  status: string;
  will?: WrittenWill;
  issue?: { code: string; issuedAt: string; sha256: string; pages: number; bytes: number };
}

/** A stored will that ended the way the test says, and an app each person can ask. */
async function setUp(result?: DraftResult, fullName?: string) {
  const store = memoryStore(() => NOW);
  const files = memoryFiles();
  const audit: AuditLogInput[] = [];
  const reported: string[] = [];
  const codes: string[] = [];
  const answers = simpleWill();
  if (fullName) answers.testator.fullName = fullName;
  const assessment = assessWill(answers, TODAY);
  const { id } = await store.create({
    userId: CLIENT,
    createdBy: CLIENT,
    answers,
    assessment: {
      complexity: assessment.complexity,
      canIssue: assessment.canIssue,
      heldForReview: assessment.heldForReview,
      issues: assessment.issues,
    },
    engineVersion: 'test',
    model: 'test',
  });
  if (result) await store.finish(id, result);

  const app = (guard?: MiddlewareHandler) => {
    const hono = new Hono();
    if (guard) hono.use('*', guard);
    registerIssueRoutes(hono, {
      store,
      files,
      now: () => NOW,
      record: (entry) => audit.push(entry),
      report: (error) => reported.push(error.message),
      ...(codes.length > 0 ? { newCode: () => codes.shift() ?? 'NW-ZZZZ-ZZZZ-ZZZZ' } : {}),
    });
    return hono;
  };
  const issue = (guard?: MiddlewareHandler, willId = id) =>
    app(guard).request(`/wills/drafts/${willId}/issue`, { method: 'POST' });
  const document = (guard?: MiddlewareHandler, willId = id) =>
    app(guard).request(`/wills/drafts/${willId}/document.pdf`);
  return { id, store, files, audit, reported, codes, issue, document };
}

describe('issuing a will', () => {
  it('stores the will as a PDF, with its code and its fingerprint', async () => {
    const { id, files, issue } = await setUp(READY);

    const response = await issue(client);
    expect(response.status).toBe(201);
    const body = (await response.json()) as Issued;
    expect(body.status).toBe('issued');
    expect(body.issue?.code).toMatch(VERIFICATION_CODE);
    expect(body.issue?.issuedAt).toBe(new Date(NOW).toISOString());

    // One file, under the owner's id, and the record describes that file.
    const path = `${CLIENT}/${id}/${body.issue!.code}.pdf`;
    expect([...files.stored.keys()]).toEqual([path]);
    const file = files.stored.get(path)!;
    expect(body.issue?.sha256).toBe(sha256(file));
    expect(body.issue?.bytes).toBe(file.length);

    // Where the file is kept is not the caller's to know.
    expect(JSON.stringify(body)).not.toContain(path);

    const pages = await pagesOf(file);
    expect(pages).toHaveLength(body.issue!.pages);
    for (const page of pages) {
      expect(page).toContain(body.issue!.code);
      expect(page).toContain(VERIFY_AT);
      expect(page).not.toContain('DRAFT');
    }
  });

  it('issues a will once: asking again answers with the same issue', async () => {
    const { files, issue } = await setUp(READY);

    const first = (await (await issue(client)).json()) as Issued;
    const again = await issue(client);

    expect(again.status).toBe(200);
    expect(((await again.json()) as Issued).issue).toEqual(first.issue);
    expect(files.stored.size).toBe(1);
  });

  it('lets an admin issue a ready will for its owner', async () => {
    const { store, id, issue } = await setUp(READY);

    expect((await issue(admin)).status).toBe(201);
    expect((await store.get(id))?.issue?.issuedBy).toBe(ADMIN);
  });

  it('keeps a will held for an adviser from its owner, and stores nothing', async () => {
    const { store, id, files, issue } = await setUp(HELD);

    const response = await issue(client);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'WILL_HELD_FOR_REVIEW' });
    expect(files.stored.size).toBe(0);
    expect((await store.get(id))?.status).toBe('held_for_review');
  });

  it('releases a held will to its owner when an admin issues it', async () => {
    const { issue, document } = await setUp(HELD);

    const response = await issue(admin);
    expect(response.status).toBe(201);

    // The owner now has the will: its text, and the document.
    const asOwner = await issue(client);
    expect(asOwner.status).toBe(200);
    expect(((await asOwner.json()) as Issued).will).toBeDefined();
    expect((await document(client)).status).toBe(200);
  });

  it.each([
    ['still being drafted', undefined],
    ['that failed', { status: 'failed', failure: 'AI_TOO_SLOW' } as DraftResult],
    ['that needs an adviser', { status: 'needs_adviser', findings: [] } as DraftResult],
  ])('refuses a will %s', async (_, result) => {
    const { files, issue } = await setUp(result);

    const response = await issue(admin);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'WILL_NOT_DRAFTED' });
    expect(files.stored.size).toBe(0);
  });

  it('is there only for the owner and an admin', async () => {
    const { files, issue } = await setUp(READY);

    expect((await issue()).status).toBe(401);
    expect((await issue(signedInAs(OTHER_CLIENT))).status).toBe(404);
    expect((await issue(client, 'not-a-will')).status).toBe(404);
    expect((await issue(client, '00000000-0000-4000-8000-999999999999')).status).toBe(404);
    expect(files.stored.size).toBe(0);
  });

  it('refuses a will it cannot print, and stores nothing', async () => {
    const { store, id, files, issue } = await setUp(READY, '李 Mudau');

    const response = await issue(client);

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: 'WILL_NOT_PRINTABLE', characters: ['李'] });
    expect(files.stored.size).toBe(0);
    expect((await store.get(id))?.status).toBe('ready');
  });

  it('takes another code when the first belongs to another will', async () => {
    const first = await setUp(READY);
    const taken = ((await (await first.issue(client)).json()) as Issued).issue!.code;

    // A second will in the same store, offered the taken code and then a new one.
    const { answers, assessment } = (await first.store.get(first.id))!;
    const { id: second } = await first.store.create({
      userId: CLIENT,
      createdBy: CLIENT,
      answers,
      assessment,
      engineVersion: 'test',
      model: 'test',
    });
    await first.store.finish(second, READY);
    first.codes.push(taken, 'NW-2222-3333-4444');

    const response = await first.issue(client, second);

    expect(response.status).toBe(201);
    expect(((await response.json()) as Issued).issue?.code).toBe('NW-2222-3333-4444');
    // The first will's file is untouched, and no file was left for the code not used.
    expect([...first.files.stored.keys()].sort()).toEqual(
      [`${CLIENT}/${first.id}/${taken}.pdf`, `${CLIENT}/${second}/NW-2222-3333-4444.pdf`].sort(),
    );
  });

  it('answers with the issue that won when two requests issue at once', async () => {
    const { store, id, files, issue } = await setUp(READY);
    // The other request records its issue while this one is storing its file.
    const put = files.put.bind(files);
    files.put = async (path, bytes) => {
      await put(path, bytes);
      await store.issue(id, 'ready', {
        code: 'NW-WWWW-XXXX-YYYY',
        issuedBy: CLIENT,
        sha256: 'a'.repeat(64),
        path: 'the-other-file',
        bytes: 1,
        pages: 1,
      });
    };

    const response = await issue(client);

    expect(response.status).toBe(200);
    expect(((await response.json()) as Issued).issue?.code).toBe('NW-WWWW-XXXX-YYYY');
    // This request's own file is gone.
    expect(files.stored.size).toBe(0);
  });

  it('leaves no file behind when the database refuses the record', async () => {
    const { store, files, issue } = await setUp(READY);
    store.issue = async () => {
      throw new Error('the database refused it');
    };

    const response = await issue(client);

    expect(response.status).toBe(500);
    expect(files.stored.size).toBe(0);
  });

  it('keeps the file and answers as issued when the record was written and its answer was lost', async () => {
    const { store, files, audit, issue, document } = await setUp(READY);
    const write = store.issue.bind(store);
    store.issue = async (...record) => {
      await write(...record);
      throw new IssueUnconfirmedError('the connection dropped');
    };

    const response = await issue(client);

    expect(response.status).toBe(201);
    const body = (await response.json()) as Issued;
    expect(body.status).toBe('issued');
    // The file the record points at is still there, and is served.
    expect([...files.stored.values()].map(sha256)).toEqual([body.issue?.sha256]);
    expect((await document(client)).status).toBe(200);
    expect(audit).toMatchObject([{ action: 'will_issued', entityId: body.id }]);
  });

  it('keeps the file when it cannot tell whether the record was written', async () => {
    const { store, files, audit, issue, document } = await setUp(READY);
    const write = store.issue.bind(store);
    let late: (() => Promise<unknown>) | undefined;
    store.issue = async (...record) => {
      late = () => write(...record);
      throw new IssueUnconfirmedError('the connection dropped');
    };

    const response = await issue(client);

    // Nothing says the will was issued, so nothing is claimed; the file stays
    // in case the record is still on its way.
    expect(response.status).toBe(500);
    expect(files.stored.size).toBe(1);
    expect(audit).toEqual([]);

    // It was: the record lands. The will is issued and its document is there.
    await late!();
    store.issue = write;
    const again = await issue(client);
    expect(again.status).toBe(200);
    const body = (await again.json()) as Issued;
    expect([...files.stored.values()].map(sha256)).toEqual([body.issue?.sha256]);
    expect((await document(client)).status).toBe(200);
  });

  it('keeps the file when the will cannot be read back either', async () => {
    const { store, files, issue } = await setUp(READY);
    const read = store.get.bind(store);
    store.issue = async () => {
      store.get = async () => {
        throw new Error('the database is away');
      };
      throw new IssueUnconfirmedError('the connection dropped');
    };

    const response = await issue(client);
    store.get = read;

    expect(response.status).toBe(500);
    expect(files.stored.size).toBe(1);
  });

  it('writes who issued it to the audit trail, and no personal detail', async () => {
    const ready = await setUp(READY);
    const body = (await (await ready.issue(client)).json()) as Issued;
    expect(ready.audit).toEqual([
      {
        actorId: CLIENT,
        actorRole: 'client',
        category: 'compliance',
        action: 'will_issued',
        summary: 'Issued a will',
        entityType: 'will',
        entityId: ready.id,
        metadata: {
          verificationCode: body.issue!.code,
          pages: body.issue!.pages,
          forSomeoneElse: false,
        },
      },
    ]);

    // Asking again issues nothing, and records nothing.
    await ready.issue(client);
    expect(ready.audit).toHaveLength(1);

    const held = await setUp(HELD);
    await held.issue(admin);
    expect(held.audit[0]).toMatchObject({
      actorId: ADMIN,
      actorRole: 'admin',
      summary: 'Released a will that was held for an adviser, and issued it',
      metadata: { forSomeoneElse: true },
    });
  });
});

describe('the issued document', () => {
  it('is the stored file, byte for byte', async () => {
    const { files, issue, document } = await setUp(READY);
    const { code, sha256: recorded } = ((await (await issue(client)).json()) as Issued).issue!;

    const response = await document(client);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename="last-will-${code}.pdf"`,
    );
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const served = new Uint8Array(await response.arrayBuffer());
    expect(sha256(served)).toBe(recorded);
    expect(served).toEqual([...files.stored.values()][0]);
  });

  it('is there for the owner and an admin, and for nobody else', async () => {
    const { issue, document } = await setUp(READY);
    await issue(client);

    expect((await document(admin)).status).toBe(200);
    expect((await document()).status).toBe(401);
    expect((await document(signedInAs(OTHER_CLIENT))).status).toBe(404);
    expect((await document(client, 'not-a-will')).status).toBe(404);
  });

  it('does not exist before the will is issued', async () => {
    const { document } = await setUp(READY);

    const response = await document(client);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'WILL_NOT_ISSUED', status: 'ready' });
  });

  it('is not handed out if the stored file has changed', async () => {
    const { files, reported, issue, document } = await setUp(READY);
    await issue(client);
    const [path, file] = [...files.stored.entries()][0];
    const changed = file.slice();
    changed[changed.length - 10] ^= 1;
    files.stored.set(path, changed);

    const response = await document(client);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: 'WILL_FILE_UNAVAILABLE' });
    expect(reported).toEqual(['An issued will no longer matches its recorded fingerprint']);
  });

  it('says so when the stored file cannot be read', async () => {
    const { files, reported, issue, document } = await setUp(READY);
    await issue(client);
    files.stored.clear();

    const response = await document(client);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: 'WILL_FILE_UNAVAILABLE' });
    expect(reported).toHaveLength(1);
  });
});
