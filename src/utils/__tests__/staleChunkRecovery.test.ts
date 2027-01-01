// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const connectivity = vi.hoisted(() => ({
  status: 'online' as 'online' | 'offline' | 'unreachable',
  listeners: new Set<() => void>(),
  checkNow: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('../network/connectivity', () => ({
  checkConnectivityNow: () => connectivity.checkNow(),
  getConnectivityStatus: () => connectivity.status,
  subscribeConnectivity: (listener: () => void) => {
    connectivity.listeners.add(listener);
    return () => connectivity.listeners.delete(listener);
  },
}));

import {
  isDefinitiveStaleChunkLoadFailure,
  isStaleChunkLoadFailure,
  reloadOnceForStaleChunk,
} from '../staleChunkRecovery';

describe('isStaleChunkLoadFailure', () => {
  it('matches Vite/webpack chunk-load messages', () => {
    expect(isStaleChunkLoadFailure(new Error('Failed to fetch dynamically imported module'))).toBe(
      true,
    );
    expect(isStaleChunkLoadFailure('Importing a module script failed')).toBe(true);
    // Firefox's words for the same failure.
    expect(
      isStaleChunkLoadFailure(
        new TypeError('error loading dynamically imported module: https://x/assets/Page-a1.js'),
      ),
    ).toBe(true);
    expect(isStaleChunkLoadFailure(new Error('ChunkLoadError: Loading chunk 3 failed'))).toBe(true);
  });

  it('matches the production React.lazy missing-default throw after a stale deploy', () => {
    expect(
      isStaleChunkLoadFailure(
        new TypeError("Cannot read properties of undefined (reading 'default')"),
      ),
    ).toBe(true);
    expect(isStaleChunkLoadFailure('Cannot read property of undefined (reading "default")')).toBe(
      true,
    );
  });

  it('matches the same missing-default throw for named lazy-loaded exports', () => {
    // The app's `.then((m) => ({ default: m.SomeComponent }))` lazy-loading
    // idiom throws this same TypeError naming the re-exported component
    // (e.g. AdminDashboardPage.tsx's `m.ResourcesModule`) instead of
    // `default` when the dynamically imported module resolves to
    // `undefined` after a stale deploy.
    expect(
      isStaleChunkLoadFailure(
        new TypeError("Cannot read properties of undefined (reading 'ResourcesModule')"),
      ),
    ).toBe(true);
    expect(
      isStaleChunkLoadFailure(
        new TypeError("Cannot read properties of undefined (reading 'NotesModule')"),
      ),
    ).toBe(true);
  });

  it('matches the minified React invariant for a lazy chunk resolving to a non-component', () => {
    // Production React ships minified: when the stale-chunk's `{ default:
    // undefined }` reaches React.lazy itself (instead of the app's `.then()`
    // callback throwing first), React throws its own invariant #306
    // ("Element type is invalid. Received a promise that resolves to:
    // undefined. Lazy element type must resolve to a class or function.")
    // rather than a raw TypeError. #283 is the same failure for a bare
    // promise used directly as an element. Reproduced from a real production
    // report on /admin?module=esign.
    expect(
      isStaleChunkLoadFailure(
        new Error(
          'Minified React error #306; visit https://reactjs.org/docs/error-decoder.html?invariant=306&args[]=%5Bobject%20Object%5D&args[]= for the full message or use the non-minified dev environment for full errors and additional helpful warnings.',
        ),
      ),
    ).toBe(true);
    expect(isStaleChunkLoadFailure(new Error('Minified React error #283; visit ...'))).toBe(true);
  });

  it('does not swallow unrelated runtime errors', () => {
    // A lowercase business-data field read on undefined is a real bug, not
    // a stale-chunk failure — only `*Module` / `*Page` component exports
    // (or `default`) are ever the right-hand side of the lazy-loading idiom.
    expect(
      isStaleChunkLoadFailure(
        new TypeError("Cannot read properties of undefined (reading 'name')"),
      ),
    ).toBe(false);
    // A PascalCase property alone isn't enough either: a genuine third-party
    // failure (e.g. pdf.js's `pdfjsLib.GlobalWorkerOptions.workerSrc = ...`
    // running against an undefined namespace) throws this same TypeError
    // shape without being a stale lazy-loaded chunk. Only a suffix this
    // codebase's own lazy exports actually use should match.
    expect(
      isStaleChunkLoadFailure(
        new TypeError("Cannot read properties of undefined (reading 'GlobalWorkerOptions')"),
      ),
    ).toBe(false);
    // Minified React error #130 ("Element type is invalid: expected a
    // string ... or a class/function ... but got: undefined") is the
    // generic invalid-element invariant — it also fires for an ordinary
    // forgotten export or a broken import, not just a stale lazy chunk, so
    // it must not be swallowed the way #283/#306 are.
    expect(isStaleChunkLoadFailure(new Error('Minified React error #130; visit ...'))).toBe(false);
    expect(isStaleChunkLoadFailure(new Error('RoA draft not found'))).toBe(false);
    expect(isStaleChunkLoadFailure(null)).toBe(false);
  });
});

