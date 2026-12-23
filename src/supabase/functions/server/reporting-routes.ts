/**
 * Reporting Module - Routes
 * Fresh file moved to root to fix bundling issues
 */

import { Hono } from 'npm:hono';
import { requireAdmin } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { corsResponseHeaders } from './cors-origin.ts';
import { ReportingService } from './reporting-service.ts';
import { z } from 'npm:zod@4.6.5';
import { validateBody, validateQuery, body, query } from './validate.ts';
import { getBookInsights } from './book-insights-service.ts';
import {
  REPORT_CATEGORIES,
  REPORT_DATA_SOURCES,
} from './repositories/report-definitions-repository.ts';
import {
  createReportDefinition,
  deleteReportDefinition,
  listReportDefinitions,
} from './reporting-definitions-service.ts';
import {
  generateClientOverviewPDF,
  type ClientOverviewReportData,
} from './client-overview-pdf-service.ts';

const app = new Hono();
const log = createModuleLogger('reporting');
const service = new ReportingService();

// Root handlers
app.get('/', (c) => c.json({ service: 'reporting', status: 'active' }));

/**
 * GET /reporting/dashboard
 * Get high-level reporting dashboard stats
 */
app.get(
  '/dashboard',
  requireAdmin,
  asyncHandler(async (c) => {
    const stats = await service.getDashboardReport();
    return c.json(stats);
  }),
);

// ============================================================================
// BOOK INSIGHTS (Reporting › Book insights)
// ============================================================================

const BookInsightsQuerySchema = z.object({
  scope: z.enum(['all', 'clients', 'applicants']).default('all'),
});

/**
 * GET /reporting/book-insights?scope=all|clients|applicants
 *
 * The book in figures: assets under management, cover and premiums, in total
 * and broken down by every demographic dimension, with the daily history.
 * Vasco's book figures come from the same calculation.
 */
app.get(
  '/book-insights',
  requireAdmin,
  validateQuery(BookInsightsQuerySchema),
  asyncHandler(async (c) => {
    const { scope } = query(c, BookInsightsQuerySchema);
    return c.json(await getBookInsights(scope));
  }),
);

// ============================================================================
// SAVED CUSTOM REPORTS (Reporting › New report)
// ============================================================================

const CreateReportDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.enum(REPORT_CATEGORIES),
  dataSource: z.enum(REPORT_DATA_SOURCES),
  columns: z.array(z.string().trim().min(1).max(120)).min(1).max(80),
  format: z.literal('xlsx').default('xlsx'),
});

/** GET /reporting/definitions — the saved custom reports. */
app.get(
  '/definitions',
  requireAdmin,
  asyncHandler(async (c) => {
    const definitions = await listReportDefinitions();
    return c.json({ data: definitions });
  }),
);

/** POST /reporting/definitions — save a custom report. */
app.post(
  '/definitions',
  requireAdmin,
  validateBody(CreateReportDefinitionSchema),
  asyncHandler(async (c) => {
    const input = body(c, CreateReportDefinitionSchema);
    const definition = await createReportDefinition(input, c.get('userId') as string);
    log.info('Report definition saved', { id: definition.id, dataSource: definition.dataSource });
    return c.json({ data: definition }, 201);
  }),
);

/** DELETE /reporting/definitions/:id — remove a saved custom report. */
app.delete(
  '/definitions/:id',
  requireAdmin,
  asyncHandler(async (c) => {
    const removed = await deleteReportDefinition(c.req.param('id')!);
    if (!removed) return c.json({ error: 'Report not found' }, 404);
    return c.json({ success: true });
  }),
);

/**
 * GET /reporting/clients
 * Get client-related reporting
 */
app.get(
  '/clients',
  requireAdmin,
  asyncHandler(async (c) => {
    const data = await service.getClientDemographicsReport();
    return c.json(data);
  }),
);

/**
 * GET /reporting/clients/personal-list
 * Export all personal client profiles as flat JSON rows for spreadsheet download
 */
