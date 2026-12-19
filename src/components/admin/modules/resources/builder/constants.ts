/**
 * Form Builder Constants
 *
 * Form status configuration and validation rule config. The starter
 * templates went on 2026-12-19: a new form starts on an empty page.
 * Guidelines §5.3 — Centralised typed constants.
 */

// ============================================================================
// FORM STATUS — Lifecycle management (Phase 1)
// ============================================================================

export type FormStatus = 'draft' | 'published' | 'archived';

export const FORM_STATUS_CONFIG: Record<
  FormStatus,
  { label: string; badgeClass: string; dotClass: string; description: string }
> = {
  draft: {
    label: 'Draft',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    description: 'Work in progress — not visible to clients',
  },
  published: {
    label: 'Published',
    badgeClass: 'bg-green-100 text-green-800 border-green-200',
    dotClass: 'bg-green-500',
    description: 'Active and available for use',
  },
  archived: {
    label: 'Archived',
    badgeClass: 'bg-gray-100 text-gray-600 border-gray-200',
    dotClass: 'bg-gray-400',
    description: 'No longer in active use',
  },
} as const;

// ============================================================================
// VALIDATION RULE TYPES — Phase 2
// ============================================================================

export type ValidationRuleType =
  | 'required'
  | 'min_length'
  | 'max_length'
  | 'min_value'
  | 'max_value'
  | 'pattern'
  | 'email'
  | 'phone'
  | 'id_number';

export interface ValidationRule {
  type: ValidationRuleType;
  value?: string | number;
  message: string;
}

export const VALIDATION_RULE_PRESETS: Record<string, { label: string; rules: ValidationRule[] }> = {
  sa_id: {
    label: 'SA ID Number',
    rules: [
      { type: 'required', message: 'ID number is required' },
      { type: 'pattern', value: '^\\d{13}$', message: 'Must be a valid 13-digit SA ID number' },
    ],
  },
  email: {
    label: 'Email Address',
    rules: [
      { type: 'required', message: 'Email is required' },
      { type: 'email', message: 'Must be a valid email address' },
    ],
  },
  phone: {
    label: 'Phone Number',
    rules: [
      { type: 'required', message: 'Phone number is required' },
      { type: 'phone', message: 'Must be a valid phone number' },
    ],
  },
  currency: {
    label: 'Currency Amount',
    rules: [
      { type: 'required', message: 'Amount is required' },
      { type: 'min_value', value: 0, message: 'Amount must be positive' },
    ],
  },
  percentage: {
    label: 'Percentage',
    rules: [
      { type: 'min_value', value: 0, message: 'Must be at least 0%' },
      { type: 'max_value', value: 100, message: 'Must be at most 100%' },
    ],
  },
} as const;

// ============================================================================
// CONDITIONAL LOGIC — Phase 2
// ============================================================================

export type ConditionOperator =
  'equals' | 'not_equals' | 'contains' | 'not_empty' | 'is_empty' | 'greater_than' | 'less_than';

export interface VisibilityCondition {
  /** The field key to evaluate */
  fieldKey: string;
  /** Comparison operator */
  operator: ConditionOperator;
  /** Value to compare against (not needed for is_empty / not_empty) */
  value?: string | number;
}

export interface BlockVisibilityRule {
  /** When true, block shows if ANY condition matches; when false, ALL must match */
  matchAny: boolean;
  conditions: VisibilityCondition[];
}
