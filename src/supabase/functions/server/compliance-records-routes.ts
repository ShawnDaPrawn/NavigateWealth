/**
 * Compliance API: screening lists, registers, obligations, file reviews and
 * the overview. Mounted at /compliance/records.
 *
 * The "Reports to the FIC" register is restricted. FICA s29 makes it an offence
 * to tell a client a report was made, so only someone with the `approve`
 * capability can read it. Anyone on staff can still raise a concern: that
 * writes an entry they cannot afterwards see.
 */

import { Hono } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';
import { saDayPlus, saToday } from '../../../shared/compliance/calendar.ts';
import {
  addBusinessDays,
  FIC_DEADLINE_DAYS,
  giftTotals,
  GIFT_LIMIT_RAND,
  REGISTERS,
} from '../../../shared/compliance/registers.ts';
import {
  LIST_UPLOAD_PART_ENTRIES,
  MAX_LIST_ENTRIES,
} from '../../../shared/compliance/screening.ts';
import { requireAdmin } from './auth-mw.ts';
import { getConfigState, getMeta, saveMeta } from './compliance-config-service.ts';
import { actor, audit, can, hasCapability } from './compliance-http.ts';
import { getNightlyHeartbeat } from './compliance-jobs-service.ts';
import { notifyConcernRaised, notifySanctionsMatchConfirmed } from './compliance-notify.ts';
import {
  finishManualRun,
  listRuns,
  recordManualBatch,
  startManualRun,
} from './compliance-rescreen-service.ts';
import { listReports, listSubjects, markSanctionsMatch } from './compliance-reports-service.ts';
import {
  addEntry,
  addFileReview,
  listEntries,
  listFileReviews,
  listObligations,
  removeEntry,
  removeObligation,
  requireRegister,
  saveObligation,
  updateEntry,
} from './compliance-registers-service.ts';
import {
  abortListUpload,
  beginListUpload,
  commitListUpload,
  putListUploadPart,
} from './compliance-list-upload.ts';
import {
  addListEntry,
  createList,
  decideAlert,
  getAlerts,
  getList,
  getLists,
  MAX_LIST_FILE_BYTES,
  ONE_SHOT_MAX_BYTES,
  removeList,
  removeListEntry,
  replaceListFromFile,
  screenBatch,
  searchEntries,
} from './compliance-screening-service.ts';
import { asyncHandler } from './error.middleware.ts';
import { body, validateBody } from './validate.ts';

const app = new Hono();
app.use('*', requireAdmin);
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});

const text = (max: number) => z.string().trim().max(max);
const isUploadedFile = (v: unknown): v is File =>
  typeof v === 'object' && v !== null && typeof (v as File).arrayBuffer === 'function';

// ── Screening lists ──────────────────────────────────────────────────────────

const listSchema = z.object({
  name: text(160).min(1, 'Give the list a name'),
  publisher: text(200),
  type: z.enum(['sanctions', 'pep', 'internal', 'other']),
});
const entrySchema = z.object({
  name: text(200).min(1, 'Enter a name'),
  idNumber: text(40).optional(),
  dob: text(20).optional(),
  details: text(600).optional(),
});
const batchSchema = z.object({
  listId: text(80).min(1),
  subjects: z
    .array(
      z.object({
        id: text(80).min(1),
        name: text(200).min(1),
        aliases: z.array(text(200)).max(5).optional(),
        dob: text(20).optional(),
        idNumber: text(40).optional(),
        /** How the alert names them: a person behind a company or trust, with the entity. */
        label: text(420).optional(),
      }),
    )
    .min(1)
    .max(200),
  /** A run started with POST /screening/runs: this page is added to its history. */
  runId: text(80).optional(),
});
const runStartSchema = z.object({
  listId: text(80).min(1),
  total: z.number().int().min(0).max(1_000_000),
});
const runFinishSchema = z.object({ cancelled: z.boolean() });
const alertSchema = z.object({
  decision: z.enum(['cleared', 'confirmed']),
  reason: text(1000).min(1, 'Give a reason'),
});

