/**
 * Client compliance record: the firm's half.
 *
 * `complianceReview` is what the FIRM records about a client: risk rating,
 * sanctions screening and KYC review dates. Staff only. What the client
 * declares, the option lists and the rules are in `clientCompliance.ts`, which
 * re-exports everything here, so the SPA imports from that file as before.
 *
 * WHY THIS IS A FILE OF ITS OWN
 * The Edge Function reads the review and nothing else of the record, and a
 * deploy uploads every module the function imports, whole. Kept together, the
 * server shipped 12 KB of declarations, consent wording and option lists it
 * never reads, in a payload that is at its size limit
 * (`scripts/build/strip-edge-function.mjs`). Server code imports from here.
 *
 * Imported by the SPA and by the Deno edge function, so it must stay free of
 * path aliases and runtime imports.
 */

export const CLIENT_COMPLIANCE_SCHEMA_VERSION = 1 as const;

/** Profile-record key for the firm's own assessment. Staff only. */
export const COMPLIANCE_REVIEW_PROFILE_KEY = 'complianceReview' as const;

export type ClientRiskRating = '' | 'low' | 'medium' | 'high';
export type SanctionsResult = '' | 'clear' | 'potential-match' | 'confirmed-match';

export interface ComplianceReview {
  schemaVersion: typeof CLIENT_COMPLIANCE_SCHEMA_VERSION;

  riskRating: ClientRiskRating;
  riskRatingReason: string;
  /** YYYY-MM-DD */
  riskRatedAt: string;

  sanctionsResult: SanctionsResult;
  /** YYYY-MM-DD */
  sanctionsScreenedAt: string;
  sanctionsReference: string;

  /** YYYY-MM-DD */
  lastKycReviewDate: string;
  /** YYYY-MM-DD */
  nextKycReviewDate: string;

  notes: string;
}

export function emptyComplianceReview(): ComplianceReview {
  return {
    schemaVersion: CLIENT_COMPLIANCE_SCHEMA_VERSION,
    riskRating: '',
    riskRatingReason: '',
    riskRatedAt: '',
    sanctionsResult: '',
    sanctionsScreenedAt: '',
    sanctionsReference: '',
    lastKycReviewDate: '',
    nextKycReviewDate: '',
    notes: '',
  };
}

// Readers of stored values. `clientCompliance.ts` uses them for the declarations.

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function normalizeComplianceReview(raw: unknown): ComplianceReview {
  const r = asRecord(raw);
  return {
    ...emptyComplianceReview(),
    riskRating: oneOf<ClientRiskRating>(r.riskRating, ['', 'low', 'medium', 'high'], ''),
    riskRatingReason: str(r.riskRatingReason),
    riskRatedAt: str(r.riskRatedAt),
    sanctionsResult: oneOf<SanctionsResult>(
      r.sanctionsResult,
      ['', 'clear', 'potential-match', 'confirmed-match'],
      '',
    ),
    sanctionsScreenedAt: str(r.sanctionsScreenedAt),
    sanctionsReference: str(r.sanctionsReference),
    lastKycReviewDate: str(r.lastKycReviewDate),
    nextKycReviewDate: str(r.nextKycReviewDate),
    notes: str(r.notes),
  };
}
