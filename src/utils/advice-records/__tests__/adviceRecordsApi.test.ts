import { beforeEach, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ getAccessToken: vi.fn() }));
vi.mock('../../api/client', () => ({ api: session }));

import { ADVICE_RECORDS_BASE_URL, adviceRecordsApi } from '../adviceRecordsApi';

const fetched = vi.fn();
vi.stubGlobal('fetch', fetched);
const answers = (json: unknown, status = 200) =>
  fetched.mockResolvedValue(new Response(JSON.stringify(json), { status }));

beforeEach(() => {
  fetched.mockReset();
  session.getAccessToken.mockResolvedValue('token');
});

it('calls its own function as the signed-in colleague', async () => {
  answers({ items: [], more: false });
  await adviceRecordsApi.list({ q: 'Cedar & Maple', offset: 50 });
  const [url, request] = fetched.mock.calls[0];
  expect(url).toBe(`${ADVICE_RECORDS_BASE_URL}?q=Cedar%20%26%20Maple&offset=50`);
  expect(request.headers.Authorization).toBe('Bearer token');
});

it('sends a file with the text that was read in it, as a form', async () => {
  answers({});
  await adviceRecordsApi.addFile('r1', new File(['x'], 'Quote.pdf'), 'R1,312 a month');
  const [url, { body, headers }] = fetched.mock.calls[0];
  expect(url).toBe(`${ADVICE_RECORDS_BASE_URL}/r1/files`);
  expect(body.get('file').name).toBe('Quote.pdf');
  expect(body.get('text')).toBe('R1,312 a month');
  // The browser writes this one itself, with the form's boundary.
  expect(headers['Content-Type']).toBeUndefined();
});

it('says in words what went wrong', async () => {
  answers({ error: 'This record is finished.', code: 'RECORD_FINAL' }, 409);
  await expect(adviceRecordsApi.finish('r1', 3)).rejects.toMatchObject({
    message: 'This record is finished.',
    status: 409,
    code: 'RECORD_FINAL',
  });
  fetched.mockResolvedValue(new Response('<html>', { status: 502 }));
  await expect(adviceRecordsApi.get('r1')).rejects.toThrow('That did not work (502)');
  fetched.mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(adviceRecordsApi.get('r1')).rejects.toThrow('There is no connection right now');
  session.getAccessToken.mockResolvedValue(null);
  await expect(adviceRecordsApi.get('r1')).rejects.toThrow('Sign in again');
});
