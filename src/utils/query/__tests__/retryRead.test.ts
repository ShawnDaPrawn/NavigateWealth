import { describe, expect, it } from 'vitest';
import { APIError } from '@/utils/api/client';
import { retryRead } from '../retryRead';

describe('retryRead', () => {
  it.each([0, 400, 401, 403, 404, 500, 502, 503, 504])(
    'does not repeat what the API client ended with (%i)',
    (status) => expect(retryRead(0, new APIError('No', status))).toBe(false),
  );

  it('never repeats an unauthorized read, whichever client it came from', () => {
    for (const statusCode of [401, 403])
      expect(retryRead(0, Object.assign(new Error('No'), { statusCode }))).toBe(false);
  });

  it('repeats once a read that nothing else has repeated', () => {
    for (const error of [new Error('Broken'), new APIError('Stopped at its limit', 546)]) {
      expect(retryRead(0, error)).toBe(true);
      expect(retryRead(1, error)).toBe(false);
    }
  });
});
