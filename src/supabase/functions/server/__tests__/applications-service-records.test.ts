import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { ERROR_MESSAGES } from '../constants.ts';
import { getApplicationById, getApplications } from '../applications-service-queries.ts';
import {
  deprecateApplications,
  getDeprecatedApplications,
  undeprecateApplications,
} from '../applications-service-maintenance.ts';
import { inviteApplicant, resendInvite } from '../applications-service-invites.ts';

const admin = vi.hoisted(() => ({ getUserById: vi.fn(), createUser: vi.fn() }));
const reset = vi.hoisted(() => vi.fn());
const send = vi.hoisted(() => vi.fn());
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ auth: { admin } }) }));
vi.mock('../email-service.ts', () => ({ sendApplicationInviteEmail: send }));
vi.mock('../admin-client-onboarding-service.ts', () => ({
  AdminClientOnboardingService: { generatePasswordResetLink: reset },
}));

const userId = '10000000-0000-4000-8000-000000000001';
const goneId = '10000000-0000-4000-8000-000000000002';
const personalInfo = { firstName: 'Sam', lastName: 'Lee' };
const email = 'sam@example.org';
const root = { user_id: userId, status: 'draft', application_data: { personalInfo } };
const store = (id: string, fields: object) => kvStore.set('application:' + id, { id, ...fields });
const read = (id: string) => kvStore.get('application:' + id);
const profile = { email, user_metadata: { name: 'Sam Taylor' } };

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});
afterAll(() => {
  vi.unstubAllGlobals();
});
beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  admin.getUserById.mockResolvedValue({ data: { user: profile } });
  send.mockResolvedValue(true);
});

describe('application list and details', () => {
  it('excludes step data and retired records, and deprecates deleted clients without querying their identities', async () => {
    expect(await getApplications()).toEqual({ total: 0, applications: [] });
    store('live', root);
    store('live:step_1', { user_id: userId });
    store('legacy', { ...root, deprecated: true });
    store('invalid', { ...root, application_data: [] });
    store('removed', { ...root, user_id: goneId });
    kvStore.set('security:' + goneId, { deleted: true });
    const listing = await getApplications('draft');
    expect(listing).toMatchObject({
      total: 1,
      applications: [{ id: 'live', user_email: email, user_name: 'Sam Taylor' }],
    });
    expect(read('removed')).toMatchObject({ deprecated: true, deprecated_at: expect.any(String) });
    expect(admin.getUserById).toHaveBeenCalledExactlyOnceWith(userId);
    expect((await getApplications('submitted')).total).toBe(0);
  });

  it('sorts by creation time, last edit or status', async () => {
    const early = '2024-02-01',
      late = '2024-03-01';
    store('b', { ...root, created_at: early, updated_at: late, status: 'submitted' });
    store('c', { ...root, created_at: late, updated_at: early, status: 'approved' });
    store('a', root);
    const order = async (key?: string, direction?: string) =>
      (await getApplications(undefined, key, direction)).applications.map((a) => a.id);
    expect(await order()).toEqual(['c', 'b', 'a']);
    expect(await order('updated_at')).toEqual(['b', 'c', 'a']);
    expect(await order('status', 'asc')).toEqual(['c', 'a', 'b']);
    expect(await order('unknown', 'asc')).toEqual(['a', 'b', 'c']);
  });

  it.each([
    ['auth error', { error: new Error('offline') }, 'Unknown'],
    ['missing user', { data: { user: null } }, 'Unknown'],
    ['missing metadata', { data: { user: {} } }, null],
  ] as const)(
    'keeps identifiable and anonymous applications visible on %s',
    async (_, result, fallback) => {
      store('named', { ...root, created_at: '2024-01-01' });
      store('anonymous', { ...root, application_data: {}, created_at: '2024-02-01' });
      admin.getUserById.mockResolvedValue(result);
      expect((await getApplications()).applications).toMatchObject([
        { id: 'anonymous', user_name: fallback, user_email: null },
        { id: 'named', user_name: 'Sam Lee', user_email: null },
      ]);
    },
  );

  it('uses form data when identity lookups throw or legacy IDs cannot be queried', async () => {
    admin.getUserById.mockRejectedValue(new Error('offline'));
    for (const user_id of [userId, 'legacy']) {
      kvStore.clear();
      store('a', { ...root, user_id, created_at: '2025-01-01' });
      store('b', { ...root, user_id, application_data: {} });
      expect((await getApplications()).applications).toMatchObject([
        { user_name: 'Sam Lee', user_email: null },
        { user_name: 'Unknown', user_email: null },
      ]);
    }
    expect(admin.getUserById).toHaveBeenCalledTimes(2);
  });

  it('returns review metadata and distinguishes absent records from unavailable identities', async () => {
    await expect(getApplicationById('missing')).rejects.toThrow('Application not found');
    const review = { reviewed_at: '2025-01-08', reviewed_by: 'staff', review_notes: 'Checked' };
    store('a', { ...root, ...review, status: 'approved' });
    const detail = async () => (await getApplicationById('a')).application;
    expect(await detail()).toMatchObject({
      ...review,
      user_email: email,
      user_name: 'Sam Taylor',
      user_metadata: profile.user_metadata,
    });
    admin.getUserById.mockResolvedValue({ data: { user: null } });
    expect(await detail()).toMatchObject({ user_name: 'Sam Lee', user_metadata: {} });
    store('a', { user_id: userId });
    const absent = { user_name: null, user_email: null, user_metadata: {} };
    expect(await detail()).toMatchObject({ ...absent, application_data: {}, reviewed_at: null });
    admin.getUserById.mockRejectedValueOnce(new Error('offline'));
    expect(await detail()).toMatchObject({ id: 'a', ...absent });
  });

  it('gives the page of one application every detail its row in the list has', async () => {
    store('a', {
      ...root,
      status: 'submitted',
      created_at: '2025-01-02T08:00:00.000Z',
      submitted_at: '2025-01-09T08:00:00.000Z',
      application_number: 'APP-2025-0007',
      origin: 'admin_import',
      onboarded_by: 'staff',
    });
    const [row] = (await getApplications()).applications;
    expect(row).toMatchObject({ application_number: 'APP-2025-0007', origin: 'admin_import' });
    expect((await getApplicationById('a')).application).toMatchObject(row);
  });
});

