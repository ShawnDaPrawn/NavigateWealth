/**
 * Reads of the events table for the Issues screen: how often each issue has
 * happened lately (the list) and the full picture of one issue (its page).
 *
 * The counting is done in the database (`quality_issue_overview`,
 * `quality_issue_insights`, migration quality_issue_insights), so nothing here
 * loads events to add them up. quality-issue-events.ts is the only writer.
 */
import {
  asIssueInsights,
  asIssueOverview,
  type IssueInsights,
  type IssueOverview,
} from '../../../shared/quality/issueInsights.ts';
import { getClient } from './quality-issue-events.ts';

/** A fingerprint is at most 160 characters when the server writes one. */
const MAX_FINGERPRINT_LENGTH = 240;

export function cleanFingerprint(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= MAX_FINGERPRINT_LENGTH ? trimmed : null;
}

async function callReadFunction(name: string, args: Record<string, unknown>): Promise<unknown> {
  const client = getClient();
  if (!client) throw new Error('The events table is not reachable from this environment.');
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(`${name} failed: ${error.message}`);
  return data;
}

/** Recent activity for every issue that has had an event in the last 14 days. */
export async function loadIssueOverview(): Promise<IssueOverview> {
  return asIssueOverview(await callReadFunction('quality_issue_overview', {}));
}

/** Totals, series and breakdowns for one issue. */
export async function loadIssueInsights(fingerprint: string): Promise<IssueInsights> {
  return asIssueInsights(
    await callReadFunction('quality_issue_insights', { p_fingerprint: fingerprint }),
  );
}
