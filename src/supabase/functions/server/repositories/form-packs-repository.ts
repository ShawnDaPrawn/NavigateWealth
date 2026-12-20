/**
 * Form packs: the only code that touches `public.form_packs`.
 *
 * A pack is a named set of forms that open, fill from one client and download
 * together, "New business Allan Gray" being the compliance forms and the
 * Allan Gray application. It holds the forms' ids in the order they print:
 * built forms are resource ids, uploaded PDFs form template ids.
 *
 * The table refuses a second pack of the same name, whatever its case; that
 * refusal is reported as `NAME_TAKEN` so the route can say so.
 */

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2.49.8';

export const FORM_PACKS_TABLE = 'form_packs';

/**
 * The most packs one read returns, and the most the practice keeps (the route
 * refuses one more), so the forms page always lists them all.
 */
export const FORM_PACKS_LIMIT = 200;

export interface FormPackRow {
  id: string;
  name: string;
  form_ids: string[];
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
}

export type NewFormPack = Pick<FormPackRow, 'name' | 'form_ids' | 'created_by' | 'updated_by'>;

export type FormPackChange = Pick<FormPackRow, 'name' | 'form_ids' | 'updated_by'>;

/** Another pack already has the name. */
export class FormPackNameTaken extends Error {
  readonly code = 'NAME_TAKEN';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether an id could be a pack's. Anything else is not looked up. */
export function isFormPackId(id: string): boolean {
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

/** Every pack by name, up to the limit, and whether there were more. */
export async function listFormPacks(): Promise<{ packs: FormPackRow[]; truncated: boolean }> {
  const { data, error } = await db()
    .from(FORM_PACKS_TABLE)
    .select('*')
    .order('name', { ascending: true })
    .limit(FORM_PACKS_LIMIT + 1);
  if (error) throw new Error('Could not read the packs');
  const rows = (data ?? []) as FormPackRow[];
  return { packs: rows.slice(0, FORM_PACKS_LIMIT), truncated: rows.length > FORM_PACKS_LIMIT };
}

/** How many packs there are, without reading them. */
export async function countFormPacks(): Promise<number> {
  const { count, error } = await db()
    .from(FORM_PACKS_TABLE)
    .select('id', { count: 'exact', head: true });
  if (error || typeof count !== 'number') throw new Error('Could not count the packs');
  return count;
}

export async function insertFormPack(row: NewFormPack): Promise<FormPackRow> {
  const { data, error } = await db().from(FORM_PACKS_TABLE).insert(row).select('*').single();
  if (error?.code === '23505') throw new FormPackNameTaken('A pack already has this name');
  if (error || !data) throw new Error('Could not save the pack');
  return data as FormPackRow;
}

/** Gives the pack a new name and forms; null when there is no such pack. */
export async function updateFormPack(
  id: string,
  change: FormPackChange,
): Promise<FormPackRow | null> {
  if (!isFormPackId(id)) return null;
  const { data, error } = await db()
    .from(FORM_PACKS_TABLE)
    .update({ ...change, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*');
  if (error?.code === '23505') throw new FormPackNameTaken('A pack already has this name');
  if (error) throw new Error('Could not save the pack');
  const rows = (data ?? []) as FormPackRow[];
  return rows[0] ?? null;
}

/** Deletes the pack; false when there was none. */
export async function deleteFormPack(id: string): Promise<boolean> {
  if (!isFormPackId(id)) return false;
  const { data, error } = await db().from(FORM_PACKS_TABLE).delete().eq('id', id).select('id');
  if (error) throw new Error('Could not delete the pack');
  return Array.isArray(data) && data.length === 1;
}
