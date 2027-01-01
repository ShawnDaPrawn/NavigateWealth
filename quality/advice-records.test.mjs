// A finished Record of Advice, asked of the real table in a PostgreSQL in
// memory: nobody changes it and nobody deletes it, whatever the server sends.
// A correction is a new version, with one draft at a time.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const migrations = new URL('../supabase/migrations/', import.meta.url);
// A migration that is not applied yet, to try it out before it has a version.
const unapplied = process.env.ADVICE_RECORDS_SQL;

before(async () => {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  for (const file of (await readdir(migrations)).sort()) {
    const sql = await readFile(new URL(file, migrations), 'utf8');
    if (/public\.advice_record/.test(sql)) await db.exec(sql);
  }
  if (unapplied) await db.exec(await readFile(unapplied, 'utf8'));
});
after(() => db.close());
beforeEach(() => db.exec('truncate public.advice_records, public.advice_record_files'));

const draft = async (row = {}) => {
  const values = {
    client_id: 'cedar',
    adviser_id: 'adviser',
    client_names: ['Cedar Example'],
    adviser_name: 'Avery Adviser',
    topics: ['Gap cover'],
    content: {},
    created_by: 'adviser',
    updated_by: 'adviser',
    ...row,
  };
  const names = Object.keys(values);
  const places = names.map((_, at) => `$${at + 1}`);
  const { rows } = await db.query(
    `insert into public.advice_records (${names}) values (${places}) returning *`,
    Object.values(values),
  );
  return rows[0];
};
const finish = (id) =>
  db.query(
    `update public.advice_records set status = 'final', finalised_at = now(), finalised_by = 'adviser',
       pdf_path = 'a.pdf', pdf_sha256 = 'abc', pdf_bytes = 1 where id = $1`,
    [id],
  );
const page = async (...args) =>
  (await db.query('select * from public.advice_records_page($1, $2, $3)', args)).rows;

test('a draft can be changed and deleted', async () => {
  const { id } = await draft();
  await db.query(`update public.advice_records set content = '{"a":1}' where id = $1`, [id]);
  await db.query('delete from public.advice_records where id = $1', [id]);
  assert.equal((await page('', null, null)).length, 0);
});

test('a finished record cannot be changed, reopened or deleted', async () => {
  const { id } = await draft();
  await finish(id);
  for (const change of [`content = '{"a":1}'`, `status = 'draft'`, `pdf_path = 'b.pdf'`]) {
    await assert.rejects(
      db.query(`update public.advice_records set ${change} where id = $1`, [id]),
      /cannot be changed/,
    );
  }
  await assert.rejects(
    db.query('delete from public.advice_records where id = $1', [id]),
    /cannot be deleted/,
  );
});

test('what happens to the document afterwards is still written down', async () => {
  const { id } = await draft();
  await finish(id);
  await db.query(
    `update public.advice_records set envelope_id = 'env', filed_at = now() where id = $1`,
    [id],
  );
});

test('a draft takes its files along when it is deleted, a finished record keeps them', async () => {
  const add = (record) =>
    db.query(
      `insert into public.advice_record_files (record_id, name, media_type, bytes, path, created_by)
       values ($1, 'quote.pdf', 'application/pdf', 1, $2, 'adviser')`,
      [record, `${record}/quote`],
    );
  const count = async () =>
    (await db.query('select count(*)::int as n from public.advice_record_files')).rows[0].n;
  const loose = await draft({ number: 20 });
  await add(loose.id);
  await db.query('delete from public.advice_records where id = $1', [loose.id]);
  assert.equal(await count(), 0);

  const kept = await draft({ number: 21 });
  await add(kept.id);
  await finish(kept.id);
  await assert.rejects(db.exec('delete from public.advice_record_files'), /cannot be changed/);
  assert.equal(await count(), 1);
});

test('a record is not final without its document', async () => {
  const { id } = await draft();
  await assert.rejects(
    db.query(
      `update public.advice_records set status = 'final', finalised_at = now(), finalised_by = 'x' where id = $1`,
      [id],
    ),
    /advice_records_final_is_complete/,
  );
});

test('a correction keeps its number, one draft at a time, and the list shows the newest', async () => {
  const first = await draft();
  await finish(first.id);
  const second = await draft({ number: first.number, version: 2, previous_id: first.id });
  await assert.rejects(draft({ number: first.number, version: 3 }), /advice_records_one_draft/);
  assert.deepEqual(
    (await page('', null, null)).map(({ id }) => id),
    [second.id],
  );
});

test('the list finds by name, topic, adviser and reference, and by whose record it is', async () => {
  await draft({ number: 7 });
  await draft({
    ...{ number: 8, client_id: 'maple', client_names: ['Maple Example'] },
    ...{ adviser_id: 'other', adviser_name: 'Birch Other', created_by: 'other' },
    ...{ second_client_id: 'cedar', topics: ['Tax-free investment'] },
  });
  const found = async (...args) => (await page(...args)).map(({ number }) => Number(number)).sort();
  assert.deepEqual(await found('cedar', null, null), [7]);
  assert.deepEqual(await found('tax-free', null, null), [8]);
  assert.deepEqual(await found('RoA-0008', null, null), [8]);
  assert.deepEqual(await found('birch', null, null), [8]);
  assert.deepEqual(await found('100%', null, null), []);
  assert.deepEqual(await found('', 'adviser', null), [7]);
  assert.deepEqual(await found('', null, 'cedar'), [7, 8]);
});
