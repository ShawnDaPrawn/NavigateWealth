// PostgreSQL in memory. Only the Supabase identities and default grants are
// fixtures. Load the actual application tables, policies and RPCs from SQL.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';

const db = new PGlite({ extensions: { uuid_ossp } });
const alice = '10000000-0000-4000-8000-000000000001';
const bob = '20000000-0000-4000-8000-000000000002';
const other = '30000000-0000-4000-8000-000000000003';

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  // The subset governing legacy client tables, KV, intake and role grants.
  // The remaining migrations depend on hosted services such as Vault and cron.
  for (const filename of [
    '20260316213717_baseline_untracked_objects.sql',
    '20260316213718_create_kv_table_91ed8379.sql',
    '20260522225558_fna_intake_sessions.sql',
    '20260821210412_atomic_auth_rate_limit.sql',
    '20260824222932_fna_intake_rls_draft_only.sql',
    '20260825004011_harden_function_search_path_and_grants.sql',
    '20260825004035_revoke_public_execute_on_definer_helpers.sql',
    '20260826073401_close_rls_bypasses_and_over_broad_grants.sql',
    '20260930141042_rls_auth_uid_initplan.sql',
    '20261213210118_fund_library.sql',
    '20261216154010_fund_returns.sql',
    '20261217002941_fund_fact_sheet_refresh.sql',
    '20261226143806_fund_identity.sql',
    '20261226145802_fund_drafts.sql',
    '20261226171917_approve_fund_draft.sql',
    '20261227070802_propose_fund_draft.sql',
  ]) {
    const sql = await readFile(
      new URL('../supabase/migrations/' + filename, import.meta.url),
      'utf8',
    );
    // Keep the refresh's table changes. The cron installation needs hosted services.
    await db.exec(
      filename.endsWith('_fund_fact_sheet_refresh.sql') ? sql.split('\ndo $$')[0] : sql,
    );
  }
});
after(() => db.close());

beforeEach(async () => {
  await db.exec(`
    reset role;
    reset request.jwt.claim.sub;
    truncate auth.users, public.fna_intake_sessions, public.kv_store_91ed8379 cascade;
    insert into auth.users values ('${alice}'), ('${bob}'), ('${other}');
    insert into public.personal_client_applications (user_id, status)
      values ('${alice}', 'in_progress'), ('${bob}', 'submitted');
    insert into public.tasks (title, created_by, assignee_id)
      values ('Shared', '${alice}', '${bob}'), ('Private', '${alice}', null);
    insert into public.fna_intake_sessions (id, client_id, domain, status) values
      (gen_random_uuid(), '${alice}', 'risk', 'client_draft'),
      (gen_random_uuid(), '${alice}', 'tax', 'submitted'),
      (gen_random_uuid(), '${alice}', 'estate', 'accepted'),
      (gen_random_uuid(), '${bob}', 'medical', 'client_draft');
  `);
});

async function signIn(id) {
  await db.exec('set role authenticated');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
}
const rows = async (sql) => (await db.query(sql)).rows;
const denied = (sql) => assert.rejects(db.query(sql), { code: '42501' });

test('anonymous visitors cannot read financial records or change tasks', async () => {
  await db.exec('set role anon');
  for (const table of ['personal_client_applications', 'fna_intake_sessions', 'tasks']) {
    assert.deepEqual(await rows('select * from ' + table), []);
  }
  assert.equal((await db.query('delete from tasks')).affectedRows, 0);
});

test('an owner can edit only their draft, never a submitted, accepted or unrelated analysis', async () => {
  await signIn(alice);
  assert.deepEqual(await rows('select domain from fna_intake_sessions order by domain'), [
    { domain: 'estate' },
    { domain: 'risk' },
    { domain: 'tax' },
  ]);
  assert.deepEqual(
    await rows('update fna_intake_sessions set progress_percent = 55 returning domain'),
    [{ domain: 'risk' }],
  );
  await denied("update fna_intake_sessions set status = 'accepted' where domain = 'risk'");
  await denied(`update fna_intake_sessions set client_id = '${bob}' where domain = 'risk'`);
  await db.exec('reset role');
  assert.deepEqual(
    await rows('select domain from fna_intake_sessions where progress_percent > 0'),
    [{ domain: 'risk' }],
  );
});

