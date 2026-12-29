import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import {
  ANSWERS_CHANGED_AT,
  answersToCopy,
  changeTimes,
  extractUserIdFromProfileKey,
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
/** A save as the profile route makes it: what changed is noted, then copied. */
function saveProfile(
  saved: Record<string, unknown>,
  previous: Record<string, unknown> = {},
  updatedAt = new Date().toISOString(),
) {
  const record: Record<string, unknown> = { ...saved, updatedAt };
  record[ANSWERS_CHANGED_AT] = changeTimes(record, previous);
  return syncProfileToApplication(user, record, 'reviewer-2');
}
const writes = () =>
  vi.mocked(kv.set).mock.calls.length + vi.mocked(kv.setIfFieldEquals).mock.calls.length;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(kv.get).mockReset();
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
    const result = await saveProfile(
      {
        ...profile,
        email: 'new@example.com',
        personalInformation: { email: 'stale@example.com', cellphone: '0123456000' },
        identityDocuments: [{ number: 'test' }],
      },
      profile,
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

  it.each([
    ['sa_id', 'idNumber'],
    ['passport', 'passportNumber'],
  ])('keeps the %s number in step both ways', async (idType, profileField) => {
    const application_data = { idType, idNumber: 'first' };
    kvStore.set(appKey, { ...application, application_data });
    await saveProfile({ [profileField]: 'second' }, profile);
    expect(kvStore.get(appKey)).toMatchObject({ application_data: { idType, idNumber: 'second' } });
    await syncApplicationToProfile(profile.applicationId, { idType, idNumber: 'third' });
    expect(kvStore.get(profileKey)).toEqual({
      ...profile,
      [profileField]: 'third',
      updatedAt: expect.any(String),
      _lastSyncedFrom: 'application_amendment',
      _lastSyncedAt: expect.any(String),
    });
  });

  it('keeps explicit clears, ignores complex arrays and prevents a sync loop', async () => {
    const patch = {
      alternativeCellphone: '',
      alternativeEmail: 'backup@example.com',
      assets: [],
    };
    kvStore.set(profileKey, { ...profile, alternativePhone: '0820000000' });
    kvStore.set(appKey, {
      ...application,
      application_data: { ...application.application_data, ...patch },
    });
    const result = await syncApplicationToProfile(profile.applicationId, patch);
    expect(result).toEqual({ synced: true, fieldsUpdated: ['secondaryEmail', 'alternativePhone'] });
    const syncedProfile = await kv.get(profileKey);
    expect(syncedProfile).toMatchObject({
      ...profile,
      alternativePhone: '',
      secondaryEmail: 'backup@example.com',
    });
    expect(await syncApplicationToProfile(profile.applicationId, patch)).toEqual(unchanged);
    expect(await saveProfile(syncedProfile)).toEqual(unchanged);
    expect(writes()).toBe(1);
  });

  it.each(['approved', 'declined', 'draft'])(
    'leaves %s records untouched in both directions',
    async (status) => {
      kvStore.set(appKey, { ...application, status });
      expect(await saveProfile({ firstName: 'Updated' })).toEqual(unchanged);
      expect(
        await syncApplicationToProfile(profile.applicationId, { firstName: 'Updated' }),
      ).toEqual(unchanged);
      expect(writes()).toBe(0);
    },
  );

  it('finds the owner’s pending application without a link and skips finished ones', async () => {
    kvStore.set(profileKey, { firstName: 'Lee' });
    kvStore.set('application:0', { ...application, id: '0', status: 'approved' });
    kvStore.set('application:1', { ...application, id: '1', user_id: 'another-client' });
    const update = await saveProfile({ firstName: 'Alex' });
    expect(update).toEqual({ synced: true, fieldsUpdated: ['firstName'] });
    expect(kvStore.get(appKey)).toMatchObject({ application_data: { firstName: 'Alex' } });
    expect(writes()).toBe(1);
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
    await saveProfile({ firstName: 'Alex' });
    expect(kvStore.get('application:current')).toMatchObject({
      application_data: { firstName: 'Alex' },
    });
    expect(writes()).toBe(1);
  });

  it('leaves linked deprecated applications untouched in both directions', async () => {
    kvStore.set(appKey, { ...application, deprecated: true });
    expect(await saveProfile({ firstName: 'Alex' })).toEqual(unchanged);
    expect(await syncApplicationToProfile(profile.applicationId, { firstName: 'Alex' })).toEqual(
      unchanged,
    );
    expect(writes()).toBe(0);
  });

  it.each(['client-2', null])(
    'rejects a profile link to an application owned by %s',
    async (owner) => {
      kvStore.set(appKey, { ...application, user_id: owner });
      expect(await saveProfile({ firstName: 'Alex' })).toEqual(unchanged);
      expect(writes()).toBe(0);
    },
  );

  it('never writes another client’s record when an unlinked application has a stale ID', async () => {
    kvStore.delete(profileKey);
    kvStore.set(appKey, { ...application, user_id: 'other' });
    kvStore.set('application:stale', application);
    expect(await saveProfile({ firstName: 'Alex' })).toEqual(unchanged);
    expect(writes()).toBe(0);
  });

  it('does not resurrect an old skeleton value when the top-level value is already in sync', async () => {
    const data = { firstName: 'Lee', personalInformation: { firstName: 'Old' } };
    expect(await saveProfile(data)).toEqual(unchanged);
    expect(writes()).toBe(0);
  });

  it('does not mix in another client’s application when the profile has no link', async () => {
    kvStore.set(profileKey, { firstName: 'Lee' });
    kvStore.set(appKey, { ...application, user_id: 'client-2' });
    expect(await saveProfile({ firstName: 'Updated' })).toEqual(unchanged);
    expect(writes()).toBe(0);
  });

  it('leaves the address on the file, which is the one mail goes to', async () => {
    const amended = { ...application.application_data, firstName: 'Lea' };
    const own = 'own@example.com';
    for (const file of [{ email: own }, { personalInformation: { email: own } }]) {
      kvStore.set(profileKey, { ...profile, ...file });
      await syncApplicationToProfile(application.id, amended);
      expect(kvStore.get(profileKey)).toMatchObject({ ...file, firstName: 'Lea' });
      expect(kvStore.get(profileKey)).not.toMatchObject({ email: 'old@example.com' });
    }
  });

  it('skips a missing application or an application with no user ID', async () => {
    kvStore.set(appKey, { ...application, user_id: null });
    const patch = { lastName: 'Updated' };
    expect(await syncApplicationToProfile(profile.applicationId, patch)).toEqual(unchanged);
    expect(await syncApplicationToProfile('missing', patch)).toEqual(unchanged);
    expect(writes()).toBe(0);
  });

  it('never undoes a decision made while it was copying', async () => {
    const read = vi.mocked(kv.get).getMockImplementation()!;
    vi.mocked(kv.get).mockImplementation(async (key) => {
      const value = await read(key);
      if (key === appKey) kvStore.set(appKey, { ...application, status: 'approved' });
      return value;
    });
    expect(await saveProfile({ firstName: 'Alex' }, profile)).toEqual(unchanged);
    expect(kvStore.get(appKey)).toEqual({ ...application, status: 'approved' });
  });

  it('copies only what was changed after the application last got that answer', () => {
    const saved = { ...profile, email: 'new@example.com', updatedAt: '2026-12-10T08:00:00.000Z' };
    const record = { ...saved, [ANSWERS_CHANGED_AT]: changeTimes(saved, profile) };
    const copy = (submitted_at: string | null, ...amendments: unknown[]) =>
      answersToCopy(record, { ...application, submitted_at, amendments });
    const pending = { emailAddress: 'new@example.com' };
    const later = '2026-12-11T08:00:00.000Z';
    expect(copy(null)).toEqual(pending);
    expect(copy('2026-12-09T08:00:00.000Z')).toEqual(pending);
    expect(copy(null, { amended_at: later, fields_changed: ['gender'] })).toEqual(pending);
    // The client submitted, or a colleague amended this answer, after the change.
    expect(copy(later)).toEqual({});
    expect(copy(null, { amended_at: later, fields_changed: ['emailAddress'] })).toEqual({});
  });

  it('keeps the newest of two saves, however their copies overlap', async () => {
    const [first, second] = ['2026-12-10T08:00:00.000Z', '2026-12-10T08:00:00.200Z'];
    const copied = () => (kvStore.get(appKey) as typeof application).application_data;
    const [female, male] = [{ gender: 'female' }, { gender: 'male' }];
    // The second save came in before the copy of the first was written.
    await saveProfile(female, profile, first);
    await saveProfile(male, female, second);
    expect(copied()).toMatchObject(male);
    // The copy of the first arrives last.
    await saveProfile(female, profile, first);
    expect(copied()).toMatchObject(male);
    // Two saves in one millisecond.
    await saveProfile(female, male, second);
    expect(copied()).toMatchObject(female);
  });

  it('reports failed secondary writes without disrupting the original save', async () => {
    vi.mocked(kv.setIfFieldEquals).mockRejectedValueOnce(new Error('Application unavailable'));
    expect(await saveProfile({ firstName: 'Updated' })).toEqual(unchanged);
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('Profile unavailable'));
    expect(await syncApplicationToProfile(profile.applicationId, { firstName: 'Updated' })).toEqual(
      unchanged,
    );
    expect(kvStore.get(profileKey)).toEqual(profile);
    expect(kvStore.get(appKey)).toEqual(application);
  });
});
