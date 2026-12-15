/** Exercise the SDK over a finite set of keys. Keep the HTTP row cap independent
 * of the requested limit and calculate an exact count for each remaining range. */
import { expect } from 'vitest';
import { read, result } from './reporting-contract.ts';

export interface StoredRow {
  key: string;
  value: Record<string, unknown> | null;
}

export const exportSizes = [0, 1, 999, 1000, 1001, 2137];
export const fixtureId = (index: number) => 'test-' + String(index).padStart(5, '0');

export interface PageRead {
  prefix: string;
  cursor: string | undefined;
  projection: string;
  keys: string[];
  bytes: number;
}

interface Options {
  cap?: number;
  intercept?: (page: PageRead, index: number) => Response | undefined;
}

export function serveExport(input: StoredRow[], options: Options = {}) {
  const calls: PageRead[] = [];
  const rows = [...input].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  read.mockImplementation(async (input: string, opts: RequestInit) => {
    const url = new URL(input);
    expect(url.pathname).toBe('/rest/v1/kv_store_91ed8379');
    expect(opts.method).toBe('GET');
    expect(new Headers(opts.headers).get('Prefer')).toContain('count=exact');
    const q = url.searchParams;
    expect(q.get('order')).toBe('key.asc');
    expect(q.has('offset')).toBe(false);
    const limit = Number(q.get('limit'));
    expect(limit).toBe(1000);
    const filters = q.getAll('key');
    const prefix = filters[0].slice(4);
    const cursor = filters.find((f) => f.startsWith('gt.'))?.slice(3);
    const personal = prefix === 'user_profile:';
    expect(filters).toEqual([
      'gte.' + prefix,
      'lt.' + prefix + '\uffff',
      ...(personal ? ['like.%:personal\\_info'] : []),
      ...(cursor ? ['gt.' + cursor] : []),
    ]);
    const matches = rows.filter(
      ({ key }) =>
        key.startsWith(prefix) &&
        (!personal || key.endsWith(':personal_info')) &&
        (!cursor || key > cursor),
    );
    const projection = q.get('select')!;
    const fields = projection.split(',');
    expect(fields.shift()).toBe('key');
    expect(fields.length).toBeGreaterThan(0);
    const selected = fields.map((field) => {
      const [name, root, ...parts] = field.split(/:|->/);
      expect(root).toBe('value');
      expect(parts.length).toBeGreaterThan(0);
      return { name, parts };
    });
    const output = matches.slice(0, Math.min(options.cap ?? 1000, limit)).map(({ key, value }) => {
      const record: Record<string, unknown> = { key };
      for (const { name, parts } of selected) {
        let field: unknown = value;
        for (const part of parts)
          field =
            field && typeof field === 'object' ? (field as Record<string, unknown>)[part] : null;
        record[name] = field ?? null;
      }
      return record;
    });
    const page = {
      prefix,
      cursor,
      projection,
      keys: output.map((row) => row.key as string),
      bytes: new TextEncoder().encode(JSON.stringify(output)).length,
    };
    calls.push(page);
    return options.intercept?.(page, calls.length - 1) ?? result(matches.length, output);
  });
  return calls;
}