test('application edits are limited to the owner while the application is in progress', async () => {
  await signIn(alice);
  assert.deepEqual(await rows('select user_id from personal_client_applications'), [
    { user_id: alice },
  ]);
  assert.deepEqual(
    await rows("update personal_client_applications set application_data = '{}' returning user_id"),
    [{ user_id: alice }],
  );
  await signIn(bob);
  assert.deepEqual(await rows('select user_id from personal_client_applications'), [
    { user_id: bob },
  ]);
  assert.equal(
    (await db.query("update personal_client_applications set application_data = '{}'"))
      .affectedRows,
    0,
  );
  assert.equal((await db.query('delete from personal_client_applications')).affectedRows, 0);
});

test('only the creator can delete a task, and assignees see only their tasks', async () => {
  await signIn(other);
  assert.deepEqual(await rows('select * from tasks'), []);
  await signIn(bob);
  assert.deepEqual(await rows('select title from tasks'), [{ title: 'Shared' }]);
  assert.deepEqual(await rows("update tasks set status = 'in_progress' returning title"), [
    { title: 'Shared' },
  ]);
  assert.equal((await db.query('delete from tasks')).affectedRows, 0);
  await signIn(alice);
  assert.equal((await db.query('delete from tasks')).affectedRows, 2);
});

for (const role of ['anon', 'authenticated']) {
  test(role + ' has no KV, bulk deletion or privileged helper access', async () => {
    if (role === 'authenticated') await signIn(alice);
    else await db.exec('set role anon');
    await denied('select * from kv_store_91ed8379');
    await denied("insert into kv_store_91ed8379 values ('key', '{}')");
    await denied('truncate fna_intake_sessions');
    await denied('select public.get_events_today()');
    await denied('select public.propose_fund_draft(null, null, null, null, null, null)');
    await denied("select public.check_auth_rate_limit_91ed8379('test','example',3,1000,1000)");
  });
}

test('service workers retain access to KV, the rate limiter and submission transitions', async () => {
  await db.exec("set role service_role; insert into kv_store_91ed8379 values ('key', '{}')");
  assert.deepEqual(await rows('select key from kv_store_91ed8379'), [{ key: 'key' }]);
  assert.deepEqual(
    await rows(
      "select public.check_auth_rate_limit_91ed8379('test','example',3,1000,1000)->'allowed' as allowed",
    ),
    [{ allowed: true }],
  );
  assert.equal(
    (
      await db.query(
        "update fna_intake_sessions set status = 'accepted' where status = 'submitted'",
      )
    ).affectedRows,
    1,
  );
});

test('fund proposals preserve the newest pending draft, its history and dismissed decisions', async () => {
  await db.exec('set role service_role');
  const [{ id }] = await rows(
    "insert into funds(name, name_key) values ('Example','example') returning id",
  );
  const propose = async (date, user = null) => {
    const result = await db.query(
      "select public.propose_fund_draft($1, $2, '{}', 'sheet', null, $3) as result",
      [id, JSON.stringify({ factSheetDate: date }), user],
    );
    return result.rows[0].result;
  };
  const drafts = () =>
    rows(
      'select sheet_date::text, state, sheet_seen_date::text from fund_drafts d join funds f on f.id=d.fund_id order by sheet_date',
    );
  assert.equal(await propose('2026-10-31'), 'added');
  const october = await drafts();
  // Unknown creator fails the insert after the prior draft was marked replaced.
  await assert.rejects(propose('2026-11-30', '00000000-0000-4000-8000-000000000099'), {
    code: '23503',
  });
  assert.deepEqual(await drafts(), october);
  assert.equal(await propose('2026-11-30'), 'added');
  assert.equal(await propose('2026-10-31'), 'pending');
  assert.deepEqual(await drafts(), [
    { sheet_date: '2026-10-31', state: 'replaced', sheet_seen_date: '2026-11-30' },
    { sheet_date: '2026-11-30', state: 'open', sheet_seen_date: '2026-11-30' },
  ]);
  await db.query("update fund_drafts set state = 'dismissed' where state = 'open' and fund_id=$1", [
    id,
  ]);
  assert.equal(await propose('2026-11-30'), 'current');
  assert.equal(await propose('2026-12-31'), 'added');
});