describe('isDefinitiveStaleChunkLoadFailure', () => {
  it('is true for every pattern that can only mean a stale chunk', () => {
    expect(
      isDefinitiveStaleChunkLoadFailure(new Error('Failed to fetch dynamically imported module')),
    ).toBe(true);
    expect(
      isDefinitiveStaleChunkLoadFailure(
        new TypeError("Cannot read properties of undefined (reading 'default')"),
      ),
    ).toBe(true);
    expect(
      isDefinitiveStaleChunkLoadFailure(
        new TypeError("Cannot read properties of undefined (reading 'ResourcesModule')"),
      ),
    ).toBe(true);
  });

  it('is false for the ambiguous React #283/#306 invariant, unlike isStaleChunkLoadFailure', () => {
    // This codebase has hit a genuine (non-stale) #306 before, by
    // double-wrapping a module barrel's own lazy export — see
    // noDoubleLazy.test.ts. isStaleChunkLoadFailure still triggers a reload
    // for it (harmless, and fixes the real stale-chunk case), but callers
    // must use isDefinitiveStaleChunkLoadFailure to decide whether to also
    // stop reporting it, so a genuine recurring miswiring doesn't silently
    // vanish from Issue Manager.
    const error306 = new Error('Minified React error #306; visit ...');
    expect(isStaleChunkLoadFailure(error306)).toBe(true);
    expect(isDefinitiveStaleChunkLoadFailure(error306)).toBe(false);

    const error283 = new Error('Minified React error #283; visit ...');
    expect(isStaleChunkLoadFailure(error283)).toBe(true);
    expect(isDefinitiveStaleChunkLoadFailure(error283)).toBe(false);
  });
});

/**
 * Finds every `.then((m) => ({ default: m.<Name> }))` lazy-export name under
 * `src`, the same idiom `isStaleChunkLoadFailure`'s comment documents. This
 * is what keeps the suffix list in staleChunkRecovery.ts honest: a new lazy
 * export whose name ends in a suffix not already covered fails the test
 * below instead of silently going unrecognised the next time a stale deploy
 * throws for it, the way `*Tab` (e.g. EsignTab) did before this suffix list
 * grew past `Module` / `Page`.
 *
 * The `.then(...)` call is often wrapped onto its own line by Prettier once
 * the arguments get long (e.g. `ClientProfileViewerFull`, spread across
 * three lines) — `\s*` between every token, not a literal single space, is
 * what makes this match those too instead of only the single-line form.
 */
function findLazyExportNames(dir: string, names: Set<string> = new Set()): Set<string> {
  const pattern = /\.then\(\s*\(m\)\s*=>\s*\(\{\s*default:\s*m\.([A-Za-z0-9]+)/g;

  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);

    if (stats.isDirectory()) {
      if (entry === 'node_modules' || entry === '__tests__') continue;
      findLazyExportNames(fullPath, names);
      continue;
    }

    // staleChunkRecovery.ts itself only mentions the idiom in prose (the
    // literal string 'SomeComponent'); it is not a lazy-loading call site.
    if (entry.includes('.test.') || entry === 'staleChunkRecovery.ts' || !/\.(ts|tsx)$/.test(entry))
      continue;

    const source = readFileSync(fullPath, 'utf8');
    for (const match of source.matchAll(pattern)) {
      names.add(match[1]);
    }
  }

  return names;
}

describe('the lazy-export suffix list stays complete', () => {
  it('recognises every `.then((m) => ({ default: m.<Name> }))` export currently in src/', () => {
    const repoSrc = resolve(__dirname, '../..');
    const names = findLazyExportNames(repoSrc);

    expect(names.size).toBeGreaterThan(20); // sanity check the scan itself still finds real hits

    // The suffix list only governs the definitive TypeError patterns — the
    // ambiguous #283/#306 invariant match has nothing to do with export
    // names, so it is deliberately not part of this check.
    const unmatched = [...names].filter(
      (name) =>
        !isDefinitiveStaleChunkLoadFailure(
          new TypeError(`Cannot read properties of undefined (reading '${name}')`),
        ),
    );

    expect(unmatched).toEqual([]);
  });
});

describe('reloadOnceForStaleChunk', () => {
  afterEach(() => {
    sessionStorage.clear();
    connectivity.status = 'online';
    connectivity.listeners.clear();
    connectivity.checkNow.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reloads once the connection is confirmed, then refuses inside the 60s window', async () => {
    connectivity.checkNow.mockResolvedValue(true);
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });

    expect(reloadOnceForStaleChunk()).toBe(true);
    // A second failure while the first check is in flight does not stack.
    expect(reloadOnceForStaleChunk()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(connectivity.checkNow).toHaveBeenCalledOnce();

    expect(reloadOnceForStaleChunk()).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  // Regression: offline, a chunk fails because there is no connection, not
  // because the deploy is stale. Reloading then replaced the app — offline
  // screen and all — with the browser's own error page.
  it('waits for the connection to come back instead of reloading into it', async () => {
    connectivity.status = 'offline';
    connectivity.checkNow.mockResolvedValue(false);
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });

    expect(reloadOnceForStaleChunk()).toBe(true);
    await vi.waitFor(() => expect(connectivity.listeners.size).toBe(1));
    expect(reload).not.toHaveBeenCalled();

    // Still down: nothing yet.
    connectivity.status = 'unreachable';
    connectivity.listeners.forEach((listener) => listener());
    expect(reload).not.toHaveBeenCalled();

    connectivity.status = 'online';
    [...connectivity.listeners].forEach((listener) => listener());
    expect(reload).toHaveBeenCalledOnce();
    expect(connectivity.listeners.size).toBe(0);
  });
});
