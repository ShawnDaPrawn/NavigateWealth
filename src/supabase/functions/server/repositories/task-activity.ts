import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';

interface Activity {
  id: string;
  taskId: string;
  text: string;
  kind: string;
  authorId?: string;
  authorName?: string;
  createdAt: string;
}

async function rpc<T>(name: string, args: Record<string, unknown>) {
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error('Could not access task history');
  return data as T;
}

export async function listActivity(taskId: string, created: string) {
  const entries: Activity[] = [];
  // Keyset pagination keeps a concurrent insert from shifting page boundaries.
  for (;;) {
    const page: Activity[] = await rpc<Activity[]>('task_history_page', {
      p_task: taskId,
      p_created: created,
      p_before: entries.at(-1)?.id ?? null,
    });
    entries.push(...page);
    if (page.length < 100) return entries;
  }
}

export function postUpdate(
  taskId: string,
  created: string,
  actor: string,
  author: string,
  text: string,
) {
  return rpc<Activity | null>('post_task_update', {
    p_task: taskId,
    p_created: created,
    p_actor: actor,
    p_author: author,
    p_text: text,
  });
}

export async function updateTimes(ids: string[]) {
  const result = new Map<string, { created: string; at: string }>();
  for (let i = 0; i < ids.length; i += 500) {
    const times = await rpc<Array<{ id: string; created: string; at: string }>>(
      'task_update_times',
      { p_tasks: ids.slice(i, i + 500) },
    );
    for (const row of times) result.set(row.id, row);
  }
  return result;
}
