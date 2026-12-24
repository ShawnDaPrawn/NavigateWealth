import { z } from 'npm:zod@4.6.7';
import { REPEAT_FREQUENCIES } from '../../../shared/communication/schedule.ts';

// --- Send Message Schema ---

export const SendMessageSchema = z
  .object({
    channel: z.enum(['email', 'whatsapp', 'sms']).optional().default('email'),
    subject: z.string().min(1, 'Subject is required').max(500),
    content: z.string().min(1, 'Content is required'),
    recipients: z.array(z.string().min(1)).min(1, 'At least one recipient is required'),
    category: z.string().optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional().default('normal'),
    senderName: z.string().optional(),
    sendEmail: z.boolean().optional().default(false),
    recipientEmail: z.string().optional(),
    attachments: z.array(z.any()).optional().default([]),
    // Intentionally NOT `.email()`. The compose form's CC box is free text, and
    // rejecting the whole request over one typo is the exact failure this change
    // exists to remove — the service normalizes the list, drops what it cannot
    // use, and tells the admin which entries were dropped. See
    // email-recipients.ts.
    cc: z.array(z.string()).max(50).optional(),
  })
  .passthrough();

// --- Group Schemas ---

export const GroupFilterConfigSchema = z
  .object({
    productFilters: z
      .array(
        z.object({
          provider: z.string().optional(),
          type: z.string().optional(),
        }),
      )
      .optional(),
    netWorthFilters: z
      .array(
        z.object({
          min: z.number().optional(),
          max: z.number().optional(),
        }),
      )
      .optional(),
    ageFilters: z
      .array(
        z.object({
          min: z.number().optional(),
          max: z.number().optional(),
        }),
      )
      .optional(),
    incomeFilters: z
      .array(
        z.object({
          min: z.number().optional(),
          max: z.number().optional(),
        }),
      )
      .optional(),
    dependantCountFilters: z
      .array(
        z.object({
          min: z.number().optional(),
          max: z.number().optional(),
        }),
      )
      .optional(),
    retirementAgeFilters: z
      .array(
        z.object({
          min: z.number().optional(),
          max: z.number().optional(),
        }),
      )
      .optional(),
    maritalStatusFilters: z.array(z.string()).optional(),
    employmentStatusFilters: z.array(z.string()).optional(),
    genderFilters: z.array(z.string()).optional(),
    countryFilters: z.array(z.string()).optional(),
    occupationFilters: z.array(z.string()).optional(),
    hasAssetsFilter: z.boolean().optional(),
    hasLiabilitiesFilter: z.boolean().optional(),
  })
  .passthrough();

// Defaults belong to creating only. `.partial()` keeps them, so an update schema
// built from one with defaults blanks every field the request leaves out.
const GroupSchema = z
  .object({
    name: z.string().min(1, 'Name is required'),
    description: z.string(),
    color: z.string(),
    clientIds: z.array(z.string()),
    externalContacts: z.array(
      z.object({
        email: z.string().email(),
        name: z.string().optional(),
        source: z.string().optional().default('manual'),
        subscribedAt: z.string().optional(),
      }),
    ),
    filterConfig: GroupFilterConfigSchema.optional(),
  })
  .passthrough();

export const CreateGroupSchema = GroupSchema.extend({
  description: GroupSchema.shape.description.optional().default(''),
  color: GroupSchema.shape.color.optional().default('#6d28d9'),
  clientIds: GroupSchema.shape.clientIds.optional().default([]),
  externalContacts: GroupSchema.shape.externalContacts.optional().default([]),
});

export const UpdateGroupSchema = GroupSchema.partial();

// --- Template Schemas ---

/** An email type's switch and wording. A save sends all of it, the switch only `enabled`. */
export const UpdateTemplateSchema = z
  .object({
    enabled: z.boolean(),
    subject: z.string().trim().min(1, 'The email needs a subject line').max(500),
    title: z.string().max(500),
    subtitle: z.string().max(500),
    greeting: z.string().max(500),
    content: z.string().min(1, 'The email needs a body'),
    buttonLabel: z.string().max(200),
    buttonUrl: z.string().max(2000),
    footerNote: z.string().max(2000),
  })
  .partial();

// --- Email Footer Schema ---

export const EmailFooterSettingsSchema = z
  .object({
    companyName: z.string().max(200).optional(),
    address: z.string().max(500).optional(),
    phone: z.string().max(50).optional(),
    email: z.string().email().optional().or(z.literal('')),
    website: z.string().max(200).optional(),
    disclaimer: z.string().max(2000).optional(),
    logoUrl: z.string().max(500).optional(),
    enabled: z.boolean().optional(),
  })
  .passthrough(); // Allow additional custom fields

// --- Campaign Schemas ---

export const AttachmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  bucket: z.string(),
  type: z.string(),
  size: z.number(),
});

export const CreateCampaignSchema = z
  .object({
    id: z.uuid().optional(),
    subject: z.string().min(1, 'Subject is required'),
    bodyHtml: z.string().min(1, 'Body is required'),
    channel: z.enum(['email', 'whatsapp']).optional().default('email'),
    recipientType: z.enum(['single', 'multiple', 'group']),
    selectedRecipients: z
      .array(
        z
          .object({
            id: z.string(),
            email: z.string().optional(),
            name: z.string().optional(),
          })
          .passthrough(),
      )
      .default([]),
    selectedGroup: z
      .object({
        id: z.string(),
        name: z.string().optional(),
        type: z.string().optional(),
        clientCount: z.number().optional(),
      })
      .passthrough()
      .optional()
      .nullable(),
    selectedGroups: z
      .array(
        z
          .object({
            id: z.string(),
            name: z.string().optional(),
            type: z.string().optional(),
            clientCount: z.number().optional(),
          })
          .passthrough(),
      )
      .max(50, 'Select at most 50 groups')
      .optional()
      .nullable(),
    status: z
      .enum([
        'draft',
        'scheduled',
        'sending',
        'completed',
        'partial',
        'failed',
        'rejected',
        'cancelled',
      ])
      .optional()
      .default('draft'),
    attachments: z.array(AttachmentSchema).optional().default([]),
    scheduling: z
      .object({
        type: z.enum(['immediate', 'scheduled']),
        startDate: z.iso.datetime().optional(),
        isRecurring: z.boolean().optional(),
        recurringFrequency: z.enum(REPEAT_FREQUENCIES).optional(),
        endCondition: z.enum(['never', 'after_occurrences', 'on_date']).optional(),
        endOccurrences: z.number().int().min(1).max(1000).optional(),
        endDate: z.iso.datetime().optional(),
      })
      .default({ type: 'immediate' }),
    createdAt: z.string().optional(),
  })
  .passthrough();
