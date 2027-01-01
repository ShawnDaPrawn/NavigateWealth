import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGAL_DOCUMENTS_BY_SLUG } from '../../../../shared/legal-documents-registry.ts';
import { kvStore, request, type RequestOptions } from './helpers/contract-harness.ts';
import { seedAuthUser, USER_ID } from './helpers/auth-routes-harness.ts';
import * as kv from '../kv_store.tsx';
import app from '../resources-routes.ts';

// Exercise the HTTP boundary, role checks, parser and version store together.
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/auth-routes-harness.ts')).makeSupabaseMock(),
);
const audit = vi.hoisted(() => ({ record: vi.fn(), query: vi.fn() }));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: audit }));

const slug = 'terms-of-use';
const admin = '/admin/legal-documents';
const detail = admin + '/' + slug;
const drafts = detail + '/drafts';
const versions = detail + '/versions';
const publicUrl = '/legal/' + slug;
const input = {
  versionNumber: '1.9',
  sourceHtml: '<h1>Terms</h1><p>Original text</p>',
  changeSummary: 'Publish updated terms',
  effectiveDate: '2026-10-03',
};

async function call(path: string, options: RequestOptions = {}, status = 200) {
  const res = await request(app, path, options);
  const json = await res.json();
  expect(res.status, JSON.stringify(json)).toBe(status);
  return json;
}

async function draft(fields: Partial<typeof input> = {}) {
  const result = await call(drafts, { method: 'POST', body: { ...input, ...fields } });
  return result.currentDraftVersion;
}

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  seedAuthUser();
  audit.record.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

