/**
 * Shared Logging & Error Types
 *
 * Ensures consistent observability across Frontend and Backend.
 */

export type LogLevel = 'info' | 'warn' | 'error' | 'debug';

export interface LogContext {
  module?: string;
  action?: string;
  userId?: string;
  requestId?: string;
  [key: string]: unknown;
}

export interface AppError {
  message: string; // User-facing message
  code?: string; // Machine-readable error code
  context?: unknown; // Contextual information (no PII)
  timestamp: string; // ISO Date string
  statusCode?: number; // HTTP status code (optional, mainly for backend)
}

export interface ILogger {
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, error?: unknown, context?: LogContext): void;
  debug(message: string, context?: LogContext): void;
}

/**
 * Keys whose value never reaches a log. A key counts when it contains one of
 * these, whatever its spelling: `id_number` also covers `idNumber` and
 * `client-id-number` (shared-logger-utils.ts).
 */
export const SENSITIVE_KEYS = [
  // Sign-in and secrets
  'password',
  'passphrase',
  'token',
  'secret',
  'authorization',
  'cookie',
  'api_key',
  'otp',
  // Payment
  'credit_card',
  'cvv',
  // Who a person is (POPIA)
  'id_number',
  'ssn',
  'passport',
  'tax_number',
  'account_number',
  'policy_number',
  'date_of_birth',
  'birth_date',
  'first_name',
  'last_name',
  'surname',
  'full_name',
  'client_name',
  // People name their files after themselves
  'file_name',
];
