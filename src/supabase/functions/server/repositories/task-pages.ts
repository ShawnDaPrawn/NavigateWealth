import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import type { RawKvTask } from '../tasks-types.ts';

export const TASK_NAMESPACE = 'task:';
const pageSize = 200;
const digestFields = ['id', 'title', 'category', 'status', 'priority', 'due_date', 'dueDate'];
type Scope = { kind: 'board' | 'stats' | 'digest' } | { kind: 'order'; status: string };

function selectFields(fields: string[]) {
  return ['key', ...fields.map((name) => name + ':value->' + name)].join(',');
}

const projection = {
  board: 'key,value',
  digest: selectFields(digestFields),
  stats: selectFields(['id', 'status']),
  order: selectFields(['sort_order', 'sortOrder']),
};

export const digestCandidates = () => taskRows({ kind: 'digest' });

// Capture an upper key and count in the same statement. Even if the database
// applies a smaller cap, only the upper key with the expected count ends a read.
// This is a bounded traversal, not a transaction snapshot. Changes to values
// and inserts behind a cursor can be visible on a subsequent run.
export async function* taskRows(scope: Scope): AsyncGenerator<RawKvTask> {
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const table = () => db.from('kv_store_91ed8379');
  let boundary = table()
    .select('key', { count: 'exact' })
    .gte('key', TASK_NAMESPACE)
    .lt('key', TASK_NAMESPACE + '\uffff')
    .order('key', { ascending: false })
    .limit(1);
  if (scope.kind === 'order') boundary = boundary.eq('value->>status', scope.status);
  const { data, count, error } = await boundary;
  if (
    error ||
    count === null ||
    !Number.isSafeInteger(count) ||
    count < 0 ||
    !Array.isArray(data) ||
    data.length !== Math.min(1, count)
  ) {
    throw new Error('Task range unavailable');
  }
  if (!count) return;
  const upper: unknown = data[0]?.key;
  if (typeof upper !== 'string' || !upper.startsWith(TASK_NAMESPACE))
    throw new Error('Invalid task range');

  let after: string | undefined;
  let remaining = count;
  while (remaining > 0) {
    const limit = Math.min(pageSize, remaining);
    let query = table()
      .select(projection[scope.kind])
      .gte('key', TASK_NAMESPACE)
      .lte('key', upper)
      .order('key', { ascending: true })
      .limit(limit);
    if (scope.kind === 'order') query = query.eq('value->>status', scope.status);
    if (after !== undefined) query = query.gt('key', after);
    const page = await query.returns<Array<RawKvTask & { key: string }>>();
    if (page.error || !Array.isArray(page.data) || !page.data.length || page.data.length > limit) {
      throw new Error('Incomplete task page');
    }
    for (const row of page.data) {
      const key = row?.key;
      if (
        typeof key !== 'string' ||
        !key.startsWith(TASK_NAMESPACE) ||
        (after !== undefined && key <= after) ||
        key > upper
      )
        throw new Error('Invalid task cursor');
      after = key;
      remaining--;
      if ((remaining === 0) !== (key === upper)) throw new Error('Task range changed during read');
      const task = scope.kind === 'board' ? row.value : row;
      if (task && typeof task === 'object') yield task as RawKvTask;
    }
  }
}