describe('legal document authoring', () => {
  it.each([
    ['GET', detail],
    ['GET', versions],
    ['GET', detail + '/audit'],
    ['POST', drafts],
    ['PUT', versions + '/v1'],
    ['POST', versions + '/v1/publish'],
    ['POST', versions + '/v1/archive'],
    ['POST', versions + '/v1/duplicate'],
    ['POST', detail + '/migrate'],
    ['POST', admin + '/migrate-priority'],
  ])('limits %s %s to staff, with no writes on rejection', async (method, path) => {
    const options = { method, body: method === 'GET' ? undefined : input };
    expect(await call(path, { ...options, auth: false }, 401)).toMatchObject({
      code: 'AUTH_REQUIRED',
    });
    seedAuthUser({ role: 'client' });
    expect(await call(path, options, 403)).toMatchObject({ code: 'FORBIDDEN_ADMIN' });
    expect(kvStore.size).toBe(0);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('keeps the original author, one editable draft and an unpublished public page across edits', async () => {
    const pdfConfig = { pageSize: 'A3', orientation: 'landscape' };
    const created = await call(drafts, { method: 'POST', body: { ...input, pdfConfig } });
    const id = created.currentDraftVersion.id;
    expect(created.definition).toMatchObject({ status: 'draft', currentDraftVersionId: id });
    seedAuthUser({ id: 'editor' });
    const next = await draft({ sourceHtml: '<p>Saved again</p>' });
    expect(next).toMatchObject({
      id,
      createdBy: USER_ID,
      pdfConfig,
      sourceHtml: '<p>Saved again</p>',
    });

    const updated = await call(versions + '/' + id, {
      method: 'PUT',
      body: {
        ...input,
        changeSummary: '  Clarify late fees  ',
        sourceHtml: `<!-- source --><h1 id="fees">Fees &amp; <b>charges</b></h1>
          <h2 id='fees'>Fees</h2><h3 class="clause">Late&nbsp;fees</h3>
          <p style="mso-indent:1; color:blue" onclick="ignore()">Payment</p>
          <p style='font-size:12pt; tab-stops:2'>Monthly</p><script>removed()</script>`,
      },
    });
    const version = updated.currentDraftVersion;
    expect(version).toMatchObject({
      id,
      createdBy: USER_ID,
      changeSummary: 'Clarify late fees',
      pdfConfig,
      normalizedContent: {
        plainText: 'Fees & charges Fees Late fees Payment Monthly',
        wordCount: 8,
        headingCount: 3,
      },
      toc: [
        { id: 'fees', title: 'Fees & charges', level: 1 },
        { id: 'fees-2', title: 'Fees', level: 2 },
        { id: 'late-fees', title: 'Late fees', level: 3 },
      ],
      blocks: [{ type: 'text', data: { content: version.sourceHtml } }],
    });
    expect(version.sourceHtml).toContain('<h2 id="fees-2">');
    expect(version.sourceHtml).toContain('<p style="color:blue">Payment</p>');
    expect(version.sourceHtml).toContain("<p style='font-size:12pt'>Monthly</p>");
    expect(version.sourceHtml).not.toMatch(/source|script|onclick|removed/);
    expect((await call(versions)).versions).toEqual([version]);
    expect(await call(publicUrl, { auth: false })).toEqual({ available: false, slug });
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        actorId: 'editor',
        action: 'legal_document_draft_updated',
        entityId: slug,
        metadata: { draftVersionId: id, versionNumber: '1.9' },
      }),
    );
  });

  it('serves only the published version until a replacement is approved, then archives its predecessor', async () => {
    const first = await draft();
    const live = await call(versions + '/' + first.id + '/publish', { method: 'POST' });
    expect(live.currentPublishedVersion).toMatchObject({
      id: first.id,
      status: 'published',
      publishedBy: USER_ID,
      publishedAt: expect.any(String),
    });
    expect(live.currentDraftVersion).toBeNull();
    const next = await draft({ versionNumber: ' ', sourceHtml: '<p>Updated terms</p>' });
    expect(next.versionNumber).toBe('1.10');
    const previous = await call(publicUrl, { auth: false });
    expect(previous.document).toMatchObject({
      id: first.id,
      contentHtml: first.sourceHtml,
      version: '1.9',
    });
    expect(previous.document).not.toHaveProperty('createdBy');

    const replacement = await call(versions + '/' + next.id + '/publish', { method: 'POST' });
    expect(replacement.versions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, status: 'archived' }),
        expect.objectContaining({ id: next.id, status: 'published' }),
      ]),
    );
    expect((await call(publicUrl, { auth: false })).document).toMatchObject({
      id: next.id,
      version: '1.10',
      contentHtml: '<p>Updated terms</p>',
      effectiveDate: input.effectiveDate,
      renderMode: 'versioned_document',
    });
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        actorId: USER_ID,
        entityId: slug,
        action: 'legal_document_published',
        metadata: { versionId: next.id },
      }),
    );
  });

  it('leaves the live document as it is when its replacement cannot be stored', async () => {
    const first = await draft();
    await call(versions + '/' + first.id + '/publish', { method: 'POST' });
    const next = await draft({ sourceHtml: '<p>Updated terms</p>' });
    const records = () => structuredClone([...kvStore].filter(([key]) => key.startsWith('legal_')));
    const before = records();

    const [set, mset] = [vi.mocked(kv.set), vi.mocked(kv.mset)];
    const stored = [set.getMockImplementation()!, mset.getMockImplementation()!] as const;
    const refuse = (keys: string[]) => {
      if (keys.includes('legal_document_definition:' + slug)) throw new Error('connection reset');
    };
    set.mockImplementation(async (key, value) => (refuse([key]), stored[0](key, value)));
    mset.mockImplementation(async (keys, values) => (refuse(keys), stored[1](keys, values)));
    try {
      await call(versions + '/' + next.id + '/publish', { method: 'POST' }, 500);
    } finally {
      set.mockImplementation(stored[0]);
      mset.mockImplementation(stored[1]);
    }
    expect(records()).toEqual(before);
  });

  it.each([
    [{ effectiveDate: '  ' }, /effective date/],
    [{ changeSummary: 'Too short' }, /change summary/],
  ] as const)('blocks publication with incomplete metadata %j', async (fields, message) => {
    const created = await draft(fields);
    const result = await call(versions + '/' + created.id + '/publish', { method: 'POST' }, 400);
    expect(result).toMatchObject({
      code: 'VALIDATION_ERROR',
      error: expect.stringMatching(message),
    });
    expect((await call(detail)).currentDraftVersion).toEqual(created);
    expect(audit.record).toHaveBeenCalledOnce();
  });

  it('duplicates a live document, retires the displaced draft and refuses writes to inactive versions', async () => {
    const original = await draft();
    const path = versions + '/' + original.id;
    await call(path + '/publish', { method: 'POST' });
    const displaced = await draft({ sourceHtml: '<p>Unpublished changes</p>' });
    const copied = await call(path + '/duplicate', { method: 'POST' });
    const copy = copied.currentDraftVersion;
    expect(copy).toMatchObject({
      status: 'draft',
      sourceHtml: original.sourceHtml,
      publishedAt: null,
      publishedBy: null,
    });
    expect([original.id, displaced.id]).not.toContain(copy.id);
    expect(copied.versions).toContainEqual(
      expect.objectContaining({ id: displaced.id, status: 'archived' }),
    );
    audit.record.mockClear();
    await call(path + '/archive', { method: 'POST' }, 400);
    await call(versions + '/' + copy.id + '/archive', { method: 'POST' }, 400);
    await call(versions + '/' + displaced.id + '/publish', { method: 'POST' }, 400);
    await call(path, { method: 'PUT', body: input }, 400);
    expect(audit.record).not.toHaveBeenCalled();
    expect(await call(detail)).toEqual(copied);
    expect(await call(versions + '/' + displaced.id + '/archive', { method: 'POST' })).toEqual(
      copied,
    );
  });

  it('gives a copy of the live document its own number, and asks for its date again', async () => {
    const live = await draft();
    const path = versions + '/' + live.id;
    await call(path + '/publish', { method: 'POST' });
    const { currentDraftVersion: copy } = await call(path + '/duplicate', { method: 'POST' });
    expect(copy.versionNumber).not.toBe(live.versionNumber);
    expect(copy.effectiveDate).toBeNull();
    await call(versions + '/' + copy.id + '/publish', { method: 'POST' }, 400);
  });

  it.each([
    ['POST', drafts],
    ['PUT', versions + '/v1'],
  ])('validates %s before writing an invalid page size', async (method, path) => {
    const result = await call(
      path,
      { method, body: { ...input, pdfConfig: { pageSize: 'A0' } } },
      400,
    );
    expect(result.errors['pdfConfig.pageSize']).toEqual([expect.stringMatching(/A4.*A3/)]);
    expect(kvStore.size).toBe(0);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each([
    ['0', 1],
    ['500', 100],
    ['unknown', 25],
  ])('bounds the audit query for limit %s', async (query, limit) => {
    audit.query.mockResolvedValueOnce([{ entityId: slug, actorId: USER_ID }]);
    expect(await call(detail + '/audit?limit=' + query)).toEqual({
      entries: [{ entityId: slug, actorId: USER_ID }],
    });
    expect(audit.query).toHaveBeenCalledExactlyOnceWith({
      entityType: 'legal_document',
      entityId: slug,
      limit,
    });
  });
});

