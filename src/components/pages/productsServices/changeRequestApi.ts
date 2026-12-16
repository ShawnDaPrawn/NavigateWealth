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
  holdingId: string;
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
