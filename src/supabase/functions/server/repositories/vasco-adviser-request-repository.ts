/**
 * Requests a client sent to their adviser from Ask Vasco.
 *
 * Stored beside the client's conversations, under their own `ai_advisor:` keys,
 * so whatever removes a client's Ask Vasco data removes these with it:
 *
 *   ai_advisor:{clientId}:adviser_request:{sessionId}:{answerDigest}
 *     one request. The key names the answer, so the same answer has one key
 *     and the database's primary key is what stops a second request for it.
 *   ai_advisor:{clientId}:adviser_request_ledger
 *     when this client's recent requests were sent, for the daily ceiling.
 *
 * Both are written with a compare-and-set, never read-then-write: two tabs
 * sending at the same moment must not raise two tasks or slip past the
 * ceiling.
 */

import { createKvRepository } from './kv-repository.ts';

export interface AdviserRequestRecord {
  id: string;
  clientId: string;
  sessionId: string;
  /** Fingerprint of the answer the client pressed the button on. */
  answerDigest: string;
  /** When Vasco gave that answer. */
  answerAt: string;
  /** The client's question that led to it, shortened. */
  question: string;
  note: string | null;
  /** The task raised for it. */
  taskId: string;
  /** The staff member it was assigned to; null when it went to the practice. */
  adviserId: string | null;
  /** What the client was told: a first name, or the team. */
  sentTo: string;
  /** Whether the email was accepted by the provider. The task is the record. */
  emailed: boolean;
  createdAt: string;
}

/** When one client's recent requests were sent. `rev` changes on every write. */
interface AdviserRequestLedger {
  rev: string;
  sentAt: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** How often to try again when another request wrote the ledger first. */
const LEDGER_ATTEMPTS = 6;

const repository = createKvRepository<AdviserRequestRecord>('ai_advisor:');
const ledgers = createKvRepository<AdviserRequestLedger>('ai_advisor:');

const requestPrefix = (clientId: string) => `${clientId}:adviser_request:`;
const requestId = (clientId: string, sessionId: string, answerDigest: string) =>
  `${requestPrefix(clientId)}${sessionId}:${answerDigest}`;
const idOf = (record: AdviserRequestRecord) =>
  requestId(record.clientId, record.sessionId, record.answerDigest);
const ledgerId = (clientId: string) => `${clientId}:adviser_request_ledger`;

const isRecord = (value: unknown, clientId: string): value is AdviserRequestRecord =>
  Boolean(
    value &&
    typeof value === 'object' &&
    (value as AdviserRequestRecord).id &&
    (value as AdviserRequestRecord).clientId === clientId,
  );

export const adviserRequests = {
  /** The request already raised for this answer, if there is one. */
  async find(
    clientId: string,
    sessionId: string,
    answerDigest: string,
  ): Promise<AdviserRequestRecord | null> {
    const stored = await repository.get(requestId(clientId, sessionId, answerDigest));
    return isRecord(stored, clientId) ? stored : null;
  },

  /**
   * Take the one place there is for this answer. False means another request
   * for the same answer got there first, and nothing was written.
   */
  claim: (record: AdviserRequestRecord) => repository.putIfAbsent(idOf(record), record),

  /** Update a request this caller claimed. */
  put: (record: AdviserRequestRecord) => repository.put(idOf(record), record),

  /** Give a claim back, when what it was for could not be done. */
  release: (record: AdviserRequestRecord) => repository.remove(idOf(record)),

  /**
   * Count one more request against the client's ceiling, unless `limit` have
   * already been sent in the 24 hours before `now`. False means the ceiling
   * is reached.
   *
   * Each write replaces the ledger only if nobody else has since, and is tried
   * again when somebody has. Running out of tries also answers false: every
   * lost try is another request that got in, so the day is full or as good as.
   */
  async reserve(clientId: string, now: Date, limit: number): Promise<boolean> {
    const id = ledgerId(clientId);
    const cutoff = now.getTime() - DAY_MS;
    for (let attempt = 0; attempt < LEDGER_ATTEMPTS; attempt += 1) {
      const current = await ledgers.get(id);
      const recent = (Array.isArray(current?.sentAt) ? current.sentAt : []).filter(
        (sentAt) => new Date(sentAt).getTime() > cutoff,
      );
      if (recent.length >= limit) return false;
      const next: AdviserRequestLedger = {
        rev: crypto.randomUUID(),
        sentAt: [...recent, now.toISOString()],
      };
      const written = current
        ? await ledgers.putIf(id, next, 'rev', current.rev)
        : await ledgers.putIfAbsent(id, next);
      if (written) return true;
    }
    return false;
  },

  /**
   * The requests one client has sent, oldest first, for the portal to mark
   * answers as sent: those of one chat when `sessionId` is given, which is
   * what the portal asks for, and otherwise the first page of all of them.
   *
   * Nothing is decided from this list. `find` is what refuses a second request
   * for an answer and `reserve` is what holds the ceiling, and each reads one
   * key, so a client with more requests than a page holds loses nothing.
   */
  async list(clientId: string, sessionId?: string | null): Promise<AdviserRequestRecord[]> {
    const rows = await repository.listWithKeys(
      'ask vasco: requests one client sent to their adviser',
      sessionId ? `${requestPrefix(clientId)}${sessionId}:` : requestPrefix(clientId),
    );
    return rows
      .map((row) => row.value)
      .filter((value) => isRecord(value, clientId))
      .filter((record) => !sessionId || record.sessionId === sessionId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
};
