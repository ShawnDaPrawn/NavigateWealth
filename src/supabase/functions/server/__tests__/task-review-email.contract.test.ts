/**
 * The email that says a To-Do card is ready for review: one, to the person who
 * reviews it, whoever sent the card. It leaves with the firm's name on it, so
 * what an agent or a colleague typed is checked before it goes in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.stubGlobal('Deno', { env: { get: () => 'test' } });
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('jsr:@supabase/supabase-js@2.49.8', async () =>
  (await import('./helpers/task-reader.ts')).taskClient(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(['admin'], 'denied'),
}));
const mail = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock('../email-core.ts', async (actual) => ({
  ...(await actual<typeof import('../email-core.ts')>()),
  ...mail,
}));
const cards = vi.hoisted(() => ({ sendCard: vi.fn(), taskAgentView: vi.fn() }));
vi.mock('../repositories/task-agents.ts', () => cards);

import app from '../tasks-routes.ts';
import type { StoredConnection } from '../repositories/vault-store.ts';
import { sendForReview } from '../vault-task-tools.ts';

const id = crypto.randomUUID();
const seed = {
  id,
  title: 'Download the fund statement',
  status: 'in_progress',
  priority: 'medium',
  due_date: '2027-01-09',
  assignee_id: 'worker',
  assigned_by: 'giver',
  created_at: '2026-12-01T08:00:00.000Z',
  updated_at: '2026-12-01T08:00:00.000Z',
  sort_order: 0,
};
const link = 'https://www.navigatewealth.co/admin?module=tasks&task=' + id;

const person = (who: string, firstName: string, capabilities = ['view', 'edit'], extra = {}) => {
  kvStore.set('personnel:profile:' + who, {
    id: who,
    firstName,
    lastName: 'Example',
    email: who + '@example.com',
    status: 'active',
    ...extra,
  });
  kvStore.set('permissions:' + who, {
    personnelId: who,
    modules: { tasks: { access: true, capabilities } },
  });
};
const patch = (data: Record<string, unknown>, actor = 'worker') =>
  app.request('/' + id, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer test', 'x-test-user': actor, 'x-test-role': 'admin' },
    body: JSON.stringify({ expected_updated_at: seed.updated_at, ...data }),
  });
const send = (waiting_reason: string | null = 'Saved it to the file', actor?: string) =>
  patch({ status: 'awaiting_approval', waiting_reason }, actor);

const agent = { id: 'conn', name: 'Claude' } as StoredConnection;
const sendAsAgent = (summary = 'Downloaded the statement', dry_run = false) => {
  cards.taskAgentView.mockResolvedValue({ work: { agentId: 'conn', givenBy: 'giver' } });
  // As send_agent_task does in the database.
  cards.sendCard.mockImplementation(async () => {
    if (dry_run) return { sent: false, unticked: 0 };
    kvStore.set('task:' + id, {
      ...seed,
      status: 'awaiting_approval',
      reviewer_id: 'giver',
      waiting_reason: summary,
      updated_at: '2026-12-23T09:06:00.000Z',
    });
    return { sent: true, unticked: 0 };
  });
  return sendForReview(agent, { task_id: id, summary, dry_run });
};
const sent = () => mail.sendEmail.mock.calls.map(([email]) => email);

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  mail.sendEmail.mockResolvedValue(true);
  kvStore.set('task:' + id, seed);
  person('worker', 'Thandi');
  person('giver', 'Shawn');
});
afterEach(() => {
  delete (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime;
});

describe('who gets it', () => {
  it('emails whoever assigned the task when a colleague sends it for review', async () => {
    expect((await send()).status).toBe(200);
    expect(sent()).toHaveLength(1);
    const [email] = sent();
    expect(email).toMatchObject({
      kind: 'task_review',
      to: 'giver@example.com',
      subject: 'Ready for your review: Download the fund statement',
    });
    expect(email.html).toContain('Hi Shawn,');
    expect(email.html).toContain('Thandi Example has sent you a task for review.');
    expect(email.html).toContain('Saved it to the file');
    // Staff mail: naming the client would file it under that client's emails.
    expect(email).not.toHaveProperty('clientId');
  });

  it('emails the reviewer when an agent sends its card for review', async () => {
    kvStore.set('task_checklist:' + id, [
      { id: 'a', text: 'Sign in', completed: true },
      { id: 'b', text: 'Download', completed: false },
    ]);
    kvStore.set('task_attachments:' + id, [{ id: 'f', name: 'statement.pdf' }]);
    expect(await sendAsAgent()).toMatchObject({ sent: true, reviewer: 'Shawn Example' });
    expect(sent()).toHaveLength(1);
    const { to, html, text } = sent()[0];
    expect(to).toBe('giver@example.com');
    expect(html).toContain('Claude has sent you a task for review.');
    for (const fact of [
      'Done by: Claude, at 11:06 on 23 December 2026',
      'Checklist: 1 of 2 ticked',
      'Files: 1 on the card',
      'Due: 9 January 2027',
      'Open the review: ' + link,
    ])
      expect(text).toContain(fact);
    expect(html).toContain('href="' + link + '"');
  });

  it('sends nothing for a preview, or for a later edit of a card in review', async () => {
    await sendAsAgent('Downloaded it', true);
    expect(sent()).toEqual([]);
    kvStore.set('task:' + id, { ...seed, status: 'awaiting_approval', reviewer_id: 'giver' });
    expect((await patch({ waiting_reason: 'One more thing' })).status).toBe(200);
    expect(sent()).toEqual([]);
  });

  it('never emails the person who sent it', async () => {
    expect((await send('Done', 'giver')).status).toBe(200);
    expect(kvStore.get('task:' + id)).toMatchObject({ reviewer_id: 'giver' });
    expect(sent()).toEqual([]);
  });

  it('emails nobody who has left or may no longer approve', async () => {
    person('giver', 'Shawn', ['view', 'edit'], { status: 'suspended' });
    await sendAsAgent();
    person('giver', 'Shawn', ['view']);
    await sendAsAgent();
    expect(sent()).toEqual([]);
  });
});

describe('what it says', () => {
  it('leaves out client numbers, links and anything that looks like a password', async () => {
    kvStore.set('task:' + id, { ...seed, title: 'Statement for ID 8001015009087' });
    await send('Account number 62812345678. Sign in at https://evil.example/x or evil.com/login');
    let [email] = sent();
    expect(email.subject).toBe('Ready for your review: Statement for ID [number removed]');
    for (const part of [email.html, email.text]) {
      expect(part).not.toMatch(/8001015009087|62812345678|evil\./);
      expect(part).toContain('[link removed]');
    }
    mail.sendEmail.mockClear();
    kvStore.set('task:' + id, seed);
    await send('Password: hunter2');
    [email] = sent();
    expect(email.html + email.text).not.toContain('hunter2');
  });

  it.each([
    'review-portal.click/login',
    'support@reviewer.me',
    'evil.zip',
    'EVIL.Example:8080',
    'пример.рф',
    'xn--e1afmkfd.xn--p1ai/x',
    'ftp://203.0.113.7/x',
    'evil.click,statement.pdf',
    'evil.click/statement.pdf',
    'evil.click_statement.pdf',
  ])('leaves out %s, whatever it ends in', async (address) => {
    await send(`Sign in at ${address} to see it`);
    const [{ html, text }] = sent();
    for (const part of [html, text]) {
      expect(part).not.toContain(address);
      expect(part).toContain('“Sign in at [link removed] to see it”');
    }
  });

  it('keeps file names, amounts, times and short forms', async () => {
    const note =
      'Saved Smith_RA_2026.pdf, fee-table.v2.xlsx and "letter.docx". R1.5m, 1.25% p.a., i.e. at 11.06am.';
    await send(note);
    expect(sent()[0].text).toContain(note);
  });

  it('shortens a long note, and shows what was typed as text, never as markup', async () => {
    await send('<img src=x onerror=alert(1)> ' + 'word '.repeat(90));
    const [{ html, text }] = sent();
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x');
    expect(text).toContain('…');
    expect(text.length).toBeLessThan(800);
  });

  it('says nothing about steps, files, a date or a note the card does not have', async () => {
    kvStore.set('task:' + id, { ...seed, due_date: null });
    await send(null);
    const [{ text }] = sent();
    expect(text).toContain('Done by: Thandi Example');
    expect(text).not.toMatch(/Checklist|Files|Due|“/);
  });
});

describe('when it cannot be sent', () => {
  it.each([
    ['the provider refuses it', () => mail.sendEmail.mockResolvedValue(false)],
    ['the provider cannot be reached', () => mail.sendEmail.mockRejectedValue(new Error('down'))],
  ])('the card still moves to Review: %s', async (_why, fail) => {
    fail();
    expect((await send()).status).toBe(200);
    expect(kvStore.get('task:' + id)).toMatchObject({ status: 'awaiting_approval' });
    kvStore.set('task:' + id, seed);
    expect(await sendAsAgent()).toMatchObject({ sent: true });
    expect(sent()).toHaveLength(2);
  });

  it('does not keep the sender waiting for the provider', async () => {
    const waitUntil = vi.fn();
    vi.stubGlobal('EdgeRuntime', { waitUntil });
    mail.sendEmail.mockReturnValue(new Promise(() => {}));
    expect((await send()).status).toBe(200);
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });
});
