/**
 * Requests a client sent to their adviser from Ask Vasco.
 *
 * Stored beside the client's conversations, under their own `ai_advisor:` keys
 * (`ai_advisor:{clientId}:adviser_request:{id}`), so whatever removes a
 * client's Ask Vasco data removes these with it.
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

const repository = createKvRepository<AdviserRequestRecord>('ai_advisor:');

const requestId = (clientId: string, id: string) => `${clientId}:adviser_request:${id}`;

export const adviserRequests = {
  put: (record: AdviserRequestRecord) =>
    repository.put(requestId(record.clientId, record.id), record),

  /** Every request one client has sent, oldest first. */
  async listForClient(clientId: string): Promise<AdviserRequestRecord[]> {
    const rows = await repository.listWithKeys(
      'ask vasco: requests one client sent to their adviser',
      requestId(clientId, ''),
    );
    return rows
      .map((row) => row.value)
      .filter((value): value is AdviserRequestRecord =>
        Boolean(value && typeof value === 'object' && value.id && value.clientId === clientId),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
};
