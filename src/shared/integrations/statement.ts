/**
 * One fund read from a statement, and how it matched the fund library
 * (design PM-Review, "Funds"), and what else AI read from a statement. Written
 * by the server (`integrations-statement-routes.ts`), shown by the Inbox review.
 *
 * @module shared/integrations/statement
 */

export type FundMatch = 'same_name' | 'matched' | 'not_in_library';

export interface StatementFund {
  /** The name as the statement prints it. */
  printed: string;
  fundId: string | null;
  /** The library fund's name, when matched. */
  libraryName: string | null;
  match: FundMatch;
  /** How sure the model was of its library pick (0..1), for "matched". */
  matchConfidence: number | null;
  value: number | null;
  contribution: number | null;
  page: number | null;
  /** How sure the model was of the reading itself (0..1). */
  confidence: number;
}

/** What the AI read from an uploaded statement, kept on its sync run. */
export interface StatementRecord {
  /** The PDF in the policy-documents bucket. */
  storageKey: string;
  /** The date the statement is at, when it states one. */
  statementDate: string | null;
  model: string;
  /** Where each proposed value was found, by field id. */
  readings: Record<string, { page: number | null; confidence: number }>;
  /** Values read with low confidence: shown for checking, not proposed. */
  held: Array<{
    fieldId: string;
    fieldName: string;
    value: string;
    page: number | null;
    confidence: number;
  }>;
  /** The funds read and how each matched the fund library, when the product has a fund table. */
  funds?: StatementFund[];
  /** True when a fund read with low confidence held the fund table back. */
  fundsHeld?: boolean;
}