app.get(
  '/lists',
  can('view'),
  asyncHandler(async (c) => c.json({ lists: await getLists(), alerts: await getAlerts() })),
);

app.post(
  '/lists',
  can('edit'),
  validateBody(listSchema),
  asyncHandler(async (c) => {
    const list = await createList(body(c, listSchema), actor(c));
    audit(c, 'screening_list_added', `Screening list “${list.name}” added`, {
      type: 'screening_list',
      id: list.id,
    });
    return c.json({ list }, 201);
  }),
);

const TOO_LARGE_FOR_ONE_REQUEST = {
  error: 'This file is too large to read in one step. Refresh the page, then upload it again.',
  code: 'LIST_FILE_USE_PARTS',
};

app.post(
  '/lists/:id/upload',
  can('edit'),
  asyncHandler(async (c) => {
    // Reject before parsing the body. Reading a multi-megabyte multipart body
    // is itself enough CPU to trip the worker limit.
    const declared = Number(c.req.header('content-length') ?? 0);
    if (declared > ONE_SHOT_MAX_BYTES + 256 * 1024) return c.json(TOO_LARGE_FOR_ONE_REQUEST, 413);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get('file');
    if (!isUploadedFile(file))
      return c.json({ error: 'Attach the list as the “file” field.' }, 400);
    if (file.size > MAX_LIST_FILE_BYTES)
      return c.json({ error: 'The file is larger than 40 MB.' }, 413);
    if (file.size > ONE_SHOT_MAX_BYTES) return c.json(TOO_LARGE_FOR_ONE_REQUEST, 413);
    const versionDate = String(form?.get('versionDate') ?? '').slice(0, 10);
    const result = await replaceListFromFile(
      c.req.param('id')!,
      { text: await file.text(), name: file.name || 'list' },
      /^\d{4}-\d{2}-\d{2}$/.test(versionDate) ? versionDate : '',
      actor(c),
    );
    audit(
      c,
      'screening_list_replaced',
      `Screening list “${result.list.name}” replaced: ${result.list.entries} entries, ${result.added} added, ${result.removed} removed`,
      { type: 'screening_list', id: result.list.id },
      'warning',
    );
    const { addedEntries: _addedEntries, ...summary } = result;
    return c.json(summary);
  }),
);

const uploadBeginSchema = z.object({
  fileName: text(200).optional(),
  versionDate: text(10).optional(),
  format: z.enum(['un-xml', 'csv', 'ofac-csv', 'json']),
});
const uploadPartSchema = z.object({
  index: z.number().int().min(0).max(1_999),
  entries: z.array(z.unknown()).min(1).max(LIST_UPLOAD_PART_ENTRIES),
});
const uploadCommitSchema = z.object({
  entries: z.number().int().min(1).max(MAX_LIST_ENTRIES),
  skipped: z.number().int().min(0).max(2_000_000),
});

app.post(
  '/lists/:id/uploads',
  can('edit'),
  validateBody(uploadBeginSchema),
  asyncHandler(async (c) => {
    const started = await beginListUpload(c.req.param('id')!, body(c, uploadBeginSchema), actor(c));
    return c.json(started, 201);
  }),
);

app.post(
  '/lists/:id/uploads/:uploadId/parts',
  can('edit'),
  validateBody(uploadPartSchema),
  asyncHandler(async (c) => {
    const part = body(c, uploadPartSchema);
    const saved = await putListUploadPart(
      c.req.param('id')!,
      c.req.param('uploadId')!,
      part.index,
      part.entries,
    );
    return c.json(saved);
  }),
);