app.get(
  '/clients/personal-list',
  requireAdmin,
  asyncHandler(async (c) => {
    log.info('Generating personal clients export');
    if (c.req.query('startDate') || c.req.query('endDate')) {
      return c.json({ error: 'This snapshot report does not support a date range.' }, 400);
    }
    const rows = await service.getPersonalClientsExport();
    return c.json({ rows, count: rows.length, generatedAt: new Date().toISOString() });
  }),
);

/**
 * GET /reporting/clients/applications-pipeline
 * Export all applications as flat JSON rows for spreadsheet download
 */
app.get(
  '/clients/applications-pipeline',
  requireAdmin,
  asyncHandler(async (c) => {
    log.info('Generating applications pipeline export');
    const startDate = c.req.query('startDate') || undefined;
    const endDate = c.req.query('endDate') || undefined;
    const dateRange = startDate || endDate ? { startDate, endDate } : undefined;
    const rows = await service.getApplicationsPipelineExport(dateRange);
    return c.json({ rows, count: rows.length, generatedAt: new Date().toISOString() });
  }),
);

/**
 * GET /reporting/clients/fna-completion
 * Export all FNAs as flat JSON rows for spreadsheet download
 */
app.get(
  '/clients/fna-completion',
  requireAdmin,
  asyncHandler(async (c) => {
    log.info('Generating FNA completion export');
    const startDate = c.req.query('startDate') || undefined;
    const endDate = c.req.query('endDate') || undefined;
    const dateRange = startDate || endDate ? { startDate, endDate } : undefined;
    const rows = await service.getFNACompletionExport(dateRange);
    return c.json({ rows, count: rows.length, generatedAt: new Date().toISOString() });
  }),
);

/**
 * GET /reporting/clients/compliance-audit
 * Export POPIA/FAIS compliance audit as flat JSON rows for spreadsheet download
 */
app.get(
  '/clients/compliance-audit',
  requireAdmin,
  asyncHandler(async (c) => {
    log.info('Generating POPIA/FAIS compliance audit export');
    if (c.req.query('startDate') || c.req.query('endDate')) {
      return c.json({ error: 'This snapshot report does not support a date range.' }, 400);
    }
    const rows = await service.getComplianceAuditExport();
    return c.json({ rows, count: rows.length, generatedAt: new Date().toISOString() });
  }),
);

/**
 * GET /reporting/clients/lifecycle-audit
 * Export client lifecycle audit as flat JSON rows for spreadsheet download.
 * Cross-references profile and security KV entries to surface inconsistencies.
 */
app.get(
  '/clients/lifecycle-audit',
  requireAdmin,
  asyncHandler(async (c) => {
    log.info('Generating client lifecycle audit export');
    if (c.req.query('startDate') || c.req.query('endDate')) {
      return c.json({ error: 'This snapshot report does not support a date range.' }, 400);
    }
    const rows = await service.getClientLifecycleAuditExport();
    return c.json({ rows, count: rows.length, generatedAt: new Date().toISOString() });
  }),
);

/**
 * POST /reporting/client-overview-pdf
 * Generate a branded PDF report for a single client's overview.
 * Accepts pre-computed report data and returns a PDF binary.
 */
app.post(
  '/client-overview-pdf',
  requireAdmin,
  asyncHandler(async (c) => {
    log.info('Generating client overview PDF');
    const body = await c.req.json<ClientOverviewReportData>();

    if (!body?.client?.firstName || !body?.client?.lastName) {
      return c.json({ success: false, error: 'Missing required client data' }, 400);
    }

    const pdfBytes = await generateClientOverviewPDF(body);

    const fileName = `Navigate_Wealth_Report_${body.client.lastName}_${body.client.firstName}_${new Date().toISOString().slice(0, 10)}.pdf`;

    return new Response(pdfBytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': String(pdfBytes.byteLength),
        // Allow-list, not '*' — this PDF is a named client's financial
        // overview. See cors-origin.ts.
        ...corsResponseHeaders(c.req.header('origin')),
        'Access-Control-Expose-Headers': 'Content-Disposition',
      },
    });
  }),
);

export default app;
