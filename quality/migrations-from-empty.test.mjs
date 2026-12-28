// Every migration in supabase/migrations, in order, on an empty database.
//
// WHY THIS EXISTS
// The folder is what the database would be rebuilt from, and nothing ever
// applied it as a whole. When somebody did, in December 2026, six files failed:
// one used a type before it was created, and the others needed a schema that no
// file made, because production already had it.
//
// WHEN THIS FAILS
// - "does not apply": the file named needs something that no earlier file
//   creates. Production having it is not enough: create it, guarded, in the
//   file that needs it (or in the baseline, if it was never tracked).
// - A table without row level security, or a function that runs with its
//   owner's rights and that visitors may call, is open to anybody who has the
//   website's public key. Close it in the same migration.
//
// PostgreSQL runs in memory. What Supabase itself brings (sign-in accounts,
// file storage, Vault, scheduled jobs, web requests) is a stand-in with just
// the parts that the migrations name.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';

const HOSTED = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema extensions; create extension pgcrypto schema extensions;
  create schema auth; create schema storage; create schema vault; create schema cron; create schema net;
  grant usage on schema auth, storage to anon, authenticated, service_role;

  create table auth.users (id uuid primary key, email text, created_at timestamptz default now(), deleted_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;

  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, created_at timestamptz default now(), metadata jsonb);

  create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, description text, secret text, created_at timestamptz default now());
  create view vault.decrypted_secrets as select id, name, description, secret as decrypted_secret, created_at from vault.secrets;
  create function vault.create_secret(new_secret text, new_name text, new_description text default '') returns uuid language sql as $$
    insert into vault.secrets (secret, name, description) values (new_secret, new_name, new_description) returning id $$;

  create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text, active boolean default true);
  create table cron.job_run_details (runid bigserial primary key, jobid bigint, status text, start_time timestamptz, end_time timestamptz);
  create function cron.schedule(job_name text, job_schedule text, job_command text) returns bigint language sql as $$
    insert into cron.job (jobname, schedule, command) values (job_name, job_schedule, job_command)
    on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
  create function cron.unschedule(job_name text) returns boolean language sql as $$
    delete from cron.job where jobname = job_name returning true $$;
  create function cron.unschedule(job_id bigint) returns boolean language sql as $$
    delete from cron.job where jobid = job_id returning true $$;

  create table net._http_response (id bigint primary key, status_code int, created timestamptz default now());
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
    returns bigint language sql as $$ select 1::bigint $$;

  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

const folder = new URL('../supabase/migrations/', import.meta.url);
const db = new PGlite({ extensions: { uuid_ossp, citext, pgcrypto } });
/** The first column of every row. */
const list = async (sql) => (await db.query(sql)).rows.map((row) => Object.values(row)[0]);

before(async () => {
  await db.exec(HOSTED);
  const files = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort();
  for (const name of files) {
    // Each file starts from the settings of a new connection, as it does in the hosted database.
    await db.exec('reset all; set search_path to "$user", public, extensions');
    await db.exec(await readFile(new URL(name, folder), 'utf8')).catch((error) => {
      throw new Error(`${name} does not apply: ${error.message}`, { cause: error });
    });
  }
  await db.exec('reset all');
});
after(() => db.close());

test('every table that the API can reach has row level security on', async () => {
  const open = await list(`
    select relname from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity
  `);
  assert.deepEqual(open, []);
});

test("nobody but the server may call a function that runs with its owner's rights", async () => {
  const callable = await list(`
    select distinct p.oid::regprocedure::text
    from pg_proc p cross join (values ('anon'), ('authenticated')) as visitor (role)
    where p.pronamespace = 'public'::regnamespace and p.prosecdef
      and has_function_privilege(visitor.role, p.oid, 'execute')
  `);
  assert.deepEqual(callable, []);
});

test("a function that runs with its owner's rights says where it looks names up", async () => {
  const loose = await list(`
    select p.oid::regprocedure::text from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosecdef
      and not exists (select 1 from unnest(p.proconfig) as setting where setting like 'search_path=%')
  `);
  assert.deepEqual(loose, []);
});

test('every scheduled job runs', async () => {
  const jobs = (
    await db.query('select jobname, command from cron.job where active order by jobname')
  ).rows;
  assert.ok(jobs.length > 10, `only ${jobs.length} jobs`);
  for (const { jobname, command } of jobs) {
    await db.exec(command).catch((error) => {
      throw new Error(`${jobname} fails: ${error.message}`, { cause: error });
    });
  }
});
