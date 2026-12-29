// @vitest-environment node
/**
 * The file of a client whose application still waits.
 *
 * An import writes the ID number, the address and the work to the application
 * only, and so does a person who applies on the website. Every reader of the
 * file has to know them all the same, and what staff clear, correct or take off
 * there must not come back: not at the next look, and not with the approval.
 *
 * Through the real routes, the real copy to the application and the real
 * approval. Only the store, the sign-in service and the emails are local.
 */
import { Hono } from 'npm:hono';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import profileRoutes from '../client-management-profile-crud-routes.ts';
import { approveApplication, updateApplicationData } from '../applications-service-decisions.ts';
import { completeClientFiles, readClientFile } from '../repositories/client-file-repository.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => {
  const user = { id: 'client-1', email: 'sam@example.org' };
  const auth = {
    admin: { getUserById: async () => ({ data: { user } }), updateUserById: async () => ({}) },
  };
  return { createClient: () => ({ auth }) };
});
vi.mock('../admin-client-onboarding-service.ts', () => ({
  AdminClientOnboardingService: { generatePasswordResetLink: async () => 'https://reset.example' },
}));
vi.mock('../email-service.ts', () => ({
  sendClientApprovalEmail: async () => true,
  sendClientDeclineEmail: async () => true,
  sendAdminApprovalNotification: async () => true,
  sendAdminOnboardedWelcomeEmail: async () => true,
}));

type Row = Record<string, unknown>;
const profileKey = 'user_profile:client-1:personal_info';
const appKey = 'application:app-1';
const MARK = '_answersFromApplication';

/** As an import stores a client: names on the profile, everything on the application. */
const profile = {
  applicationId: 'app-1',
  applicationStatus: 'submitted',
  accountStatus: 'submitted_for_review',
  personalInformation: { firstName: 'Sam', lastName: 'Lee', nationality: 'South Africa' },
  identityDocuments: [],
};
const answered = {
  firstName: 'Sam',
  lastName: 'Lee',
  nationality: 'South Africa',
  idType: 'sa_id',
  idNumber: '0101015000082',
  residentialAddressLine1: '1 Oak Road',
  residentialCity: 'Hatfield',
  residentialCountry: 'South Africa',
  preferredContactMethod: 'phone',
  employmentStatus: 'employed',
  employerName: 'Oak Trading',
  jobTitle: 'Buyer',
  maritalStatus: 'married',
  spouseFirstName: 'Ash',
  spouseLastName: 'Lee',
};
const application = {
  id: 'app-1',
  user_id: 'client-1',
  status: 'submitted',
  origin: 'admin_import',
  submitted_at: '2026-05-04T08:00:00.000Z',
  application_data: answered,
};

const app = new Hono();
app.use('*', async (c, next) => {
  c.set('userId', 'staff-1');
  c.set('userRole', 'super_admin');
  await next();
});
app.route('/', profileRoutes);

async function open(): Promise<Row> {
  const res = await app.request(`/personal-info?key=${profileKey}`);
  expect(res.status).toBe(200);
  return (await res.json()).data;
}
/** What the staff editor does: it sends the whole file it opened, with the edits. */
async function save(data: Row, status = 200) {
  const res = await app.request('/personal-info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: profileKey, mode: 'merge', data }),
  });
  expect(res.status).toBe(status);
}
const storedProfile = () => kvStore.get(profileKey) as Row;
const storedAnswers = () => (kvStore.get(appKey) as typeof application).application_data as Row;
async function approve(): Promise<Row> {
  await approveApplication('app-1', 'staff-1');
  expect(storedProfile().applicationStatus).toBe('approved');
  return storedProfile();
}
/** What staff correct on the application itself, not on the client's file. */
const amend = (answers: Row) => updateApplicationData('app-1', answers, 'staff-1');
const names = (list: unknown, field: string) => (list as Row[]).map((entry) => entry[field]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'test-value' } });
  kvStore.clear();
  kvStore.set(profileKey, profile);
  kvStore.set(appKey, application);
});

