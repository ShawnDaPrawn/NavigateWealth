/**
 * Statements read by AI, into the Inbox (design PM-Inbox and PM-Review).
 * ======================================================================
 *
 *   POST /statements                — upload one statement PDF for a provider
 *                                     and product; AI reads it and the result
 *                                     waits in the Inbox as a sync run
 *   GET  /statements/:runId/file    — a short-lived link to the statement
 *
 * The statement becomes a sync run with one row, built by the same
 * `buildSyncRun` a spreadsheet goes through: the policy is matched by the
 * policy number read from the statement, values are checked against the
 * product structure and compared with the policy. So the Inbox reviews it the
 * same way, and "Accept" publishes it through `/sync-runs/:runId/publish`. A
 * statement is never published on its own, whatever the mapping's
 * auto-publish setting says: AI read it, so a person decides.
 *
 * @module server/integrations-statement-routes
 */
import { Hono } from 'npm:hono';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { requireAdmin } from './auth-mw.ts';
import { aiUsageLimit } from './ai-usage-limit.ts';
import { providers } from './repositories/portal-automation-repository.ts';
import { integrationConfigs, syncRuns } from './repositories/integration-book-repository.ts';
import { getSchemaForCategory } from './integrations-field-utils.ts';
import { normaliseSettings, getDefaultIntegrationSettings } from './integrations-config-utils.ts';
import { buildSyncRun } from './integrations-sync-engine.ts';
import {
  POLICY_CATEGORY_LABELS,
  createPolicyDocumentSignedUrl,
  storeStatementPdf,
} from './integrations-document-storage.ts';
import {
  LOW_CONFIDENCE,
  MAX_STATEMENT_BYTES,
  fundField,
  readStatement,
  readableFields,
} from './integrations-statement-reading.ts';
import { fundHoldingsFrom } from './integrations-statement-funds.ts';
import { listLibraryFundNames, type LibraryFundName } from './fund-library-names.ts';
import type { IntegrationSyncRun, StatementRecord } from './integrations-core-types.ts';

const app = new Hono();
const log = createModuleLogger('integrations-statements');

const isUploadedFile = (value: unknown): value is File =>
  value instanceof File ||
  (typeof value === 'object' &&
    value !== null &&
    typeof (value as File).arrayBuffer === 'function' &&
    typeof (value as File).name === 'string' &&
    typeof (value as File).size === 'number');

/** A PDF starts with `%PDF-`, whatever its name or stated type. */
const isPdf = (bytes: Uint8Array) =>
  bytes.length > 5 &&
  bytes[0] === 0x25 &&
  bytes[1] === 0x50 &&
  bytes[2] === 0x44 &&
  bytes[3] === 0x46 &&
  bytes[4] === 0x2d;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

