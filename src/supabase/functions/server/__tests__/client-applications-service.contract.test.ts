/** Exercise both onboarding paths with the real session guard, in-memory KV and stubbed email. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { seedAuthUser, USER_ID } from './helpers/auth-routes-harness.ts';
import * as kv from '../kv_store.tsx';
import { clientApplicationsService as service } from '../client-applications-service.ts';
import app from '../client-applications-routes.ts';
import { completeAnswers } from '../../../../shared/client-application/__tests__/completeAnswers.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/auth-routes-harness.ts')).makeSupabaseMock(),
);
const mail = vi.hoisted(() => ({
  sendAdminApplicationNotification: vi.fn(),
  sendClientApplicationReceivedEmail: vi.fn(),
}));
vi.mock('../email-service.ts', () => mail);

const profile = `user_profile:${USER_ID}:personal_info`;
const client = { type: 'client', userId: USER_ID, timestamp: '2026-04-01T10:00:00Z' } as const;
const admin = { ...client, type: 'admin', userId: 'staff' } as const;
const details = {
  ...completeAnswers,
  firstName: 'Alex',
  lastName: 'Botha',
  emailAddress: 'alex@example.test',
  signatureFullName: 'Alex Botha',
};
/** The answers a page needs before the next one opens: all but these. */
const needed = Object.keys(details).filter((f) => !['middleName', 'maritalRegime'].includes(f));
const post = (path: string, body: unknown) => request(app, path, { method: 'POST', body });

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  seedAuthUser({ role: 'client' });
  kvStore.set(profile, { accountStatus: 'no_application', metadata: { source: 'web' } });
});
afterEach(() => vi.unstubAllGlobals());