describe('what the file shows', () => {
  it('has what the application says, names it, and stores nothing', async () => {
    const file = await open();
    expect(file).toMatchObject({
      firstName: 'Sam',
      idNumber: '0101015000082',
      idCountry: 'South Africa',
      residentialAddressLine1: '1 Oak Road',
      residentialCountry: 'South Africa',
      preferredContactMethod: 'phone',
      employmentStatus: 'employed',
      identityDocuments: [{ type: 'national-id', number: '0101015000082' }],
      employers: [{ employerName: 'Oak Trading', jobTitle: 'Buyer' }],
      familyMembers: [{ relationship: 'spouse', fullName: 'Ash Lee' }],
    });
    expect(file[MARK]).toEqual(
      expect.arrayContaining(['idNumber', 'residentialAddressLine1', 'identityDocuments']),
    );
    // The first name is the profile's own.
    expect(file[MARK]).not.toContain('firstName');
    expect(storedProfile()).toEqual(profile);
    expect(await open()).toEqual(file);
  });

  it('keeps an answer the profile holds, and adds the rest', async () => {
    kvStore.set(profileKey, { ...profile, residentialCity: 'Menlo Park', idNumber: 'typed here' });
    const file = await open();
    expect(file).toMatchObject({
      residentialCity: 'Menlo Park',
      residentialAddressLine1: '1 Oak Road',
      idNumber: 'typed here',
      // One client, one number: also on the document that is added.
      identityDocuments: [{ type: 'national-id', number: 'typed here' }],
    });
  });

  it('names no country for a client whose address nobody gave', async () => {
    const { residentialAddressLine1: _line, residentialCity: _city, ...rest } = answered;
    kvStore.set(appKey, { ...application, application_data: { ...rest, idNumber: '' } });
    const file = await open();
    expect(file).not.toHaveProperty('residentialCountry');
    expect(file).not.toHaveProperty('idCountry');
  });

  it.each([
    ['is a draft', { status: 'draft' }, {}],
    ['is approved', { status: 'approved' }, {}],
    ['is retired', { deprecated: true }, {}],
    ['belongs to somebody else', { user_id: 'client-2' }, {}],
    ['was decided, by the profile', {}, { applicationStatus: 'approved' }],
  ])('adds nothing when the application %s', async (_why, appChange, profileChange) => {
    kvStore.set(appKey, { ...application, ...appChange });
    kvStore.set(profileKey, { ...profile, ...profileChange });
    const file = await open();
    expect(file).not.toHaveProperty('idNumber');
    expect(file).not.toHaveProperty(MARK);
    expect(file.firstName).toBe('Sam');
  });

  it('finds the application of a profile that names none', async () => {
    const { applicationId: _link, ...unlinked } = profile;
    kvStore.set(profileKey, unlinked);
    expect(await open()).toMatchObject({ idNumber: '0101015000082' });
  });

  it('fails when the application cannot be read, rather than show half a file', async () => {
    vi.mocked(kv.mget).mockRejectedValueOnce(new Error('Store unavailable'));
    const res = await app.request(`/personal-info?key=${profileKey}`);
    expect(res.status).toBe(500);
  });

  it('reads the applications of many clients together, and only of those that wait', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `many-${i}`);
    const profiles = new Map<string, Row>();
    for (const id of ids) {
      const waits = id !== 'many-7';
      profiles.set(id, {
        applicationId: `app-${id}`,
        applicationStatus: waits ? 'submitted' : 'approved',
      });
      kvStore.set(`application:app-${id}`, { ...application, id: `app-${id}`, user_id: id });
    }
    const files = await completeClientFiles(profiles);
    expect([...files.keys()]).toEqual(ids);
    expect(files.get('many-3')).toMatchObject({ idNumber: '0101015000082' });
    expect(files.get('many-7')).not.toHaveProperty('idNumber');
    expect(kv.mget).toHaveBeenCalledOnce();
    expect(kv.get).not.toHaveBeenCalled();
  });

  it('looks up the applications that no profile names together, a few at a time', async () => {
    const lookUp = vi.mocked(kv.getByPrefixWhereFieldEquals);
    const answer = lookUp.getMockImplementation()!;
    onTestFinished(() => void lookUp.mockImplementation(answer));
    let running = 0;
    let most = 0;
    lookUp.mockImplementation(async (...query) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve));
      running--;
      return answer(...query);
    });
    const ids = Array.from({ length: 25 }, (_, i) => `many-${i}`);
    for (const id of ids) {
      kvStore.set(`application:app-${id}`, { ...application, id: `app-${id}`, user_id: id });
    }
    const files = await completeClientFiles(
      new Map(ids.map((id) => [id, { applicationStatus: 'submitted' }])),
    );
    for (const id of ids) expect(files.get(id)).toMatchObject({ idNumber: '0101015000082' });
    expect(lookUp).toHaveBeenCalledTimes(25);
    expect(most).toBe(10);
  });

  it('knows no file of a client about whom nothing is stored', async () => {
    kvStore.delete(profileKey);
    expect(await readClientFile('client-1')).toBeNull();
  });
});

