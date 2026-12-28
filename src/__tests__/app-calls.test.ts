// @vitest-environment node
/**
 * The reader behind `app-calls.contract.test.ts` (in the server's tests), on
 * small made-up files: what it can follow, and what it leaves out.
 */
import { describe, expect, it } from 'vitest';
import { appCalls } from '../test/app-calls';

const CLIENT = `
  const send = (path: string, body?: unknown) => fetch('https://x.test' + path, { body });
  export const api = { get: send, post: send, put: send, patch: send, delete: send };
`;

function read(files: Record<string, string>) {
  const sources = new Map([['src/utils/api/client.ts', CLIENT], ...Object.entries(files)]);
  return appCalls(sources)
    .map(
      ({ method, server, path }) =>
        `${method} ${path}${server === 'make-server-91ed8379' ? '' : ` at ${server}`}`,
    )
    .sort();
}
const screen = (code: string) =>
  read({ 'src/page.ts': `import { api } from '@/utils/api/client';\n${code}` });

describe('appCalls', () => {
  it('puts an address together from constants of another file', () => {
    const calls = read({
      'src/utils/api/index.ts': `export { api } from './client';`,
      'src/notes/base.ts': `export const BASE = '/notes'; export const at = { all: BASE + '/all' };`,
      'src/notes/api.ts': `
        import { api } from '../utils/api';
        import { BASE, at } from './base';
        export const load = (id: string) => api.get(\`\${BASE}/client/\${id}\`);
        export const all = () => api.get(at.all);
        export const save = (id: string, note: object) => api.put(BASE + '/' + id, note);`,
    });
    expect(calls).toEqual(['GET /notes/all', 'GET /notes/client/{}', 'PUT /notes/{}']);
  });

  it('says where the call is made', () => {
    const page = `import { api } from './utils/api/client';\n\napi.delete('/files/old');`;
    const sources = new Map([
      ['src/utils/api/client.ts', CLIENT],
      ['src/page.ts', page],
    ]);
    expect(appCalls(sources)).toEqual([
      {
        method: 'DELETE',
        server: 'make-server-91ed8379',
        path: '/files/old',
        where: 'src/page.ts:3',
      },
    ]);
  });

  it('reads a function at each place that hands it an address', () => {
    expect(
      screen(`
        const BASE = 'https://ref.supabase.co/functions/v1/wills';
        async function ask(path: string, options: { method?: string; body?: string } = {}) {
          return fetch(\`\${BASE}\${path}\`, { ...options, headers: {} });
        }
        const send = (method: 'POST' | 'PUT', path: string) => ask(path, { method });
        ask('/mine');
        send('POST', '/drafts');
        send('PUT', \`/drafts/\${1 + 1}?quiet=1\`);`),
    ).toEqual(['GET /mine at wills', 'POST /drafts at wills', 'PUT /drafts/{} at wills']);
  });

  it('knows every address a choice can lead to', () => {
    expect(
      screen(`
        enum Kind { Risk = 'risk' }
        const PATHS = { medical: '/fna/medical', tax: '/fna/tax' };
        export function open(kind: keyof typeof PATHS, step: 'draft' | 'final', mine: boolean) {
          api.get(PATHS[kind]);
          api.post(\`/fna/\${Kind.Risk}/\${step}\`);
          api.get(mine ? '/tasks/mine' : '/tasks/all');
          let list = '/tasks/archive';
          if (mine) list += '/mine';
          api.get(list);
        }`),
    ).toEqual([
      'GET /fna/medical',
      'GET /fna/tax',
      'GET /tasks/all',
      'GET /tasks/archive',
      'GET /tasks/archive/mine',
      'GET /tasks/mine',
      'POST /fna/risk/draft',
      'POST /fna/risk/final',
    ]);
  });

  it('keeps an unknown ending apart from a new part of the address', () => {
    expect(
      screen(`
        const query = new URLSearchParams().toString();
        api.get('/leads' + query);
        api.get(\`/leads/\${query ?? ''}\`);
        api.get('/leads?' + query);
        api.get('/leads/#top');`),
    ).toEqual(['GET /leads', 'GET /leads/{}', 'GET /leads{}']);
  });

  it('sends the operating manual to its own function, as the client does', () => {
    expect(screen(`api.get('/operating-manual/library'); api.get('manual');`)).toEqual([
      'GET /library at operating-manual',
      'GET /manual',
    ]);
  });

  it('leaves out what is not ours, and what it cannot read', () => {
    expect(
      screen(`
        const other = { get: (path: string) => path };
        other.get('/not-the-client');
        fetch('https://example.test/functions');
        export const load = (address: string) => api.get(address);
        export const save = (method: string) =>
          fetch('https://ref.supabase.co/functions/v1/funds/list', { method });`),
    ).toEqual([]);
  });
});
