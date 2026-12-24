/**
 * Requests Module Validation Schemas
 *
 * P1 — Zod validation for requests-routes.ts
 */

import { z } from 'npm:zod@4.6.7';
import { ApprovalOutcome, RequestPriority, TemplateStatus } from './requests-types.ts';

// ============================================================================
// TEMPLATE SCHEMAS
// ============================================================================

// Accept the original lowercase wire values and the service's stored enum values.
export function parseTemplateStatus(value: unknown): TemplateStatus | undefined {
  return Object.values(TemplateStatus).find(
    (status) => value === status || value === status.toLowerCase(),
  );
}

// Persist one spelling so an urgent request cannot fall back to Medium on reload.
const RequestPrioritySchema = z.preprocess(
  (value) =>
    Object.values(RequestPriority).find(
      (priority) => value === priority || value === priority.toLowerCase(),
    ),
  z.enum(RequestPriority),
);
export const StoredRequestPrioritySchema = RequestPrioritySchema.catch(RequestPriority.MEDIUM);

export const CreateRequestTemplateSchema = z
  .object({
    name: z.string().min(1, 'Template name is required').max(200),
    description: z.string().max(2000).optional(),
    category: z.string().max(100).optional(),
    lifecycleStages: z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().min(1),
          order: z.number().int().nonnegative().optional(),
          requiresComplianceApproval: z.boolean().optional(),
          requiresSignOff: z.boolean().optional(),
        }),
      )
      .optional(),
    fields: z
      .array(
        z.object({
          id: z.string().min(1),
          label: z.string().min(1),
          type: z.string().min(1),
          required: z.boolean().optional(),
          options: z.array(z.string()).optional(),
        }),
      )
      .optional(),
    defaultAssignees: z.array(z.string()).optional(),
    defaultPriority: RequestPrioritySchema.optional(),
    status: z.preprocess(parseTemplateStatus, z.enum(TemplateStatus)).optional(),
  })
  .passthrough();

export const UpdateRequestTemplateSchema = CreateRequestTemplateSchema.partial();

// ============================================================================
// REQUEST SCHEMAS
// ============================================================================

export const CreateRequestSchema = z.object({
  templateId: z.string().min(1, 'Template ID is required'),
  clientId: z.string().min(1, 'Client ID is required'),
  clientName: z.string().max(200).optional(),
  requestDetails: z.record(z.string(), z.unknown()).optional().default({}),
  assignees: z.array(z.string()).optional(),
  priority: RequestPrioritySchema.optional(),
});

export const UpdateRequestSchema = z
  .object({
    status: z.string().max(50).optional(),
    requestDetails: z.record(z.string(), z.unknown()).optional(),
    assignees: z.array(z.string()).optional(),
    priority: RequestPrioritySchema.optional(),
    notes: z.string().max(5000).optional(),
    complianceApproval: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

// ============================================================================
// LIFECYCLE SCHEMAS
// ============================================================================

export const MoveLifecycleSchema = z.object({
  targetStageId: z.string().min(1, 'Target stage ID is required'),
  notes: z.string().max(2000).optional(),
});

// ============================================================================
// COMPLIANCE SCHEMAS
// ============================================================================

const wireOutcome = z.enum(['approved', 'rejected', 'deferred']);
const signOffOutcomes = {
  approved: ApprovalOutcome.APPROVED,
  rejected: ApprovalOutcome.REJECTED,
  deferred: ApprovalOutcome.PENDING,
};

export const ComplianceSignOffSchema = z.object({
  outcome: wireOutcome.transform((value) => signOffOutcomes[value]),
  deficiencies: z.array(z.string()).optional(),
  notes: z.string().max(2000).optional(),
});

const DeficiencySchema = z.object({
  id: z.string(),
  description: z.string(),
  requiresDocument: z.boolean(),
  requiresComment: z.boolean(),
  createdBy: z.string(),
  createdAt: z.string(),
  resolvedAt: z.string().optional(),
  resolvedBy: z.string().optional(),
  remedialDocumentIds: z.array(z.string()).default([]),
  remedialComment: z.string().optional(),
});

// The old route audited even lowercase 'approved' as rejected. Read the record
// without losing client data, but require fresh approval before finalisation.
const legacyOutcome = wireOutcome.transform((value) =>
  value === 'rejected' ? ApprovalOutcome.REJECTED : ApprovalOutcome.PENDING,
);

export const StoredComplianceSignOffSchema = z
  .object({
    required: z.boolean().default(false),
    outcome: z.enum(ApprovalOutcome).or(legacyOutcome).optional(),
    approvedBy: z.string().optional(),
    approvedAt: z.string().optional(),
    deficiencies: z.array(DeficiencySchema).default([]),
  })
  .default({ required: false, deficiencies: [] });
