// Who a To-Do card may be linked to, asked of the real set_task_client in a
// PostgreSQL in memory. The server's own rule (`eligible` in task-client.ts)
// finds people; this one saves the link. When they differed, applicants could be
// found and never linked, and every test with a stand-in database passed.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const client = '10000000-0000-4000-8000-000000000001';
const migrations = new URL('../supabase/migrations/', import.meta.url);
const put = (key, value) =>
  db.query('insert into public.kv_store_91ed8379 values ($1, $2)', [key, value]);

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table public.kv_store_91ed8379 (key text primary key, value jsonb not null);
  `);
  // Every version of the function, in order, so the last one is what runs live.
  for (const file of (await readdir(migrations)).sort()) {
    const sql = await readFile(new URL(file, migrations), 'utf8');
    if (/create (or replace )?function public\.set_task_client\(/.test(sql)) await db.exec(sql);
  }
});
after(() => db.close());

beforeEach(async () => {
  await db.exec('truncate public.kv_store_91ed8379, public.task_activity');
  await put('task:card', { id: 'card', status: 'new', created_at: 'born' });
});

const save = async (to = client, expected = null) =>
  (
    await db.query('select public.set_task_client($1,$2,$3,$4,$5) as saved', [
      'card',
      'born',
      'staff',
      to,
      expected,
    ])
  ).rows[0].saved;
const linked = async () =>
  (await db.query(`select public.current_task_client('card') as link`)).rows[0]?.link ?? null;

const person = async ({ profile = {}, application, security }) => {
  await put(`user_profile:${client}:personal_info`, { applicationId: 'app', ...profile });
  if (application) await put('application:app', { status: application });
  if (security) await put(`security:${client}`, security);
};

for (const [who, record] of Object.entries({
  'an applicant whose application is being reviewed': {
    profile: { accountStatus: 'submitted_for_review' },
    application: 'submitted',
  },
  'an applicant who has not finished applying': {
    profile: { accountStatus: 'no_application' },
    application: 'draft',
  },
  'an approved client': { profile: { accountStatus: 'approved' }, application: 'approved' },
  'an older client with no status': {},
}))
  test('links ' + who, async () => {
    await person(record);
    assert.equal(await save(), true);
    assert.equal((await linked()).clientId, client);
  });

for (const [who, record] of Object.entries({
  'a closed account': { profile: { accountStatus: 'closed' } },
  'a suspended account': { profile: { accountStatus: 'Suspended' } },
  'someone declined on their account': { profile: { accountStatus: 'declined' } },
  'someone declined on their profile': { profile: { applicationStatus: 'rejected' } },
  'someone whose application was declined': {
    profile: { accountStatus: 'submitted_for_review' },
    application: 'declined',
  },
  'someone suspended by security': { security: { suspended: true } },
  'a deleted person': { security: { deleted: true } },
}))
  test('refuses ' + who, async () => {
    await person(record);
    assert.equal(await save(), false);
    assert.equal(await linked(), null);
  });

test('refuses a colleague and someone with no record', async () => {
  assert.equal(await save(), false);
  await person({ profile: { accountStatus: 'approved' } });
  await put('personnel:profile:' + client, { id: client });
  assert.equal(await save(), false);
});

test('a link is replaced or removed only by someone who saw it', async () => {
  await person({ profile: { accountStatus: 'submitted_for_review' } });
  assert.equal(await save(), true);
  assert.equal(await save(null, null), false);
  assert.equal(await save(null, (await linked()).revision), true);
  assert.equal((await linked()).clientId, null);
});
