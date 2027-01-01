/**
 * A browser that blocks cookies refuses its storage as well: the word `localStorage`
 * alone throws. The sign-in keeps its session there, so such a visitor got "Something
 * went wrong" on every page, the public ones too.
 *
 * A store in memory takes its place. Everything works, and is forgotten when the page is
 * closed or loaded again.
 *
 * Import it in `main.tsx` before anything that reads the storage.
 */

type Entries = Record<string, string>;

/** The entries are its own properties, as in the browser's: `Object.keys` lists them. */
const methods = {
  getItem(this: Entries, key: string) {
    return Object.hasOwn(this, key) ? this[key] : null;
  },
  setItem(this: Entries, key: string, value: string) {
    this[key] = String(value);
  },
  removeItem(this: Entries, key: string) {
    delete this[key];
  },
  clear(this: Entries) {
    for (const key of Object.keys(this)) delete this[key];
  },
  key(this: Entries, at: number) {
    return Object.keys(this)[at] ?? null;
  },
  get length() {
    return Object.keys(this).length;
  },
};

let refused = false;

/** This browser keeps nothing: a sign-in would be gone with the next page it opens. */
export const storageIsRefused = () => refused;

export function standInForRefusedStorage(): void {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      if (window[name]) continue;
    } catch {
      // Refused.
    }
    refused = true;
    Object.defineProperty(window, name, { configurable: true, value: Object.create(methods) });
  }
  try {
    void window.indexedDB;
  } catch {
    // What uses it asks first whether it is there.
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
  }
}

standInForRefusedStorage();
