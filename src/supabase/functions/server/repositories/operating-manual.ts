import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import type {
  ManualEntry,
  ManualInput,
  ManualRecord,
} from '../../../../shared/operating-manual.ts';

type Agent = { agentId: string; serviceIds: string[] | null };
type ReadAs = 'staff' | 'editor' | 'vasco' | Agent;
const db = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

async function read(as: ReadAs, query: string, offset = 0, id?: string, serviceId?: string) {
  const { data, error } = await db().rpc('operating_manual_search', {
    p_audience: typeof as === 'string' ? as : 'agent',
    p_query: query.trim(),
    p_offset: offset,
    p_id: id ?? null,
    ...(typeof as === 'object' && {
      p_agent: as.agentId,
      p_services: as.serviceIds,
      p_service: serviceId ?? null,
    }),
  });
  if (error || !Array.isArray(data)) throw new Error('Could not read the operating manual');
  return data as ManualRecord[];
}

export async function readManual(canManage: boolean, query: string, offset: number, id?: string) {
  const rows = await read(canManage ? 'editor' : 'staff', query, offset, id);
  const items = rows
    .slice(0, 20)
    .map((row) => (canManage ? row : { ...row, agentIds: [], serviceId: null, vasco: false }));
  return { items, more: rows.length > 20, canManage };
}

/** One projection for staff Vasco and the vault. No agent assignments, vault data or authors. */
export async function searchManual(
  query: string,
  as: 'vasco' | Agent,
  serviceId?: string,
): Promise<ManualEntry[]> {
  const rows = await read(as, query, 0, undefined, serviceId);
  return rows.map(
    ({ id, version, title, category, whenToUse, requirements, steps, stopWhen, completion }) => ({
      id,
      version,
      title,
      category,
      whenToUse,
      requirements,
      steps,
      stopWhen,
      completion,
    }),
  );
}

export async function appendRevision(
  id: string,
  version: number,
  state: ManualRecord['state'],
  skill: ManualInput,
  actor: string,
) {
  const { data, error } = await db()
    .from('operating_manual_revisions')
    .insert({ id, version, state, skill, author_id: actor })
    .select('created_at')
    .single();
  if (error?.code === '23505') return null;
  if (error || !data) throw new Error('Could not save the operating manual');
  return data.created_at as string;
}
