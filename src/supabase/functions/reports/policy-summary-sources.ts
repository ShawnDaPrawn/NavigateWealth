/**
 * The goals and wills the policy summary's later pages print (design
 * Report-4 and Report-5), read from where each is kept.
 *
 * - Goals: the published goals analysis links investment policies to goals,
 *   the way the policy tables mark them (`goalLinksByPolicyId` in the admin's
 *   investment module): a policy funding several goals shows the one in the
 *   worst state, so a shortfall is never hidden.
 * - The last will: the will builder's (`wills` table) when the client has
 *   one, else the older record (`will:<clientId>:last_will:<id>`). The
 *   living will is only kept in the older records. A builder draft that
 *   failed is no will.
 *
 * @module reports/policy-summary-sources
 */
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import { createKvRepository } from '../server/repositories/kv-repository.ts';
import type { SummaryGoalLink, SummaryWill, SummaryWills } from './policy-summary-model.ts';

type GoalStatus = SummaryGoalLink['status'];

const STATUS: Record<string, GoalStatus> = {
  'on-track': 'On track',
  overfunded: 'On track',
  'slight-shortfall': 'At risk',
  'moderate-shortfall': 'At risk',
  'significant-shortfall': 'Critical',
};
const SEVERITY: Record<GoalStatus, number> = { 'On track': 0, 'At risk': 1, Critical: 2 };

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Policy id → the goal it funds, from the published goals analysis. */
export function goalLinksFrom(
  published: Record<string, unknown> | null,
): Record<string, SummaryGoalLink> {
  const goals = list(record(published?.inputs).goals).map(record);
  const results = list(record(published?.results).goalResults).map(record);
  const links: Record<string, SummaryGoalLink> = {};
  for (const goal of goals) {
    const result = results.find((r) => r.goalId === goal.id);
    if (!result) continue;
    const link: SummaryGoalLink = {
      name: str(goal.goalName) || 'Goal',
      status: STATUS[str(result.goalStatus)] ?? 'At risk',
    };
    for (const policyId of list(goal.linkedInvestmentIds)) {
      if (typeof policyId !== 'string') continue;
      const existing = links[policyId];
      if (!existing || SEVERITY[link.status] > SEVERITY[existing.status]) links[policyId] = link;
    }
  }
  return links;
}

/** A will builder row, as much of it as the summary reads. */
export interface BuilderWillRow {
  status: string;
  updated_at: string;
  issued_at: string | null;
}

/** An older will record, as much of it as the summary reads. */
export interface OlderWillRecord {
  type?: string;
  status?: string;
  version?: number;
  updatedAt?: string;
  finalizedAt?: string | null;
  signedAt?: string | null;
}

const day = (value: string | null | undefined) => (value ?? '').slice(0, 10);

/**
 * The will builder's statuses that hold a will (the `wills_will_matches_status`
 * constraint). A draft still being made, one that failed, and one handed to
 * an adviser because its readings failed hold none.
 */
const HOLDS_A_WILL = ['ready', 'held_for_review', 'issued'];

export function builderWill(rows: BuilderWillRow[]): SummaryWill | null {
  const row = rows.find((candidate) => HOLDS_A_WILL.includes(candidate.status));
  if (!row) return null;
  if (row.status === 'issued') {
    return { state: 'Issued for signing', label: 'Issued', day: day(row.issued_at), signed: false };
  }
  return { state: 'Draft, not signed', label: 'Updated', day: day(row.updated_at), signed: false };
}

export function olderWill(records: OlderWillRecord[]): SummaryWill | null {
  const latest = [...records].sort(
    (a, b) =>
      (b.version ?? 0) - (a.version ?? 0) || str(b.updatedAt).localeCompare(str(a.updatedAt)),
  )[0];
  if (!latest) return null;
  if (latest.status === 'signed') {
    return {
      state: 'Signed',
      label: 'Signed',
      day: day(latest.signedAt ?? latest.updatedAt),
      signed: true,
    };
  }
  if (latest.status === 'finalized') {
    return {
      state: 'Final, not signed',
      label: 'Finalised',
      day: day(latest.finalizedAt ?? latest.updatedAt),
      signed: false,
    };
  }
  return {
    state: 'Draft, not signed',
    label: 'Updated',
    day: day(latest.updatedAt),
    signed: false,
  };
}

const olderWills = createKvRepository<OlderWillRecord>('will:');

/** The older records' type is in the key: `will:<clientId>:<type>:<id>`. */
function typeOf(key: string, value: OlderWillRecord): string {
  return value.type ?? key.split(':')[2] ?? '';
}

async function readBuilderWills(clientId: string): Promise<BuilderWillRow[]> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const { data, error } = await supabase
    .from('wills')
    .select('status, updated_at, issued_at')
    .eq('user_id', clientId)
    .order('created_at', { ascending: false })
    .limit(10);
  if (error) throw new Error(`Could not read the will builder's wills: ${error.message}`);
  return (data ?? []) as BuilderWillRow[];
}

export async function readWills(
  clientId: string,
  builder: (clientId: string) => Promise<BuilderWillRow[]> = readBuilderWills,
): Promise<SummaryWills> {
  const [builderRows, older] = await Promise.all([
    builder(clientId),
    olderWills.listWithKeys('wills for one client', `${clientId}:`),
  ]);
  const ofType = (type: string) =>
    older.filter((row) => typeOf(row.key, row.value) === type).map((row) => row.value);
  return {
    last: builderWill(builderRows) ?? olderWill(ofType('last_will')),
    living: olderWill(ofType('living_will')),
  };
}
