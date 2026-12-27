/**
 * Password requests that wait for a person: an agent asked for a password or
 * one-time code, and the login or the agent is set to "ask". A super admin
 * approves or denies it under Activity; an approval is used once, within 15
 * minutes of being given.
 */
import type { VaultApproval } from '../../../shared/password-manager.ts';
import {
  approvals,
  compareAndSet,
  type StoredApproval,
  type StoredConnection,
} from './repositories/vault-store.ts';

/** How long an approval stands before the agent has to ask again. */
const USE_WITHIN_MS = 15 * 60_000;

/** A request nobody answered and an approval nobody used both lapse. */
export function current(a: StoredApproval): StoredApproval {
  const open = a.state === 'pending' || a.state === 'approved';
  return open && Date.parse(a.expiresAt) <= Date.now() ? { ...a, state: 'expired' } : a;
}

export function publicApproval(row: StoredApproval): VaultApproval {
  const { revision: _r, ...rest } = current(row);
  return rest;
}

export async function requestApproval(
  conn: StoredConnection,
  fields: Pick<VaultApproval, 'action' | 'credentialId' | 'credentialName' | 'reason'>,
  ttlMinutes: number,
): Promise<StoredApproval> {
  const now = Date.now();
  const row: StoredApproval = {
    ...fields,
    id: crypto.randomUUID(),
    revision: crypto.randomUUID(),
    connectionId: conn.id,
    connectionName: conn.name,
    state: 'pending',
    decidedBy: null,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMinutes * 60000).toISOString(),
  };
  await approvals.put(row.id, row);
  return row;
}

export async function decide(
  id: string,
  decidedBy: string,
  decision: 'approve' | 'deny',
): Promise<StoredApproval | 'not_found' | 'closed'> {
  const approved = decision === 'approve';
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await approvals.get(id);
    if (!row) return 'not_found';
    if (current(row).state !== 'pending') return 'closed';
    const next: StoredApproval = {
      ...row,
      state: approved ? 'approved' : 'denied',
      expiresAt: approved ? new Date(Date.now() + USE_WITHIN_MS).toISOString() : row.expiresAt,
      decidedBy,
      revision: crypto.randomUUID(),
    };
    if (await compareAndSet(approvals.key(id), next, 'revision', row.revision)) return next;
  }
  throw new Error('This request is busy. Try again.');
}

/** Use an approved request exactly once, for exactly what it approved. */
export async function consume(
  id: string,
  match: { connectionId: string; credentialId: string; action: VaultApproval['action'] },
) {
  const row = await approvals.get(id);
  if (
    !row ||
    current(row).state !== 'approved' ||
    row.connectionId !== match.connectionId ||
    row.credentialId !== match.credentialId ||
    row.action !== match.action
  )
    return false;
  return compareAndSet(
    approvals.key(id),
    { ...row, state: 'consumed', revision: crypto.randomUUID() },
    'revision',
    row.revision,
  );
}

export async function listApprovals(state: 'pending' | 'all') {
  const rows = (await approvals.listAll('password vault: approvals queue')).map(publicApproval);
  return rows
    .filter((a) => state === 'all' || a.state === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200);
}
