/**
 * Compliance API: the RMCP, risk reports and the per-person record.
 *
 * Mounted at /compliance. Lists, registers, obligations and file reviews live
 * in compliance-records-routes.ts at /compliance/records.
 *
 * Every route needs an admin session and a capability on the Compliance
 * module. Approving a report or a version of the RMCP needs `approve`.
 */

import { Hono } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';
import { RISK_BANDS, SUBJECT_KINDS, type RmcpConfig } from '../../../shared/compliance/rmcp.ts';
import { aiUsageLimit } from './ai-usage-limit.ts';
import { requireAdmin } from './auth-mw.ts';
import { runAdverseMedia } from './compliance-adverse-media.ts';
import {
  approveDraft,
  discardDraft,
  getConfigState,
  getVersion,
  listVersions,
  saveDraft,
} from './compliance-config-service.ts';
import { isEntityKind } from '../../../shared/compliance/entities.ts';
import { markEntityEnded } from './compliance-entities-service.ts';
import { evidenceUrl, removeEvidence, uploadEvidence } from './compliance-evidence-service.ts';
import { actor, audit, can, hasCapability } from './compliance-http.ts';
import {
  notifyReportApproved,
  notifyReportAwaitingApproval,
  notifyReportSentBack,
  notifySanctionsMatchConfirmed,
} from './compliance-notify.ts';
import {
  approve,
  createDueReviews,
  createReport,
  decideFinding,
  decideHit,
  deleteDraft,
  finalise,
  getReport,
  getSubject,
  listReports,
  listSubjects,
  reopenStopped,
  runScreening,
  saveAdverseMedia,
  sendBack,
  updateDraft,
  updateSubject,
} from './compliance-reports-service.ts';
import { asyncHandler } from './error.middleware.ts';
import { body, validateBody } from './validate.ts';

const app = new Hono();
app.use('*', requireAdmin);
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});

const text = (max: number) => z.string().trim().max(max);
const kind = z.enum(SUBJECT_KINDS as unknown as [string, ...string[]]);
const band = z.enum(RISK_BANDS as unknown as [string, ...string[]]);
const answers = z.record(z.string().max(60), z.number().int().min(0).max(30));

// ── RMCP configuration ───────────────────────────────────────────────────────

const answerSchema = z.object({
  label: text(300),
  points: z.number().min(0).max(10),
  alwaysHigh: z.boolean().optional(),
  atLeastMedium: z.boolean().optional(),
});
const factorSchema = z.object({
  id: text(60).min(1),
  name: text(120),
  description: text(400),
  weight: z.number().min(0).max(100),
  questions: z
    .array(
      z.object({
        id: text(60).min(1),
        text: text(400),
        source: z.string().max(40).optional(),
        answers: z.array(answerSchema).max(20),
      }),
    )
    .max(40),
});
const need = z.enum(['required', 'optional', 'none']);
const bandRule = z.object({
  dueDiligence: text(120),
  reviewMonths: z.number().int().min(1).max(120),
  approver: text(120),
  note: text(600),
});
const frameworkSchema = z.object({
  kind,
  status: z.enum(['live', 'draft']),
  mediumFrom: z.number().int().min(1).max(98),
  highFrom: z.number().int().min(2).max(99),
  factors: z.array(factorSchema).max(20),
  bandRules: z.object({ low: bandRule, medium: bandRule, high: bandRule }),
  requirements: z
    .array(
      z.object({
        id: text(60).min(1),
        name: text(200),
        basis: text(80),
        low: need,
        medium: need,
        high: need,
        statutory: z.boolean().optional(),
      }),
    )
    .max(40),
  overrides: z
    .array(
      z.object({
        id: text(60).min(1),
        when: text(200),
        outcome: text(400),
        basis: text(80),
        locked: z.boolean().optional(),
      }),
    )
    .max(30),
});
const configSchema = z.object({
  schemaVersion: z.literal(1),
  version: text(12),
  status: z.enum(['live', 'draft', 'replaced']),
  approvedAt: z.string().max(40),
  approvedBy: text(120),
  changeSummary: text(1000),
  updatedAt: z.string().max(40),
  frameworks: z.object({
    individual: frameworkSchema,
    staff: frameworkSchema,
    company: frameworkSchema,
    trust: frameworkSchema,
  }),
  businessRisk: z
    .array(
      z.object({
        id: text(60).min(1),
        area: text(120),
        observation: text(800),
        inherent: band,
        controls: text(800),
        residual: band,
      }),
    )
    .max(40),
  settings: z.object({
    complianceOfficer: text(120),
    deputy: text(120),
    approver: text(120),
    retentionYears: z.number().int().min(5).max(30),
    trainingMonths: z.number().int().min(1).max(60),
    staffScreeningMonths: z.number().int().min(1).max(60),
    matchThreshold: z.number().int().min(60).max(100),
    useDateOfBirth: z.boolean(),
    listStaleDays: z.number().int().min(1).max(730),
    advisersMayRaise: z.boolean(),
  }),
  automation: z.object({
    draftLeadDays: z.number().int().min(0).max(180),
    rescreenOnListChange: z.boolean(),
    copyLastAnswers: z.boolean(),
    createAdviserTask: z.boolean(),
    escalateOverdueDays: z.number().int().min(0).max(180),
    triggers: z.object({
      identity: z.boolean(),
      address: z.boolean(),
      declarations: z.boolean(),
      adviserFlag: z.boolean(),
    }),
    blockApprovalWithoutReport: z.boolean(),
  }),
});
const approveConfigSchema = z.object({ summary: text(1000).min(1, 'Say what changed') });

