// Exercise the actual admin middleware, validation and onboarding service.
// Only the external auth provider, persistence, numbering and logs are doubled.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import app from '../admin-client-onboarding-routes.ts';

const { getUser, admin } = vi.hoisted(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  return {
    getUser: vi.fn(),
    admin: {
      createUser: vi.fn(),
      getUserById: vi.fn(),
      updateUserById: vi.fn(),
      listUsers: vi.fn(),
    },
  };
});
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ auth: { getUser, admin } }),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../application-number-utils.ts', () => ({
  generateApplicationNumber: async () => 'NW-TEST-0001',
}));

const client = {
  firstName: 'Alex',
  lastName: 'Lee',
  emailAddress: 'household@example.com',
  cellphoneNumber: '+27 82 000 0000',
};
const alias = 'household+alex-lee@example.com';
const profileKey = 'user_profile:client-1:personal_info';
const owner = { id: 'owner-1', email: client.emailAddress, user_metadata: { fullName: 'Sam Lee' } };
const duplicate = { data: null, error: { code: 'email_exists' } };

function post(path: string, body: unknown) {
  return request(app, path, { method: 'POST', body });
}

beforeEach(() => {
  vi.resetAllMocks();
  kvStore.clear();
  getUser.mockResolvedValue({
    data: { user: { id: 'staff-1', app_metadata: { role: 'admin' } } },
    error: null,
  });
  admin.createUser.mockResolvedValue({ data: { user: { id: 'client-1' } }, error: null });
  admin.listUsers.mockResolvedValue({ data: { users: [owner] }, error: null });
  admin.getUserById.mockResolvedValue({
    data: {
      user: {
        id: 'client-1',
        email: client.emailAddress,
        user_metadata: { firstName: client.firstName, surname: client.lastName },
      },
    },
    error: null,
  });
  admin.updateUserById.mockResolvedValue({ error: null });
});

afterAll(() => vi.unstubAllGlobals());

describe('admin onboarding permissions', () => {
  it.each(['/add', '/bulk-add', '/validate', '/link-shared-mailbox'])(
    'rejects client sessions on %s even with an admin label in editable metadata',
    async (path) => {
      getUser.mockResolvedValueOnce({
        data: { user: { id: 'client-1', user_metadata: { role: 'admin' } } },
        error: null,
      });
      const response = await post(path, { ...client, clients: [client], userId: 'client-1' });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'FORBIDDEN_ADMIN' });
      expect(admin.createUser).not.toHaveBeenCalled();
      expect(admin.getUserById).not.toHaveBeenCalled();
      expect(kvStore.size).toBe(0);
    },
  );

  it('rejects a suspended administrator before creating any accounts', async () => {
    kvStore.set('security:staff-1', { suspended: true });
    const response = await post('/bulk-add', { clients: [client] });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'ACCOUNT_SUSPENDED' });
    expect(admin.createUser).not.toHaveBeenCalled();
  });
});

describe('POST /add', () => {
  it.each([
    ['sa_id', '', 'South Africa'],
    ['', '', 'South Africa'],
    ['passport', '', ''],
    ['passport', 'Kenya', 'Kenya'],
  ])('with ID type "%s" and nationality "%s" stores "%s"', async (idType, nationality, stored) => {
    expect((await post('/add', { ...client, idType, nationality })).status).toBe(201);
    const profile = kvStore.get(profileKey) as Record<string, Record<string, unknown>>;
    expect(profile.personalInformation.nationality).toBe(stored);
    expect(kvStore.get(`application:${String(profile.applicationId)}`)).toMatchObject({
      application_data: { nationality: stored },
    });
  });

  it('attributes the review to the signed-in administrator and reserves consent for the client', async () => {
    const response = await post('/add', {
      ...client,
      adminUserId: 'other',
      adminConsentConfirmed: true,
    });
    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result).toMatchObject({
      success: true,
      userId: 'client-1',
      applicationNumber: 'NW-TEST-0001',
      signInEmail: client.emailAddress,
    });
    expect(result).not.toHaveProperty('password');
    expect(admin.createUser).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        email: client.emailAddress,
        user_metadata: expect.objectContaining({
          mustSetPassword: true,
          mustAcceptTerms: true,
          onboardedBy: 'staff-1',
        }),
      }),
    );
    expect(kvStore.get('application:' + result.applicationId)).toMatchObject({
      user_id: 'client-1',
      onboarded_by: 'staff-1',
      status: 'submitted',
      application_data: {
        termsAccepted: false,
        popiaConsent: false,
        disclosureAcknowledged: false,
        faisAcknowledged: false,
      },
    });
    expect(kvStore.get(profileKey)).toMatchObject({
      applicationId: result.applicationId,
      accountStatus: 'submitted_for_review',
      metadata: { onboardedBy: 'staff-1' },
    });
  });

  it('returns field errors before touching Auth or storing an application', async () => {
    const response = await post('/add', { ...client, firstName: ' ', emailAddress: 'broken' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      success: false,
      details: ['First name is required', 'Invalid email address format'],
    });
    expect(admin.createUser).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });

  it('returns 409 with the conflict details the admin needs to resolve a shared mailbox', async () => {
    admin.createUser.mockResolvedValueOnce(duplicate);
    const response = await post('/add', client);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      success: false,
      errorCode: 'EMAIL_EXISTS',
      conflictingClient: { id: owner.id, name: 'Sam Lee', email: owner.email, isClient: true },
    });
    expect(admin.createUser).toHaveBeenCalledOnce();
    expect(kvStore.size).toBe(0);
  });

  it('does not treat an unrelated auth failure as a duplicate or create records', async () => {
    admin.createUser.mockResolvedValueOnce({ data: null, error: { message: 'Invalid address' } });
    const response = await post('/add', client);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false, errorCode: 'AUTH_ERROR' });
    expect(admin.listUsers).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });
});