app.post('/statements', requireAdmin, aiUsageLimit({ surface: 'statement-reading' }), async (c) => {
  let body: Record<string, string | File>;
  try {
    body = await c.req.parseBody();
  } catch {
    return c.json({ error: 'Send the statement as multipart/form-data' }, 400);
  }
  const file = body['file'];
  const providerId = typeof body['providerId'] === 'string' ? body['providerId'] : '';
  const categoryId = typeof body['categoryId'] === 'string' ? body['categoryId'] : '';
  if (!isUploadedFile(file)) return c.json({ error: 'Choose a statement to upload' }, 400);
  if (!providerId || !categoryId) {
    return c.json({ error: 'Say whose statement it is: the provider and the product' }, 400);
  }
  if (file.size > MAX_STATEMENT_BYTES) {
    return c.json({ error: 'The statement is larger than 20 MB' }, 400);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return c.json({ error: 'A statement has to be a PDF' }, 400);

  const provider = await providers.get(providerId);
  if (!provider) return c.json({ error: 'That provider no longer exists' }, 400);
  if (!(provider.categoryIds ?? []).includes(categoryId)) {
    return c.json({ error: `${provider.name} does not offer that product` }, 400);
  }

  const schema = await getSchemaForCategory(categoryId);
  const fields = readableFields(schema.fields || []);
  const fundTable = fundField(schema.fields || []);
  let libraryFunds: LibraryFundName[] = [];
  if (fundTable) {
    try {
      libraryFunds = await listLibraryFundNames();
    } catch (error) {
      // The funds are still read, kept by their printed names.
      log.warn('Fund library not read for a statement', { error: getErrMsg(error) });
    }
  }
  const config = await integrationConfigs.get(`${providerId}:${categoryId}`);
  const labelsByField: Record<string, string[]> = {};
  for (const binding of config?.fieldBindings ?? []) {
    const labels = (binding.portalLabels ?? []).filter((label) => label.trim());
    if (binding.targetFieldId && labels.length > 0) labelsByField[binding.targetFieldId] = labels;
  }

  const productLabel = POLICY_CATEGORY_LABELS[categoryId] ?? categoryId;
  let read;
  try {
    read = await readStatement({
      pdfBase64: toBase64(bytes),
      fileName: 'statement.pdf',
      providerName: provider.name,
      productLabel,
      fields: schema.fields || [],
      labelsByField,
      libraryFunds,
    });
  } catch (error) {
    log.warn('Statement could not be read', { providerId, categoryId, error: getErrMsg(error) });
    return c.json({ error: 'The statement could not be read. Try again in a minute.' }, 502);
  }

  const fieldById = new Map(fields.map((field) => [field.id, field]));
  const rawRow: Record<string, unknown> = Object.fromEntries(
    read.readings.map((r) => [r.fieldId, r.value]),
  );
  const fieldMapping: Record<string, string> = Object.fromEntries(
    read.readings.map((r) => [r.fieldId, r.fieldId]),
  );
  const held = read.held.map((r) => ({
    fieldId: r.fieldId,
    fieldName: fieldById.get(r.fieldId)?.name ?? r.fieldId,
    value: r.value,
    page: r.page,
    confidence: r.confidence,
  }));
  let fundsHeld = false;
  if (fundTable && read.funds.length > 0) {
    // Half a list of funds would misstate the policy: one unsure fund holds
    // back the whole table.
    const leastSure = Math.min(...read.funds.map((fund) => fund.confidence));
    if (leastSure >= LOW_CONFIDENCE) {
      rawRow[fundTable.id] = fundHoldingsFrom(read.funds, read.statementDate);
      fieldMapping[fundTable.id] = fundTable.id;
    } else {
      fundsHeld = true;
      held.push({
        fieldId: fundTable.id,
        fieldName: fundTable.name ?? fundTable.id,
        value: `${read.funds.length} ${read.funds.length === 1 ? 'fund' : 'funds'}`,
        page: read.funds.find((fund) => fund.confidence === leastSure)?.page ?? null,
        confidence: leastSure,
      });
    }
  }
  const run = await buildSyncRun({
    provider,
    providerId,
    categoryId,
    fileName: file.name,
    rawRows: [rawRow],
    fieldMapping,
    fieldBindings: [],
    // Never published on its own: AI read it, so a person decides.
    settings: {
      ...normaliseSettings(config?.settings ?? getDefaultIntegrationSettings()),
      autoPublish: false,
    },
    ignoreBlankValues: true,
  });

  const storageKey = `statements/${providerId}/${run.id}.pdf`;
  try {
    await storeStatementPdf(storageKey, bytes.buffer as ArrayBuffer);
  } catch (error) {
    log.warn('Statement PDF not stored', { runId: run.id, error: getErrMsg(error) });
    return c.json({ error: 'The statement could not be stored. Try again.' }, 500);
  }

  const statement: StatementRecord = {
    storageKey,
    statementDate: read.statementDate,
    model: read.model,
    readings: Object.fromEntries(
      read.readings.map((r) => [r.fieldId, { page: r.page, confidence: r.confidence }]),
    ),
    held,
    ...(fundTable ? { funds: read.funds, fundsHeld } : {}),
  };
  const saved: IntegrationSyncRun = { ...run, source: 'statement', statement };
  await syncRuns.put(saved.id, saved);
  return c.json({ success: true, runId: saved.id });
});

app.get('/statements/:runId/file', requireAdmin, async (c) => {
  const run = await syncRuns.get(c.req.param('runId')!);
  if (!run?.statement?.storageKey) return c.json({ error: 'No statement is kept for this' }, 404);
  const url = await createPolicyDocumentSignedUrl(run.statement.storageKey, 300);
  if (!url) return c.json({ error: 'The statement could not be opened' }, 500);
  return c.json({ success: true, url });
});

export default app;