app.get(
  '/rmcp',
  can('view'),
  asyncHandler(async (c) =>
    c.json({ ...(await getConfigState()), versions: await listVersions() }),
  ),
);

app.put(
  '/rmcp/draft',
  can('edit'),
  validateBody(configSchema),
  asyncHandler(async (c) => {
    const draft = await saveDraft(body(c, configSchema) as unknown as RmcpConfig);
    audit(c, 'rmcp_draft_saved', `RMCP draft version ${draft.version} saved`, { type: 'rmcp' });
    return c.json({ draft });
  }),
);

app.delete(
  '/rmcp/draft',
  can('edit'),
  asyncHandler(async (c) => {
    await discardDraft();
    audit(c, 'rmcp_draft_discarded', 'RMCP draft discarded', { type: 'rmcp' });
    return c.json({ ok: true });
  }),
);

app.post(
  '/rmcp/approve',
  can('approve'),
  validateBody(approveConfigSchema),
  asyncHandler(async (c) => {
    const live = await approveDraft(body(c, approveConfigSchema).summary, actor(c));
    audit(
      c,
      'rmcp_approved',
      `RMCP version ${live.version} approved and made live`,
      { type: 'rmcp' },
      'warning',
    );
    return c.json({ live });
  }),
);

app.get(
  '/rmcp/versions/:version',
  can('view'),
  asyncHandler(async (c) => {
    const config = await getVersion(c.req.param('version')!);
    return config ? c.json({ config }) : c.json({ error: 'Version not found' }, 404);
  }),
);

// ── Risk reports ─────────────────────────────────────────────────────────────

const identitySchema = z
  .object({
    method: z.enum(['', 'manual']),
    idType: z.enum(['sa-id', 'passport']),
    idNumber: text(40),
    documentSeen: text(200),
    photoCompared: z.boolean(),
    namesMatch: z.boolean(),
    address: text(400),
    proofOfAddress: text(200),
    notes: text(1000),
  })
  .partial();
const createSchema = z.object({
  subjectId: text(80).min(1),
  subjectKind: kind,
  subjectName: text(200).min(1),
  reason: text(200),
  answers: answers.optional(),
  prefilled: z.array(z.string().max(60)).max(60).optional(),
  carryFrom: text(80).optional(),
  identity: identitySchema.optional(),
});
const patchSchema = z.object({
  step: z.number().int().min(0).max(4).optional(),
  answers: answers.optional(),
  identity: identitySchema.optional(),
  manualBand: z.union([z.literal(''), band]).optional(),
  note: text(4000).optional(),
  relationship: z
    .object({
      purpose: text(1000),
      expectedPayments: text(200),
      expectedValue: text(200),
      sourceOfFunds: text(1000),
      sourceOfWealth: text(1000),
    })
    .partial()
    .optional(),
  entity: z
    .object({
      confirmed: z.boolean(),
      documentType: text(200),
      documentSeenOn: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
      notes: text(1000),
    })
    .partial()
    .optional(),
});
const subjectSchema = z.object({
  name: text(200).min(1),
  aliases: z.array(text(200)).max(10).optional(),
  dob: text(20).optional(),
  idNumber: text(40).optional(),
});
const hitDecision = z.enum(['open', 'cleared', 'confirmed']);
const hitSchema = z.object({ decision: hitDecision, reason: text(1000) });
const mediaSchema = z.object({
  action: z.enum(['run', 'skip', 'manual', 'reset']),
  reason: text(600).optional(),
  subject: z
    .object({
      name: text(200).min(1),
      city: text(120).optional(),
      occupation: text(160).optional(),
    })
    .optional(),
});
const findingSchema = z.object({ decision: z.enum(['', 'relevant', 'dismissed']) });
const approveSchema = z.object({
  note: text(2000).min(1, 'Say why you are satisfied'),
  band: band.optional(),
});
const noteSchema = z.object({ note: text(2000).min(1) });

