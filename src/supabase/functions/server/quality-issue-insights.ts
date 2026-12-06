/**
 * Reads of the events table for the Issues screen: how often each issue has
 * happened lately, for the list.
 *
 * The counting is done in the database (`quality_issue_overview`, migration
 * quality_issue_insights), so nothing here loads events to add them up. quality-issue-events.ts is the only writer.
 */
import { asIssueOverview, type IssueOverview } from '../../../shared/quality/issueInsights.ts';
import { getClient } from './quality-issue-events.ts';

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
