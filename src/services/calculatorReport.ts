/**
 * "Email me my report" — the browser's half of POST /calculators/report
 * (src/supabase/functions/calculators/report-route.ts).
 *
 * It sends the calculator's inputs as the page holds them, never the answer:
 * the function works the answer out again before it emails it. Sending is
 * the visitor's choice; until they ask, the figures stay in the page.
 */
import type { CalculatorInputs } from '../shared/calculators/types';
import { publicAnonKey, supabaseUrl } from '../utils/supabase/info';

export const CALCULATORS_FUNCTION_URL = `${supabaseUrl}/functions/v1/calculators`;

export interface CalculatorReportRequest {
  calculatorId: string;
  inputs: CalculatorInputs;
  name: string;
  email: string;
  /** Honeypot: people leave it empty. */
  website?: string;
}

export type CalculatorReportResult = { ok: true; emailed: boolean } | { ok: false; error: string };

export async function requestCalculatorReport(
  request: CalculatorReportRequest,
): Promise<CalculatorReportResult> {
  try {
    const response = await fetch(`${CALCULATORS_FUNCTION_URL}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${publicAnonKey}` },
      body: JSON.stringify({
        calculatorId: request.calculatorId,
        values: request.inputs.values,
        unanswered: request.inputs.unanswered,
        name: request.name.trim(),
        email: request.email.trim(),
        // The form's sentence: by submitting, they agree to be contacted.
        consent: true,
        website: request.website ?? '',
      }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      emailed?: boolean;
      error?: string;
    };
    if (!response.ok) {
      return { ok: false, error: body.error || 'Something went wrong. Please try again.' };
    }
    return { ok: true, emailed: body.emailed !== false };
  } catch {
    return {
      ok: false,
      error: 'The report could not be sent. Please check your connection and try again.',
    };
  }
}