app.get(
  '/reports',
  can('view'),
  asyncHandler(async (c) => c.json({ reports: await listReports() })),
);

app.post(
  '/reports',
  can('create'),
  validateBody(createSchema),
  asyncHandler(async (c) => {
    const report = await createReport(body(c, createSchema) as never, actor(c));
    audit(c, 'risk_report_started', `Risk report ${report.number} started`, {
      type: 'risk_report',
      id: report.id,
    });
    return c.json({ report }, 201);
  }),
);

/** Start drafts for every rating that expires soon. Safe to call often. */
app.post(
  '/reports/due-reviews',
  can('create'),
  asyncHandler(async (c) => {
    const created = await createDueReviews(actor(c));
    if (created.length) {
      audit(
        c,
        'risk_reviews_started',
        `${created.length} review reports started because ratings are due`,
        { type: 'risk_report' },
      );
    }
    return c.json({ created: created.length });
  }),
);

app.get(
  '/reports/:id',
  can('view'),
  asyncHandler(async (c) => c.json({ report: await getReport(c.req.param('id')!) })),
);

app.patch(
  '/reports/:id',
  can('edit'),
  validateBody(patchSchema),
  asyncHandler(async (c) =>
    c.json({
      report: await updateDraft(c.req.param('id')!, body(c, patchSchema) as never, actor(c)),
    }),
  ),
);

app.delete(
  '/reports/:id',
  can('edit'),
  asyncHandler(async (c) => {
    const report = await deleteDraft(c.req.param('id')!);
    audit(c, 'risk_report_discarded', `Draft risk report ${report.number} discarded`, {
      type: 'risk_report',
      id: report.id,
    });
    return c.json({ ok: true });
  }),
);

app.post(
  '/reports/:id/screening',
  can('edit'),
  validateBody(subjectSchema),
  asyncHandler(async (c) => {
    const result = await runScreening(c.req.param('id')!, body(c, subjectSchema), actor(c));
    audit(c, 'risk_report_screened', `Risk report ${result.report.number} screened`, {
      type: 'risk_report',
      id: result.report.id,
    });
    return c.json(result);
  }),
);

app.post(
  '/reports/:id/hits/:hitId',
  can('edit'),
  validateBody(hitSchema),
  asyncHandler(async (c) => {
    const input = body(c, hitSchema);
    const report = await decideHit(
      c.req.param('id')!,
      c.req.param('hitId')!,
      input.decision,
      input.reason,
      actor(c),
    );
    if (report.status === 'stopped') {
      audit(
        c,
        'sanctions_match_confirmed',
        `Sanctions match confirmed on risk report ${report.number}. Report stopped.`,
        { type: 'risk_report', id: report.id },
        'critical',
      );
      await notifySanctionsMatchConfirmed({
        kind: 'report',
        reportId: report.id,
        number: report.number,
      });
    }
    return c.json({ report });
  }),
);

app.post(
  '/reports/:id/hits/:hitId/reopen',
  can('approve'),
  asyncHandler(async (c) => {
    const report = await reopenStopped(c.req.param('id')!, c.req.param('hitId')!, actor(c));
    audit(
      c,
      'sanctions_decision_reopened',
      `Sanctions decision reopened on risk report ${report.number}`,
      { type: 'risk_report', id: report.id },
      'warning',
    );
    return c.json({ report });
  }),
);

