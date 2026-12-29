/**
 * An adviser opens a client that was imported or signed up, changes one thing
 * and saves. The editor sends every field on the form, so what the profile did
 * not hold yet arrives as a blank or as the form's own default. That blanked
 * cellphone numbers in all three places they were kept, and put "employed" and
 * "single" over what clients had answered.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';
import { kvStore, makeRoleGate, request } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => undefined } }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { default: profileRoutes } = await import('../client-management-profile-crud-routes.ts');
const app = new Hono();
app.use('*', makeRoleGate(['admin'], 'FORBIDDEN'));
app.route('/', profileRoutes);

const client = '11111111-1111-4111-8111-111111111111';
const key = `user_profile:${client}:personal_info`;
const answers = {
  firstName: 'Sam',
  emailAddress: 'sam@example.invalid',
  cellphoneNumber: '0820000000',
  maritalStatus: 'Widowed',
  employmentStatus: 'retired',
  preferredContactMethod: 'WhatsApp',
  residentialAddressLine1: '1 Example Street',
  residentialCountry: 'Namibia',
};
/** What the editor sent until 2026-12 for a field the profile does not hold: an app left open still does. */
const emptyForm = {
  title: '',
  phoneNumber: '',
  nationality: 'South Africa',
  maritalStatus: 'single',
  employmentStatus: 'employed',
  preferredContactMethod: 'email',
  residentialAddressLine1: '',
  residentialCountry: 'South Africa',
};

const load = async () => {
  const res = await request(app, `/personal-info?key=${key}`);
  return ((await res.json()) as { data: Record<string, unknown> }).data;
};
const save = (data: Record<string, unknown>) =>
  request(app, '/personal-info', { method: 'POST', body: { key, data, mode: 'merge' } });
const application = () =>
  (kvStore.get('application:app-1') as { application_data: Record<string, unknown> })
    .application_data;

/** Open the editor, change some fields and save the whole form. */
async function editAndSave(changes: Record<string, unknown>) {
  const { personalInformation: _nested, ...stored } = await load();
  expect((await save({ ...emptyForm, ...stored, ...changes })).status).toBe(200);
}

beforeEach(() => {
  kvStore.clear();
  kvStore.set('application:app-1', {
    id: 'app-1',
    user_id: client,
    status: 'submitted',
    application_data: answers,
  });
  kvStore.set(key, {
    applicationId: 'app-1',
    personalInformation: {
      firstName: 'Sam',
      email: 'sam@example.invalid',
      cellphone: '0820000000',
      dateOfBirth: '1950-01-31',
      maritalStatus: '',
    },
  });
});

describe('saving the profile of an imported client', () => {
  it('shows the details the import recorded', async () => {
    expect(await load()).toMatchObject({
      firstName: 'Sam',
      phoneNumber: '0820000000',
      dateOfBirth: '1950-01-31',
    });
  });

  it('does not present what sign-up filled in as something the client said', async () => {
    kvStore.set(key, { personalInformation: { maritalStatus: 'single', gender: '' } });
    expect(await load()).toEqual({ personalInformation: { maritalStatus: 'single', gender: '' } });
  });

  it('shows the nationality that the import recorded, and takes it for no change', async () => {
    kvStore.set(key, { personalInformation: { nationality: 'South Africa' } });
    expect(await load()).toMatchObject({ nationality: 'South Africa' });
    await editAndSave({ nationality: 'South Africa' });
    expect(application()).toEqual(answers);
    await editAndSave({ nationality: 'Namibia' });
    expect(application()).toEqual({ ...answers, nationality: 'Namibia' });
  });

  it('changes only what the adviser changed', async () => {
    await editAndSave({ title: 'Dr' });
    expect(application()).toEqual({ ...answers, title: 'Dr' });
    expect(kvStore.get(key)).toMatchObject({
      title: 'Dr',
      phoneNumber: '0820000000',
      personalInformation: { cellphone: '0820000000' },
    });
  });

  // Nothing waited for the copy, so an approval straight after a save could be
  // decided on the old answers, or be undone when the copy landed after it.
  it('has reached the application by the time the save is confirmed', async () => {
    const read = vi.mocked(kv.get).getMockImplementation()!;
    vi.mocked(kv.get).mockImplementation(async (key) => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return read(key);
    });
    await editAndSave({ title: 'Dr' });
    vi.mocked(kv.get).mockReset();
    expect(application()).toMatchObject({ title: 'Dr' });
  });

  it('still carries a new, corrected or cleared answer to the application', async () => {
    await editAndSave({ residentialAddressLine1: '2 Example Road', maritalStatus: 'married' });
    expect(application()).toEqual({
      ...answers,
      residentialAddressLine1: '2 Example Road',
      maritalStatus: 'married',
    });
    await editAndSave({ residentialAddressLine1: '', maritalStatus: 'single' });
    expect(application()).toEqual({
      ...answers,
      residentialAddressLine1: '',
      maritalStatus: 'single',
    });
  });
});
