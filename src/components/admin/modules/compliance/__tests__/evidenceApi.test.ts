import { afterEach, expect, it, vi } from 'vitest';
import { APIError, api } from '@/utils/api/client';
import { complianceApi, errorText, isForbidden } from '../api';

afterEach(() => vi.restoreAllMocks());

it('asks for a fresh, scoped evidence link without reusing a previous response', async () => {
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValueOnce({ url: 'https://files.invalid/first' })
    .mockResolvedValueOnce({ url: 'https://files.invalid/second' });
  const read = () => complianceApi.evidenceUrl('client/A', 'proof of address', '1#2');
  expect(await read()).toBe('https://files.invalid/first');
  expect(await read()).toBe('https://files.invalid/second');
  expect(get).toHaveBeenCalledTimes(2);
  expect(get).toHaveBeenLastCalledWith(
    '/compliance/subjects/client%2FA/requirements/proof%20of%20address/documents/1%232/url',
    { cache: 'no-store', retryTransientFailures: false },
  );
});

it('propagates a denied evidence removal without retrying the write', async () => {
  const refusal = new APIError('Not allowed', 403);
  const remove = vi.spyOn(api, 'delete').mockRejectedValueOnce(refusal);
  await expect(complianceApi.removeEvidence('client/A', 'ID', 'one/two')).rejects.toBe(refusal);
  expect(remove).toHaveBeenCalledExactlyOnceWith(
    '/compliance/subjects/client%2FA/requirements/ID/documents/one%2Ftwo',
    { cache: 'no-store', retryTransientFailures: false },
  );
  expect(isForbidden(refusal)).toBe(true);
  expect(isForbidden(new APIError('Expired', 401))).toBe(false);
});

it('identifies invalid fields without repeating private values in the error', () => {
  const error = new APIError('Invalid record', 422, 'validation', {
    errors: { address: 'sensitive value', identity: 'private number' },
  });
  expect(errorText(error)).toBe('Invalid record (address, identity)');
  expect(errorText(null, 'Please retry')).toBe('Please retry');
});