app.post(
  '/reports/:id/adverse-media',
  can('edit'),
  aiUsageLimit({ surface: 'compliance-adverse-media' }),
  validateBody(mediaSchema),
  asyncHandler(async (c) => {
    const input = body(c, mediaSchema);
    const who = actor(c);
    const at = new Date().toISOString();
    const blank = { skipReason: '', ranAt: at, ranBy: who.name, findings: [], error: '' };
    if (input.action === 'run') {
      if (!input.subject) return c.json({ error: 'Say who to search for.' }, 400);
      const media = await runAdverseMedia(input.subject, who.name);
      const report = await saveAdverseMedia(
        c.req.param('id')!,
        media,
        who,
        media.status === 'done'
          ? `Adverse media check run: ${media.findings.length} results`
          : 'Adverse media check could not run',
      );
      return c.json({ report });
    }
    if (input.action !== 'reset' && !input.reason?.trim()) {
      return c.json({ error: 'Give a reason.' }, 400);
    }
    const media =
      input.action === 'skip'
        ? { ...blank, status: 'skipped' as const, skipReason: input.reason ?? '' }
        : input.action === 'manual'
          ? { ...blank, status: 'done' as const, skipReason: `Searched by hand: ${input.reason}` }
          : { ...blank, status: 'not_run' as const, ranAt: '', ranBy: '' };
    const what =
      input.action === 'skip'
        ? `Adverse media check skipped: ${input.reason}`
        : input.action === 'manual'
          ? `Adverse media searched by hand: ${input.reason}`
          : 'Adverse media check reset';
    return c.json({ report: await saveAdverseMedia(c.req.param('id')!, media, who, what) });
  }),
);

app.post(
  '/reports/:id/findings/:findingId',
  can('edit'),
  validateBody(findingSchema),
  asyncHandler(async (c) =>
    c.json({
      report: await decideFinding(
        c.req.param('id')!,
        c.req.param('findingId')!,
        body(c, findingSchema).decision,
        actor(c),
      ),
    }),
  ),
);

app.post(
  '/reports/:id/finalise',
  can('create'),
  asyncHandler(async (c) => {
    const report = await finalise(c.req.param('id')!, actor(c));
    audit(
      c,
      report.status === 'finalised' ? 'risk_report_finalised' : 'risk_report_sent_for_approval',
      `Risk report ${report.number} ${report.status === 'finalised' ? 'finalised' : 'sent for approval'}`,
      { type: 'risk_report', id: report.id },
    );
    if (report.status === 'awaiting_approval') {
      await notifyReportAwaitingApproval(report, actor(c));
    }
    return c.json({ report });
  }),
);

app.post(
  '/reports/:id/approve',
  can('approve'),
  validateBody(approveSchema),
  asyncHandler(async (c) => {
    const report = await approve(c.req.param('id')!, body(c, approveSchema) as never, actor(c));
    audit(
      c,
      'risk_report_approved',
      `Risk report ${report.number} approved`,
      { type: 'risk_report', id: report.id },
      'warning',
    );
    await notifyReportApproved(report, actor(c));
    return c.json({ report });
  }),
);

app.post(
  '/reports/:id/send-back',
  can('approve'),
  validateBody(noteSchema),
  asyncHandler(async (c) => {
    const note = body(c, noteSchema).note;
    const report = await sendBack(c.req.param('id')!, note, actor(c));
    audit(c, 'risk_report_sent_back', `Risk report ${report.number} sent back`, {
      type: 'risk_report',
      id: report.id,
    });
    await notifyReportSentBack(report, note, actor(c));
    return c.json({ report });
  }),
);

// ── The per-person record ────────────────────────────────────────────────────

const subjectPatchSchema = z.object({
  kind,
  purpose: text(1000).optional(),
  expectedPayments: text(200).optional(),
  expectedValue: text(200).optional(),
  closeMonitoring: z.boolean().optional(),
  requirement: z
    .object({
      id: text(60).min(1),
      state: z.object({
        status: z.enum(['done', 'todo', 'waiting', 'expired']),
        evidence: text(1000),
        recordedBy: text(120).default(''),
        recordedAt: text(20).default(''),
      }),
    })
    .optional(),
  ended: z.object({ reason: text(1000).min(1) }).optional(),
});

app.get(
  '/subjects',
  can('view'),
  asyncHandler(async (c) => c.json({ subjects: await listSubjects() })),
);

app.get(
  '/subjects/:id',
  can('view'),
  asyncHandler(async (c) => {
    const subjectKind = kind.safeParse(c.req.query('kind'));
    const record = await getSubject(
      c.req.param('id')!,
      (subjectKind.success ? subjectKind.data : 'individual') as never,
    );
    const reports = (await listReports()).filter((r) => r.subjectId === c.req.param('id')!);
    return c.json({ record, reports });
  }),
);

