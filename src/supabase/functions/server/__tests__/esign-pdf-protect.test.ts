/**
 * The digital seal on a completed document.
 *
 * It either goes on or it is an error. It used to hand back the unsealed PDF
 * when anything went wrong, and that copy was stored, emailed and recorded as
 * sealed. The libraries that make the seal are real here; only the places a
 * certificate can come from are replaced.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';

const io = vi.hoisted(() => {
  const io = {
    secrets: {} as Record<string, string>,
    vault: null as null | { p12Base64: string; passphrase: string },
    errors: [] as string[],
  };
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => io.secrets[key] },
  };
  return io;
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', () => {
  const quiet = () => undefined;
  const error = (message: string) => io.errors.push(message);
  return {
    createModuleLogger: () => ({ info: quiet, warn: quiet, success: quiet, debug: quiet, error }),
  };
});
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    rpc: async (name: string, args?: { cert: typeof io.vault }) => {
      if (name === 'set_esign_platform_cert') io.vault = args!.cert;
      return { data: io.vault, error: null };
    },
  }),
}));

import { signAndProtectPdf } from '../esign-pdf-protect.ts';

let unsealed: Uint8Array;
beforeAll(async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  unsealed = await pdf.save();
});
beforeEach(() => {
  io.secrets = {};
  io.vault = null;
  io.errors.length = 0;
});

/** The byte range the seal covers, and the start of a real signature. */
function expectSealed(pdf: Uint8Array) {
  const text = Buffer.from(pdf).toString('latin1');
  expect(text).toMatch(/\/ByteRange \[0 [1-9]\d* [1-9]\d* [1-9]\d* *\]/);
  expect(text).toMatch(/\/Contents <30[0-9a-f]{200}/i);
}

describe('sealing a completed document', () => {
  it('makes a certificate when there is none, keeps it, and seals with it', async () => {
    expectSealed(await signAndProtectPdf(unsealed, { envelopeTitle: 'Investment mandate' }));
    const kept = io.vault;
    expect(kept).toMatchObject({ p12Base64: expect.any(String), passphrase: expect.any(String) });

    expectSealed(await signAndProtectPdf(unsealed));
    expect(io.vault).toBe(kept);
  });

  it('seals with the certificate from the secrets when one is set', async () => {
    await signAndProtectPdf(unsealed);
    io.secrets.NW_ESIGN_PLATFORM_P12_BASE64 = io.vault!.p12Base64;
    io.secrets.NW_ESIGN_PLATFORM_P12_PASSPHRASE = io.vault!.passphrase;
    io.secrets.NW_ESIGN_REQUIRE_ENV_CERT = 'true';
    io.vault = null;

    expectSealed(await signAndProtectPdf(unsealed));
  });

  it.each([
    [
      'the secrets must hold the certificate and do not',
      { NW_ESIGN_REQUIRE_ENV_CERT: 'true' },
      'Platform signing certificate is not provisioned',
    ],
    [
      'the certificate in the secrets cannot be opened',
      { NW_ESIGN_PLATFORM_P12_BASE64: 'bm90IGEgY2VydA==', NW_ESIGN_PLATFORM_P12_PASSPHRASE: 'x' },
      '',
    ],
  ])('is an error, not an unsealed copy, when %s', async (_, secrets, reason) => {
    io.secrets = secrets;
    await expect(signAndProtectPdf(unsealed)).rejects.toThrow(
      `The digital seal could not be added: ${reason}`,
    );
    expect(io.errors).toContainEqual(expect.stringContaining('Failed to apply digital signature'));
  });
});
