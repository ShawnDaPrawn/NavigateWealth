/**
 * Ask the practice for a change to one of the signed-in client's policies.
 *
 * Goes to `POST /client-portal/change-requests` with the client's session.
 * The server takes the client, their name and their email from that session
 * and checks the policy is the client's own; it lands in the admin
 * Submissions inbox as a change request from the client portal.
 */
import { api } from '@/utils/api';

export interface ChangeRequestInput {
  /** Left out when the request names no policy, such as a claim. */
  holdingId?: string;
  clientName?: string;
  service: string;
  serviceLabel: string;
  provider?: string;
  productName?: string;
  policyNumber?: string;
  currentStatus?: string;
  changeType: string;
  changeTypeLabel: string;
  changeSummary?: string;
  additionalNotes?: string;
}

export async function sendChangeRequest(
  input: ChangeRequestInput,
): Promise<{ id: string; submittedAt: string }> {
  const res = await api.post<{ success: boolean; data: { id: string; submittedAt: string } }>(
    '/client-portal/change-requests',
    input,
  );
  return res.data;
}

/** Where a request is, as the admin Submissions inbox records it. */
export type ChangeRequestStatus = 'new' | 'pending' | 'completed' | 'archived';

/** One of the client's own change requests, as the portal lists it. */
export interface ClientChangeRequest {
  id: string;
  status: ChangeRequestStatus;
  submittedAt: string;
  updatedAt: string;
  holdingId: string;
  serviceLabel: string;
  provider: string;
  productName: string;
  policyNumber: string;
  changeTypeLabel: string;
}

/** The client's change requests, newest first (the server sends at most 20). */
export async function listChangeRequests(): Promise<ClientChangeRequest[]> {
  const res = await api.get<{ success: boolean; data: ClientChangeRequest[] }>(
    '/client-portal/change-requests',
  );
  return Array.isArray(res.data) ? res.data : [];
}

export const changeRequestKeys = {
  mine: ['client-portal', 'change-requests'] as const,
};

/** The words a client sees for each status. */
export function changeRequestStatusLabel(status: string): string {
  switch (status) {
    case 'new':
      return 'Received';
    case 'pending':
      return 'In progress';
    case 'completed':
      return 'Done';
    case 'archived':
      return 'Closed';
    default:
      return 'Received';
  }
}
