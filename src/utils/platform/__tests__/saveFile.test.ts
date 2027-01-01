// @vitest-environment jsdom
/**
 * Run: npx vitest run src/utils/platform/__tests__/saveFile.test.ts
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { saveCsv, saveFile } from '../saveFile';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('saveFile', () => {
  it('downloads the file under the name given, and leaves nothing on the page', () => {
    vi.useFakeTimers();
    const create = vi.fn(() => 'blob:will');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const clicked: Array<{ href: string; download: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ href: this.href, download: this.download });
    });

    const file = new Blob(['%PDF'], { type: 'application/pdf' });
    saveFile(file, 'last-will-NW-AAAA-BBBB-CCCC.pdf');

    expect(create).toHaveBeenCalledWith(file);
    expect(clicked).toEqual([{ href: 'blob:will', download: 'last-will-NW-AAAA-BBBB-CCCC.pdf' }]);
    expect(document.querySelector('a[download]')).toBeNull();
    // The address stays good while the browser reads it, and is freed after.
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(revoke).toHaveBeenCalledWith('blob:will');
  });

  it('marks a CSV file as UTF-8, so Excel opens "André" as it was typed', async () => {
    const create = vi.fn((_file: Blob) => 'blob:list');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    saveCsv('"André"', 'clients.csv');
    const bytes = new Uint8Array(await create.mock.calls[0][0].arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toBe('"André"');
  });
});
