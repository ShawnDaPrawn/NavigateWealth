/**
 * Personnel Validation - Enhanced
 *
 * Extended personnel validation with comprehensive schemas.
 * This file extends the basic personnel-validation.ts from Phase 1.
 *
 * Phase 3 - Increment 3.3
 */

import { z } from 'npm:zod@4.6.7';
import {
  UuidSchema,
  EmailSchema,
  NonEmptyStringSchema,
  OptionalStringSchema,
  OptionalSaPhoneSchema,
  SaIdNumberSchema,
  IsoDateSchema,
  DecimalPercentageSchema,
} from './common-schemas.ts';

// ============================================================================
// IDENTITY (staff screening, FIC Directive 8)
// ============================================================================
// A person has a South African ID or a passport; either may be empty, and an
// empty string clears a value that was saved before.

const StaffIdNumberSchema = z
  .string()
  .trim()
  .pipe(z.union([z.literal(''), SaIdNumberSchema]));

const StaffPassportNumberSchema = z
  .string()
  .trim()
  .max(30, 'Passport number cannot exceed 30 characters')
  .regex(
    /^[A-Za-z0-9 -]*$/,
    'Passport number can only contain letters, digits, spaces and hyphens',
  );

/** A real calendar date that is not in the future. */
function isPastCalendarDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false;
  return date.getTime() <= Date.now();
}

const StaffDateOfBirthSchema = z
  .string()
  .trim()
  .pipe(
    z.union([
      z.literal(''),
      IsoDateSchema.refine(isPastCalendarDate, {
        message: 'Date of birth must be a real date that is not in the future',
      }),
    ]),
  );

const StaffNationalitySchema = z.string().trim().max(80, 'Nationality cannot exceed 80 characters');

// ============================================================================
// ENUMS
// ============================================================================

/**
 * Personnel Roles
 */
export const PersonnelRoleSchema = z.enum([
  'super_admin',
  'admin',
  'adviser',
  'paraplanner',
  'compliance',
  'viewer',
]);

/**
 * Personnel Status
 */
export const PersonnelStatusSchema = z.enum(['active', 'suspended', 'pending', 'inactive']);

/**
 * FSCA Status
 */
export const FSCAStatusSchema = z.enum([
  'active',
  'debarred',
  'pending',
  'suspended',
  'not_applicable',
]);

/**
 * Department
 */
export const DepartmentSchema = z.enum([
  'operations',
  'compliance',
  'sales',
  'support',
  'management',
  'finance',
]);

// ============================================================================
// FULL PERSONNEL SCHEMAS
// ============================================================================

/**
 * Complete Personnel Schema
 */
export const CompletePersonnelSchema = z.object({
  // Basic Information
  id: UuidSchema.optional(), // For updates
  firstName: NonEmptyStringSchema,
  lastName: NonEmptyStringSchema,
  email: EmailSchema,
  phone: OptionalSaPhoneSchema,

  // Role & Status
  role: PersonnelRoleSchema,
  status: PersonnelStatusSchema.default('active'),
  department: DepartmentSchema.optional(),

  // Professional details (Personnel › Profile)
  jobTitle: z.string().trim().max(120).optional(),
  // null clears the reporting line ("None").
  managerId: z.string().trim().min(1).max(128).nullable().optional(),

  // Financial
  commissionSplit: DecimalPercentageSchema.optional(),
  commissionEntity: z.enum(['personal', 'company']).optional(),

  // Regulatory
  fscaNumber: OptionalStringSchema,
  fscaStatus: FSCAStatusSchema.optional(),
  qualifications: z
    .object({
      re5: z.boolean(),
      cfp: z.boolean(),
      cob: z.boolean(),
      other: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
    })
    .optional(),

  // Personal
  dateOfBirth: StaffDateOfBirthSchema.optional(),
  idNumber: StaffIdNumberSchema.optional(),
  passportNumber: StaffPassportNumberSchema.optional(),
  nationality: StaffNationalitySchema.optional(),

  // Employment
  startDate: IsoDateSchema.optional(),
  endDate: IsoDateSchema.optional(),

  // Metadata
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
  createdBy: UuidSchema.optional(),
  updatedBy: UuidSchema.optional(),
});

/**
 * Create Personnel Schema
 */
export const CreatePersonnelSchema = CompletePersonnelSchema.omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

/**
 * Update Personnel Schema
 *
 * `status` is re-declared without its create-time default: `.partial()` keeps
 * defaults, so every profile edit used to write `status: 'active'` and quietly
 * lift a suspension from the staff record.
 */
export const UpdatePersonnelSchema = CompletePersonnelSchema.partial()
  .extend({ status: PersonnelStatusSchema.optional() })
  .refine(
    (data) => {
      // Must have at least one update field
      const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = data;
      return Object.keys(rest).length > 0;
    },
    {
      message: 'At least one field must be provided for update',
    },
  );

/**
 * Personnel Query/Filter Schema
 */
export const PersonnelQuerySchema = z.object({
  role: PersonnelRoleSchema.optional(),
  status: PersonnelStatusSchema.optional(),
  department: DepartmentSchema.optional(),
  fscaStatus: FSCAStatusSchema.optional(),
  search: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
});

/**
 * Personnel ID Parameter
 */
export const PersonnelIdParamSchema = z.object({
  id: UuidSchema,
});

// ============================================================================
// TYPE EXPORTS
// ============================================================================

export type PersonnelRole = z.infer<typeof PersonnelRoleSchema>;
export type PersonnelStatus = z.infer<typeof PersonnelStatusSchema>;
export type FSCAStatus = z.infer<typeof FSCAStatusSchema>;
export type Department = z.infer<typeof DepartmentSchema>;
export type CompletePersonnel = z.infer<typeof CompletePersonnelSchema>;
export type CreatePersonnel = z.infer<typeof CreatePersonnelSchema>;
export type UpdatePersonnel = z.infer<typeof UpdatePersonnelSchema>;
export type PersonnelQuery = z.infer<typeof PersonnelQuerySchema>;
