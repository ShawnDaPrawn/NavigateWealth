/**
 * The route contracts mock AdminApplicationsService. Exercise the decisions
 * behind it with the actual transition, profile, identity and audit helpers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { ERROR_MESSAGES } from '../constants.ts';
import {
  approveApplication,
  declineApplication,
  updateApplicationData,
} from '../applications-service-decisions.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const admin = vi.hoisted(() => ({ getUserById: vi.fn(), updateUserById: vi.fn() }));
const resetLink = vi.hoisted(() => vi.fn());
const mail = vi.hoisted(() => ({
  sendClientApprovalEmail: vi.fn(),
  sendClientDeclineEmail: vi.fn(),
  sendAdminApprovalNotification: vi.fn(),
  sendAdminOnboardedWelcomeEmail: vi.fn(),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ auth: { admin } }),
}));
vi.mock('../admin-client-onboarding-service.ts', () => ({
  AdminClientOnboardingService: { generatePasswordResetLink: resetLink },
}));
vi.mock('../email-service.ts', () => mail);

const appId = 'app-1';
const userId = 'client-1';
const reviewer = 'reviewer-1';
const appKey = `application:${appId}`;
const profileKey = `user_profile:${userId}:personal_info`;
const contactEmail = 'household@example.com';
const signInEmail = 'household+sam@example.com';
const data = {
  firstName: 'Sam',
  lastName: 'Example',
  emailAddress: contactEmail,
  cellphoneNumber: '0123456789',
};
const application = {
  id: appId,
  user_id: userId,
  status: 'submitted',
  application_number: 'NW-001',
  application_data: data,
};
const profile = {
  applicationId: appId,
  applicationNumber: 'NW-001',
  accountStatus: 'submitted_for_review',
  firstName: 'Samuel',
  bankAccounts: [{ id: 'bank-1' }],
  assets: [{ id: 'asset-1' }],
  familyMembers: [{ fullName: 'Lee Example' }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'test-value' } });
  admin.getUserById.mockResolvedValue({
    data: { user: { id: userId, email: contactEmail } },
    error: null,
  });
  kvStore.clear();
  kvStore.set(appKey, application);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(kv.set).mockReset();
});

function expectNoChanges() {
  expect(kv.set).not.toHaveBeenCalled();
  expect(kv.setIfFieldEquals).not.toHaveBeenCalled();
  expect(admin.updateUserById).not.toHaveBeenCalled();
  expect(resetLink).not.toHaveBeenCalled();
  for (const send of Object.values(mail)) expect(send).not.toHaveBeenCalled();
}

describe.each([
  { name: 'approval', decide: approveApplication },
  { name: 'decline', decide: declineApplication },
])('$name preconditions', ({ decide }) => {
  it('rejects missing records before contacting Auth', async () => {
    await expect(decide('missing', reviewer)).rejects.toThrow(ERROR_MESSAGES.APPLICATION.NOT_FOUND);
    expect(admin.getUserById).not.toHaveBeenCalled();
    expectNoChanges();
  });

  it.each(['approved', 'declined'])(
    'leaves an already %s application untouched',
    async (status) => {
      kvStore.set(appKey, { ...application, status });
      await expect(decide(appId, reviewer)).rejects.toThrow(
        ERROR_MESSAGES.APPLICATION.INVALID_STATUS,
      );
      expect(admin.getUserById).not.toHaveBeenCalled();
      expectNoChanges();
    },
  );

  it('says that the account could not be read when only the lookup failed', async () => {
    kvStore.set(profileKey, profile);
    const failure = { message: 'Auth unavailable', status: 503 };
    admin.getUserById.mockResolvedValueOnce({ data: { user: null }, error: failure });
    await expect(decide(appId, reviewer)).rejects.toThrow(
      'The sign-in account could not be read just now. Please try again in a moment.',
    );
    expectNoChanges();
  });

  it.each([null, { message: 'User not found', status: 404 }])(
    'requires a verified Auth user (error %j)',
    async (error) => {
      kvStore.set(profileKey, profile);
      admin.getUserById.mockResolvedValueOnce({ data: { user: null }, error });
      await expect(decide(appId, reviewer)).rejects.toThrow(
        ERROR_MESSAGES.APPLICATION.USER_NOT_FOUND,
      );
      expect(admin.getUserById).toHaveBeenCalledExactlyOnceWith(userId);
      expectNoChanges();
    },
  );

  it('does not update Auth or notify clients when saving the decision fails', async () => {
    vi.mocked(kv.setIfFieldEquals).mockRejectedValueOnce(new Error('Write failed'));
    await expect(decide(appId, reviewer)).rejects.toThrow('Write failed');
    expect(kvStore.get(appKey)).toEqual(application);
    expect(admin.updateUserById).not.toHaveBeenCalled();
    for (const send of Object.values(mail)) expect(send).not.toHaveBeenCalled();
  });

  // The failure was swallowed: the client was told, the profile stayed on
  // "submitted", and a decided application cannot be decided again.
  it('tells the admin and stays open for another try when the profile cannot be saved', async () => {
    kvStore.set(profileKey, profile);
    const write = vi.mocked(kv.set).getMockImplementation()!;
    vi.mocked(kv.set).mockImplementation(async (key, value) => {
      if (key === profileKey) throw new Error('Write failed');
      await write(key, value);
    });
    await expect(decide(appId, reviewer)).rejects.toThrow('Write failed');
    expect(kvStore.get(appKey)).toEqual(application);
    expect(kvStore.get(profileKey)).toEqual(profile);
    expect(admin.updateUserById).not.toHaveBeenCalled();
    for (const send of Object.values(mail)) expect(send).not.toHaveBeenCalled();
  });
});

it.each([
  { name: 'approval', decide: approveApplication, send: mail.sendClientApprovalEmail },
  { name: 'decline', decide: declineApplication, send: mail.sendClientDeclineEmail },
])('sends the $name email even if Auth fails right after the decision', async (decision) => {
  const user = { id: userId, email: contactEmail };
  admin.getUserById
    .mockResolvedValueOnce({ data: { user }, error: null })
    .mockResolvedValue({ data: { user: null }, error: { message: 'Auth unavailable' } });
  await decision.decide(appId, reviewer);
  expect(decision.send).toHaveBeenCalledOnce();
});

describe.each([
  {
    name: 'an approval',
    decide: approveApplication,
    send: mail.sendClientApprovalEmail,
    origin: 'self',
  },
  {
    name: 'the approval of an import',
    decide: approveApplication,
    send: mail.sendAdminOnboardedWelcomeEmail,
    origin: 'admin_import',
  },
  {
    name: 'a decline',
    decide: declineApplication,
    send: mail.sendClientDeclineEmail,
    origin: 'self',
  },
])('the email of $name', ({ decide, send, origin }) => {
  beforeEach(() => {
    kvStore.set(appKey, { ...application, origin });
    resetLink.mockResolvedValue('https://example.com/setup');
  });
  afterEach(() => void resetLink.mockReset());

  it.each([
    ['went out', () => send.mockResolvedValueOnce(true), true],
    ['was refused', () => send.mockResolvedValueOnce(false), false],
    ['failed', () => send.mockRejectedValueOnce(new Error('provider down')), false],
  ])('says whether it %s, and keeps the decision', async (_how, arrange, clientEmailed) => {
    arrange();
    expect(await decide(appId, reviewer)).toEqual({ clientEmailed });
    expect(send).toHaveBeenCalledOnce();
    expect((kvStore.get(appKey) as { status: string }).status).not.toBe('submitted');
  });
});

it('says that an imported client was not emailed when no link could be made', async () => {
  kvStore.set(appKey, { ...application, origin: 'admin_import' });
  resetLink.mockResolvedValueOnce(null);
  expect(await approveApplication(appId, reviewer)).toEqual({ clientEmailed: false });
});

it('is decided once when one admin approves while another declines', async () => {
  kvStore.set(profileKey, profile);
  const [approved, declined] = await Promise.allSettled([
    approveApplication(appId, 'reviewer-1'),
    declineApplication(appId, 'reviewer-2', 'Incomplete'),
  ]);
  expect(approved.status).toBe('fulfilled');
  expect(declined).toMatchObject({
    status: 'rejected',
    reason: new Error(ERROR_MESSAGES.APPLICATION.INVALID_STATUS),
  });
  expect(kvStore.get(appKey)).toMatchObject({ status: 'approved', reviewed_by: 'reviewer-1' });
  expect(kvStore.get(profileKey)).toMatchObject({ accountStatus: 'approved' });
  expect(mail.sendClientApprovalEmail).toHaveBeenCalledOnce();
  expect(mail.sendClientDeclineEmail).not.toHaveBeenCalled();
});

describe('approval', () => {
  it('creates a routable client profile and records the same decision in Auth and the application', async () => {
    kvStore.set(appKey, {
      ...application,
      application_data: {
        ...data,
        preferredName: 'Sammy',
        idType: 'sa_id',
        idNumber: 'test-id',
        maritalStatus: 'Married',
        spouseFirstName: 'Alex',
        employmentStatus: 'employed',
        employerName: 'Test Company',
      },
    });
    await approveApplication(appId, reviewer);
    expect(kvStore.get(appKey)).toMatchObject({
      status: 'approved',
      reviewed_by: reviewer,
      reviewed_at: expect.any(String),
      application_data: data,
    });
    expect(admin.updateUserById).toHaveBeenCalledExactlyOnceWith(userId, {
      user_metadata: {
        accountStatus: 'approved',
        firstName: 'Sam',
        lastName: 'Example',
        preferredName: 'Sammy',
      },
    });
    expect(kvStore.get(profileKey)).toMatchObject({
      role: 'client',
      accountStatus: 'approved',
      email: contactEmail,
      phoneNumber: data.cellphoneNumber,
      identityDocuments: [{ type: 'national-id', number: 'test-id', isVerified: false }],
      employers: [{ employerName: 'Test Company' }],
      familyMembers: [{ fullName: 'Alex', relationship: 'spouse' }],
    });
    expect(mail.sendClientApprovalEmail).toHaveBeenCalledExactlyOnceWith({
      to: contactEmail,
      clientName: 'Sam Example',
      applicationNumber: 'NW-001',
    });
    expect(mail.sendAdminApprovalNotification).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId: appId, approvedBy: reviewer, email: contactEmail }),
    );
    expect(resetLink).not.toHaveBeenCalled();
  });

  it('preserves an enriched self-service profile even when metadata and email delivery fail', async () => {
    kvStore.set(profileKey, profile);
    admin.updateUserById.mockRejectedValueOnce(new Error('Auth unavailable'));
    mail.sendClientApprovalEmail.mockRejectedValueOnce(new Error('Mailbox unavailable'));
    await approveApplication(appId, reviewer);
    expect(kvStore.get(profileKey)).toMatchObject({
      ...profile,
      role: 'client',
      accountStatus: 'approved',
    });
    expect(mail.sendClientApprovalEmail).toHaveBeenCalledOnce();
    expect(mail.sendAdminApprovalNotification).toHaveBeenCalledOnce();
  });

  it('copies the answers of a client who signed up into the profile sign-up made', async () => {
    kvStore.set(appKey, {
      ...application,
      origin: 'self_service',
      application_data: {
        ...data,
        idType: 'sa_id',
        idNumber: 'test-id',
        maritalStatus: 'Married',
        spouseFirstName: 'Alex',
        employmentStatus: 'retired',
        residentialCity: 'Example City',
        communicationConsent: true,
      },
    });
    kvStore.set(profileKey, {
      applicationId: appId,
      taxNumber: 'typed by an adviser',
      _applicationMeta: { communicationConsentSource: 'admin_backfill' },
      personalInformation: {
        firstName: 'Sam',
        cellphone: 'given at sign-up',
        maritalStatus: 'single',
      },
    });
    await approveApplication(appId, reviewer);
    expect(kvStore.get(profileKey)).toMatchObject({
      applicationId: appId,
      taxNumber: 'typed by an adviser',
      email: contactEmail,
      phoneNumber: data.cellphoneNumber,
      idNumber: 'test-id',
      maritalStatus: 'Married',
      employmentStatus: 'retired',
      residentialCity: 'Example City',
      identityDocuments: [{ type: 'national-id', number: 'test-id' }],
      familyMembers: [{ fullName: 'Alex', relationship: 'spouse' }],
      personalInformation: { cellphone: data.cellphoneNumber, maritalStatus: 'Married' },
      _applicationMeta: {
        communicationConsent: true,
        communicationConsentSource: 'admin_backfill',
      },
    });
  });

  it('keeps what an adviser recorded on an imported profile before approving it', async () => {
    const recorded = {
      idNumber: 'corrected-id',
      identityDocuments: [
        { id: 'doc-1', type: 'national-id', number: 'corrected-id', fileName: 'id.pdf' },
        { id: 'doc-2', type: 'utility-bill', fileName: 'bill.pdf' },
      ],
      employers: [{ id: 'job-1', employerName: 'Example Traders', isPrimary: true }],
    };
    const child = { id: 'child-1', fullName: 'Lee Example', relationship: 'child' };
    kvStore.set(profileKey, { ...profile, ...recorded, familyMembers: [child] });
    const answers = {
      ...data,
      maritalStatus: 'Married',
      spouseFirstName: 'Alex',
      employmentStatus: 'employed',
      employerName: 'example traders',
    };
    const approve = async (application_data: Record<string, unknown>) => {
      kvStore.set(appKey, { ...application, origin: 'admin_import', application_data });
      await approveApplication(appId, reviewer);
      expect(kvStore.get(profileKey)).toMatchObject({
        ...recorded,
        familyMembers: [child, { fullName: 'Alex', relationship: 'spouse' }],
      });
    };
    await approve({ ...answers, idType: 'sa_id', idNumber: 'imported-id' });
    await approve(answers);
  });

  // The client list shows "Active", and filters on it, by this field alone: it
  // went on saying "Application" about a client who had been approved.
  it('marks the application approved on the profile, where the client list reads it', async () => {
    kvStore.set(profileKey, { ...profile, applicationStatus: 'submitted' });
    await approveApplication(appId, reviewer);
    expect(kvStore.get(profileKey)).toMatchObject({ applicationStatus: 'approved' });
  });

  it.each([
    ['as its number', { idNumber: 'corrected-id' }],
    ['on a document', { identityDocuments: [{ type: 'national-id', number: 'corrected-id' }] }],
  ])('adds no second ID number to a profile that holds another %s', async (_where, recorded) => {
    kvStore.set(profileKey, { ...profile, ...recorded });
    kvStore.set(appKey, {
      ...application,
      application_data: { ...data, idType: 'sa_id', idNumber: 'imported-id' },
    });
    await approveApplication(appId, reviewer);
    expect(kvStore.get(profileKey)).toMatchObject(recorded);
    expect(JSON.stringify(kvStore.get(profileKey))).not.toContain('imported-id');
  });

  it('approves an import with a correction that never reached the application', async () => {
    const submitted_at = '2026-12-01T08:00:00.000Z';
    kvStore.set(appKey, { ...application, origin: 'admin_import', submitted_at });
    kvStore.set(profileKey, {
      ...profile,
      phoneNumber: '0830000000',
      _answersChangedAt: { phoneNumber: '2026-12-10T08:00:00.000Z' },
    });
    await approveApplication(appId, reviewer);
    expect(kvStore.get(profileKey)).toMatchObject({ phoneNumber: '0830000000', firstName: 'Sam' });
    expect(kvStore.get(appKey)).toMatchObject({
      status: 'approved',
      application_data: { ...data, cellphoneNumber: '0830000000' },
    });
  });

  it('merges an imported profile, preserves consent provenance and sends setup to the shared inbox', async () => {
    const consent = {
      communicationConsent: true,
      communicationConsentSource: 'admin_backfill',
      communicationConsentBackfilledAt: '2026-01-15T12:00:00Z',
    };
    kvStore.set(appKey, {
      ...application,
      origin: 'admin_import',
      application_data: {
        ...data,
        ...consent,
        employmentStatus: 'contract',
        jobTitle: 'Designer',
        employerName: 'New Company',
      },
    });
    const existing = {
      ...profile,
      preferredName: 'Sammy',
      sharedEmail: { signInEmail, contactEmail },
      employers: [{ jobTitle: 'Old title' }],
      metadata: { adviser: 'consultant-1' },
    };
    kvStore.set(profileKey, existing);
    admin.getUserById.mockResolvedValue({ data: { user: { id: userId, email: signInEmail } } });
    resetLink.mockResolvedValueOnce('https://example.com/setup');
    await approveApplication(appId, reviewer);
    expect(kvStore.get(profileKey)).toMatchObject({
      ...existing,
      role: 'client',
      accountStatus: 'approved',
      firstName: 'Sam',
      employers: [{ jobTitle: 'Old title' }, { jobTitle: 'Designer' }],
      metadata: { adviser: 'consultant-1', lastMergedFromApplication: expect.any(String) },
      _applicationMeta: consent,
    });
    expect(resetLink).toHaveBeenCalledExactlyOnceWith(signInEmail);
    expect(mail.sendAdminOnboardedWelcomeEmail).toHaveBeenCalledExactlyOnceWith({
      to: contactEmail,
      clientName: 'Sam Example',
      applicationNumber: 'NW-001',
      passwordResetLink: 'https://example.com/setup',
    });
    expect(mail.sendClientApprovalEmail).not.toHaveBeenCalled();
    expect(mail.sendAdminApprovalNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: contactEmail }),
    );
  });

  it.each([
    ['admin_import', mail.sendAdminOnboardedWelcomeEmail],
    ['self_service', mail.sendClientApprovalEmail],
  ])(
    'leaves the address on the file that the email went to, whatever the application says (%s)',
    async (origin, send) => {
      const typed = { ...data, emailAddress: 'typed@example.com' };
      kvStore.set(appKey, { ...application, origin, application_data: typed });
      kvStore.set(profileKey, { ...profile, personalInformation: { email: contactEmail } });
      resetLink.mockResolvedValue('https://example.com/setup');
      await approveApplication(appId, reviewer);
      expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: contactEmail }));
      expect(kvStore.get(profileKey)).toMatchObject({
        email: contactEmail,
        personalInformation: { email: contactEmail },
      });
    },
  );

  it('keeps the decision and notifies the admin even if setup link generation fails', async () => {
    kvStore.set(appKey, { ...application, origin: 'admin_import' });
    resetLink.mockRejectedValueOnce(new Error('Link unavailable'));
    await approveApplication(appId, reviewer);
    expect(kvStore.get(profileKey)).toMatchObject({ accountStatus: 'approved' });
    expect(mail.sendAdminOnboardedWelcomeEmail).not.toHaveBeenCalled();
    expect(mail.sendClientApprovalEmail).not.toHaveBeenCalled();
    expect(mail.sendAdminApprovalNotification).toHaveBeenCalledOnce();
  });
});

describe('decline', () => {
  it('records the reason and reviewer, updates both profile flags, and notifies the contact address', async () => {
    const existing = { ...profile, sharedEmail: { signInEmail, contactEmail } };
    kvStore.set(profileKey, existing);
    admin.getUserById.mockResolvedValue({ data: { user: { id: userId, email: signInEmail } } });
    await declineApplication(appId, reviewer, 'Proof of address missing');
    expect(kvStore.get(appKey)).toMatchObject({
      status: 'declined',
      reviewed_by: reviewer,
      review_notes: 'Proof of address missing',
      reviewed_at: expect.any(String),
    });
    expect(kvStore.get(profileKey)).toEqual({
      ...existing,
      accountStatus: 'declined',
      applicationStatus: 'declined',
    });
    expect(admin.updateUserById).toHaveBeenCalledExactlyOnceWith(userId, {
      user_metadata: { accountStatus: 'declined', firstName: 'Sam', lastName: 'Example' },
    });
    expect(mail.sendClientDeclineEmail).toHaveBeenCalledExactlyOnceWith({
      to: contactEmail,
      clientName: 'Sam Example',
      applicationNumber: 'NW-001',
      reason: 'Proof of address missing',
    });
    expect(mail.sendClientApprovalEmail).not.toHaveBeenCalled();
  });

  it('does not fabricate a profile or store the email fallback as the review reason', async () => {
    await declineApplication(appId, reviewer);
    expect(kvStore.has(profileKey)).toBe(false);
    expect(kvStore.get(appKey)).toMatchObject({ status: 'declined', review_notes: '' });
    expect(mail.sendClientDeclineEmail).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'Please contact support for more information.' }),
    );
  });
});

describe('admin amendment', () => {
  it('rejects an unknown application without creating a partial record', async () => {
    await expect(updateApplicationData('missing', data, reviewer)).rejects.toThrow(
      ERROR_MESSAGES.APPLICATION.NOT_FOUND,
    );
    expectNoChanges();
  });

  it('says that the address is changed elsewhere, and stores nothing', async () => {
    const amend = (changes: object) =>
      updateApplicationData(appId, { ...data, ...changes }, reviewer);
    await expect(amend({ emailAddress: 'typed@example.com', firstName: 'Lee' })).rejects.toThrow(
      ERROR_MESSAGES.APPLICATION.ADDRESS_FIXED,
    );
    expect(kvStore.get(appKey)).toEqual(application);
    // The same address with the rest of the form is no change of it.
    expect(await amend({ firstName: 'Lee' })).toEqual({ amendments_count: 1 });
    kvStore.set(appKey, { ...application, application_data: { ...data, emailAddress: '' } });
    expect(await amend({})).toEqual({ amendments_count: 1 });
    expect(kvStore.get(appKey)).toMatchObject({ application_data: { emailAddress: contactEmail } });
  });

  it('is refused, not saved over the decision, when the application was decided meanwhile', async () => {
    const read = vi.mocked(kv.get).getMockImplementation()!;
    vi.mocked(kv.get).mockImplementationOnce(async (key) => {
      const value = await read(key);
      kvStore.set(appKey, { ...application, status: 'approved' });
      return value;
    });
    await expect(updateApplicationData(appId, { firstName: 'Alex' }, reviewer)).rejects.toThrow(
      ERROR_MESSAGES.APPLICATION.INVALID_STATUS,
    );
    expect(kvStore.get(appKey)).toEqual({ ...application, status: 'approved' });
  });

  it('appends only changed fields to the audit trail and updates both flat and nested profile data', async () => {
    const prior = { amended_by: 'reviewer-0', fields_changed: ['firstName'] };
    kvStore.set(appKey, {
      ...application,
      amendments: [prior],
      application_data: { ...data, accountReasons: ['planning'] },
    });
    kvStore.set(profileKey, {
      ...profile,
      personalInformation: { title: 'Dr', cellphone: data.cellphoneNumber },
    });
    const patch = {
      lastName: 'Updated',
      cellphoneNumber: '0123456000',
      accountReasons: ['planning'],
    };
    await expect(
      updateApplicationData(appId, patch, reviewer, 'Contact correction'),
    ).resolves.toEqual({ amendments_count: 2 });
    expect(kvStore.get(appKey)).toMatchObject({
      application_data: { ...data, ...patch },
      status: 'submitted',
      last_amended_by: reviewer,
      amendments: [
        prior,
        {
          amended_by: reviewer,
          fields_changed: ['lastName', 'cellphoneNumber'],
          notes: 'Contact correction',
        },
      ],
    });
    expect(kvStore.get(profileKey)).toMatchObject({
      bankAccounts: profile.bankAccounts,
      lastName: 'Updated',
      phoneNumber: '0123456000',
      personalInformation: { title: 'Dr', cellphone: '0123456000', lastName: 'Updated' },
      _lastSyncedFrom: 'application_amendment',
    });
    expect(kvStore.get(profileKey)).not.toHaveProperty('accountReasons');
  });
});
