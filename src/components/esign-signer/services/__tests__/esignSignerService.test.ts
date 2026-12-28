/**
 * esignSignerService — unit tests (Phase 4 coverage push).
 *
 * The signer-side e-signature API client (legally significant: token
 * validation, OTP, signature submission, rejection, attachments, download).
 * Every method posts to the edge function over fetch; fetch is mocked so each
 * method's success / server-error / network-error path is exercised.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../../utils/supabase/info', () => ({
  projectId: 'proj',
  publicAnonKey: 'anon-key',
}));

import { esignSignerService, uploadAttachmentForSigner } from '../esignSignerService';
import type { SignatureData } from '../../types';

function fetchResolving(body: unknown, { ok = true, status = 200 } = {}) {
  global.fetch = vi.fn().mockResolvedValue({
    ok,
    status,
    json: async () => body,
    blob: async () => new Blob(['pdf']),
  }) as unknown as typeof fetch;
}
function fetchRejecting() {
  global.fetch = vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('validateAccessToken', () => {
  it('returns the session data on success', async () => {
    fetchResolving({ envelope: { id: 'e1' } });
    const res = await esignSignerService.validateAccessToken('tok');
    expect(res.success).toBe(true);
    expect(res.data).toEqual({ envelope: { id: 'e1' } });
  });
  // The page called a link expired whenever this failed, a lost connection
  // included, and told the signer to ask for a new one.
  it.each([
    [410, 'The sender has withdrawn it.', { error: 'The sender has withdrawn it.' }],
    [429, 'Too many requests.', { error: 'Too many requests.', retryable: true }],
    // The page has its own words for these two.
    [404, 'Invalid or expired access token', { error: '' }],
    [500, 'connection reset by peer', { error: '', retryable: true }],
  ])('tells a dead link (%i) from an answer that did not come', async (status, error, expected) => {
    fetchResolving({ error }, { ok: false, status });
    const res = await esignSignerService.validateAccessToken('tok');
    expect(res).toEqual({ success: false, retryable: false, ...expected });
  });
  it('can be tried again when the server was not reached', async () => {
    fetchRejecting();
    const res = await esignSignerService.validateAccessToken('tok');
    expect(res).toEqual({ success: false, error: '', retryable: true });
  });
});

describe('OTP', () => {
  it('verifyOtp succeeds and fails', async () => {
    fetchResolving({});
    expect(await esignSignerService.verifyOtp('tok', '000000')).toEqual({ success: true });
    fetchResolving({ error: 'bad code' }, { ok: false, status: 400 });
    expect(await esignSignerService.verifyOtp('tok', '999999')).toEqual({
      success: false,
      error: 'bad code',
    });
  });
  it('resendOtp succeeds and reports network errors', async () => {
    fetchResolving({});
    expect(await esignSignerService.resendOtp('tok')).toEqual({ success: true });
    fetchRejecting();
    expect((await esignSignerService.resendOtp('tok')).success).toBe(false);
  });
});

describe('KBA', () => {
  it('posts the signer token and maps a passed provider result', async () => {
    fetchResolving({ success: true, provider: 'persona', status: 'passed', action_url: null });

    await expect(esignSignerService.verifyKba('tok', '9001015009087')).resolves.toEqual({
      success: true,
      provider: 'persona',
      status: 'passed',
      actionUrl: null,
    });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/signer/kba'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ access_token: 'tok', id_number: '9001015009087' }),
      }),
    );
  });

  it('surfaces provider and network failures without bypassing the challenge', async () => {
    fetchResolving({ error: 'verification failed' }, { ok: false, status: 422 });
    await expect(esignSignerService.verifyKba('tok')).resolves.toEqual({
      success: false,
      error: 'verification failed',
    });

    fetchRejecting();
    expect((await esignSignerService.verifyKba('tok')).success).toBe(false);
  });
});

describe('submitSignature', () => {
  const sigs = [
    { field_id: 'f1', type: 'signature', value: 'data:img' },
  ] as unknown as SignatureData[];

  it('posts the signature + field-value payloads on success', async () => {
    fetchResolving({ envelope_complete: true, download_token: 'dl_abc' });
    // The download grant is passed through: the signing token is rotated on
    // submit, so it is the completion screen's only key to the signed copy.
    expect(await esignSignerService.submitSignature('tok', sigs)).toEqual({
      success: true,
      envelope_complete: true,
      download_token: 'dl_abc',
    });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/signer/submit'),
      expect.objectContaining({ method: 'POST' }),
    );
  });
  it('returns the server error on failure', async () => {
    fetchResolving({ error: 'missing field' }, { ok: false, status: 422 });
    expect(await esignSignerService.submitSignature('tok', sigs)).toEqual({
      success: false,
      error: 'missing field',
    });
  });

  // Signing uses the link up. When the answer was lost on the way, pressing
  // Finish again was refused although the document was signed. The server gives
  // the first answer again to the same signing under the same key.
  it('sends the same signing under the same key, and a changed one under another', async () => {
    fetchRejecting();
    const changed = [...sigs, { field_id: 'f9', type: 'text', value: 'x' }] as SignatureData[];
    for (const signing of [sigs, sigs, changed])
      await esignSignerService.submitSignature('tok', signing);
    const [first, again, other] = vi
      .mocked(global.fetch)
      .mock.calls.map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'));
    expect(first).toMatch(/^[A-Za-z0-9_-]{8,128}$/); // what the server takes for a key
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });
  it('asks to wait while the first press is still being saved', async () => {
    const code = 'idempotency_in_progress';
    fetchResolving({ error: 'Request already in progress', code }, { ok: false, status: 409 });
    const { error } = await esignSignerService.submitSignature('tok', sigs);
    expect(error).toBe(
      'Your signature is still being saved. Please wait a few seconds and press Finish again.',
    );
  });
});

describe('rejectDocument / saveSignerSignature / pauseSigning', () => {
  it('rejectDocument succeeds and fails', async () => {
    fetchResolving({});
    expect(await esignSignerService.rejectDocument('tok', 'no thanks')).toEqual({ success: true });
    fetchResolving({ error: 'already signed' }, { ok: false, status: 409 });
    expect((await esignSignerService.rejectDocument('tok', 'x')).error).toBe('already signed');
  });
  it('saveSignerSignature is best-effort (success + error)', async () => {
    fetchResolving({});
    expect(await esignSignerService.saveSignerSignature('tok', { signature: 's' })).toEqual({
      success: true,
    });
    fetchResolving({ error: 'nope' }, { ok: false, status: 500 });
    expect((await esignSignerService.saveSignerSignature('tok', {})).success).toBe(false);
  });
  it('pauseSigning records progress (success + network error)', async () => {
    fetchResolving({});
    expect(await esignSignerService.pauseSigning('tok', { completed: 1, required: 3 })).toEqual({
      success: true,
    });
    fetchRejecting();
    expect((await esignSignerService.pauseSigning('tok')).success).toBe(false);
  });
});

describe('uploadAttachment', () => {
  const file = new File(['x'], 'doc.pdf', { type: 'application/pdf' });

  it('returns the stored attachment metadata on success', async () => {
    fetchResolving({
      attachmentId: 'a1',
      filename: 'doc.pdf',
      size: 1,
      mimeType: 'application/pdf',
      path: 'p',
    });
    const res = await esignSignerService.uploadAttachment('tok', 'f1', file);
    expect(res).toMatchObject({ attachmentId: 'a1', filename: 'doc.pdf' });
  });
  it('throws the server error on failure', async () => {
    fetchResolving({ error: 'file too large' }, { ok: false, status: 413 });
    await expect(esignSignerService.uploadAttachment('tok', 'f1', file)).rejects.toThrow(
      'file too large',
    );
  });
  it('uploadAttachmentForSigner delegates to the service', async () => {
    fetchResolving({
      attachmentId: 'a2',
      filename: 'd',
      size: 1,
      mimeType: 'application/pdf',
      path: 'p',
    });
    expect((await uploadAttachmentForSigner('tok', 'f1', file)).attachmentId).toBe('a2');
  });
});
