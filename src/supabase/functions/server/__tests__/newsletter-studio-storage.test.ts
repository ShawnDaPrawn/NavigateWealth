/**
 * newsletter-studio-storage.ts / -attachment.ts — the pure parts, and the
 * folder sweep a campaign delete relies on.
 *
 * What counts as a PDF is decided by bytes, the cap is 5 MB, file names are
 * made safe, base64 round-trips, and the delivery batch shrinks with the
 * attachment so a tick cannot exhaust the isolate's memory. A sweep Storage
 * refuses throws, so the campaign is kept rather than its PDFs left behind.
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
type Failure = { message: string } | null;
const bucket = vi.hoisted(() => ({
  list: vi.fn(async () => ({ data: [{ name: 'a.pdf' }] as { name: string }[], error: null })),
  remove: vi.fn(async (_paths?: string[]) => ({ data: [], error: null as Failure })),
}));
/** The files Storage holds, by bucket and path, and the buckets that exist. */
const storage = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  buckets: [] as string[],
  refuse: null as { message: string } | null,
  createBucket: vi.fn(),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    storage: {
      listBuckets: async () => ({ data: storage.buckets.map((name) => ({ name })) }),
      createBucket: storage.createBucket,
      from: (name: string) => ({
        ...bucket,
        upload: async (path: string, bytes: Uint8Array) => {
          if (!storage.refuse) storage.files.set(`${name}/${path}`, bytes);
          return { error: storage.refuse };
        },
        download: async (path: string) => {
          const bytes = storage.files.get(`${name}/${path}`);
          return bytes ? { data: new Blob([bytes.slice()]) } : { error: { message: 'not found' } };
        },
        createSignedUrl: async (path: string, seconds: number) =>
          storage.files.has(`${name}/${path}`)
            ? { data: { signedUrl: `https://files.example.com/${name}/${path}?for=${seconds}` } }
            : { data: null, error: { message: 'not found' } },
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://files.example.com/${name}/${path}` },
        }),
      }),
    },
  }),
}));

import {
  assertValidPdf,
  decodePdfBase64,
  downloadNewsletterPdf,
  encodePdfBase64,
  isPdfBytes,
  MAX_NEWSLETTER_PDF_BYTES,
  NEWSLETTER_PDF_BUCKET,
  NEWSLETTER_PUBLIC_BUCKET,
  publishNewsletterPdf,
  removeNewsletterPdf,
  removeNewsletterPdfs,
  resetNewsletterBucketCache,
  safePdfFileName,
  signedNewsletterPdfUrl,
  storeNewsletterPdf,
  unpublishNewsletterPdf,
} from '../newsletter-studio-storage.ts';
import {
  ATTACHMENT_BATCH_BUDGET_BYTES,
  DELIVERY_BATCH_SIZE,
  deliveryBatchSize,
  MIN_DELIVERY_BATCH_SIZE,
} from '../newsletter-studio-attachment.ts';

const PDF = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n1 0 obj');

describe('isPdfBytes / assertValidPdf', () => {
  it('accepts the PDF signature and rejects a renamed file', () => {
    expect(isPdfBytes(PDF)).toBe(true);
    expect(isPdfBytes(new TextEncoder().encode('MZ not a pdf'))).toBe(false);
    expect(isPdfBytes(new Uint8Array([0x25, 0x50]))).toBe(false);
    expect(() => assertValidPdf(PDF)).not.toThrow();
    expect(() => assertValidPdf(new TextEncoder().encode('<html>'))).toThrow(/not a PDF/);
  });

  it('rejects empty and oversized files with a size in the message', () => {
    expect(() => assertValidPdf(new Uint8Array(0))).toThrow(/empty/);
    const big = new Uint8Array(MAX_NEWSLETTER_PDF_BYTES + 1);
    big.set(PDF.subarray(0, 5));
    expect(() => assertValidPdf(big)).toThrow(/5 MB/);
  });
});

describe('safePdfFileName', () => {
  it('keeps a readable stem, drops odd characters and always ends in .pdf', () => {
    expect(safePdfFileName('September Newsletter (final).PDF')).toBe(
      'September-Newsletter-final.pdf',
    );
    expect(safePdfFileName('../../etc/passwd')).toBe('etcpasswd.pdf');
    expect(safePdfFileName('')).toBe('newsletter.pdf');
    expect(safePdfFileName('###.pdf')).toBe('newsletter.pdf');
  });
});

describe('base64', () => {
  it('round-trips bytes and tolerates whitespace and a data-URL prefix', () => {
    const encoded = encodePdfBase64(PDF);
    const bytes = Array.from(PDF);
    expect(Array.from(decodePdfBase64(encoded))).toEqual(bytes);
    expect(Array.from(decodePdfBase64(`data:application/pdf;base64,${encoded}`))).toEqual(bytes);
    expect(Array.from(decodePdfBase64(encoded.replace(/(.{10})/g, '$1\n')))).toEqual(bytes);
  });

  it('handles a payload larger than one encoding chunk', () => {
    const big = new Uint8Array(200_000);
    for (let i = 0; i < big.length; i++) big[i] = i % 251;
    expect(Array.from(decodePdfBase64(encodePdfBase64(big)))).toEqual(Array.from(big));
  });
});

