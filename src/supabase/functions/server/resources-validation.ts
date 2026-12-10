/**
 * Resources Module Validation Schemas
 *
 * P1 — Zod validation for resources-routes.ts
 */

import { z } from 'npm:zod@4.6.5';

export const CreateResourceSchema = z
  .object({
    title: z.string().min(1, 'Resource title is required').max(300),
    type: z.string().max(100).optional(),
    category: z.string().max(100).optional(),
    description: z.string().max(5000).optional(),
    url: z.string().max(1000).optional(),
    content: z.string().optional(),
    status: z.enum(['draft', 'published', 'archived']).optional().default('draft'),
    tags: z.array(z.string().max(50)).max(20).optional(),
  })
  .passthrough();

export const UpdateResourceSchema = CreateResourceSchema.partial();

/** The id of a calculator in src/shared/calculators/catalogue.ts. */
export const CalculatorIdSchema = z.string().regex(/^[a-z0-9-]{1,60}$/, 'Unknown calculator');

/**
 * A saved calculator scenario: the inputs an adviser modelled for a client.
 * Results are not stored; they are recalculated from the inputs when opened.
 */
export const CalculatorScenarioSchema = z.object({
  clientId: z.string().min(1, 'Client ID is required').max(100),
  name: z.string().trim().min(1, 'Scenario name is required').max(200),
  inputs: z.record(z.string().max(60), z.union([z.number(), z.string().max(200), z.boolean()])),
});

export const UpsertLegalDocumentDraftSchema = z.object({
  versionNumber: z.string().min(1, 'Version number is required').max(50),
  effectiveDate: z.string().max(100).nullable().optional(),
  changeSummary: z.string().max(2000).nullable().optional(),
  sourceHtml: z.string().max(250_000, 'Legal document content is too large'),
  pdfConfig: z
    .object({
      pageSize: z.enum(['A4', 'A3']).default('A4'),
      orientation: z.enum(['portrait', 'landscape']).default('portrait'),
    })
    .optional(),
});
