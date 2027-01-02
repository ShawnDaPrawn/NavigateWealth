import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/**
 * A button that stays on while its request is under way is pressed twice by
 * somebody in a hurry. Three presses on "Send Reminder" sent a signer three
 * emails, and each new reminder made the link in the one before it invalid.
 */
vi.mock('../../supabase/info', () => ({ supabaseUrl: 'https://test.supabase.co' }));
vi.mock('../../supabase/client', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'mine', expires_at: Date.now() / 1000 + 3600 } },
      }),
    },
  }),
}));

import { api } from '../client';

const REMIND = '/esign/envelopes/e1/remind';
/** The requests that left the browser, each waiting to be answered. */
let sent: Array<{ what: string; answer: (response: Response) => void }>;
const json = (body: unknown, status = 200) => Response.json(body, { status });
const onTheirWay = (n: number) => vi.waitFor(() => expect(sent).toHaveLength(n));

beforeEach(() => {
  sent = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace('/functions/v1/make-server-91ed8379', '');
    return new Promise<Response>((answer) => {
      sent.push({ what: `${init.method} ${path} ${String(init.body ?? '')}`.trim(), answer });
    });
  });
});

afterEach(async () => {
  for (const request of sent) request.answer(json({}));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('sends once for three quick presses, and gives each press the answer', async () => {
  const presses = [1, 2, 3].map(() => api.post(REMIND, { signerId: 's1' }));
  await onTheirWay(1);
  presses.push(api.post(REMIND, { signerId: 's1' }));
  sent[0].answer(json({ totalReminders: 1 }));

  await expect(Promise.all(presses)).resolves.toEqual(Array(4).fill({ totalReminders: 1 }));
  expect(sent).toHaveLength(1);
});

it('sends again once the first has been answered, also with a refusal', async () => {
  const refused = [api.delete('/tasks/1'), api.delete('/tasks/1')];
  await onTheirWay(1);
  sent[0].answer(json({ error: 'Not yours' }, 403));
  for (const press of refused) await expect(press).rejects.toThrow('Not yours');

  const later = api.delete('/tasks/1');
  await onTheirWay(2);
  sent[1].answer(json({ success: true }));
  await expect(later).resolves.toEqual({ success: true });
});

it('sends whatever asks for something else', async () => {
  void api.post('/tasks', { title: 'Call Carla' });
  void api.post('/tasks', { title: 'Call Bongani' });
  void api.patch('/tasks/1', { done: true });
  void api.patch('/tasks/2', { done: true });
  void api.put('/tasks/2', { done: true });
  await onTheirWay(5);
});

it('sends on, off and on again, because the last one decides', async () => {
  for (const enabled of [true, false, true]) void api.patch('/settings', { enabled });
  await onTheirWay(3);
  expect(sent.map(({ what }) => what)).toEqual([
    'PATCH /settings {"enabled":true}',
    'PATCH /settings {"enabled":false}',
    'PATCH /settings {"enabled":true}',
  ]);
});

it('uploads a file once, and another one of the same name and size as well', async () => {
  const scan = () => new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' });
  const upload = (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post('/documents/upload', form);
  };
  const chosen = scan();
  void upload(chosen);
  void upload(chosen);
  await onTheirWay(1);
  void upload(scan());
  await onTheirWay(2);
});

it('tells two writes apart that say in their options what is meant', async () => {
  const remove = (policyId: string) =>
    api.delete('/integrations/policy-documents', { body: JSON.stringify({ policyId }) });
  void remove('p1');
  void remove('p1');
  await onTheirWay(1);
  void remove('p2');
  await onTheirWay(2);

  const send = (key: string) => api.post('/letters', {}, { headers: { 'Idempotency-Key': key } });
  void send('a');
  void send('a');
  await onTheirWay(3);
  void send('b');
  await onTheirWay(4);
});

it('gives each press a file it can read', async () => {
  const presses = [api.post<Response>('/reports/pdf', {}), api.post<Response>('/reports/pdf', {})];
  await onTheirWay(1);
  sent[0].answer(new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }));
  const files = await Promise.all(presses);
  await expect(Promise.all(files.map((file) => file.text()))).resolves.toEqual(['%PDF', '%PDF']);
});

it('takes a press after ten seconds without an answer for a decision', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  void api.post('/notes', { title: 'Lost on the way' });
  await onTheirWay(1);
  vi.setSystemTime(Date.now() + 10_000);
  void api.post('/notes', { title: 'Lost on the way' });
  await onTheirWay(2);
});

it('leaves a request that can be called off to whoever sent it', async () => {
  const mine = new AbortController();
  void api.post('/ai/draft', { topic: 'Budget' }, { signal: mine.signal });
  void api.post('/ai/draft', { topic: 'Budget' });
  await onTheirWay(2);
});

it('reads as often as it is asked', async () => {
  void api.get('/tasks');
  void api.get('/tasks');
  await onTheirWay(2);
});