describe('deliveryBatchSize', () => {
  it('sends 20 wide without an attachment and shrinks as the PDF grows', () => {
    expect(deliveryBatchSize(0)).toBe(DELIVERY_BATCH_SIZE);
    expect(deliveryBatchSize(100_000)).toBe(DELIVERY_BATCH_SIZE);
    // A 5 MB PDF is ~6.7 MB of base64 → 3 concurrent sends inside the budget.
    const fiveMb = Math.ceil((5 * 1024 * 1024 * 4) / 3);
    expect(deliveryBatchSize(fiveMb)).toBe(Math.floor(ATTACHMENT_BATCH_BUDGET_BYTES / fiveMb));
    expect(deliveryBatchSize(fiveMb)).toBeGreaterThanOrEqual(3);
    expect(deliveryBatchSize(fiveMb)).toBeLessThanOrEqual(5);
  });

  it('never drops below the floor, however large the attachment', () => {
    expect(deliveryBatchSize(ATTACHMENT_BATCH_BUDGET_BYTES * 10)).toBe(MIN_DELIVERY_BATCH_SIZE);
  });
});

describe('removeNewsletterPdfs', () => {
  it("removes everything in the campaign's folder", async () => {
    await removeNewsletterPdfs('camp-1');
    expect(bucket.list).toHaveBeenCalledWith('camp-1', { limit: 100 });
    expect(bucket.remove).toHaveBeenCalledWith(['camp-1/a.pdf']);
  });

  it('throws when Storage will not list or remove them', async () => {
    bucket.remove.mockResolvedValueOnce({ data: [], error: { message: 'Storage refused' } });
    await expect(removeNewsletterPdfs('camp-1')).rejects.toThrow(/Storage refused/);
    bucket.list.mockResolvedValueOnce({ data: [], error: { message: 'down' } } as never);
    await expect(removeNewsletterPdfs('camp-1')).rejects.toThrow(/down/);
  });
});

describe('keeping and publishing an issue', () => {
  const issue = { campaignId: 'issue-1', bytes: PDF, fileName: 'December issue.pdf' };

  beforeEach(() => {
    resetNewsletterBucketCache();
    storage.files.clear();
    storage.buckets = [];
    storage.refuse = null;
    storage.createBucket.mockReset();
    storage.createBucket.mockImplementation(async (name: string) => {
      storage.buckets.push(name);
      return { error: null };
    });
  });

  it('keeps the PDF private until it is published', async () => {
    const pdf = await storeNewsletterPdf(issue);
    expect(pdf).toMatchObject({ fileName: 'December-issue.pdf', sizeBytes: PDF.length });
    expect(pdf.storagePath).toMatch(/^issue-1\/.+\.pdf$/);
    expect([...storage.files.keys()]).toEqual([`${NEWSLETTER_PDF_BUCKET}/${pdf.storagePath}`]);
    expect(storage.createBucket).toHaveBeenCalledExactlyOnceWith(
      NEWSLETTER_PDF_BUCKET,
      expect.objectContaining({ public: false }),
    );

    const source = { storagePath: pdf.storagePath, slug: 'december-issue', year: 2026 };
    const published = await publishNewsletterPdf(source);
    expect(published.publicPath).toBe('2026/december-issue.pdf');
    expect(published.url).toContain(`${NEWSLETTER_PUBLIC_BUCKET}/2026/december-issue.pdf`);
    const copy = storage.files.get(`${NEWSLETTER_PUBLIC_BUCKET}/${published.publicPath}`);
    expect(Array.from(copy!)).toEqual(Array.from(PDF));
    expect(Array.from(await downloadNewsletterPdf(pdf.storagePath))).toEqual(Array.from(PDF));
  });

  it('gives an admin a link to the private PDF that runs out after an hour', async () => {
    const { storagePath } = await storeNewsletterPdf(issue);
    expect(await signedNewsletterPdfUrl(storagePath)).toContain(`${storagePath}?for=3600`);
    await expect(signedNewsletterPdfUrl('issue-1/gone.pdf')).rejects.toThrow(/not found/);
  });

  it('does not keep a file that is not a PDF', async () => {
    const bytes = new TextEncoder().encode('<html>');
    await expect(storeNewsletterPdf({ ...issue, bytes })).rejects.toThrow('not a PDF');
    expect(storage.files.size).toBe(0);
  });

  it('says so when Storage refuses the PDF, before or after it is published', async () => {
    const { storagePath } = await storeNewsletterPdf(issue);
    storage.refuse = { message: 'quota exceeded' };
    await expect(storeNewsletterPdf(issue)).rejects.toThrow('quota exceeded');
    const source = { storagePath, slug: 'december-issue', year: 2026 };
    await expect(publishNewsletterPdf(source)).rejects.toThrow('quota exceeded');
    storage.files.clear();
    await expect(publishNewsletterPdf(source)).rejects.toThrow('Could not read');
  });

  it('carries on when two requests make the bucket at once, and stops when it cannot be made', async () => {
    storage.createBucket.mockResolvedValue({ error: { message: 'The resource already exists' } });
    await expect(storeNewsletterPdf(issue)).resolves.toBeDefined();
    resetNewsletterBucketCache();
    storage.createBucket.mockResolvedValue({ error: { message: 'not allowed' } });
    await expect(storeNewsletterPdf(issue)).rejects.toThrow('not allowed');
  });

  it('is only called withdrawn once the public copy is gone', async () => {
    await expect(unpublishNewsletterPdf('2026/december-issue.pdf')).resolves.toBeUndefined();
    expect(bucket.remove).toHaveBeenLastCalledWith(['2026/december-issue.pdf']);
    bucket.remove.mockResolvedValueOnce({ data: [], error: { message: 'offline' } });
    await expect(unpublishNewsletterPdf('2026/december-issue.pdf')).rejects.toThrow('offline');
  });

  it('does not hold up a replaced PDF when the old one cannot be removed', async () => {
    bucket.remove.mockResolvedValueOnce({ data: [], error: { message: 'offline' } });
    await expect(removeNewsletterPdf('issue-1/old.pdf')).resolves.toBeUndefined();
  });
});
