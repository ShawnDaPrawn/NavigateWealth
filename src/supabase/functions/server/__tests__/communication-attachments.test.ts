/** The files of a message: where they are stored, and how they are read back. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return { files: new Map<string, ArrayBuffer>() };
});

vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    storage: {
      listBuckets: async () => ({ data: [{ name: 'make-91ed8379-communication' }] }),
      from: () => ({
        upload: async (path: string, bytes: ArrayBuffer) => {
          if (store.files.has(path)) return { error: { message: 'exists already' } };
          store.files.set(path, bytes);
          return { data: { path }, error: null };
        },
        download: async (path: string) =>
          store.files.has(path)
            ? { data: new Blob([store.files.get(path)!]), error: null }
            : { data: null, error: new Error('Object not found') },
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://files.example.invalid/${path}` },
        }),
      }),
    },
  }),
}));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { loadAttachments, uploadFile } = await import('../communication-attachments.ts');

const letter = () => new File(['a letter'], 'Your letter (1).pdf', { type: 'application/pdf' });
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

describe('the files of a message', () => {
  beforeEach(() => store.files.clear());

  it('have an address that cannot be guessed from the time and the name', async () => {
    const [first, second] = [await uploadFile(letter()), await uploadFile(letter())];
    for (const { url, path, name } of [first, second]) {
      expect(path).toMatch(new RegExp(`^${UUID}/Your_letter__1_\\.pdf$`));
      expect(url).toBe(`https://files.example.invalid/${path}`);
      expect(name).toBe('Your letter (1).pdf');
    }
    expect(second.path.split('/')[0]).not.toBe(first.path.split('/')[0]);
  });

  it('are read back from where they were put', async () => {
    const { content: _none, url: _url, ...stored } = await uploadFile(letter());
    const [read] = await loadAttachments([stored]);
    expect(atob(read.content!)).toBe('a letter');
    await expect(loadAttachments([{ ...stored, path: 'somewhere/else.pdf' }])).rejects.toThrow(
      'could not be read, so nothing was sent',
    );
    await expect(loadAttachments([{ ...stored, bucket: 'another' }])).rejects.toThrow(
      'is not a communication attachment',
    );
  });
});
