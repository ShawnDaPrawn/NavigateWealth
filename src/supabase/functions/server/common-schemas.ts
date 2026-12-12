/**
 * Common Validation Schemas
 *
 * Reusable Zod schemas for standard data types used across all modules.
 * These schemas provide consistent validation patterns and can be composed
 * into larger module-specific schemas.
 *
 * Phase 3 - Increment 3.1
 */

import { z } from 'npm:zod@4.6.5';
import {
  EMAIL_REGEX,
  SA_PHONE_REGEX,
  UUID_REGEX,
  ISO_DATE_REGEX,
  URL_REGEX,
  SA_ID_NUMBER_REGEX,
  isValidSAIdNumber,
  sanitizeEmail,
  sanitizePhone,
  normalizeWhitespace,
} from './shared-validation-utils.ts';

// ============================================================================
// PRIMITIVE SCHEMAS
// ============================================================================

/**
 * UUID validation (for IDs in path params and request bodies)
 */
export const UuidSchema = z.string().regex(UUID_REGEX, {
  message: 'Must be a valid UUID',
});

/**
 * Non-empty string with trimming
 */
export const NonEmptyStringSchema = z
  .string()
  .min(1, 'Field is required')
  .transform(normalizeWhitespace);

/**
 * Optional string with trimming
 */
export const OptionalStringSchema = z
  .string()
  .optional()
  .transform((val) => (val ? normalizeWhitespace(val) : val));

/**
 * Positive integer
 */
export const PositiveIntSchema = z.number().int().positive({
  message: 'Must be a positive integer',
});

/**
 * Non-negative integer (includes 0)
 */
export const NonNegativeIntSchema = z.number().int().nonnegative({
  message: 'Must be zero or positive',
});

/**
 * Positive number (allows decimals)
 */
export const PositiveNumberSchema = z.number().positive({
  message: 'Must be a positive number',
});

/**
 * Percentage (0-100)
 */
export const PercentageSchema = z
  .number()
  .min(0, 'Percentage must be at least 0')
  .max(100, 'Percentage cannot exceed 100');

/**
 * Decimal percentage (0-1)
 */
export const DecimalPercentageSchema = z
  .number()
  .min(0, 'Value must be at least 0')
  .max(1, 'Value cannot exceed 1');

// ============================================================================
// DATE & TIME SCHEMAS
// ============================================================================

/**
 * ISO Date string (YYYY-MM-DD)
 */
export const IsoDateSchema = z.string().regex(ISO_DATE_REGEX, {
  message: 'Date must be in YYYY-MM-DD format',
});

/**
 * ISO DateTime string
 */
export const IsoDateTimeSchema = z.string().datetime({
  message: 'Must be a valid ISO 8601 datetime',
});

// ============================================================================
// CONTACT INFORMATION SCHEMAS
// ============================================================================

/**
 * Email with validation and sanitization
 */
export const EmailSchema = z
  .string()
  .min(1, 'Email is required')
  .regex(EMAIL_REGEX, 'Invalid email format')
  .transform(sanitizeEmail);

/**
 * Optional email
 */
export const OptionalEmailSchema = z
  .string()
  .regex(EMAIL_REGEX, 'Invalid email format')
  .transform(sanitizeEmail)
  .optional();

/**
 * Optional South African phone number
 */
export const OptionalSaPhoneSchema = z
  .string()
  .transform(sanitizePhone)
  .refine((val) => !val || SA_PHONE_REGEX.test(val), {
    message: 'Invalid South African phone number',
  })
  .optional();

/**
 * Optional URL
 */
export const OptionalUrlSchema = z.string().regex(URL_REGEX, 'Invalid URL format').optional();

// ============================================================================
// IDENTITY SCHEMAS
// ============================================================================

/**
 * South African ID Number with validation
 */
export const SaIdNumberSchema = z
  .string()
  .regex(SA_ID_NUMBER_REGEX, 'ID number must be 13 digits')
  .refine(isValidSAIdNumber, {
    message: 'Invalid ID number (failed checksum validation)',
  });

/**
 * Optional SA ID Number
 */
