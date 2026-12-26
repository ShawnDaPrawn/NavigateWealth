import { createClient } from '../supabase-sdk.ts';
import type { HandoffRequest } from '../vasco-analytics-service.ts';
import { MAX_PAGE_SIZE } from './kv-repository.ts';

export const HANDOFF_PREFIX = 'vasco:handoff:';

/** Count the remaining keys on each page so even a lower REST row cap
 * cannot turn a partial list into the practice's total. */
export async function listHandoffs(status?: HandoffRequest['status']): Promise<HandoffRequest[]> {
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const records: HandoffRequest[] = [];
  let after: string | undefined;
  let remaining: number | undefined;
  for (;;) {
    let query = db
      .from('kv_store_91ed8379')
      .select('key,value', { count: 'exact' })
      .gte('key', HANDOFF_PREFIX)
      .lt('key', HANDOFF_PREFIX + '\uffff')
      .order('key')
      .limit(MAX_PAGE_SIZE);
    if (status) query = query.eq('value->>status', status);
    if (after) query = query.gt('key', after);
    const { data, count, error } =
      await query.returns<Array<{ key: string; value: HandoffRequest }>>();
    if (
      error ||
      count === null ||
      !Number.isSafeInteger(count) ||
      !Array.isArray(data) ||
      data.length > count ||
      (count > 0 && !data.length) ||
      (remaining !== undefined && count !== remaining)
    ) {
      throw new Error('The website callback list could not be read in full.');
    }
    for (const { key, value } of data) {
      if (
        !key.startsWith(HANDOFF_PREFIX) ||
        (after && key <= after) ||
        !value ||
        (status && value.status !== status)
      )
        throw new Error('Unexpected website callback record.');
      records.push(value);
      after = key;
    }
    remaining = count - data.length;
    if (!remaining) return records;
  }
}
