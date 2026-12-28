/**
 * The evidence pack: one ZIP with everything needed to defend a signed
 * document. Whoever opens it, often months later, has to be able to trust
 * that it is complete, or to read what is not in it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TextWriter, Uint8ArrayReader, ZipReader, type FileEntry } from '@zip.js/zip.js';
import { kvStore } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../esign-postgres-repo.ts', () => ({ esignPgRepo: { insertAudit: vi.fn() } }));
const files = vi.hoisted(() => new Map<string, string>());
vi.mock('../esign-storage.ts', async (importActual) => {
  const read = async (path: string) =>
    files.has(path) ? new TextEncoder().encode(files.get(path)) : null;
  return {
    ...(await importActual<typeof import('../esign-storage.ts')>()),
    downloadDocument: read,
    downloadCertificate: read,
    downloadAttachment: read,
  };
});

import { get } from '../kv_store.tsx';
import { buildEvidencePack } from '../esign-evidence-export.ts';

/** Every file of the pack, by name. */
async function unpack(zip: Uint8Array) {
  const entries = await new ZipReader(new Uint8ArrayReader(zip)).getEntries();
  const read = entries.map(
    async (entry) =>
      [entry.filename, await (entry as FileEntry).getData(new TextWriter())] as const,
  );
  return Object.fromEntries(await Promise.all(read)) as Record<string, string>;
}
const pack = async () => unpack((await buildEvidencePack('env-1'))!.zip);

const update = (key: string, change: Record<string, unknown>) =>
  kvStore.set(key, { ...(kvStore.get(key) as object), ...change });

beforeEach(() => {
  kvStore.clear();
  files.clear();
  kvStore.set('esign:envelope:env-1', {
    id: 'env-1',
    firm_id: 'ours',
    title: 'Mandate: 2026 / final',
    status: 'completed',
    document_id: 'doc-1',
    signed_document_path: 'signed.pdf',
    signed_document_hash: 'abc123',
    consent_version: 'v2',
  });
  kvStore.set('esign:document:doc-1', { id: 'doc-1', storage_path: 'original.pdf' });
  kvStore.set('esign:envelope:env-1:signers', ['s1']);
  kvStore.set('esign:signer:s1', {
    id: 's1',
    envelope_id: 'env-1',
    name: 'Sipho Signer',
    email: 'sipho@example.com',
    status: 'signed',
    signed_at: '2026-12-01T09:00:00Z',
    access_token: 'secret-link',
  });
  kvStore.set('esign:envelope:env-1:audit', ['e1']);
  kvStore.set('esign:audit:e1', {
    id: 'e1',
    envelope_id: 'env-1',
    action: 'signed',
    at: '2026-12-01T09:00:00Z',
  });
  kvStore.set('esign:certificate:env-1', { id: 'c1', storage_path: 'certificate.pdf' });
  kvStore.set('esign:consent:version:v2', {
    id: 'v2',
    text: 'I agree to sign electronically.',
    published_at: '2026-11-01T00:00:00Z',
  });
  kvStore.set('esign:envelope:env-1:attachments', [
    { id: 'a1', storage_path: 'id.jpg', original_filename: 'my id (front).jpg' },
  ]);
  for (const name of ['signed.pdf', 'original.pdf', 'certificate.pdf', 'id.jpg']) {
    files.set(name, `bytes of ${name}`);
  }
});

describe('a complete pack', () => {
  it('holds the signed document, certificate, history, consent and attachments', async () => {
    const built = await buildEvidencePack('env-1');
    expect(built!.filename).toBe('evidence_Mandate__2026___final_env-1.zip');
    const parts = await unpack(built!.zip);
    expect(Object.keys(parts).sort()).toEqual([
      'attachments/a1-my_id__front_.jpg',
      'audit.json',
      'certificate.pdf',
      'consent.txt',
      'manifest.json',
      'signed.pdf',
    ]);
    expect(parts['signed.pdf']).toBe('bytes of signed.pdf');
    expect(JSON.parse(parts['audit.json'])).toEqual([expect.objectContaining({ id: 'e1' })]);
    expect(parts['consent.txt']).toContain('Consent version: v2');
    expect(parts['consent.txt']).toContain('I agree to sign electronically.');
  });

  it('names who signed and when, without the link that opens the document', async () => {
    const manifest = JSON.parse((await pack())['manifest.json']);
    expect(manifest.envelope).toMatchObject({ id: 'env-1', signed_document_hash: 'abc123' });
    expect(manifest.signers).toEqual([
      expect.objectContaining({ name: 'Sipho Signer', signed_at: '2026-12-01T09:00:00Z' }),
    ]);
    expect(JSON.stringify(manifest)).not.toContain('secret-link');
  });
});

describe('a pack that lacks something', () => {
  it('says which files could not be read, and holds the rest', async () => {
    for (const name of ['signed.pdf', 'certificate.pdf', 'id.jpg']) files.delete(name);
    const parts = await pack();
    expect(Object.keys(parts).sort()).toEqual([
      'audit.json',
      'consent.txt',
      'manifest.json',
      'not-included.txt',
      'original.pdf',
    ]);
    expect(parts['not-included.txt'].match(/^- .*$/gm)).toEqual([
      '- The signed document',
      '- The completion certificate',
      '- The attachment "my id (front).jpg"',
    ]);
  });

  it('does not pass off today’s consent wording as the one that was agreed to', async () => {
    update('esign:envelope:env-1', { consent_version: 'v0-lost' });
    kvStore.set('esign:consent:active', 'v2');
    const parts = await pack();
    expect(parts).not.toHaveProperty(['consent.txt']);
    expect(parts['not-included.txt']).toContain('- The consent wording, version v0-lost');
  });

  it('is not made at all when the history or the signers cannot be read', async () => {
    for (const key of ['esign:envelope:env-1:audit', 'esign:envelope:env-1:signers']) {
      const read = vi.mocked(get).getMockImplementation()!;
      vi.mocked(get).mockImplementation(async (asked: string) => {
        if (asked === key) throw new Error('Storage is unavailable');
        return read(asked);
      });
      await expect(buildEvidencePack('env-1')).rejects.toThrow('Storage is unavailable');
      vi.mocked(get).mockImplementation(read);
    }
  });
});

describe('no pack', () => {
  it('for a document that is not complete, or is not there', async () => {
    update('esign:envelope:env-1', { status: 'partially_signed' });
    await expect(buildEvidencePack('env-1')).rejects.toThrow(/requires status=completed/);
    expect(await buildEvidencePack('unknown')).toBeNull();
  });
});
