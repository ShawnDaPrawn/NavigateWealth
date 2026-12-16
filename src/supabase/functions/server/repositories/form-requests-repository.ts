/**
 * Forms sent to a client to fill in from a link, and the answers they send
 * back: the only code that touches `public.form_requests`.
 *
 * The row's id is the link's only credential, so the database makes it
 * (`gen_random_uuid()`) and nothing here guesses at one. The form's blocks are
 * copied into the row when the link is made, and the answers are kept against
 * that copy: what the client saw is what the answers print against, whatever
 * happens to the form later (GUIDELINES §25.4).
 *
 * The table refuses any change to a row once it has left `sent`, so a
 * submission is final. A submission is one UPDATE that only matches an open
 * link, so two tabs sending at once store one set of answers.
 */

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2.49.8';
import { createKvRepository } from './kv-repository.ts';
import type { Resource } from '../resources-types.ts';

export const FORM_REQUESTS_TABLE = 'form_requests';

export type FormRequestStatus = 'sent' | 'submitted' | 'cancelled';

export interface FormRequestRow {
  id: string;
  resource_id: string;
  form_name: string;
  blocks: Record<string, unknown>[];
  client_id: string | null;
  recipient_name: string;
  recipient_email: string | null;
  status: FormRequestStatus;
  answers: Record<string, unknown> | null;
  created_by: string;
  created_at: string;
  expires_at: string;
  submitted_at: string | null;
}

export type NewFormRequest = Pick<
  FormRequestRow,
  | 'resource_id'
  | 'form_name'
  | 'blocks'
  | 'client_id'
  | 'recipient_name'
  | 'recipient_email'
  | 'created_by'
  | 'expires_at'
>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether an id could be a form request's. Anything else is not looked up. */
export function isFormRequestId(id: string): boolean {
  return UUID_RE.test(id);
}

let client: SupabaseClient | undefined;

function db(): SupabaseClient {
  client ??= createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  return client;
}

const forms = createKvRepository<Resource>('resource:');

/** The form as the builder last saved it. */
export function getForm(resourceId: string): Promise<Resource | null> {
  return forms.get(resourceId);
}

export async function insertFormRequest(row: NewFormRequest): Promise<FormRequestRow> {
  const { data, error } = await db().from(FORM_REQUESTS_TABLE).insert(row).select('*').single();
  if (error || !data) throw new Error('Could not save the form request');
  return data as FormRequestRow;
}

export async function findFormRequest(id: string): Promise<FormRequestRow | null> {
  if (!isFormRequestId(id)) return null;
  const { data, error } = await db()
    .from(FORM_REQUESTS_TABLE)
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error('Could not read the form request');
  return (data as FormRequestRow | null) ?? null;
}

/**
 * Store the answers if the link is still open at `at`. False when it is not:
 * already submitted, withdrawn or expired, perhaps a moment ago in another tab.
 */
export async function submitFormRequest(
  id: string,
  answers: Record<string, unknown>,
  at: string,
): Promise<boolean> {
  const { data, error } = await db()
    .from(FORM_REQUESTS_TABLE)
    .update({ status: 'submitted', answers, submitted_at: at })
    .eq('id', id)
    .eq('status', 'sent')
    .gt('expires_at', at)
    .select('id');
  if (error) throw new Error('Could not save the answers');
  return Array.isArray(data) && data.length === 1;
}