describe('the income of an import', () => {
  const given = (grossMonthlyIncome: string) =>
    kvStore.set(appKey, {
      ...application,
      application_data: { ...answered, grossMonthlyIncome },
    });
  const amount = { grossIncome: 45_500, grossMonthlyIncome: 45_500, grossAnnualIncome: 546_000 };

  it('is on the file when it is an amount, and stored with the approval', async () => {
    given('45500');
    expect(await open()).toMatchObject(amount);
    expect(await approve()).toMatchObject(amount);
  });

  it('gives way to one on the profile, also to one that was taken out', async () => {
    given('45500');
    const none = { grossIncome: 0, grossMonthlyIncome: 0, grossAnnualIncome: 0 };
    await save({ ...(await open()), ...none });
    expect(await open()).toMatchObject(none);
    expect(await approve()).toMatchObject(none);
  });

  it('is no amount when a range was given', async () => {
    given('R50,001 – R75,000');
    expect(await open()).not.toHaveProperty('grossMonthlyIncome');
    expect((await approve())._applicationMeta).toMatchObject({
      grossMonthlyIncomeRange: 'R50,001 – R75,000',
    });
  });
});

describe('what staff do with it', () => {
  it('stores the answers with the first save, once, and never the list of their names', async () => {
    await save({ ...(await open()), taxNumber: '9000000000' });
    expect(storedProfile()).toMatchObject({
      idNumber: '0101015000082',
      taxNumber: '9000000000',
      employers: [{ employerName: 'Oak Trading' }],
    });
    expect(storedProfile()).not.toHaveProperty(MARK);
    expect(await open()).not.toHaveProperty(MARK);
    // The application got the one answer that is new.
    expect(storedAnswers()).toEqual({ ...answered, taxNumber: '9000000000' });

    const approved = await approve();
    expect(names(approved.employers, 'employerName')).toEqual(['Oak Trading']);
    expect(names(approved.familyMembers, 'fullName')).toEqual(['Ash Lee']);
    expect(names(approved.identityDocuments, 'number')).toEqual(['0101015000082']);
  });

  it('keeps a cleared answer cleared, also at the approval', async () => {
    await save({ ...(await open()), residentialAddressLine1: '', idNumber: '' });
    const file = await open();
    expect(file).toMatchObject({ residentialAddressLine1: '', idNumber: '' });
    expect(file.residentialCity).toBe('Hatfield');
    expect(storedAnswers()).toMatchObject({ residentialAddressLine1: '', idNumber: '' });
    expect(await approve()).toMatchObject({ residentialAddressLine1: '', idNumber: '' });
  });

  it('keeps a corrected answer, on the application too', async () => {
    await save({ ...(await open()), idNumber: '8506155012089', employmentStatus: 'retired' });
    expect(storedAnswers()).toMatchObject({
      idNumber: '8506155012089',
      employmentStatus: 'retired',
    });
    expect(await approve()).toMatchObject({
      idNumber: '8506155012089',
      employmentStatus: 'retired',
    });
  });

  it('leaves out an entry that was taken off a list, also at the approval', async () => {
    const file = await open();
    await save({ ...file, employers: [], identityDocuments: [] });
    const next = await open();
    expect(next).toMatchObject({ employers: [], identityDocuments: [] });
    expect(names(next.familyMembers, 'fullName')).toEqual(['Ash Lee']);
    const approved = await approve();
    expect(approved).toMatchObject({ employers: [], identityDocuments: [] });
    expect(names(approved.familyMembers, 'fullName')).toEqual(['Ash Lee']);
  });

  it('has one employer after the name was corrected, also at the approval', async () => {
    const file = await open();
    const [employer] = file.employers as Row[];
    await save({ ...file, employers: [{ ...employer, employerName: 'Oak Trading (Pty) Ltd' }] });
    const one = ['Oak Trading (Pty) Ltd'];
    expect(names((await open()).employers, 'employerName')).toEqual(one);
    expect(names((await approve()).employers, 'employerName')).toEqual(one);
  });

  it('takes a blank from a page that never showed the answer for no answer', async () => {
    // A page opened before the file was complete, or one that sends a few fields.
    const older = { firstName: 'Sam', idNumber: '', residentialAddressLine1: '', employers: [] };
    await save({ ...older, middleName: 'Jo' });
    expect(storedAnswers()).toEqual({ ...answered, middleName: 'Jo' });
    expect(await open()).toMatchObject({
      middleName: 'Jo',
      idNumber: '0101015000082',
      residentialAddressLine1: '1 Oak Road',
      employers: [{ employerName: 'Oak Trading' }],
    });
  });

  it('shows a later amendment of the application, and lets a change made after it win', async () => {
    kvStore.set(appKey, {
      ...application,
      application_data: { ...answered, residentialCity: 'Brooklyn' },
      amendments: [{ amended_at: '2026-06-01T08:00:00.000Z', fields_changed: ['residentialCity'] }],
    });
    expect((await open()).residentialCity).toBe('Brooklyn');
    await save({ ...(await open()), residentialCity: 'Arcadia' });
    expect((await approve()).residentialCity).toBe('Arcadia');
  });

  it('follows an amendment of the application after the file was saved', async () => {
    // The save stores the application's employer, spouse and ID with the rest.
    await save({ ...(await open()), taxNumber: '9000000000' });
    await amend({ employerName: 'Oak Bank', spouseFirstName: 'Ashley', idNumber: '8506155012089' });
    for (const read of [open, approve]) {
      const file = await read();
      expect(names(file.employers, 'employerName')).toEqual(['Oak Bank']);
      expect(names(file.familyMembers, 'fullName')).toEqual(['Ashley Lee']);
      expect(names(file.identityDocuments, 'number')).toEqual(['8506155012089']);
      expect(file).toMatchObject({ idNumber: '8506155012089', taxNumber: '9000000000' });
    }
  });

  it('keeps what was changed on the file when the application is amended', async () => {
    const file = await open();
    const [employer] = file.employers as Row[];
    const [paper] = file.identityDocuments as Row[];
    await save({
      ...file,
      employers: [{ ...employer, employerName: 'Oak Trading (Pty) Ltd' }],
      identityDocuments: [{ ...paper, expiryDate: '2030-01-31' }],
    });
    await amend({ employerName: 'Oak Bank', jobTitle: 'Head buyer', idNumber: '8506155012089' });
    expect(await open()).toMatchObject({
      employers: [{ employerName: 'Oak Trading (Pty) Ltd', jobTitle: 'Head buyer' }],
      identityDocuments: [{ number: '8506155012089', expiryDate: '2030-01-31' }],
    });
  });

  it('drops an entry the amended application no longer gives, unless something was added', async () => {
    const file = await open();
    const [spouse] = file.familyMembers as Row[];
    await save({ ...file, familyMembers: [{ ...spouse, dateOfBirth: '1990-02-01' }] });
    await amend({ employmentStatus: 'retired', maritalStatus: 'divorced' });
    expect(await open()).toMatchObject({
      maritalStatus: 'divorced',
      employers: [],
      familyMembers: [{ fullName: 'Ash Lee', dateOfBirth: '1990-02-01' }],
    });
  });
});
