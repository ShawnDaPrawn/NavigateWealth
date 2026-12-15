import { expect, vi } from 'vitest';

type Options = {
  cap?: number;
  beforePage?: (page: number) => void;
  failPage?: number;
  repeatCursor?: boolean;
  omitCount?: boolean;
};

// Simulate a capped PostgREST response at the HTTP boundary. The real SDK
// must still build the range, cursor, projection and exact-count requests.
export function taskReader(store: Map<string, unknown>, options: Options = {}) {
  const pages: string[][] = [];
  const digest =
    'key,id:value->id,title:value->title,category:value->category,status:value->status,priority:value->priority,due_date:value->due_date,dueDate:value->dueDate';
  async function request(input: string, init: RequestInit) {
    const url = new URL(input);
    expect(url.pathname).toBe('/rest/v1/kv_store_91ed8379');
    expect(init.method).toBe('GET');
    const q = url.searchParams;
    const filters = q.getAll('key');
    const status = q.get('value->>status');
    const keys = () =>
      [...store.keys()]
        .filter((key) => {
          if (!key.startsWith('task:')) return false;
          const row = store.get(key) as { status?: string } | null;
          return !status || status === 'eq.' + row?.status;
        })
        .sort();
    if (q.get('order') === 'key.desc') {
      expect(q.get('select')).toBe('key');
      expect(filters).toEqual(['gte.task:', 'lt.task:\uffff']);
      expect(q.get('limit')).toBe('1');
      expect(new Headers(init.headers).get('Prefer')).toContain('count=exact');
      const initial = keys();
      const headers = new Headers();
      if (!options.omitCount)
        headers.set('Content-Range', initial.length ? '0-0/' + initial.length : '*/0');
      return Response.json(
        initial.slice(-1).map((key) => ({ key })),
        { headers },
      );
    }
    expect(q.get('order')).toBe('key.asc');
    expect(q.has('offset')).toBe(false);
    const project = q.get('select')!;
    if (status) {
      expect(status).toMatch(/^eq\.[a-z_]+$/);
      expect(project).toBe('key,sort_order:value->sort_order,sortOrder:value->sortOrder');
    } else {
      expect([digest, 'key,id:value->id,status:value->status', 'key,value']).toContain(project);
    }
    const limit = Number(q.get('limit'));
    expect(limit).toBeGreaterThan(0);
    expect(limit).toBeLessThanOrEqual(200);
    const upper = filters[1].slice(4);
    const after = filters[2]?.slice(3);
    expect(filters).toEqual(['gte.task:', 'lte.' + upper, ...(after ? ['gt.' + after] : [])]);
    options.beforePage?.(pages.length);
    if (pages.length === options.failPage)
      return Response.json({ message: 'read interrupted' }, { status: 400 });
    const visible = keys()
      .filter((key) => key <= upper && (!after || key > after))
      .slice(0, Math.min(limit, options.cap ?? 1000));
    if (after && options.repeatCursor) visible[0] = after;
    pages.push(visible);
    return Response.json(
      visible.map((key) => {
        const value = store.get(key) as Record<string, unknown> | undefined;
        if (project === 'key,value') return { key, value };
        return Object.fromEntries(
          project.split(',').map((field) => {
            const [alias, path] = field.split(':value->');
            return [alias, alias === 'key' ? key : (value?.[path] ?? null)];
          }),
        );
      }),
    );
  }
  return { request, pages };
}

// Older task contract suites seed the in-memory store. Query it through
// the same Supabase request builder as the new paging and failure cases.
export async function taskClient() {
  const { kvStore } = await import('./contract-harness.ts');
  const { createClient } =
    await vi.importActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js');
  return {
    createClient: () =>
      createClient('https://tasks.invalid', 'test', {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: (input, init) => taskReader(kvStore).request(String(input), init ?? {}) },
      }),
  };
}
