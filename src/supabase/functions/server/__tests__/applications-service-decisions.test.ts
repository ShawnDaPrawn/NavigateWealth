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
});

function expectNoChanges() {
  expect(kv.set).not.toHaveBeenCalled();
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

  it.each([null, { message: 'Auth unavailable' }])(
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
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('Write failed'));
    await expect(decide(appId, reviewer)).rejects.toThrow('Write failed');
    expect(kvStore.get(appKey)).toEqual(application);
    expect(admin.updateUserById).not.toHaveBeenCalled();
    for (const send of Object.values(mail)) expect(send).not.toHaveBeenCalled();
  });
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
      familyMembers: [{ fullName: 'Alex', relationship: 'Spouse' }],
    });
    expect(mail.sendClientApprovalEmail).toHaveBeenCalledExactlyOnceWith({
      to: contactEmail,
      clientName: 'Sam Example',
      applicationNumber: application.application_number,
    });
    expect(mail.sendAdminApprovalNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        applicationId: appId,
        applicationNumber: application.application_number,
        approvedBy: reviewer,
        email: contactEmail,
      }),
    );
    expect(resetLink).not.toHaveBeenCalled();
  });

  it('preserves an enriched self-service profile even when metadata and email delivery fail', async () => {
    kvStore.set(profileKey, profile);
    admin.updateUserById.mockRejectedValueOnce(new Error('Auth unavailable'));
    mail.sendClientApprovalEmail.mockRejectedValueOnce(new Error('Mailbox unavailable'));
    await approveApplication(appId, reviewer);
    expect(kvStore.get(profileKey)).toEqual({
      ...profile,
      lastName: data.lastName,
      email: contactEmail,
      phoneNumber: data.cellphoneNumber,
      applicationStatus: 'approved',
      role: 'client',
      accountStatus: 'approved',
    });
    expect(mail.sendClientApprovalEmail).toHaveBeenCalledOnce();
    expect(mail.sendAdminApprovalNotification).toHaveBeenCalledOnce();
  });

  it('fills signup defaults for prefill while preserving later profile edits', async () => {
    const submitted = {
      ...data,
      title: 'Mrs',
      maritalStatus: 'Married',
      dateOfBirth: '1980-04-03',
      nationality: 'Namibia',
      spouseFirstName: 'Pat',
      residentialCity: 'Sandton',
      residentialProvince: 'Gauteng',
      idType: 'passport',
      idNumber: 'EXAMPLE123',
      employmentStatus: 'employed',
      employerName: 'Example Company',
    };
    kvStore.set(appKey, { ...application, origin: 'self_service', application_data: submitted });
    const personalInformation = {
      title: 'Dr',
      dateOfBirth: '',
      maritalStatus: 'single',
      nationality: 'South Africa',
      cellphone: '0123456000',
      identityDocuments: [],
      grossIncome: 5500,
    };
    const edited = {
      ...profile,
      residentialCity: 'Pretoria',
      metadata: { adviser: 'consultant-1' },
      _applicationMeta: { communicationConsent: false },
      applicationStatus: 'submitted',
    };
    kvStore.set(profileKey, { ...edited, personalInformation });
    await approveApplication(appId, reviewer);
    const approvedDetails = {
      title: 'Dr',
      dateOfBirth: submitted.dateOfBirth,
      maritalStatus: submitted.maritalStatus,
      nationality: submitted.nationality,
      identityDocuments: [{ type: 'passport', number: submitted.idNumber, isVerified: false }],
    };
    expect(kvStore.get(profileKey)).toMatchObject({
      ...edited,
      ...approvedDetails,
      accountStatus: 'approved',
      applicationStatus: 'approved',
      residentialProvince: 'Gauteng',
      phoneNumber: personalInformation.cellphone,
      personalInformation: { ...personalInformation, ...approvedDetails },
      familyMembers: [...profile.familyMembers, { fullName: 'Pat', relationship: 'Spouse' }],
      employers: [{ employerName: submitted.employerName }],
    });
  });

  it.each([
    ['NW-LEGACY', 'NW-LEGACY'],
    ['', appId],
  ])(
    'uses the legacy reference "%s" or the original ID when unnumbered',
    async (legacy, expected) => {
      kvStore.set(appKey, { ...application, application_number: '   ', applicationNumber: legacy });
      await approveApplication(appId, reviewer);
      expect(mail.sendClientApprovalEmail).toHaveBeenCalledWith(
        expect.objectContaining({ applicationNumber: expected }),
      );
      expect(mail.sendAdminApprovalNotification).toHaveBeenCalledWith(
        expect.objectContaining({ applicationNumber: expected, applicationId: appId }),
      );
    },
  );

  it('merges an imported profile, preserves consent provenance and sends setup to the shared inbox', async () => {
    const consent = {
      communicationConsent: true,
      communicationConsentSource: 'admin_backfill',
      communicationConsentBackfilledAt: '2026-01-15T12:00:00Z',
    };
    kvStore.set(appKey, {
      ...application,
      origin: 'admin_import',
      application_data: { ...data, ...consent, employmentStatus: 'contract', jobTitle: 'Designer' },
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
      employers: [{ jobTitle: 'Designer' }],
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
      applicationNumber: application.application_number,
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
    // Application amendments kick off profile sync in the background.
    await vi.waitFor(() =>
      expect(kvStore.get(profileKey)).toMatchObject({
        bankAccounts: profile.bankAccounts,
        lastName: 'Updated',
        phoneNumber: '0123456000',
        personalInformation: { title: 'Dr', cellphone: '0123456000', lastName: 'Updated' },
        _lastSyncedFrom: 'application_amendment',
      }),
    );
    expect(kvStore.get(profileKey)).not.toHaveProperty('accountReasons');
  });
});
