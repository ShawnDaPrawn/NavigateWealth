/** compliance-notify.ts: who is told, what an email may say, and when nothing is sent. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { env, sendEmail, emailState, permissionSets } = vi.hoisted(() => {
  const env = new Map<string, string>();
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => env.get(key) },
  };
  return {
    env,
    sendEmail: vi.fn(async (_params: Record<string, unknown>) => true),
    emailState: { configured: true },
    permissionSets: [] as Array<Record<string, unknown>>,
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: { getAllPermissions: async () => permissionSets },
}));
vi.mock('../email-service.ts', () => ({
  sendEmail,
  isEmailConfigured: () => emailState.configured,
  getFooterSettings: async () => ({}),
  createEmailTemplate: (content: string, options: Record<string, unknown>) =>
    `${String(options.title)}|${String(options.greeting)}|${content}|${String(options.buttonUrl)}|${String(options.footerNote ?? '')}`,
}));

import { kvStore } from './helpers/contract-harness.ts';
import {
  complianceApprovers,
  digestLines,
  notifyConcernRaised,
  notifyNightlyDigest,
  notifyReportApproved,
  notifyReportAwaitingApproval,
  notifyReportSentBack,
  notifySanctionsMatchConfirmed,
  parseNotifyOverride,
  type DigestFigures,
} from '../compliance-notify.ts';

const staff = (id: string, extra: Record<string, unknown> = {}) =>
  kvStore.set(`personnel:profile:${id}`, {
    id,
    email: `${id}@example.co.za`,
    firstName: id.toUpperCase(),
    lastName: 'Person',
    status: 'active',
    ...extra,
  });
const grant = (personnelId: string, capabilities: string[] | undefined, access = true) =>
  permissionSets.push({ personnelId, modules: { compliance: { access, capabilities } } });

const report = {
  id: 'r-1',
  number: 'RR-2026-0007',
  subjectName: 'Thandi Mokoena',
  band: 'high' as const,
  createdBy: 'adv',
  createdByName: 'Adviser One',
};
const adviser = { id: 'adv', name: 'Adviser One' };
const officer = { id: 'ki', name: 'Key Individual' };

const sent = () => sendEmail.mock.calls.map(([p]) => p as Record<string, string>);
const whole = (p: Record<string, string>) => [p.subject, p.html, p.text].join('\n');
const storedTasks = () =>
  [...kvStore.entries()].filter(([k]) => k.startsWith('task:')).map(([, v]) => v as any);

const tonight = (): DigestFigures['tonight'] => ({
  reviewDrafts: { created: 0, numbers: [], note: '' },
  rescreen: { screened: 0, alerts: 0, completed: [], remaining: [], note: '' },
  staleLists: [],
  digest: { sent: false, recipients: 0, note: '' },
});
const quiet = (): DigestFigures => ({
  awaitingApproval: [],
  stopped: [],
  openAlerts: 0,
  concernsBeingAssessed: 0,
  reviewsOverdue: 0,
  obligationsOverdue: 0,
  obligationsDueSoon: 0,
  tonight: tonight(),
});

beforeEach(() => {
  kvStore.clear();
  env.clear();
  permissionSets.length = 0;
  sendEmail.mockClear();
  sendEmail.mockResolvedValue(true);
  emailState.configured = true;
});

describe('complianceApprovers', () => {
  it('takes only staff given approve on purpose, plus super admins', async () => {
    staff('ki');
    grant('ki', ['view', 'approve']);
    staff('legacy'); // no capabilities ticked: everything else, but not approve
    grant('legacy', []);
    staff('undefined-caps');
    grant('undefined-caps', undefined);
    staff('viewer');
    grant('viewer', ['view', 'edit']);
    staff('no-access');
    grant('no-access', ['approve'], false);
    staff('suspended', { status: 'suspended' });
    grant('suspended', ['approve']);
    staff('pending', { status: 'pending' });
    grant('pending', ['approve']);
    staff('no-email', { email: '' });
    grant('no-email', ['approve']);
    staff('twin', { email: 'KI@example.co.za' });
    grant('twin', ['approve']);
    staff('owner', { email: 'Shawn@NavigateWealth.co' });
    grant('ghost', ['approve']); // permissions without a profile

    const approvers = await complianceApprovers();
    expect(approvers.map((a) => a.email).sort()).toEqual([
      'ki@example.co.za',
      'shawn@navigatewealth.co',
    ]);
    expect(approvers.find((a) => a.id === 'ki')).toMatchObject({ name: 'KI Person' });
  });

  it('still tells a super admin who has no staff profile', async () => {
    expect(await complianceApprovers()).toEqual([
      { id: '', name: '', email: 'shawn@navigatewealth.co' },
    ]);
  });

  it('reads the override as a clean list', () => {
    expect(parseNotifyOverride(' A@x.co , b@y.co,a@x.co, nonsense ,')).toEqual([
      'a@x.co',
      'b@y.co',
    ]);
    expect(parseNotifyOverride(undefined)).toEqual([]);
  });
});

describe('what is sent', () => {
  beforeEach(() => {
    staff('ki');
    grant('ki', ['approve']);
    staff('owner', { email: 'shawn@navigatewealth.co' });
    staff('adv');
  });

  it('report awaiting approval: name and number only, one task per approver', async () => {
    const result = await notifyReportAwaitingApproval(report, adviser);
    expect(result).toEqual({ sent: 2, tasks: 2 });
    const email = sent().find((p) => p.to === 'ki@example.co.za')!;
    expect(email.kind).toBe('compliance_report_awaiting');
    expect(email.subject).toBe('Risk report RR-2026-0007 is waiting for your approval');
    const text = whole(email);
    expect(text).toContain('Thandi Mokoena');
    expect(text).toContain('High');
    expect(text).toContain('Adviser One');
    expect(text).toContain(
      'https://www.navigatewealth.co/admin?module=compliance&tab=rmcp&report=r-1',
    );
    expect(email.html).toContain('Hi KI,');
    expect(email.text).toContain('Open the report: https://');

    const tasks = storedTasks();
    expect(tasks.map((t) => t.assignee_id).sort()).toEqual(['ki', 'owner']);
    expect(tasks[0]).toMatchObject({
      status: 'new',
      priority: 'high',
      created_by: 'compliance-automation',
      assignee_initials: expect.stringMatching(/^[A-Z]{2}$/),
      tags: ['compliance', 'automated-alert'],
    });
    expect(new Set(tasks.map((t) => t.sort_order)).size).toBe(2);

    // The same report again: the email goes out, the open tasks are not doubled.
    expect(await notifyReportAwaitingApproval(report, adviser)).toEqual({ sent: 2, tasks: 0 });
    expect(storedTasks()).toHaveLength(2);

    // An approver who finished their task gets a new one next time.
    const [done] = storedTasks();
    kvStore.set(`task:${done.id}`, { ...done, status: 'completed' });
    expect((await notifyReportAwaitingApproval(report, adviser)).tasks).toBe(1);
  });

  it('keeps an approval request without duplicating or auto-completing it', async () => {
    await notifyReportAwaitingApproval(report, adviser);
    const [first] = storedTasks();
    const held = { ...first, status: 'awaiting_approval' };
    kvStore.set('task:' + held.id, held);
    expect((await notifyReportAwaitingApproval(report, adviser)).tasks).toBe(0);
    await notifyReportApproved(report, officer);
    expect(kvStore.get('task:' + held.id)).toEqual(held);
  });

  it('escapes what staff typed', async () => {
    await notifyReportAwaitingApproval({ ...report, subjectName: '<b>Thandi</b>' }, adviser);
    expect(sent()[0]!.html).toContain('&lt;b&gt;Thandi&lt;/b&gt;');
    expect(sent()[0]!.html).not.toContain('<b>Thandi');
  });

  it('sends approver emails to the override, and tasks still to the approvers', async () => {
    env.set('NW_COMPLIANCE_NOTIFY_TO', 'compliance@firm.co.za, second@firm.co.za');
    const result = await notifyConcernRaised({
      entryId: 'e-1',
      type: 'Suspicious transaction',
      found: '2026-11-27',
      deadline: '2026-12-18',
    });
    expect(result).toEqual({ sent: 2, tasks: 2 });
    expect(sent().map((p) => p.to)).toEqual(['compliance@firm.co.za', 'second@firm.co.za']);
    expect(sent()[0]!.html).toContain('Hi,');
    expect(
      storedTasks()
        .map((t) => t.assignee_id)
        .sort(),
    ).toEqual(['ki', 'owner']);
  });

  it('sent back and approved go to whoever sent the report for approval', async () => {
    staff('para');
    // Started by the schedule, completed and sent for approval by a paraplanner.
    const scheduled = { ...report, createdBy: 'compliance-automation' };
    await notifyReportAwaitingApproval(scheduled, { id: 'para', name: 'Para Planner' });
    sendEmail.mockClear();

    await notifyReportSentBack(scheduled, 'Add the proof of address', officer);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      kind: 'compliance_report_sent_back',
      to: 'para@example.co.za',
    });
    expect(whole(sent()[0]!)).toContain('Add the proof of address');
    expect(whole(sent()[0]!)).toContain('Key Individual');
    expect(storedTasks().every((t) => t.status === 'completed')).toBe(true);

    sendEmail.mockClear();
    await notifyReportApproved(scheduled, officer);
    expect(sent()[0]).toMatchObject({
      kind: 'compliance_report_approved',
      to: 'para@example.co.za',
    });
    expect(whole(sent()[0]!)).toContain('The report is final');
  });

  it('falls back to whoever started the report, and tells nobody their own decision', async () => {
    await notifyReportApproved(report, officer);
    expect(sent()[0]!.to).toBe('adv@example.co.za');
    sendEmail.mockClear();
    expect(await notifyReportApproved({ ...report, createdBy: 'ki' }, officer)).toEqual({
      sent: 0,
      tasks: 0,
    });
    expect(await notifyReportSentBack({ ...report, createdBy: 'gone' }, 'x', officer)).toEqual({
      sent: 0,
      tasks: 0,
    });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('concern: the type, the dates and the register, nothing else', async () => {
    await notifyConcernRaised({
      entryId: 'e-1',
      type: 'Terrorist property',
      found: '2026-11-27',
      deadline: '2026-12-04',
    });
    const email = sent()[0]!;
    expect(email.kind).toBe('compliance_concern');
    const text = whole(email);
    expect(text).toContain('Terrorist property');
    expect(text).toContain('2026-11-27');
    expect(text).toContain('2026-12-04');
    expect(text).toContain('module=compliance&tab=registers&register=fic-reports');
    expect(text).toContain('names nobody on purpose');
    expect(storedTasks()[0]).toMatchObject({ priority: 'critical', due_date: '2026-12-04' });
  });

  it('sanctions match: the deadline and the rule, for a report and for a list', async () => {
    await notifySanctionsMatchConfirmed({
      kind: 'report',
      reportId: 'r-1',
      number: 'RR-2026-0007',
    });
    const fromReport = whole(sent()[0]!);
    expect(fromReport).toContain('RR-2026-0007');
    expect(fromReport).toContain('within 5 business days (FICA s28A)');
    expect(fromReport).toContain('Do not tell the person concerned');
    expect(fromReport).toContain('report=r-1');

    sendEmail.mockClear();
    await notifySanctionsMatchConfirmed({ kind: 'alert', alertId: 'a-1', listName: 'FIC list' });
    const fromAlert = whole(sent()[0]!);
    expect(fromAlert).toContain('FIC list');
    expect(fromAlert).toContain('tab=rmcp&rview=lists');
    expect(storedTasks()).toHaveLength(4);
  });
});

describe('the digest', () => {
  beforeEach(() => {
    staff('ki');
    grant('ki', ['approve']);
  });

  it('is empty when nothing needs attention, and then nothing is sent', async () => {
    expect(digestLines(quiet())).toEqual([]);
    expect(await notifyNightlyDigest(quiet())).toMatchObject({ sent: 0, lines: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('says which check did not run, so silence is never read as "nobody was found"', () => {
    expect(digestLines({ ...quiet(), failed: ['Screening everyone again'] })).toEqual([
      'Screening everyone again did not finish tonight, so its result is missing here. Open Compliance, RMCP, Automation to see why and run it again.',
    ]);
  });

  it('lists counts and report numbers', async () => {
    const figures: DigestFigures = {
      awaitingApproval: ['RR-2026-0001', 'RR-2026-0002'],
      stopped: ['RR-2026-0003'],
      openAlerts: 3,
      concernsBeingAssessed: 2,
      reviewsOverdue: 1,
      obligationsOverdue: 4,
      obligationsDueSoon: 1,
      tonight: {
        ...tonight(),
        reviewDrafts: { created: 1, numbers: ['RR-2026-0009'], note: '' },
        rescreen: {
          screened: 120,
          alerts: 1,
          completed: [],
          remaining: [{ listName: 'PEP list', screened: 120, total: 400 }],
          note: '',
        },
        staleLists: [
          { name: 'Sanctions list', state: 'stale', days: 120 },
          { name: 'Other list', state: 'empty', days: 0 },
        ],
      },
    };
    const lines = digestLines(figures);
    expect(lines).toEqual([
      '2 reports are waiting for approval: RR-2026-0001, RR-2026-0002.',
      '1 report is stopped on a confirmed sanctions match: RR-2026-0003.',
      '3 possible matches are waiting for a decision on the Screening lists page.',
      '2 concerns are being assessed in the Reports to the FIC register.',
      '1 rating review is overdue.',
      '4 obligations are overdue.',
      '1 obligation falls due in the next 7 days.',
      'Sanctions list is 120 days old, older than the RMCP allows. Upload the current version.',
      'Other list is required by FICA and has never been uploaded. Nobody is being checked against it.',
      'Tonight 1 review draft was started because ratings are due: RR-2026-0009.',
      'Tonight 120 people were screened again after a list changed, and 1 possible match was raised.',
      'Screening against PEP list is part-way: 120 of 400 people so far. It carries on by itself.',
    ]);
    const result = await notifyNightlyDigest(figures);
    expect(result).toMatchObject({ sent: 2, recipients: 2, lines: 12 });
    expect(sent()[0]).toMatchObject({
      kind: 'compliance_digest',
      subject: 'Compliance: 12 items need attention',
    });
    expect(storedTasks()).toHaveLength(0);
  });
});

describe('when nothing is sent', () => {
  beforeEach(() => {
    staff('ki');
    grant('ki', ['approve']);
    staff('adv');
  });

  it('sends no email when email is not set up, but still raises the task', async () => {
    emailState.configured = false;
    expect(await notifyReportAwaitingApproval(report, adviser)).toEqual({ sent: 0, tasks: 1 });
    expect(await notifyReportApproved(report, officer)).toEqual({ sent: 0, tasks: 0 });
    expect((await notifyNightlyDigest({ ...quiet(), openAlerts: 1 })).sent).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('does nothing at all when switched off', async () => {
    env.set('NW_COMPLIANCE_NOTIFY', ' OFF ');
    await notifyReportAwaitingApproval(report, adviser);
    await notifyReportSentBack(report, 'x', officer);
    await notifyReportApproved(report, officer);
    await notifyConcernRaised({ entryId: 'e', type: 't', found: 'f', deadline: 'd' });
    await notifySanctionsMatchConfirmed({ kind: 'alert', alertId: 'a', listName: 'l' });
    expect((await notifyNightlyDigest({ ...quiet(), openAlerts: 1 })).sent).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(storedTasks()).toHaveLength(0);
  });

  it('never throws: a refused or failing send is counted as not sent', async () => {
    sendEmail.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('provider down'));
    expect(await notifyReportAwaitingApproval(report, adviser)).toEqual({ sent: 0, tasks: 1 });
    sendEmail.mockRejectedValue(new Error('provider down'));
    expect((await notifyNightlyDigest({ ...quiet(), openAlerts: 1 })).sent).toBe(0);
  });
});