app.post(
  '/lists/:id/uploads/:uploadId/commit',
  can('edit'),
  validateBody(uploadCommitSchema),
  asyncHandler(async (c) => {
    const outcome = await commitListUpload(
      c.req.param('id')!,
      c.req.param('uploadId')!,
      body(c, uploadCommitSchema),
    );
    if (outcome.justPublished) {
      const list = 'list' in outcome ? outcome.list : await getList(c.req.param('id')!);
      audit(
        c,
        'screening_list_replaced',
        `Screening list “${list.name}” replaced: ${list.entries} entries, ${outcome.added} added, ${outcome.removed} removed`,
        { type: 'screening_list', id: list.id },
        'warning',
      );
    }
    if ('pending' in outcome && outcome.pending) {
      const {
        justPublished: _justPublished,
        added: _added,
        removed: _removed,
        ...progress
      } = outcome;
      return c.json(progress);
    }
    const { justPublished: _justPublished, ...summary } = outcome;
    return c.json(summary);
  }),
);

app.delete(
  '/lists/:id/uploads/:uploadId',
  can('edit'),
  asyncHandler(async (c) => {
    await abortListUpload(c.req.param('id')!, c.req.param('uploadId')!);
    return c.json({ ok: true });
  }),
);

app.delete(
  '/lists/:id',
  can('edit'),
  asyncHandler(async (c) => {
    const list = await removeList(c.req.param('id')!);
    audit(
      c,
      'screening_list_removed',
      `Screening list “${list.name}” removed`,
      { type: 'screening_list', id: list.id },
      'warning',
    );
    return c.json({ ok: true });
  }),
);

app.get(
  '/lists/:id/entries',
  can('view'),
  asyncHandler(async (c) => {
    const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50));
    const list = await getList(c.req.param('id')!);
    return c.json({ list, ...(await searchEntries(list.id, c.req.query('q') ?? '', limit)) });
  }),
);

app.post(
  '/lists/:id/entries',
  can('edit'),
  validateBody(entrySchema),
  asyncHandler(async (c) => {
    const list = await addListEntry(c.req.param('id')!, body(c, entrySchema), actor(c));
    audit(c, 'watchlist_entry_added', `A person was added to “${list.name}”`, {
      type: 'screening_list',
      id: list.id,
    });
    return c.json({ list }, 201);
  }),
);

app.delete(
  '/lists/:id/entries/:reference',
  can('edit'),
  asyncHandler(async (c) => {
    const list = await removeListEntry(c.req.param('id')!, c.req.param('reference')!, actor(c));
    audit(
      c,
      'watchlist_entry_removed',
      `A person was removed from “${list.name}”`,
      { type: 'screening_list', id: list.id },
      'warning',
    );
    return c.json({ list });
  }),
);

/** Screen a page of people against one list. The page drives the loop. */
app.post(
  '/screening/batch',
  can('edit'),
  validateBody(batchSchema),
  asyncHandler(async (c) => {
    const input = body(c, batchSchema);
    const result = await screenBatch(input.listId, input.subjects);
    if (input.runId) {
      await recordManualBatch(input.runId, input.listId, result.screened, result.alerts.length);
    }
    return c.json({ screened: result.screened, alerts: result.alerts.length });
  }),
);

/** When everyone was last screened against each list, and what the nightly job last did. */
app.get(
  '/screening-runs',
  can('view'),
  asyncHandler(async (c) =>
    c.json({ runs: await listRuns(), nightly: await getNightlyHeartbeat() }),
  ),
);

/** A staff member starts screening everyone against a list: open its history row. */
app.post(
  '/screening/runs',
  can('edit'),
  validateBody(runStartSchema),
  asyncHandler(async (c) => {
    const input = body(c, runStartSchema);
    const run = await startManualRun(input.listId, input.total, actor(c));
    audit(c, 'rescreen_started', `Screening everyone against “${run.listName}” started`, {
      type: 'screening_list',
      id: run.listId,
    });
    return c.json({ run }, 201);
  }),
);

app.post(
  '/screening/runs/:id/finish',
  can('edit'),
  validateBody(runFinishSchema),
  asyncHandler(async (c) =>
    c.json({
      run: await finishManualRun(c.req.param('id')!, body(c, runFinishSchema).cancelled),
    }),
  ),
);

