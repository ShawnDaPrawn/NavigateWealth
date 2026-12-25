import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import type { ApplicationData } from '../types.ts';
import { buildClientProfileFromApplication } from '../application-utils.ts';
import { childrenDependantCount } from '../form-prefill-data.ts';
import * as kv from '../kv_store.tsx';
import {
  extractUserIdFromProfileKey,
  mergeProfileOnApproval,
  syncApplicationToProfile,
  syncProfileToApplication,
} from '../profile-application-sync.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const user = 'client-1';
const profileKey = `user_profile:${user}:personal_info`;
const profile = { applicationId: 'app-1', firstName: 'Lee', assets: [{ id: 'asset-1' }] };
const appKey = `application:${profile.applicationId}`;
const application = {
  id: profile.applicationId,
  user_id: user,
  status: 'under_review',
  application_data: {
    firstName: 'Lee',
    emailAddress: 'old@example.com',
    accountReasons: ['retirement'],
  },
};
const unchanged = { synced: false, fieldsUpdated: [] };

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  kvStore.set(profileKey, profile);
  kvStore.set(appKey, application);
});

describe('profile and application synchronization', () => {
  it('recognizes only the personal information record for a single user', () => {
    expect(extractUserIdFromProfileKey(profileKey)).toBe(user);
    expect(extractUserIdFromProfileKey('user_profile::personal_info')).toBeNull();
    expect(extractUserIdFromProfileKey('user_profile:client-1:bank_accounts')).toBeNull();
    expect(extractUserIdFromProfileKey(profileKey + ':backup')).toBeNull();
  });

  it('pushes mapped fields to the linked application with an audit entry, preferring a changed top-level email over skeleton data', async () => {
    const prior = { amended_by: 'reviewer-1', fields_changed: ['firstName'] };
    kvStore.set(appKey, { ...application, amendments: [prior] });
    const result = await syncProfileToApplication(
      user,
      {
        ...profile,
        email: 'new@example.com',
        personalInformation: { email: 'stale@example.com', cellphone: '0123456000' },
        identityDocuments: [{ number: 'test' }],
      },
      'reviewer-2',
    );
    expect(result).toEqual({ synced: true, fieldsUpdated: ['emailAddress', 'cellphoneNumber'] });
    expect(kvStore.get(appKey)).toEqual({
      ...application,
      application_data: {
        ...application.application_data,
        emailAddress: 'new@example.com',
        cellphoneNumber: '0123456000',
      },
      updated_at: expect.any(String),
      amendments: [
        prior,
        expect.objectContaining({
          amended_by: 'reviewer-2',
          source: 'profile_to_app_sync',
          fields_changed: result.fieldsUpdated,
        }),
      ],
    });
  });

  it('keeps explicit clears, ignores complex arrays and prevents a sync loop', async () => {
    const patch = { emailAddress: '', alternativeEmail: 'backup@example.com', assets: [] };
    kvStore.set(profileKey, { ...profile, email: 'old@example.com' });
    kvStore.set(appKey, {
      ...application,
      application_data: { ...application.application_data, ...patch },
    });
    const result = await syncApplicationToProfile(profile.applicationId, patch);
    expect(result).toEqual({ synced: true, fieldsUpdated: ['email', 'secondaryEmail'] });
    const syncedProfile = await kv.get(profileKey);
    expect(syncedProfile).toMatchObject({
      ...profile,
      email: '',
      secondaryEmail: 'backup@example.com',
    });
    expect(await syncApplicationToProfile(profile.applicationId, patch)).toEqual(unchanged);
    expect(await syncProfileToApplication(user, syncedProfile)).toEqual(unchanged);
    expect(kv.set).toHaveBeenCalledOnce();
  });

  it.each(['approved', 'declined', 'draft'])(
    'leaves %s records untouched in both directions',
    async (status) => {
      kvStore.set(appKey, { ...application, status });
      expect(await syncProfileToApplication(user, { firstName: 'Updated' })).toEqual(unchanged);
      expect(
        await syncApplicationToProfile(profile.applicationId, { firstName: 'Updated' }),
      ).toEqual(unchanged);
      expect(kv.set).not.toHaveBeenCalled();
    },
  );

  it('finds the owner’s pending application without a link and skips finished ones', async () => {
    kvStore.set(profileKey, { firstName: 'Lee' });
    kvStore.set('application:0', { ...application, id: '0', status: 'approved' });
    kvStore.set('application:1', { ...application, id: '1', user_id: 'another-client' });
    const update = await syncProfileToApplication(user, { firstName: 'Alex' });
    expect(update).toEqual({ synced: true, fieldsUpdated: ['firstName'] });
    expect(kvStore.get(appKey)).toMatchObject({ application_data: { firstName: 'Alex' } });
    expect(kv.set).toHaveBeenCalledOnce();
  });

  it('picks the newest active application without reviving a deprecated one', async () => {
    kvStore.delete(profileKey);
    kvStore.set(appKey, { ...application, created_at: '2025-02-01' });
    kvStore.set('application:archived', {
      ...application,
      id: 'archived',
      deprecated: true,
      created_at: '2026-04-01',
    });
    kvStore.set('application:current', { ...application, id: 'current', created_at: '2026-03-01' });
    await syncProfileToApplication(user, { firstName: 'Alex' });
    expect(kvStore.get('application:current')).toMatchObject({
      application_data: { firstName: 'Alex' },
    });
    expect(kv.set).toHaveBeenCalledOnce();
  });

  it('leaves linked deprecated applications untouched in both directions', async () => {
    kvStore.set(appKey, { ...application, deprecated: true });
    expect(await syncProfileToApplication(user, { firstName: 'Alex' })).toEqual(unchanged);
    expect(await syncApplicationToProfile(profile.applicationId, { firstName: 'Alex' })).toEqual(
      unchanged,
    );
    expect(kv.set).not.toHaveBeenCalled();
  });

  it.each(['client-2', null])(
    'rejects a profile link to an application owned by %s',
    async (owner) => {
      kvStore.set(appKey, { ...application, user_id: owner });
      expect(await syncProfileToApplication(user, { firstName: 'Alex' })).toEqual(unchanged);
      expect(kv.set).not.toHaveBeenCalled();
    },
  );

  it('never writes another client’s record when an unlinked application has a stale ID', async () => {
    kvStore.delete(profileKey);
    kvStore.set(appKey, { ...application, user_id: 'other' });
    kvStore.set('application:stale', application);
    expect(await syncProfileToApplication(user, { firstName: 'Alex' })).toEqual(unchanged);
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('does not resurrect an old skeleton value when the top-level value is already in sync', async () => {
    const data = { firstName: 'Lee', personalInformation: { firstName: 'Old' } };
    expect(await syncProfileToApplication(user, data)).toEqual(unchanged);
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('does not mix in another client’s application when the profile has no link', async () => {
    kvStore.set(profileKey, { firstName: 'Lee' });
    kvStore.set(appKey, { ...application, user_id: 'client-2' });
    expect(await syncProfileToApplication(user, { firstName: 'Updated' })).toEqual(unchanged);
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('skips a missing application or an application with no user ID', async () => {
    kvStore.set(appKey, { ...application, user_id: null });
    const patch = { lastName: 'Updated' };
    expect(await syncApplicationToProfile(profile.applicationId, patch)).toEqual(unchanged);
    expect(await syncApplicationToProfile('missing', patch)).toEqual(unchanged);
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('reports failed secondary writes without disrupting the original save', async () => {
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('Application unavailable'));
    expect(await syncProfileToApplication(user, { firstName: 'Updated' })).toEqual(unchanged);
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('Profile unavailable'));
    expect(await syncApplicationToProfile(profile.applicationId, { firstName: 'Updated' })).toEqual(
      unchanged,
    );
    expect(kvStore.get(profileKey)).toEqual(profile);
    expect(kvStore.get(appKey)).toEqual(application);
  });
});

describe('approval of staff-created profiles', () => {
  const passport = {
    id: 'passport-1',
    type: 'passport',
    number: 'EXAMPLE123',
    countryOfIssue: 'Namibia',
    isVerified: true,
    expiryDate: '2030-11-12',
    fileName: 'example.pdf',
  };
  const child = {
    id: 'child-1',
    fullName: 'Alex Example',
    relationship: 'Child',
    isFinanciallyDependent: true,
  };
  const spouse = {
    id: 'spouse-1',
    relationship: 'Spouse',
    fullName: 'Alex Example',
    isFinanciallyDependent: true,
    notes: 'Retain',
    shareProfileInformation: true,
  };
  const fresh = (idNumber = 'example123') =>
    buildClientProfileFromApplication({
      maritalStatus: 'Married',
      spouseFirstName: 'Alex',
      spouseLastName: 'Example',
      spouseDateOfBirth: '1981-06-22',
      idType: 'passport',
      idNumber,
      nationality: 'South Africa',
    } as ApplicationData);

  it('keeps dependants and verified documents even when approval generates new IDs', () => {
    const existing = { familyMembers: [child], identityDocuments: [passport] };
    const first = mergeProfileOnApproval(existing, fresh());
    expect(first).toMatchObject({
      familyMembers: [child, { fullName: spouse.fullName, relationship: 'Spouse' }],
      identityDocuments: [passport],
      passportNumber: passport.number,
      passportCountry: passport.countryOfIssue,
    });
    const next = mergeProfileOnApproval(first, fresh());
    expect(next.familyMembers).toEqual(first.familyMembers);
    expect(next.identityDocuments).toEqual([passport]);
    expect(existing).toEqual({ familyMembers: [child], identityDocuments: [passport] });
  });

  it('keeps children visible to medical prefill when an older profile only has dependants', () => {
    const existing = { dependants: [child] };
    expect(childrenDependantCount(existing)).toBe(1);
    const merged = mergeProfileOnApproval(existing, fresh());
    expect(merged.dependants).toEqual([child]);
    expect(merged.familyMembers).toMatchObject([child, { relationship: 'Spouse' }]);
    expect(childrenDependantCount(merged)).toBe(1);
    const cleared = mergeProfileOnApproval({ ...existing, familyMembers: [] }, fresh());
    expect(childrenDependantCount(cleared)).toBe(0);
  });

  it('reuses a verified nested passport when the flat list holds only a national ID', () => {
    const id = { type: 'national-id', id: 'id-1', number: 'OTHER' };
    const existing = {
      identityDocuments: [id],
      personalInformation: { identityDocuments: [passport] },
    };
    const merged = mergeProfileOnApproval(existing, fresh());
    expect(merged.identityDocuments).toEqual([id, passport]);
    expect(merged.passportNumber).toBe(passport.number);
    expect(merged.passportCountry).toBe(passport.countryOfIssue);
    expect(merged.personalInformation).toMatchObject(existing.personalInformation);
    const conflict = mergeProfileOnApproval(existing, fresh('NEW123'));
    expect(conflict).toMatchObject(existing);
    expect(conflict.passportNumber).toBeUndefined();
  });

  it('fills missing spouse details without resetting existing flags or losing family history', () => {
    const existing = { familyMembers: [child, spouse] };
    expect(mergeProfileOnApproval(existing, fresh()).familyMembers).toEqual([
      child,
      { ...spouse, dateOfBirth: '1981-06-22' },
    ]);
    expect(mergeProfileOnApproval(existing, { familyMembers: [] }).familyMembers).toEqual([
      child,
      spouse,
    ]);
  });

  it('retains legacy nested records alongside the new spouse and an unrelated ID type', () => {
    const personalInformation = { familyMembers: [child], identityDocuments: [passport] };
    const existing = { personalInformation, identityDocuments: [], familyMembers: [] };
    const id = {
      id: 'document-2',
      type: 'national-id',
      number: passport.number,
      isVerified: false,
    };
    const merged = mergeProfileOnApproval(existing, { ...fresh(), identityDocuments: [id] });
    expect(merged.personalInformation).toMatchObject(personalInformation);
    expect(merged.familyMembers).toMatchObject([child, { fullName: spouse.fullName }]);
    expect(merged.identityDocuments).toEqual([passport, id]);
  });

  it('keeps the client’s updated marital status and employer when the application is stale', () => {
    const existing = {
      maritalStatus: 'single',
      familyMembers: [child],
      employers: [{ employerName: 'Current employer' }],
    };
    const submitted = { ...fresh(), employers: [{ employerName: 'Prior employer' }] };
    expect(mergeProfileOnApproval(existing, submitted, 'fill-missing')).toMatchObject(existing);
  });

  it('cannot replace a verified passport with absent or conflicting application details', () => {
    const existing = {
      passportNumber: passport.number,
      passportCountry: passport.countryOfIssue,
      identityDocuments: [passport],
    };
    expect(mergeProfileOnApproval(existing, { identityDocuments: [] })).toEqual(existing);
    const different = fresh('NEW123');
    expect(mergeProfileOnApproval(existing, different)).toMatchObject(existing);
  });
});
