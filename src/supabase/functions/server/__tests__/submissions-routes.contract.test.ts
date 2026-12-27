import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request, type RequestOptions } from './helpers/contract-harness.ts';
import { BLOCKED_IP_ADDRESSES } from '../../../../shared/submissions/blockedIpAddresses.ts';
import app from '../submissions-routes.ts';
import { submissionsService } from '../submissions-service.ts';

const send = vi.hoisted(() => vi.fn().mockResolvedValue(true));
const render = vi.hoisted(() => vi.fn((body: string, _options: unknown) => body));
vi.mock('../email-service.ts', () => ({
  sendEmail: send,
  createEmailTemplate: render,
  getFooterSettings: async () => ({}),
}));
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireAdmin: makeRoleGate(['admin', 'super_admin'], 'FORBIDDEN') };
});

const form = {
  type: 'quote',
  sourceChannel: 'website_form',
  payload: { product: 'Life', cover: 100 },
};
const email = 'sam@example.org';
async function call(path: string, status = 200, options: RequestOptions = {}) {
  const response = await request(app, path, options);
  const result = await response.json();
  expect(response.status, JSON.stringify(result)).toBe(status);
  return result;
}
const post = (body: object, status = 201) =>
  call('/', status, { method: 'POST', auth: false, body });
beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('website submissions', () => {
  it('drops honeypot entries and invalid requests without writing any records', async () => {
    const body = { ...form, submitterEmail: email };
    expect(await post({ ...body, website: 'bot' })).toMatchObject({
      success: true,
      data: { status: 'new' },
    });
    await post({ ...body, payload: null }, 400);
    await post({ ...body, type: 'change_request' }, 401);
    await post({ ...body, sourceChannel: 'client_portal' }, 401);
    expect(kvStore.size).toBe(0);
  });

  it('blocks disallowed senders before storing contact data or counting requests', async () => {
    const blockedDomain = 'test.com';
    const blocked = await post({ ...form, submitterEmail: 'sam@TEST.COM' }, 403);
    expect(blocked).toMatchObject({ blockedDomain, warning: true });
    const [blockedIpAddress] = BLOCKED_IP_ADDRESSES;
    const res = await app.request('/', {
      method: 'POST',
      headers: { 'X-Forwarded-For': blockedIpAddress },
      body: JSON.stringify(form),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ warning: true, blockedIpAddress });
    expect(kvStore.size).toBe(0);
  });

  it('limits each normalised email to five per rolling hour and expires only the oldest entry', async () => {
    const submit = (submitterEmail: string, status = 201) =>
      post({ ...form, submitterEmail }, status);
    const start = Date.now();
    await submit(email.toUpperCase());
    for (let i = 1; i < 5; i++) {
      vi.setSystemTime(start + i * 1000);
      await submit(email);
    }
    vi.setSystemTime(start + 5000);
    await submit(email, 429);
    await submit('other@example.org');
    expect((await call('/count/new')).count).toBe(6);
    vi.setSystemTime(start + 3600000);
    await submit(email);
    await submit(email.toUpperCase(), 429);
    expect((await call('/count/new')).count).toBe(7);
  });
});

describe('submissions inbox', () => {
  it('keeps the newest records first and applies type and status filters together', async () => {
    const sender = { submitterEmail: email.toUpperCase(), submitterName: ' Sam ' };
    const { data: quote } = await post({ ...form, ...sender, status: 'archived' });
    expect(quote).toMatchObject({
      ...form,
      submitterEmail: email,
      submitterName: 'Sam',
      status: 'new',
    });
    vi.setSystemTime(Date.now() + 1000);
    const { data: contact } = await post({ ...form, type: 'contact' });
    expect((await call('/')).data).toEqual([contact, quote]);
    await submissionsService.update(quote.id, { status: 'archived' }, 'staff');
    expect((await call('/?type=quote&status=new')).data).toEqual([]);
    expect((await call('/?status=new')).data).toEqual([contact]);
    expect((await call('/?type=quote')).data).toMatchObject([
      { id: quote.id, status: 'archived', updatedBy: 'staff' },
    ]);
    await call('/?status=invalid', 400);
    expect((await call('/count/new')).count).toBe(1);
  });

  it('merges updates, preserves untouched data and distinguishes deletion from archival', async () => {
    const { data } = await post(form);
    const path = '/' + data.id;
    const edit = { method: 'PATCH' };
    await call(path, 400, { ...edit, body: { status: 'invalid' } });
    expect((await call(path)).data).toEqual(data);
    const body = { status: 'pending', assignedTo: 'staff', notes: 'Call', payload: { cover: 200 } };
    const { data: updated } = await call(path, 200, { ...edit, body });
    expect(updated).toMatchObject({
      ...body,
      payload: { product: 'Life', cover: 200 },
      submittedAt: data.submittedAt,
    });
    expect((await call(path)).data).toEqual(updated);
    expect((await call('/count/new')).count).toBe(0);
    await call(path, 200, { method: 'DELETE' });
    await call(path, 404);
    await expect(submissionsService.update(data.id, { notes: 'Late' })).rejects.toThrow(
      'Submission not found',
    );
    expect(kvStore.has('submission:' + data.id)).toBe(false);
  });
});

describe('admin invitations', () => {
  const formUrl = 'https://example.org/form';
  const body = { recipientEmail: email.toUpperCase(), formUrl };
  const invite = (body: object, status = 200) => call('/invite', status, { method: 'POST', body });

  it('refuses client requests and invalid addresses before sending', async () => {
    await call('/invite', 403, { method: 'POST', as: 'client', body });
    await invite({ ...body, recipientEmail: 'invalid' }, 400);
    expect(send).not.toHaveBeenCalled();
  });

  it('includes a personal note in both HTML and plain text', async () => {
    const personalMessage = 'Hello\nPlease review';
    const custom = { emailSubject: 'Review', emailButtonLabel: 'Open', emailBody: '<p>Form</p>' };
    expect(
      (await invite({ ...body, ...custom, recipientName: ' Sam ', personalMessage })).success,
    ).toBe(true);
    expect(render.mock.calls[0][1]).toMatchObject({
      greeting: 'Dear Sam,',
      buttonUrl: formUrl,
      buttonLabel: 'Open',
    });
    expect(send.mock.calls[0][0]).toMatchObject({
      kind: 'request_invitation',
      to: email,
      subject: 'Review',
      html: expect.stringContaining('Hello<br />Please review'),
      text: expect.stringContaining(personalMessage),
    });
  });

  it('writes what staff typed as text in the email', async () => {
    const personalMessage = 'Fees < 1%\n<b>Call me</b>';
    await invite({ ...body, recipientName: 'Sam <Jnr>', emailSubject: 'Q & A', personalMessage });
    expect(render.mock.calls[0]).toMatchObject([
      expect.stringContaining('Fees &lt; 1%<br />&lt;b&gt;Call me&lt;/b&gt;'),
      { greeting: 'Dear Sam &lt;Jnr&gt;,', subtitle: 'Q &amp; A' },
    ]);
    expect(send.mock.calls[0][0]).toMatchObject({
      subject: 'Q & A',
      text: expect.stringMatching(/^Dear Sam <Jnr>,/),
    });
  });

  it('uses the default greeting and reports a failed delivery', async () => {
    send.mockResolvedValueOnce(false);
    expect((await invite(body, 500)).success).toBe(false);
    expect(render.mock.calls[0][1]).toMatchObject({
      greeting: 'Dear Client,',
      buttonLabel: 'Get Started',
    });
    expect(send.mock.calls[0][0].text).toContain(formUrl);
  });
});