app.post(
  '/alerts/:id',
  can('edit'),
  validateBody(alertSchema),
  asyncHandler(async (c) => {
    const input = body(c, alertSchema);
    const alert = await decideAlert(c.req.param('id')!, input.decision, input.reason, actor(c));
    // A confirmed sanctions match shows on the client's record at once, exactly
    // as one confirmed inside a risk report does.
    if (input.decision === 'confirmed' && alert.listType === 'sanctions') {
      await markSanctionsMatch({
        subjectKind: 'individual',
        subjectId: alert.subjectId,
        number: `Screening alert, ${alert.listName}`,
      });
      await notifySanctionsMatchConfirmed({
        kind: 'alert',
        alertId: alert.id,
        listName: alert.listName,
      });
    }
    audit(
      c,
      'screening_alert_decided',
      `Screening alert ${input.decision === 'cleared' ? 'ruled out' : 'confirmed'}`,
      { type: 'screening_alert', id: alert.id },
      input.decision === 'confirmed' ? 'critical' : 'info',
    );
    return c.json({ alert });
  }),
);

// ── Registers ────────────────────────────────────────────────────────────────

const valuesSchema = z.object({ values: z.record(z.string().max(60), z.string().max(4000)) });
const concernSchema = z.object({
  subject: text(200).min(1, 'Say who it is about'),
  type: z.enum(['Suspicious transaction', 'Cash over R49 999.99', 'Terrorist property']),
  what: text(4000).min(1, 'Say what you saw'),
  found: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

async function assertCanRead(c: Parameters<typeof hasCapability>[0], registerId: string) {
  const definition = requireRegister(registerId);
  if (definition.restricted && !(await hasCapability(c, 'approve'))) {
    return c.json(
      { error: 'Only the compliance officer can open this register.', code: 'REGISTER_RESTRICTED' },
      403,
    );
  }
  return null;
}

app.get(
  '/registers/:id',
  can('view'),
  asyncHandler(async (c) => {
    const refused = await assertCanRead(c, c.req.param('id')!);
    if (refused) return refused;
    if (requireRegister(c.req.param('id')!).restricted) {
      audit(
        c,
        'restricted_register_opened',
        'The Reports to the FIC register was opened',
        { type: 'register', id: c.req.param('id')! },
        'warning',
      );
    }
    return c.json({ entries: await listEntries(c.req.param('id')!) });
  }),
);

app.post(
  '/registers/:id',
  can('create'),
  validateBody(valuesSchema),
  asyncHandler(async (c) => {
    const refused = await assertCanRead(c, c.req.param('id')!);
    if (refused) return refused;
    const entry = await addEntry(c.req.param('id')!, body(c, valuesSchema).values, actor(c));
    audit(
      c,
      'register_entry_added',
      `Entry added to the ${requireRegister(entry.registerId).name} register`,
      { type: 'register', id: entry.registerId },
    );
    return c.json({ entry }, 201);
  }),
);

app.put(
  '/registers/:id/:entryId',
  can('edit'),
  validateBody(valuesSchema),
  asyncHandler(async (c) => {
    const refused = await assertCanRead(c, c.req.param('id')!);
    if (refused) return refused;
    const entry = await updateEntry(
      c.req.param('id')!,
      c.req.param('entryId')!,
      body(c, valuesSchema).values,
    );
    audit(
      c,
      'register_entry_changed',
      `Entry changed in the ${requireRegister(entry.registerId).name} register`,
      { type: 'register', id: entry.registerId },
    );
    return c.json({ entry });
  }),
);

app.delete(
  '/registers/:id/:entryId',
  can('edit'),
  asyncHandler(async (c) => {
    const refused = await assertCanRead(c, c.req.param('id')!);
    if (refused) return refused;
    const entry = await removeEntry(c.req.param('id')!, c.req.param('entryId')!);
    audit(
      c,
      'register_entry_deleted',
      `Entry deleted from the ${requireRegister(entry.registerId).name} register`,
      { type: 'register', id: entry.registerId },
      'warning',
    );
    return c.json({ ok: true });
  }),
);

/** Any staff member may raise a concern. They cannot read the register it lands in. */
app.post(
  '/concerns',
  validateBody(concernSchema),
  asyncHandler(async (c) => {
    const input = body(c, concernSchema);
    const deadline = addBusinessDays(input.found, FIC_DEADLINE_DAYS[input.type]);
    const entry = await addEntry(
      'fic-reports',
      {
        subject: input.subject,
        type: input.type,
        what: input.what,
        found: input.found,
        deadline,
        status: 'Being assessed',
      },
      actor(c),
    );
    // Says a concern is waiting, its type and its dates: never who or what.
    await notifyConcernRaised({
      entryId: entry.id,
      type: input.type,
      found: input.found,
      deadline,
    });
    audit(
      c,
      'concern_raised',
      'A concern was raised for the compliance officer',
      { type: 'register', id: 'fic-reports' },
      'warning',
    );
    return c.json({ ok: true }, 201);
  }),
);

// ── Obligations and file reviews ─────────────────────────────────────────────

const obligationSchema = z.object({
  id: text(80).optional(),
  regulator: z.enum(['FIC', 'FSCA', 'Information Regulator', 'Other']),
  name: text(300).min(1, 'Describe the obligation'),
  frequency: text(120),
  owner: text(120),
  nextDue: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  lastDone: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  evidence: text(1000),
});
const reviewSchema = z.object({
  adviser: text(160).min(1),
  period: text(60).min(1),
  checks: z.array(text(300)).min(1).max(40),
  files: z
    .array(
      z.object({
        client: text(200).min(1),
        failed: z.array(z.number().int().min(0).max(40)).max(40),
        note: text(2000),
      }),
    )
    .min(1)
    .max(50),
});
const checksSchema = z.object({ checks: z.array(text(300).min(1)).min(1).max(40) });

app.get(
  '/obligations',
  can('view'),
  asyncHandler(async (c) => c.json({ obligations: await listObligations() })),
);

app.put(
  '/obligations',
  can('edit'),
  validateBody(obligationSchema),
  asyncHandler(async (c) => {
    const input = body(c, obligationSchema);
    const obligation = await saveObligation(input);
    audit(
      c,
      input.id ? 'obligation_updated' : 'obligation_added',
      `Obligation “${obligation.name}” saved`,
      { type: 'obligation', id: obligation.id },
    );
    return c.json({ obligation });
  }),
);

app.delete(
  '/obligations/:id',
  can('edit'),
  asyncHandler(async (c) => {
    await removeObligation(c.req.param('id')!);
    audit(c, 'obligation_removed', 'An obligation was removed', {
      type: 'obligation',
      id: c.req.param('id')!,
    });
    return c.json({ ok: true });
  }),
);

app.get(
  '/file-reviews',
  can('view'),
  asyncHandler(async (c) =>
    c.json({ reviews: await listFileReviews(), checks: (await getMeta()).fileChecks }),
  ),
);

app.post(
  '/file-reviews',
  can('create'),
  validateBody(reviewSchema),
  asyncHandler(async (c) => {
    const review = await addFileReview(body(c, reviewSchema), actor(c));
    audit(c, 'file_review_finished', `File review finished for ${review.period}`, {
      type: 'file_review',
      id: review.id,
    });
    return c.json({ review }, 201);
  }),
);

app.put(
  '/file-checks',
  can('edit'),
  validateBody(checksSchema),
  asyncHandler(async (c) =>
    c.json({ checks: (await saveMeta({ fileChecks: body(c, checksSchema).checks })).fileChecks }),
  ),
);

// ── Overview ─────────────────────────────────────────────────────────────────

app.get(
  '/overview',
  can('view'),
  asyncHandler(async (c) => {
    const [today, soon] = [saToday(), saDayPlus(30)];
    const [{ live, draft }, reports, lists, alerts, duties, subjects, approver] = await Promise.all(
      [
        getConfigState(),
        listReports(),
        getLists(),
        getAlerts(),
        listObligations(),
        listSubjects(),
        hasCapability(c, 'approve'),
      ],
    );
    // Concerns are counted for the compliance officer only: nobody else may
    // learn that one exists (FICA s29).
    const concerns = approver ? await listEntries('fic-reports') : [];
    const concernsOpen = concerns.filter((e) => e.values.status === 'Being assessed').length;
    const ended = new Set(subjects.filter((s) => s.endedAt).map((s) => s.subjectId));
    const settings = (live ?? draft)!.settings;
    const latest = new Map<string, (typeof reports)[number]>();
    for (const r of reports) {
      // The rating in force is the one finalised last. An ended relationship is
      // no longer rated or reviewed.
      if (r.status !== 'finalised' || ended.has(r.subjectId)) continue;
      const seen = latest.get(r.subjectId);
      if (!seen || (r.finalisedAt || '') > (seen.finalisedAt || '')) latest.set(r.subjectId, r);
    }
    const rated = [...latest.values()];
    const stale = lists.filter((l) => {
      if (l.editable) return false;
      if (!l.versionDate) return l.required;
      return (Date.now() - new Date(l.versionDate).getTime()) / 86_400_000 > settings.listStaleDays;
    });
    const registerAttention: Array<{ registerId: string; name: string; count: number }> = [];
    for (const definition of REGISTERS) {
      if (definition.source !== 'manual' || definition.restricted) continue;
      const entries = await listEntries(definition.id);
      let count = entries.filter((e) =>
        ['Open', 'Fix in progress', 'Missing'].includes(e.values.status),
      ).length;
      if (definition.id === 'gifts') {
        const totals = giftTotals(entries);
        count += entries.filter((e) => totals[e.id] > GIFT_LIMIT_RAND).length;
      }
      if (count)
        registerAttention.push({ registerId: definition.id, name: definition.name, count });
    }
    return c.json({
      rmcp: {
        liveVersion: live?.version ?? '',
        approvedAt: live?.approvedAt ?? '',
        hasDraft: Boolean(draft),
      },
      reports: {
        total: reports.length,
        drafts: reports.filter((r) => r.status === 'draft').length,
        awaitingApproval: reports.filter((r) => r.status === 'awaiting_approval').length,
        stopped: reports.filter((r) => r.status === 'stopped').length,
        overdue: rated.filter((r) => r.nextReviewOn && r.nextReviewOn < today).length,
        dueSoon: rated.filter((r) => r.nextReviewOn >= today && r.nextReviewOn <= soon).length,
        ended: [...ended],
      },
      ratings: {
        low: rated.filter((r) => r.band === 'low' && r.subjectKind !== 'staff').length,
        medium: rated.filter((r) => r.band === 'medium' && r.subjectKind !== 'staff').length,
        high: rated.filter((r) => r.band === 'high' && r.subjectKind !== 'staff').length,
        staff: rated.filter((r) => r.subjectKind === 'staff').length,
        // Counted inside low, medium and high as well: this says how many of
        // those are companies or trusts rather than people.
        entities: rated.filter((r) => r.subjectKind === 'company' || r.subjectKind === 'trust')
          .length,
      },
      openAlerts: alerts.filter((a) => a.status === 'open').length,
      lists: lists.map((l) => ({
        id: l.id,
        name: l.name,
        versionDate: l.versionDate,
        entries: l.entries,
        stale: stale.includes(l),
      })),
      registerAttention,
      concernsOpen,
      obligations: {
        overdue: duties.filter((o) => o.nextDue && o.nextDue < today).length,
        undated: duties.filter((o) => !o.nextDue).length,
        upcoming: duties
          .filter((o) => o.nextDue && o.nextDue >= today)
          .sort((a, b) => a.nextDue.localeCompare(b.nextDue))
          .slice(0, 5),
      },
    });
  }),
);

export default app;