describe('application ownership and edits', () => {
  it('resumes the newest current application, ignoring step rows and other owners', async () => {
    for (const [id, day, extra] of [
      ['old', 1, {}],
      ['current', 2, {}],
      ['retired', 3, { deprecated: true }],
      ['current:step_1', 4, { stepNumber: 1 }],
      ['other', 5, { user_id: 'other' }],
    ] as const) {
      kvStore.set(`application:${id}`, {
        id,
        user_id: USER_ID,
        created_at: `2026-01-0${day}`,
        ...extra,
      });
    }
    expect(await service.create(USER_ID)).toMatchObject({ id: 'current' });
    expect(await service.getOrCreate(USER_ID)).toMatchObject({ id: 'current' });
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('denies another client edits, submission and access to saved steps without side effects', async () => {
    const { id } = await service.create(USER_ID);
    await service.saveStep(String(id), 1, { firstName: 'Alex' }, client);
    const before = new Map(kvStore);
    seedAuthUser({ id: 'other', role: 'client' });
    const body = { userId: USER_ID, applicationData: details };
    expect((await post('/save-progress', body)).status).toBe(403);
    expect((await post('/submit', body)).status).toBe(403);
    expect(
      (await post('/step/1', { applicationId: id, data: details, completedBy: client })).status,
    ).toBe(403);
    expect((await request(app, `/steps/${id}`)).status).toBe(403);
    expect(kvStore).toEqual(before);
    expect(mail.sendAdminApplicationNotification).not.toHaveBeenCalled();
  });

  it.each([0, 6])('rejects step %i before changing either record', async (step) => {
    const { id } = await service.create(USER_ID);
    await expect(service.saveStep(String(id), step, details, client)).rejects.toThrow(
      /Invalid step/,
    );
    expect(await service.getStep(String(id), step)).toBeNull();
    expect(await service.getById(String(id))).toMatchObject({
      status: 'draft',
      stepsCompleted: [],
    });
  });

  it('refuses to create orphan steps or progress for a missing application', async () => {
    await expect(service.saveStep('gone', 1, details, client)).rejects.toThrow(/not found/);
    await expect(service.saveProgress('gone', details, USER_ID)).rejects.toThrow(/not found/);
    await expect(service.submit('gone', client)).rejects.toThrow(/not found/);
    expect(kv.set).not.toHaveBeenCalled();
  });
});

describe('the address on an application', () => {
  // It is the one of the account, and every email goes to that one: another
  // typed on the form was shown to staff and changed nothing else.
  it.each([
    ['of the whole form', '/save-progress', { applicationData: { emailAddress: 'typed@x.test' } }],
    ['of one page', '/step/2', { data: { emailAddress: 'typed@x.test' }, completedBy: client }],
  ])('stays as it is on a save %s', async (_what, path, body) => {
    kvStore.set('application:a1', {
      id: 'a1',
      user_id: USER_ID,
      status: 'invited',
      created_at: '2026-01-01',
      application_data: { firstName: 'Alex', emailAddress: details.emailAddress },
    });
    const res = await post(path, { userId: USER_ID, applicationId: 'a1', ...body });
    expect(res.status).toBe(200);
    expect(await service.getById('a1')).toMatchObject({
      status: 'in_progress',
      application_data: { firstName: 'Alex', emailAddress: details.emailAddress },
    });
  });
});

describe('submission for review', () => {
  it('merges client edits, persists the review status and notifies each party once', async () => {
    const saved = await post('/save-progress', {
      userId: USER_ID,
      applicationData: { ...details, termsAccepted: false },
    });
    expect(saved.status).toBe(200);
    const {
      data: { applicationId },
    } = await saved.json();
    expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'application_in_progress' });
    const res = await post('/submit', {
      userId: USER_ID,
      applicationData: { termsAccepted: true },
    });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toMatchObject({
      id: applicationId,
      status: 'submitted',
      user_id: USER_ID,
      submittedBy: { type: 'client', userId: USER_ID },
      application_data: { ...details, currentStep: 5 },
    });
    expect(await service.getById(applicationId)).toEqual(data);
    expect(kvStore.get(profile)).toMatchObject({
      accountStatus: 'submitted_for_review',
      applicationStatus: 'submitted',
      metadata: { source: 'web', updatedAt: data.submittedAt },
    });
    await expect(service.submit(applicationId, client)).rejects.toThrow(/submitted/);
    // The staff screens read the number under this name.
    const applicationNumber = data.application_number;
    expect(applicationNumber).toMatch(/^APP-\d{4}-0001$/);
    expect(mail.sendAdminApplicationNotification).toHaveBeenCalledExactlyOnceWith({
      clientName: 'Alex Botha',
      clientEmail: details.emailAddress,
      applicationType: 'Personal Client',
      applicationNumber,
    });
    expect(mail.sendClientApplicationReceivedEmail).toHaveBeenCalledExactlyOnceWith({
      to: details.emailAddress,
      clientName: 'Alex Botha',
      applicationNumber,
    });
  });

  // Every sign-up, invitation and import stores the number as `application_number`;
  // the emails looked for the other name only and went out without one.
  it.each(['application_number', 'applicationNumber'])(
    'names the application in both emails when it is stored as %s',
    async (field) => {
      kvStore.set('application:a1', {
        id: 'a1',
        user_id: USER_ID,
        status: 'invited',
        created_at: '2026-01-01',
        [field]: 'APP-2026-0042',
        application_data: details,
      });
      expect((await post('/submit', { userId: USER_ID })).status).toBe(200);
      const named = expect.objectContaining({ applicationNumber: 'APP-2026-0042' });
      expect(mail.sendAdminApplicationNotification).toHaveBeenCalledExactlyOnceWith(named);
      expect(mail.sendClientApplicationReceivedEmail).toHaveBeenCalledExactlyOnceWith(named);
    },
  );

  it('refuses a partial set of steps before notifying reviewers', async () => {
    const id = String((await service.create(USER_ID)).id);
    await service.saveStep(id, 1, { firstName: 'Alex' }, client);
    const response = await post('/submit', { userId: USER_ID });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('Step 1 of 5') });
    expect(await service.getById(id)).toMatchObject({ status: 'in_progress', submittedAt: null });
    expect(mail.sendAdminApplicationNotification).not.toHaveBeenCalled();
    expect(mail.sendClientApplicationReceivedEmail).not.toHaveBeenCalled();
  });

  it('allows a complete bulk submission to replace a partial step draft', async () => {
    const id = String((await service.create(USER_ID)).id);
    await service.saveStep(id, 1, { firstName: 'Old' }, admin);
    const response = await post('/submit', { userId: USER_ID, applicationData: details });
    expect(response.status).toBe(200);
    expect(await service.getById(id)).toMatchObject({
      status: 'submitted',
      application_data: details,
    });
  });

  it.each(['submitted', 'under_review', 'approved', 'declined'])(
    'blocks late draft writes and repeated submissions on a %s application',
    async (status) => {
      const application = await service.create(USER_ID);
      kvStore.set(`application:${application.id}`, {
        ...application,
        status,
        application_data: details,
      });
      const before = new Map(kvStore);
      const edit = { firstName: 'Changed' };
      for (const path of ['/save-progress', '/submit']) {
        const response = await post(path, { userId: USER_ID, applicationData: edit });
        expect(response.status).toBe(409);
      }
      const step = await post('/step/1', {
        applicationId: application.id,
        data: edit,
        completedBy: client,
      });
      expect(step.status).toBe(409);
      expect(kvStore).toEqual(before);
      expect(mail.sendAdminApplicationNotification).not.toHaveBeenCalled();
    },
  );

  it.each(['step', 'bulk'])(
    'rejects a %s save when submission wins between reading and writing the draft',
    async (path) => {
      const id = String((await service.create(USER_ID)).id);
      await service.saveStep(id, 1, details, client);
      const draft = await service.getById(id);
      const priorStep = await service.getStep(id, 1);

      // Both paths have read the draft. The other writer commits before this save resumes.
      const edit = { firstName: 'Stale' };
      const pending =
        path === 'step'
          ? service.saveStep(id, 1, edit, admin)
          : service.saveProgress(id, edit, USER_ID);
      const submitted = { ...draft, status: 'submitted', submittedBy: client };
      kvStore.set(`application:${id}`, submitted);

      await expect(pending).rejects.toMatchObject({ statusCode: 409 });
      expect(await service.getById(id)).toEqual(submitted);
      expect(await service.getStep(id, 1)).toEqual(priorStep);
      expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'no_application' });
    },
  );

  it('commits and notifies only once when two submissions read the same draft', async () => {
    const id = String((await service.create(USER_ID)).id);
    await service.saveProgress(id, details, USER_ID);
    const attempts = await Promise.allSettled([
      service.submit(id, client),
      service.submit(id, admin),
    ]);
    expect(attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: 'fulfilled' }),
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({ statusCode: 409 }),
        }),
      ]),
    );
    expect(await service.getById(id)).toMatchObject({ status: 'submitted' });
    expect(mail.sendAdminApplicationNotification).toHaveBeenCalledOnce();
    expect(mail.sendClientApplicationReceivedEmail).toHaveBeenCalledOnce();
  });

  it('returns a conflict if the draft changes while the final form is being saved', async () => {
    await service.create(USER_ID);
    vi.mocked(kv.setIfFieldEquals).mockResolvedValueOnce(false);
    const response = await post('/submit', { userId: USER_ID, applicationData: details });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'APPLICATION_CHANGED' });
    expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'no_application' });
    expect(mail.sendAdminApplicationNotification).not.toHaveBeenCalled();
    expect(mail.sendClientApplicationReceivedEmail).not.toHaveBeenCalled();
  });

  it('does not undo a review status if the profile changes during the progress update', async () => {
    const draft = await service.create(USER_ID);
    const submitted = { accountStatus: 'submitted_for_review', applicationStatus: 'submitted' };
    kvStore.set(profile, submitted);
    vi.mocked(kv.get)
      .mockResolvedValueOnce(draft)
      .mockResolvedValueOnce({ accountStatus: 'draft' });
    await service.saveProgress(String(draft.id), details, USER_ID);
    expect(kvStore.get(profile)).toEqual(submitted);
  });

  it('still initializes progress for a legacy profile with no account status', async () => {
    const { id } = await service.create(USER_ID);
    kvStore.set(profile, { firstName: 'Alex' });
    await service.saveProgress(String(id), details, USER_ID);
    expect(kvStore.get(profile)).toMatchObject({
      firstName: 'Alex',
      accountStatus: 'application_in_progress',
    });
  });

  it('keeps the last edit and author per step when staff complete an application', async () => {
    const id = String((await service.create(USER_ID, 'admin_invite')).id);
    await service.saveStep(id, 2, { lastName: 'Old' }, client);
    const steps = [
      { firstName: 'Alex' },
      { lastName: 'Botha' },
      { emailAddress: details.emailAddress },
      { cellphoneNumber: details.cellphoneNumber },
      { ...details, firstName: undefined, lastName: undefined },
    ];
    for (const [index, data] of steps.entries()) await service.saveStep(id, index + 1, data, admin);
    expect(await service.getStep(id, 2)).toMatchObject({ data: steps[1], completedBy: admin });
    expect(await service.getById(id)).toMatchObject({
      status: 'in_progress',
      stepsCompleted: [1, 2, 3, 4, 5],
    });
    mail.sendClientApplicationReceivedEmail.mockRejectedValueOnce(new Error('Mail unavailable'));
    await service.submit(id, admin);
    expect(await service.getById(id)).toMatchObject({
      user_id: USER_ID,
      status: 'submitted',
      submittedBy: admin,
      application_data: details,
    });
    expect(kvStore.get(profile)).toMatchObject({ applicationStatus: 'submitted' });
  });

  // Until December 2026 only a name, contact details, the terms and a signature
  // were asked for: applications reached the office without an identity number.
  it.each(needed)('blocks a bulk submission missing %s before notification', async (field) => {
    const id = String((await service.create(USER_ID)).id);
    const none = typeof details[field as keyof typeof details] === 'string' ? '' : false;
    await service.saveProgress(id, { ...details, [field]: none }, USER_ID);
    await expect(service.submit(id, client)).rejects.toThrow(/Cannot submit/);
    expect(await service.getById(id)).toMatchObject({ status: 'in_progress', submittedAt: null });
    expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'application_in_progress' });
    expect(mail.sendClientApplicationReceivedEmail).not.toHaveBeenCalled();
    expect(mail.sendAdminApplicationNotification).not.toHaveBeenCalled();
  });

  it.each([
    ['bulk form', { ...details, termsAccepted: 'false' }],
    ['all steps', { ...details, termsAccepted: false }],
    ['all steps with a blank signature', { ...details, signatureFullName: '   ' }],
  ] as const)('validates consent and signature on the final data from %s', async (path, data) => {
    const id = String((await service.create(USER_ID)).id);
    if (path === 'bulk form') {
      await service.saveProgress(id, data, USER_ID);
    } else {
      for (let step = 1; step <= 5; step++)
        await service.saveStep(id, step, step === 5 ? data : {}, admin);
    }
    expect((await post('/submit', { userId: USER_ID })).status).toBe(400);
    expect(await service.getById(id)).toMatchObject({ status: 'in_progress', submittedAt: null });
    expect(mail.sendAdminApplicationNotification).not.toHaveBeenCalled();
  });

  it('honours the most recent consent when a client edits a five-step draft', async () => {
    const id = String((await service.create(USER_ID)).id);
    for (let step = 1; step <= 5; step++) {
      await service.saveStep(id, step, step === 5 ? details : {}, admin);
    }
    const res = await post('/submit', {
      userId: USER_ID,
      applicationData: { termsAccepted: false },
    });
    expect(res.status).toBe(400);
    expect(await service.getById(id)).toMatchObject({
      status: 'in_progress',
      application_data: { termsAccepted: false },
    });
    expect(mail.sendAdminApplicationNotification).not.toHaveBeenCalled();
  });

  it('never acknowledges or announces a submission whose primary write failed', async () => {
    const id = String((await service.create(USER_ID)).id);
    await service.saveProgress(id, details, USER_ID);
    vi.mocked(kv.setIfFieldEquals).mockRejectedValueOnce(new Error('Store offline'));
    await expect(service.submit(id, client)).rejects.toThrow('Store offline');
    expect(await service.getById(id)).toMatchObject({ status: 'in_progress' });
    expect(kvStore.get(profile)).toMatchObject({ accountStatus: 'application_in_progress' });
    expect(mail.sendClientApplicationReceivedEmail).not.toHaveBeenCalled();
    expect(mail.sendAdminApplicationNotification).not.toHaveBeenCalled();
  });
});
