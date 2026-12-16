/**
 * The browser's half of the `reports` Edge Function
 * (src/supabase/functions/reports/app.ts).
 *
 * The function is not the main one, so `api` (bound to `make-server-91ed8379`)
 * cannot call it; this borrows `api`'s session token and calls the function
 * directly. Making a policy summary needs an admin; the function stores each
 * one in the client's documents and audits it (§23.4, §25.4).
 */
import { api } from '../api/client';
import { supabaseUrl } from '../supabase/info';

export const REPORTS_BASE_URL = `${supabaseUrl}/functions/v1/reports`;

export class ReportsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'ReportsApiError';
  }
}

export interface PolicySummaryFile {
  blob: Blob;
  fileName: string;
  /** The stored copy in the client's documents. */
  documentId: string | null;
}

function fileNameFrom(disposition: string | null): string {
  const match = disposition?.match(/filename="([^"]+)"/);
  return match?.[1] ?? 'Policy_summary.pdf';
}

/** Make (and store) a policy summary PDF for one client. */
async function makePolicySummary(clientId: string): Promise<PolicySummaryFile> {
  const token = await api.getAccessToken();
  if (!token) throw new ReportsApiError('Sign in required', 401, 'AUTH_REQUIRED');
  const response = await fetch(
    `${REPORTS_BASE_URL}/policy-summary/${encodeURIComponent(clientId)}`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    const json = (await response.json().catch(() => null)) as {
      error?: string;
      code?: string;
    } | null;
    throw new ReportsApiError(
      json?.error ?? `Request failed (${response.status})`,
      response.status,
      json?.code ?? 'REQUEST_FAILED',
    );
  }
  return {
    blob: await response.blob(),
    fileName: fileNameFrom(response.headers.get('Content-Disposition')),
    documentId: response.headers.get('X-Document-Id'),
  };
}

/** Where a policy's death benefit goes (the reports function's `Destination`). */
export type ProceedsDestination = 'beneficiary' | 'estate' | 'business' | 'none';

export interface ProceedsRow {
  policyId: string;
  /** "BrightRock life cover · 700056377". */
  policy: string;
  section: string;
  purpose: string;
  paidTo: string;
  share: number | null;
  amount: number;
  destination: ProceedsDestination;
}

export interface EstateProceeds {
  wills: {
    last: { state: string; label: string; day: string; signed: boolean } | null;
    living: { state: string; label: string; day: string; signed: boolean } | null;
  };
  proceeds: ProceedsRow[];
  totals: Record<ProceedsDestination, number> & { all: number };
  businessPurposes: string[];
  policyCounts: Record<ProceedsDestination, number>;
}

/** Where each of a client's policies pays on death, as the policy summary prints it. */
async function proceedsOnDeath(clientId: string): Promise<EstateProceeds> {
  const token = await api.getAccessToken();
  if (!token) throw new ReportsApiError('Sign in required', 401, 'AUTH_REQUIRED');
  const response = await fetch(`${REPORTS_BASE_URL}/proceeds/${encodeURIComponent(clientId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await response.json().catch(() => null)) as {
    estate?: EstateProceeds;
    error?: string;
    code?: string;
  } | null;
  if (!response.ok || !json?.estate) {
    throw new ReportsApiError(
      json?.error ?? `Request failed (${response.status})`,
      response.status,
      json?.code ?? 'REQUEST_FAILED',
    );
  }
  return json.estate;
}

/** Hand a file to the browser as a download. */
export function saveFile(blob: Blob, fileName: string): void {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.URL.revokeObjectURL(url);
}

export const reportsApi = { makePolicySummary, proceedsOnDeath };
