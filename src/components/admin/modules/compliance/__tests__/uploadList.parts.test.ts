/** The browser side of a screening-list upload: parts, then one atomic commit. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadListInParts } from '../uploadListFile';

const { post, del } = vi.hoisted(() => ({ post: vi.fn(), del: vi.fn() }));

vi.mock('../../../../../utils/api/client', () => ({
  api: {
    post: (...args: unknown[]) => post(...args),
    delete: (...args: unknown[]) => del(...args),
  },
  APIError: class APIError extends Error {},
}));

const file = (text: string, name = 'peps.csv') => new File([text], name, { type: 'text/csv' });

function csv(rows: number): string {
  const lines = ['Name,Aliases,Reference'];
  for (let i = 0; i < rows; i++) lines.push(`Person ${i},Alias ${i};Other ${i},r${i}`);
  return lines.join('\n');
}

beforeEach(() => {
  post.mockReset();
  del.mockReset();
  del.mockResolvedValue({ ok: true });
});

describe('uploadListInParts', () => {
  it('sends the file in parts and commits once the comparison is finished', async () => {
    post.mockImplementation(async (path: string) => {
      if (path.endsWith('/uploads')) return { uploadId: 'up-1' };
      if (path.endsWith('/parts')) return { ok: true, entries: 500 };
      if (path.endsWith('/commit')) {
        const commits = post.mock.calls.filter((call) => String(call[0]).endsWith('/commit'));
        if (commits.length < 2) return { pending: true, phase: 'comparing', done: 1, total: 8 };
        return {
          list: { id: 'pep-foreign', entries: 1_200, versionDate: '2026-11-26' },
          format: 'csv',
          skipped: 0,
          added: 1_200,
          removed: 0,
        };
      }
      throw new Error(path);
    });
    const progress: string[] = [];
    const result = await uploadListInParts(
      'pep-foreign',
      file(csv(1_200)),
      '2026-11-26',
      (message) => progress.push(message),
    );
    const parts = post.mock.calls.filter((call) => String(call[0]).endsWith('/parts'));
    expect(parts.map((call) => (call[1] as { entries: unknown[] }).entries.length)).toEqual([
      500, 500, 200,
    ]);
    expect(parts[0][1]).toMatchObject({ index: 0 });
    expect(
      (parts[0][1] as { entries: Array<{ name: string; aliases: string[]; reference: string }> })
        .entries[0],
    ).toEqual({
      name: 'Person 0',
      aliases: ['Alias 0', 'Other 0'],
      reference: 'r0',
    });
    const commits = post.mock.calls.filter((call) => String(call[0]).endsWith('/commit'));
    expect(commits).toHaveLength(2);
    expect(commits[0][1]).toEqual({ entries: 1_200, skipped: 0 });
    expect(result).toMatchObject({ format: 'csv', added: 1_200, removed: 0 });
    expect(progress.some((message) => message.includes('1 200'))).toBe(true);
    expect(del).not.toHaveBeenCalled();
  });

  // A name with a letter lost in it matches nobody any more.
  it('keeps the accented names of a list that Excel saved in the Windows alphabet', async () => {
    post.mockImplementation(async (path: string) =>
      path.endsWith('/uploads') ? { uploadId: 'up-1' } : { list: {}, added: 1 },
    );
    const bytes = Uint8Array.from('Name\nJos\u00e9 Made-Up', (c) => c.charCodeAt(0));
    await uploadListInParts('pip', new File([bytes], 'pip.csv'), '2026-12-29');
    const part = post.mock.calls.find((call) => String(call[0]).endsWith('/parts'));
    expect(part?.[1]).toMatchObject({ entries: [{ name: 'Jos\u00e9 Made-Up' }] });
  });

  it('drops a half-sent upload when a part is refused, and does not commit it', async () => {
    post.mockImplementation(async (path: string) => {
      if (path.endsWith('/uploads')) return { uploadId: 'up-2' };
      throw new Error('A row in this part has no name. Upload the file again.');
    });
    await expect(uploadListInParts('pep-foreign', file(csv(3)), '2026-11-26')).rejects.toThrow(
      /no name/,
    );
    expect(post.mock.calls.some((call) => String(call[0]).endsWith('/commit'))).toBe(false);
    expect(del).toHaveBeenCalledWith(
      '/compliance/records/lists/pep-foreign/uploads/up-2',
      expect.anything(),
    );
  });

  it('refuses an empty file before opening an upload', async () => {
    await expect(uploadListInParts('pep-foreign', file('Name\n'), '2026-11-26')).rejects.toThrow(
      /No names/,
    );
    expect(post).not.toHaveBeenCalled();
  });
});