describe('legacy legal document migration', () => {
  it('repairs a stale resource pointer once and leaves a valid seed intact on repeat', async () => {
    kvStore.set('legal_form:' + slug, { resourceId: 'missing' });
    const options = { method: 'POST', body: { documents: [LEGAL_DOCUMENTS_BY_SLUG[slug]] } };
    expect(await call('/legal/seed', options)).toMatchObject({ seeded: 1, skipped: 0, total: 1 });
    const first = await call(publicUrl, { auth: false });
    expect(first.document).toMatchObject({
      renderMode: 'legacy_resource',
      version: '1.0',
      title: 'Terms of Use',
    });
    expect(await call('/legal/seed', options)).toMatchObject({ seeded: 0, skipped: 1, total: 1 });
    expect(await call(publicUrl, { auth: false })).toEqual(first);
    const { currentPublishedVersion } = await call(detail);
    const copy = await call(versions + '/' + currentPublishedVersion.id + '/duplicate', {
      method: 'POST',
    });
    expect(copy.currentDraftVersion).toMatchObject({
      contentFormat: 'normalized_rich_text',
      toc: [{ title: 'TERMS OF USE', level: 2 }],
    });
  });

  it('converts legacy form fields and tables into editable HTML without altering the live page', async () => {
    kvStore.set('legal_form:' + slug, { resourceId: 'legacy' });
    kvStore.set('resource:legacy', {
      id: 'legacy',
      title: 'Terms of Use',
      version: '3.1',
      blocks: [
        { type: 'section_header', data: { number: '1', title: 'Fees & costs' } },
        { type: 'text', data: { content: '<p><strong>Terms</strong></p>' } },
        { type: 'field_grid', data: { fields: [{ label: 'Name & ID' }] } },
        {
          type: 'table',
          data: {
            hasRowHeaders: true,
            hasColumnHeaders: true,
            columnHeaders: ['Cost'],
            rowHeaders: ['Annual'],
            rows: [{ cells: [{ value: '< R100' }] }],
          },
        },
        { type: 'page_break' },
        { type: 'signature', data: { signatories: [{ label: 'Client & adviser' }] } },
      ],
    });
    const previous = await call(publicUrl, { auth: false });
    expect(previous.document.toc).toEqual([
      { id: '1-fees-costs', title: '1 Fees & costs', level: 2 },
    ]);
    const result = await call(detail + '/migrate', { method: 'POST' });
    const converted = result.currentDraftVersion;
    expect(converted).toMatchObject({
      contentFormat: 'normalized_rich_text',
      versionNumber: '3.1',
      status: 'draft',
      createdBy: USER_ID,
      toc: previous.document.toc,
    });
    for (const part of [
      '<strong>Terms</strong>',
      '<th>Name &amp; ID</th>',
      '<th>Cost</th>',
      '<th>Annual</th>',
      '<td>&lt; R100</td>',
      'legal-page-break',
      '<span>Client &amp; adviser</span>',
    ])
      expect(converted.sourceHtml).toContain(part);
    expect(await call(detail + '/migrate', { method: 'POST' })).toEqual(result);
    expect(await call(publicUrl, { auth: false })).toEqual(previous);
  });

  it('migrates only available priority resources, reports broken links and skips existing drafts on retry', async () => {
    const documents = [slug, 'privacy-notice', 'cookie-policy'].map(
      (key) => LEGAL_DOCUMENTS_BY_SLUG[key],
    );
    await call('/legal/seed', { method: 'POST', body: { documents } });
    const broken = await call(admin + '/privacy-notice');
    kvStore.delete('resource:' + broken.definition.legacyResourceId);
    const result = await call(admin + '/migrate-priority', { method: 'POST' });
    expect(result.migrated).toEqual([slug]);
    expect(result.failed).toEqual([
      { slug: 'privacy-notice', error: expect.stringContaining('No legacy legal resource') },
    ]);
    expect((await call(admin + '/cookie-policy')).currentDraftVersion).toBeNull();
    const retry = await call(admin + '/migrate-priority', { method: 'POST' });
    expect(retry.migrated).toEqual([]);
    expect(retry.skipped).toContain(slug);
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'legal_document_priority_migration_started',
        metadata: retry,
      }),
    );
  });
});