describe('onboarding spreadsheet rows', () => {
  it.each(['/validate', '/bulk-add'])('requires a clients array on %s', async (path) => {
    const response = await post(path, { clients: client });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      success: false,
      error: expect.stringContaining('clients'),
    });
    expect(admin.createUser).not.toHaveBeenCalled();
  });

  describe.each(['/validate', '/bulk-add'])('%s structural validation', (path) => {
    it.each([
      ['null', null],
      ['an array', []],
      ['a string', 'missing'],
      ['a numeric email', { ...client, emailAddress: 42 }],
      ['a nested name', { ...client, firstName: {} }],
    ])('rejects %s in row 2 before creating any accounts', async (_, row) => {
      const response = await post(path, { clients: [client, row] });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        success: false,
        error: expect.stringMatching(/row 2/i),
      });
      expect(admin.createUser).not.toHaveBeenCalled();
      expect(kvStore.size).toBe(0);
    });
  });

  it('still imports valid clients when a well-formed row fails field validation', async () => {
    const response = await post('/bulk-add', {
      clients: [client, { ...client, emailAddress: 'broken' }],
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      total: 2,
      succeeded: 1,
      failed: 1,
      results: [
        { row: 1, status: 'success', userId: 'client-1' },
        { row: 2, status: 'failed', error: 'Invalid email address format' },
      ],
    });
    expect(admin.createUser).toHaveBeenCalledOnce();
    expect(kvStore.has(profileKey)).toBe(true);
  });

  it('validates all rows without creating any users or profiles', async () => {
    const response = await post('/validate', {
      clients: [client, {}, { ...client, idType: 'sa_id', idNumber: '123' }],
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      total: 3,
      valid: 1,
      invalid: 2,
      results: [
        { row: 1, email: client.emailAddress, name: 'Alex Lee', valid: true, errors: [] },
        {
          row: 2,
          name: '',
          email: '',
          valid: false,
          errors: expect.arrayContaining(['Cellphone number is required']),
        },
        { row: 3, valid: false, errors: ['SA ID number must be exactly 13 digits'] },
      ],
    });
    expect(admin.createUser).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });

  it('reports invalid and skipped rows separately and ignores string opt-ins', async () => {
    admin.createUser.mockResolvedValueOnce(duplicate);
    const response = await post('/bulk-add', {
      clients: [client, {}],
      linkDuplicateEmails: 'true',
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      total: 2,
      succeeded: 0,
      failed: 1,
      results: [
        { row: 1, status: 'skipped' },
        { row: 2, status: 'failed' },
      ],
    });
    expect(admin.createUser).toHaveBeenCalledOnce();
    expect(kvStore.size).toBe(0);
  });

  it('links a duplicate only on explicit opt-in and records both identities', async () => {
    admin.createUser.mockResolvedValueOnce(duplicate);
    const response = await post('/bulk-add', { clients: [client], linkDuplicateEmails: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      succeeded: 1,
      failed: 0,
      results: [{ row: 1, status: 'success', signInEmail: alias, userId: 'client-1' }],
    });
    expect(kvStore.get(profileKey)).toMatchObject({
      sharedEmail: {
        ownerUserId: owner.id,
        signInEmail: alias,
        contactEmail: owner.email,
        linkedBy: 'staff-1',
      },
    });
  });
});

describe('POST /link-shared-mailbox', () => {
  it('requires a target user id before touching Auth', async () => {
    const response = await post('/link-shared-mailbox', { userId: 3 });
    expect(response.status).toBe(400);
    expect(admin.getUserById).not.toHaveBeenCalled();
  });

  it('preserves the delivery address while releasing it for the mailbox owner', async () => {
    const response = await post('/link-shared-mailbox', {
      userId: 'client-1',
      ownerUserId: owner.id,
      relationship: 'Child',
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      freedEmail: owner.email,
      signInEmail: alias,
      contactEmail: owner.email,
    });
    expect(admin.updateUserById).toHaveBeenCalledExactlyOnceWith(
      'client-1',
      expect.objectContaining({ email: alias }),
    );
    expect(kvStore.get(profileKey)).toMatchObject({
      sharedEmail: {
        ownerUserId: owner.id,
        linkedBy: 'staff-1',
        relationship: 'Child',
        signInEmail: alias,
        contactEmail: owner.email,
      },
    });
  });

  it.each([
    ['unknown client', 404, 'NOT_FOUND'],
    ['staff member', 403, 'NOT_A_CLIENT'],
    ['no sign-in address', 400, 'NO_EMAIL'],
  ] as const)('does not modify an account for %s', async (_, status, errorCode) => {
    if (errorCode === 'NOT_FOUND')
      admin.getUserById.mockResolvedValueOnce({ data: { user: null }, error: null });
    if (errorCode === 'NOT_A_CLIENT') kvStore.set('personnel:profile:client-1', { id: 'client-1' });
    if (errorCode === 'NO_EMAIL')
      admin.getUserById.mockResolvedValueOnce({ data: { user: { id: 'client-1' } }, error: null });
    const response = await post('/link-shared-mailbox', { userId: 'client-1' });
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ success: false, errorCode });
    expect(admin.updateUserById).not.toHaveBeenCalled();
    expect(kvStore.has(profileKey)).toBe(false);
  });
});
