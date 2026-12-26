/**
 * Contact Form & Quote Request Validation Schemas
 *
 * P1 — Zod validation for public-facing endpoints.
 * These endpoints have NO auth — validation is the primary defence.
 */

import { z } from 'npm:zod@4.6.7';
import {
  validBirthDate,
  validRetirementAges,
  BIRTH_DATE_HINT,
  RETIREMENT_AGE_HINT,
} from '../../../shared/quotes/ages.ts';

export const ContactFormSubmitSchema = z.object({
  firstName: z
    .string()
    .min(1, 'First name is required')
    .max(100)
    .transform((v) => v.trim()),
  lastName: z
    .string()
    .min(1, 'Last name is required')
    .max(100)
    .transform((v) => v.trim()),
  email: z
    .string()
    .email('Invalid email address format')
    .transform((v) => v.trim().toLowerCase()),
  phone: z
    .string()
    .min(1, 'Phone number is required')
    .max(30)
    .refine((val) => /^[\d\s\-+()]{7,}$/.test(val), 'Phone number must contain at least 7 digits'),
  service: z.string().max(200).optional().default(''),
  message: z.string().max(5000).optional().default(''),
  clientType: z.string().max(50).optional().default(''),
  // Honeypot field — should be empty. Checked in the route handler (silent reject).
  website: z.string().max(500).optional().default(''),
});

// Preserve the other verticals and older flat forms. Validate the structured
// sections when present, using the same dates and ages as both wizards.
const member = z.object({
  dob: z
    .string()
    .nullish()
    .refine((value) => !value || validBirthDate(value), BIRTH_DATE_HINT),
});
const medicalMembers = z.object({
  main: member.nullish(),
  spouse: member.nullish(),
  children: z.array(member).nullish(),
});
const retirementTimeline = z
  .object({ current_age: z.unknown(), planned_retirement_age: z.unknown() })
  .refine((t) => validRetirementAges(t.current_age, t.planned_retirement_age), RETIREMENT_AGE_HINT);

const quoteDetails = z.record(z.string(), z.unknown()).superRefine((details, ctx) => {
  if (
    details.vertical === 'MedicalAid' &&
    details.members != null &&
    !medicalMembers.safeParse(details.members).success
  ) {
    ctx.addIssue({ code: 'custom', message: BIRTH_DATE_HINT, path: ['members'] });
  }
  if (
    details.vertical === 'Retirement' &&
    details.timeline != null &&
    !retirementTimeline.safeParse(details.timeline).success
  ) {
    ctx.addIssue({ code: 'custom', message: RETIREMENT_AGE_HINT, path: ['timeline'] });
  }
});

export const QuoteRequestSubmitSchema = z.object({
  firstName: z
    .string()
    .min(1, 'First name is required')
    .max(100)
    .transform((v) => v.trim()),
  lastName: z
    .string()
    .min(1, 'Last name is required')
    .max(100)
    .transform((v) => v.trim()),
  email: z
    .string()
    .email('Invalid email address format')
    .transform((v) => v.trim().toLowerCase()),
  phone: z
    .string()
    .min(1, 'Phone number is required')
    .max(30)
    .refine((val) => /^[\d\s\-+()]{7,}$/.test(val), 'Phone number must contain at least 7 digits'),
  productName: z.string().max(200).optional().default(''),
  coverage: z.number().nonnegative().optional().default(0),
  preferredProvider: z.string().max(200).optional().default(''),
  /** Two-stage flow: 'initial' from gateway, 'full' from product page */
  stage: z.enum(['initial', 'full']).optional().default('initial'),
  /** Service slug (e.g. 'risk-management') */
  service: z.string().max(100).optional().default(''),
  /** Submission ID from the initial gateway submission (links full → initial) */
  parentSubmissionId: z.string().max(200).optional().default(''),
  /** Product-specific form data — free-form key-value pairs */
  productDetails: quoteDetails.optional().default({}),
  // Honeypot field — should be empty. Checked in the route handler (silent reject).
  website: z.string().max(500).optional().default(''),
});
