// @vitest-environment jsdom
/** A visitor whose browser refuses its storage gets one in memory instead of a broken page. */
import { afterEach, expect, it } from 'vitest';
import { standInForRefusedStorage, storageIsRefused } from '../storageStandIn';

const NAMES = ['localStorage', 'sessionStorage'] as const;
const real = NAMES.map((name) => Object.getOwnPropertyDescriptor(window, name));

/** What a browser does that blocks cookies for the site. */
const refuse = (get: () => unknown) => {
  for (const name of NAMES) Object.defineProperty(window, name, { configurable: true, get });
};
const refused = () => {
  throw new DOMException('Access is denied for this document.', 'SecurityError');
};

afterEach(() => {
  NAMES.forEach((name, at) => {
    delete (window as Partial<Window>)[name];
    if (real[at]) Object.defineProperty(window, name, real[at]);
  });
  window.localStorage.clear();
});

it('leaves a storage that works as it is', () => {
  const before = NAMES.map((name) => window[name]);
  window.localStorage.setItem('kept', 'yes');
  standInForRefusedStorage();
  NAMES.forEach((name, at) => expect(window[name]).toBe(before[at]));
  expect(window.localStorage.getItem('kept')).toBe('yes');
  expect(storageIsRefused()).toBe(false);
});

it.each([
  ['throws', refused],
  ['is empty', () => null],
])('stands in for a storage that %s', (_, get) => {
  refuse(get);
  standInForRefusedStorage();

  for (const name of NAMES) {
    const store = window[name];
    expect(store.getItem('a')).toBeNull();
    store.setItem('a', '1');
    store.setItem('b', 2 as unknown as string);
    expect([store.getItem('a'), store.getItem('b')]).toEqual(['1', '2']);
    expect([store.length, store.key(1), store.key(2)]).toEqual([2, 'b', null]);
    expect(Object.keys(store)).toEqual(['a', 'b']);
    store.removeItem('a');
    expect(Object.keys(store)).toEqual(['b']);
  }
  // Each has its own entries.
  window.localStorage.clear();
  expect([window.localStorage.length, window.sessionStorage.length]).toEqual([0, 1]);
  expect(storageIsRefused()).toBe(true);
});

it('says that a database which is refused is not there', () => {
  Object.defineProperty(window, 'indexedDB', { configurable: true, get: refused });
  standInForRefusedStorage();
  expect(typeof window.indexedDB).toBe('undefined');
  Reflect.deleteProperty(window, 'indexedDB');
});