app.patch(
  '/subjects/:id',
  can('edit'),
  validateBody(subjectPatchSchema),
  asyncHandler(async (c) => {
    const { kind: subjectKind, ...patch } = body(c, subjectPatchSchema);
    if (patch.requirement?.id === 'approve' && !(await hasCapability(c, 'approve'))) {
      return c.json(
        {
          error: 'Only the key individual or compliance officer can approve.',
          code: 'FORBIDDEN_COMPLIANCE',
        },
        403,
      );
    }
    const record = await updateSubject(
      c.req.param('id')!,
      subjectKind as never,
      patch as never,
      actor(c),
    );
    if (patch.ended) {
      // A company or trust carries its own status: keep it in step. An id with
      // no entity behind it (the record was removed) is left alone.
      if (isEntityKind(subjectKind))
        await markEntityEnded(record.subjectId, actor(c)).catch(() => {});
      audit(
        c,
        'relationship_ended',
        'A relationship was declined or ended under FICA s21E',
        { type: 'compliance_subject', id: record.subjectId },
        'warning',
      );
    } else if (patch.requirement) {
      audit(
        c,
        'requirement_recorded',
        `Due diligence requirement “${patch.requirement.id}” recorded`,
        { type: 'compliance_subject', id: record.subjectId },
      );
    }
    return c.json({ record });
  }),
);

// Evidence documents against one requirement. The file goes to private
// storage; the record keeps its entry. No path is ever taken from the caller.

const evidenceFieldsSchema = z.object({
  kind,
  /** "false" leaves a requirement that is still to do as it is. */
  markDone: z.enum(['true', 'false']).default('true'),
});
const isEvidenceFile = (value: unknown): value is File =>
  typeof value === 'object' && value !== null && 'arrayBuffer' in value && 'name' in value;
const approverOnly = (c: Parameters<typeof actor>[0]) =>
  c.json(
    {
      error: 'Only the key individual or compliance officer can approve.',
      code: 'FORBIDDEN_COMPLIANCE',
    },
    403,
  );

app.post(
  '/subjects/:id/requirements/:requirementId/documents',
  can('edit'),
  asyncHandler(async (c) => {
    const requirementId = c.req.param('requirementId')!;
    if (requirementId === 'approve' && !(await hasCapability(c, 'approve'))) return approverOnly(c);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get('file');
    if (!isEvidenceFile(file))
      return c.json({ error: 'Attach the document as the “file” field.' }, 400);
    const fields = evidenceFieldsSchema.safeParse({
      kind: form?.get('kind'),
      markDone: form?.get('markDone') ?? undefined,
    });
    if (!fields.success) return c.json({ error: 'Say whose record this is.' }, 400);
    const { record, document } = await uploadEvidence(
      {
        subjectId: c.req.param('id')!,
        subjectKind: fields.data.kind as never,
        requirementId,
        file,
        markDone: fields.data.markDone === 'true',
      },
      actor(c),
    );
    audit(
      c,
      'evidence_document_attached',
      `Evidence document attached to due diligence requirement “${requirementId}”`,
      { type: 'compliance_subject', id: record.subjectId },
    );
    return c.json({ record, document }, 201);
  }),
);

app.get(
  '/subjects/:id/requirements/:requirementId/documents/:docId/url',
  can('view'),
  asyncHandler(async (c) => {
    const url = await evidenceUrl(
      c.req.param('id')!,
      c.req.param('requirementId')!,
      c.req.param('docId')!,
    );
    audit(
      c,
      'evidence_document_opened',
      `Evidence document for due diligence requirement “${c.req.param('requirementId')!}” opened`,
      { type: 'compliance_subject', id: c.req.param('id')! },
    );
    return c.json({ url });
  }),
);

app.delete(
  '/subjects/:id/requirements/:requirementId/documents/:docId',
  can('edit'),
  asyncHandler(async (c) => {
    const requirementId = c.req.param('requirementId')!;
    if (requirementId === 'approve' && !(await hasCapability(c, 'approve'))) return approverOnly(c);
    const { record } = await removeEvidence(
      c.req.param('id')!,
      requirementId,
      c.req.param('docId')!,
    );
    audit(
      c,
      'evidence_document_removed',
      `Evidence document removed from due diligence requirement “${requirementId}”`,
      { type: 'compliance_subject', id: record.subjectId },
      'warning',
    );
    return c.json({ record });
  }),
);

export default app;
