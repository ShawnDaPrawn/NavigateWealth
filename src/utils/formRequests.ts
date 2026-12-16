/**
 * The public side of a form request: a form sent to a client to fill in from
 * a link (/requests/:id on the site). Both designs of the client request page
 * load and submit through these addresses. Neither sends the anon key as a
 * bearer token: the routes take no session, the link's id is the capability
 * (`src/supabase/functions/server/form-requests-routes.ts`).
 */
import { projectId } from './supabase/info';

export const FORM_REQUESTS_URL = `https://${projectId}.supabase.co/functions/v1/make-server-91ed8379/form-requests`;

/** The address a client opens for a link; the site serves it, not the admin. */
export function formRequestUrl(id: string): string {
  return `${window.location.origin}/requests/${id}`;
}

/** What the public read returns for a link. */
export interface FormRequestView<Block = unknown> {
  id: string;
  formName: string;
  recipientName: string;
  /** `submitted`: the client already sent it, and the form is not returned. */
  status: 'sent' | 'submitted';
  blocks?: Block[];
}

/** The server's answer to a link that has expired or been withdrawn. */
export const LINK_CLOSED_STATUS = 410;
/** The server's answer to a second submission. */
export const ALREADY_SUBMITTED_STATUS = 409;

export const LINK_CLOSED_MESSAGE =
  'This link has expired or been withdrawn. Please ask your adviser to send you a new one.';
