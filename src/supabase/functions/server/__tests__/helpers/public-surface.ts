/**
 * The public addresses of the main function: `route-auth-classification.ts` names
 * a public route as its own file sees it, the mount table says where that file is
 * mounted, and this joins the two. Used by `public-surface-inventory.test.ts` and
 * by `every-route.contract.test.ts`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PUBLIC_BY_DESIGN_ROUTES } from '../route-auth-classification.ts';

const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const PREFIX = '/make-server-91ed8379';

/** `lazy(app, '<mountPath>', () => import('./<file>'))` in the mount registrars. */
const MOUNT_RE = /lazy\(\s*app,\s*'([^']+)',\s*\(\)\s*=>\s*import\('\.\/([^']+)'\)/g;
/** `import <ident> from './<file>'` — to resolve a child router to its file. */
const IMPORT_RE = /import\s+(\w+)\s+from\s+'\.\/([^']+)'/g;
/** `<parent>.route('<path>', <ident>)` — a sub-router mounted inside a parent. */
const ROUTE_RE = /\b\w+\.route\(\s*'([^']*)'\s*,\s*(\w+)\s*\)/g;

/**
 * Two resolution details that a naive join gets wrong, both found by writing
 * this and watching it fail on 28 routes:
 *
 * 1. EXTENSION PROXIES. mount-core mounts `./security.ts`, but the module is
 *    `security.ts` — `.ts` is a proxy that re-exports it (see the note at the
 *    top of mount-core). Matching on the literal filename misses every such
 *    module.
 * 2. NESTED ROUTERS, ARBITRARILY DEEP. The e-sign and publications families are
 *    not mounted by `lazy()` at all; a lazily-mounted PARENT mounts them with
 *    `app.route('<path>', child)`. An earlier version of this file assumed one
 *    level of nesting and still could not resolve two modules —
 *    `esign-sender-envelope-routes.ts` is three deep (lazy → esign-routes →
 *    esign-sender-routes → it). So this walks to a FIXPOINT rather than a fixed
 *    depth, and cannot be wrong again the next time someone nests one further.
 */
function normalise(file: string): string {
  return file.replace(/\.tsx?$/, '');
}

/** Join URL segments without producing `//` — `.route('/', child)` is common. */
function joinPath(...parts: string[]): string {
  const joined = parts.filter((p) => p && p !== '/').join('');
  return joined.replace(/\/{2,}/g, '/');
}

function mountTable(): Map<string, string[]> {
  const byModule = new Map<string, string[]>();
  const add = (file: string, path: string) => {
    const key = normalise(file);
    if (!byModule.has(key)) byModule.set(key, []);
    if (!byModule.get(key)!.includes(path)) byModule.get(key)!.push(path);
  };

  // Level 1 — the 77 lazy mounts.
  const direct: Array<[string, string]> = [];
  for (const entry of readdirSync(SERVER_DIR)) {
    if (!/^mount-.*\.tsx?$/.test(entry)) continue;
    const src = readFileSync(join(SERVER_DIR, entry), 'utf8');
    for (const m of src.matchAll(MOUNT_RE)) {
      add(m[2], m[1]);
      direct.push([m[2], m[1]]);
    }
  }

  // Level 2..N — sub-routers mounted inside an already-resolved parent, walked
  // to a fixpoint. Each pass resolves routers whose parent became known in the
  // previous pass; it terminates when a pass adds nothing.
  let frontier = direct;
  while (frontier.length > 0) {
    const next: Array<[string, string]> = [];
    for (const [parentFile, parentMount] of frontier) {
      for (const candidate of [parentFile, parentFile.replace(/\.ts$/, '.tsx')]) {
        let src: string;
        try {
          src = readFileSync(join(SERVER_DIR, candidate), 'utf8');
        } catch {
          continue;
        }
        const imports = new Map<string, string>();
        for (const m of src.matchAll(IMPORT_RE)) imports.set(m[1], m[2]);
        for (const m of src.matchAll(ROUTE_RE)) {
          const child = imports.get(m[2]);
          if (!child) continue;
          const childMount = joinPath(parentMount, m[1]);
          const key = normalise(child);
          const known = byModule.get(key);
          if (known?.includes(childMount)) continue; // already resolved — stop
          add(child, childMount);
          next.push([child, childMount]);
        }
      }
    }
    frontier = next;
  }

  return byModule;
}

export const MOUNTS = mountTable();

/** Routes registered directly on the root app rather than behind a lazy mount. */
const ROOT_MOUNTED = new Set(['create-app.ts']);

interface PublicUrl {
  file: string;
  method: string;
  url: string;
}

export function publicUrls(): { urls: PublicUrl[]; unmounted: string[] } {
  const urls: PublicUrl[] = [];
  const unmounted: string[] = [];
  for (const entry of PUBLIC_BY_DESIGN_ROUTES) {
    const [file, method, ...rest] = entry.split(' ');
    const routePath = rest.join(' ');
    if (ROOT_MOUNTED.has(file)) {
      urls.push({ file, method, url: routePath });
      continue;
    }
    const mounts = MOUNTS.get(normalise(file));
    if (!mounts) {
      unmounted.push(entry);
      continue;
    }
    for (const mount of mounts) {
      urls.push({ file, method, url: `${PREFIX}${joinPath(mount, routePath)}` });
    }
  }
  return { urls, unmounted };
}