export const OptionalSaIdNumberSchema = z
  .string()
  .regex(SA_ID_NUMBER_REGEX, 'ID number must be 13 digits')
  .refine((val) => !val || isValidSAIdNumber(val), {
    message: 'Invalid ID number',
  })
  .optional();

// ============================================================================
// FINANCIAL SCHEMAS
// ============================================================================

// ~10 billion in cents = 100 million in currency

/**
 * Currency amount (in decimal format - for display/input)
 */
export const DecimalCurrencySchema = z
  .number()
  .nonnegative('Amount cannot be negative')
  .max(100000000, 'Amount exceeds maximum value'); // 100 million

/**
 * Optional currency
 */
export const OptionalCurrencySchema = z
  .number()
  .nonnegative('Amount cannot be negative')
  .optional();

// ============================================================================
// PAGINATION & FILTERING SCHEMAS
// ============================================================================

/**
 * Pagination parameters
 */
export const PaginationSchema = z.object({
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().nonnegative().default(0),
});

/**
 * Pagination with optional search
 */
export const SearchPaginationSchema = PaginationSchema.extend({
  search: z.string().optional(),
});

/**
 * Sort order
 */
export const SortOrderSchema = z.enum(['asc', 'desc']).default('asc');

/**
 * Generic sort parameters
 */
export const SortSchema = z.object({
  sortBy: z.string().optional(),
  sortOrder: SortOrderSchema,
});

/**
 * Combined pagination + sort + search
 */
export const ListQuerySchema = PaginationSchema.merge(SortSchema).extend({
  search: z.string().optional(),
});

// ============================================================================
// AUTHENTICATION SCHEMAS
// ============================================================================

/**
 * Simple password (for login - no strength check)
 */
export const LoginPasswordSchema = z.string().min(1, 'Password is required');

// ============================================================================
// STATUS & ENUM SCHEMAS
// ============================================================================

/**
 * Generic active/inactive status
 */
export const ActiveStatusSchema = z.enum(['active', 'inactive']);

/**
 * Generic status with pending
 */
export const StatusSchema = z.enum(['active', 'inactive', 'pending', 'suspended']);

/**
 * FSCA Status
 */
export const FscaStatusSchema = z.enum(['active', 'debarred', 'pending', 'suspended']);

/**
 * Document verification status
 */
export const VerificationStatusSchema = z.enum(['pending', 'verified', 'rejected', 'expired']);

/**
 * Application status
 */
export const ApplicationStatusSchema = z.enum([
  'draft',
  'submitted',
  'in_review',
  'approved',
  'declined',
  'cancelled',
]);

/**
 * Communication channel
 */
export const CommunicationChannelSchema = z.enum(['email', 'sms', 'whatsapp', 'call', 'in_person']);

// ============================================================================
// FILE & UPLOAD SCHEMAS
// ============================================================================

/**
 * File extension whitelist
 */
export const AllowedFileExtensionSchema = z.enum([
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'csv',
]);

// ============================================================================
// LOCATION SCHEMAS
// ============================================================================

/**
 * South African postal code (4 digits)
 */
export const SaPostalCodeSchema = z.string().regex(/^[0-9]{4}$/, {
  message: 'Postal code must be 4 digits',
});

/**
 * South African province
 */
export const SaProvinceSchema = z.enum([
  'Eastern Cape',
  'Free State',
  'Gauteng',
  'KwaZulu-Natal',
  'Limpopo',
  'Mpumalanga',
  'Northern Cape',
  'North West',
  'Western Cape',
]);

/**
 * Address schema
 */
export const AddressSchema = z.object({
  street: NonEmptyStringSchema,
  suburb: OptionalStringSchema,
  city: NonEmptyStringSchema,
  province: SaProvinceSchema.optional(),
  postalCode: SaPostalCodeSchema,
  country: z.string().default('South Africa'),
});

// ============================================================================
// METADATA SCHEMAS
// ============================================================================

/**
 * Created/Updated timestamps
 */
export const TimestampsSchema = z.object({
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

// ============================================================================
// UTILITY SCHEMAS
// ============================================================================

/**
 * Array of UUIDs
 */
export const UuidArraySchema = z.array(UuidSchema);

/**
 * Generic ID parameter (path param)
 */
export const IdParamSchema = z.object({
  id: UuidSchema,
});