describe('application maintenance', () => {
  it('restores only existing applications, retaining their data and removing deprecation metadata', async () => {
    store('a', root);
    store('b', root);
    const ids = ['a', 'missing'];
    expect(await deprecateApplications(ids)).toBe(1);
    expect(await getDeprecatedApplications()).toMatchObject([{ id: 'a', deprecated: true }]);
    expect(await undeprecateApplications(ids)).toBe(1);
    expect(await getDeprecatedApplications()).toEqual([]);
    expect(read('a')).toEqual({ id: 'a', ...root });
  });
});

describe('applicant invitations', () => {
  const origin = 'https://app.example.org';
  const input = { ...personalInfo, email: ' SAM@example.org ' };
  const invite = () => inviteApplicant(input, 'staff', origin);
  beforeEach(() => {
    admin.createUser.mockResolvedValue({ data: { user: { id: userId } } });
    reset.mockResolvedValue('https://app.example.org/setup');
  });

  it('links the invitation, client profile and form, then audits a resend without recreating the account', async () => {
    const result = await inviteApplicant({ ...input, cellphoneNumber: ' 123 ' }, 'staff', origin);
    const { applicationId, applicationNumber } = result;
    expect(result.success).toBe(true);
    expect(applicationNumber).toMatch(/^APP-\d{4}-0001$/);
    expect(admin.createUser.mock.calls[0][0]).toMatchObject({
      email,
      user_metadata: { mustSetPassword: true, mustAcceptTerms: true, phoneNumber: '123' },
    });
    expect(read(applicationId!)).toMatchObject({
      user_id: userId,
      status: 'invited',
      application_data: { emailAddress: email, termsAccepted: false },
    });
    expect(kvStore.get('user_profile:' + userId + ':personal_info')).toMatchObject({
      applicationId,
      applicationNumber,
      role: 'client',
    });
    expect(reset).toHaveBeenCalledWith(email, origin);
    expect(send).toHaveBeenCalledWith({
      to: email,
      clientName: 'Sam Lee',
      setupLink: origin + '/setup',
      applicationNumber,
    });
    reset.mockResolvedValueOnce(origin + '/fresh');
    expect(await resendInvite(applicationId!, 'manager', origin)).toEqual({ success: true });
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({ setupLink: origin + '/fresh' }),
    );
    expect(read(applicationId!)).toMatchObject({
      last_invite_resent_by: 'manager',
      last_invite_resent_at: expect.any(String),
    });
    expect(admin.createUser).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ status: 422 }, 'EMAIL_EXISTS'],
    [{ code: 'email_exists' }, 'EMAIL_EXISTS'],
    [{ message: 'already been registered' }, 'EMAIL_EXISTS'],
    [{ message: 'offline' }, 'AUTH_ERROR'],
    [null, 'AUTH_ERROR'],
  ] as const)(
    'does not create an application or notify when auth returns %j',
    async (error, errorCode) => {
      admin.createUser.mockResolvedValueOnce({ error });
      expect(await invite()).toMatchObject({ success: false, errorCode });
      expect(kvStore.size).toBe(0);
      expect(reset).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('resends legacy invitations without names or reference numbers', async () => {
    const application_data = { emailAddress: email };
    store('old', { user_id: userId, status: 'invited', application_data });
    expect(await resendInvite('old', 'staff')).toEqual({ success: true });
    const fallback = { to: email, clientName: 'Client', applicationNumber: '' };
    expect(send).toHaveBeenCalledWith(expect.objectContaining(fallback));
  });

  it('goes to the address of the account, also when the application still shows an older one', async () => {
    const { applicationId } = await invite();
    const corrected = 'sam.lee@example.org';
    admin.getUserById.mockResolvedValue({ data: { user: { ...profile, email: corrected } } });
    expect(await resendInvite(applicationId!, 'staff', origin)).toEqual({ success: true });
    expect(admin.getUserById).toHaveBeenCalledWith(userId);
    expect(reset).toHaveBeenLastCalledWith(corrected, origin);
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ to: corrected }));
  });

  it('does not call an account gone when it could not be read', async () => {
    const { applicationId } = await invite();
    vi.clearAllMocks();
    const error = { message: 'Database error finding user', status: 500 };
    admin.getUserById.mockResolvedValueOnce({ data: { user: null }, error });
    expect(await resendInvite(applicationId!, 'staff')).toEqual({
      success: false,
      error: 'The sign-in account could not be read just now. Please try again in a moment.',
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('says so when the account it was for is gone', async () => {
    const { applicationId } = await invite();
    vi.clearAllMocks();
    const error = { message: 'User not found', status: 404 };
    admin.getUserById.mockResolvedValue({ data: { user: null }, error });
    expect(await resendInvite(applicationId!, 'staff')).toEqual({
      success: false,
      error: ERROR_MESSAGES.APPLICATION.USER_NOT_FOUND,
    });
    expect(reset).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('retains unsent invitations and only audits successful retries', async () => {
    reset.mockResolvedValueOnce(null);
    const { applicationId } = await invite();
    expect(read(applicationId!)).toMatchObject({ status: 'invited' });
    expect(send).not.toHaveBeenCalled();
    const retry = () => resendInvite(applicationId!, 'staff');
    reset.mockResolvedValueOnce(null);
    expect((await retry()).success).toBe(false);
    send.mockRejectedValueOnce(new Error('delivery failed'));
    expect((await retry()).success).toBe(false);
    expect(read(applicationId!)).not.toHaveProperty('last_invite_resent_at');
  });

  it('rejects missing, completed or incomplete invitation records before requesting a setup link', async () => {
    store('complete', { ...root, status: 'approved' });
    store('empty', { status: 'invited' });
    admin.getUserById.mockResolvedValue({ data: { user: null } });
    for (const id of ['missing', 'complete', 'empty'])
      expect((await resendInvite(id, 'staff')).success).toBe(false);
    expect(reset).not.toHaveBeenCalled();
  });
});
