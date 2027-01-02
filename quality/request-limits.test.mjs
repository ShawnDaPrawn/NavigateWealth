// The limits on the public forms, Ask Vasco and saved drafts, asked of the real
// take_from_limits_91ed8379 in a PostgreSQL in memory, and delete_unchanged_91ed8379, with
// which the nightly cleanup clears them. The server's own tests use stand-ins for both
// (`takeFromLimits` and `mdelUnchanged` in contract-harness.ts), which must do the same.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const migrations = new URL('../supabase/migrations/', import.meta.url);

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table public.kv_store_91ed8379 (key text primary key, value jsonb not null);
    grant all on public.kv_store_91ed8379 to service_role;
  `);
  // Every version of the two functions, in order, so the last one is what runs live.
  for (const file of (await readdir(migrations)).sort()) {
    const sql = await readFile(new URL(file, migrations), 'utf8');
    if (/function public\.(take_from_limits|delete_unchanged)_91ed8379\(/.test(sql))
      await db.exec(sql);
  }
});
after(() => db.close());
beforeEach(() => db.exec('reset role; truncate public.kv_store_91ed8379; set role service_role'));

const take = async (...limits) =>
  (await db.query('select public.take_from_limits_91ed8379($1) as taken', [JSON.stringify(limits)]))
    .rows[0].taken;
const clear = async (rows) =>
  (await db.query('select public.delete_unchanged_91ed8379($1) as gone', [JSON.stringify(rows)]))
    .rows[0].gone;
const store = (key, value) =>
  db.query('insert into public.kv_store_91ed8379 values ($1, $2)', [key, JSON.stringify(value)]);
const stored = async (key) =>
  (await db.query('select value from public.kv_store_91ed8379 where key = $1', [key])).rows[0]
    ?.value;

const visits = { key: 'visits', most: 2, windowMs: 60_000, amount: 1 };
const tokens = { key: 'tokens', most: 100, windowMs: 60_000, amount: 40 };

test('counts a request in every limit, or in none of them when one is full', async () => {
  assert.deepEqual(await take(tokens, visits), { full: null, used: [0, 0] });
  assert.deepEqual(await take(tokens, visits), { full: null, used: [40, 1] });
  assert.deepEqual(await take(tokens, visits), { full: 1, used: [80, 2] });
  assert.deepEqual(await take({ ...tokens, amount: 20 }, visits), { full: 2, used: [80, 2] });
  assert.equal((await stored('tokens')).uses.length, 2);
  // What is left may be taken to the last one.
  assert.deepEqual(await take({ ...tokens, amount: 20 }), { full: null, used: [80] });
});

test('counts only what was used inside the window, and forgets the rest', async () => {
  const now = Date.now();
  await db.query('insert into public.kv_store_91ed8379 values ($1, $2)', [
    'visits',
    {
      uses: [
        [now - 61_000, 1],
        [now - 59_000, 1],
      ],
    },
  ]);
  assert.deepEqual(await take(visits), { full: null, used: [1] });
  assert.deepEqual(
    (await stored('visits')).uses.map(([at]) => at >= now - 59_000),
    [true, true],
  );
  assert.deepEqual(await take(visits), { full: 1, used: [2] });
});

test('starts at nothing where a count was kept in another way', async () => {
  await db.query('insert into public.kv_store_91ed8379 values ($1, $2)', [
    'visits',
    { timestamps: [Date.now(), Date.now()] },
  ]);
  assert.deepEqual(await take(visits), { full: null, used: [0] });
});

test('refuses a limit that cannot be one', async () => {
  for (const wrong of [{ amount: 0 }, { most: 0 }, { windowMs: 0 }, { key: null }, { most: null }])
    await assert.rejects(take({ ...visits, ...wrong }), /Invalid limit 1/);
});

test('deletes a row only as it was read', async () => {
  await store('over', { b: [1, { c: 2 }], a: 'x' });
  await store('empty', null);
  await store('used since', { uses: [[1, 1]] });
  const read = [
    // The order of an object's fields says nothing.
    { key: 'over', value: { a: 'x', b: [1, { c: 2 }] } },
    { key: 'empty', value: null },
    { key: 'used since', value: { uses: [] } },
    { key: 'gone already', value: {} },
  ];
  assert.deepEqual((await clear(read)).sort(), ['empty', 'over']);
  assert.equal(await stored('over'), undefined);
  assert.deepEqual(await stored('used since'), { uses: [[1, 1]] });
  assert.deepEqual(await clear(read), []);
});

for (const role of ['anon', 'authenticated'])
  test(
    role + ' cannot count or delete, and so cannot use up a limit for someone else',
    async () => {
      await store('a', {});
      await db.exec('reset role; set role ' + role);
      await assert.rejects(take(visits), { code: '42501' });
      await assert.rejects(clear([{ key: 'a', value: {} }]), { code: '42501' });
    },
  );
