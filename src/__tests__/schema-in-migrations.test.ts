// @vitest-environment node
/**
 * The database changes through `supabase/migrations`, and nowhere else.
 *
 * WHY THIS EXISTS. Two places in the app once held SQL of their own that created
 * tables and functions: a pair of server routes and a page that asked an admin to
 * paste it into the database. `CREATE OR REPLACE FUNCTION` puts a function back as
 * the text says, so running either would have undone a security fix that a
 * migration had made (`20260825004011`), without anything failing. Nobody used
 * them, and both were removed in December 2026.
 *
 * WHEN THIS FAILS, move the statement into a migration (docs/GUIDELINES.md §21).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../..');
const CHANGES_THE_SCHEMA =
  /\b(CREATE\s+(OR\s+REPLACE\s+)?(TABLE|FUNCTION|TRIGGER|POLICY|EXTENSION|VIEW)|(ALTER|DROP)\s+(TABLE|FUNCTION|TRIGGER|POLICY|VIEW))\b|\bcreate\s+(table\s+(if\s+not\s+exists\s+)?[\w.]+\s*\(|or\s+replace\s+function)/;

/** The texts of a file, without its comments. */
function texts(file: string, source: string) {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) found.push(node.getText());
    else ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.ESNext, true));
  return found;
}
const changes = (file: string, source: string) =>
  CHANGES_THE_SCHEMA.test(source) &&
  texts(file, source).some((text) => CHANGES_THE_SCHEMA.test(text));

it('no source file holds SQL that creates or changes tables or functions', () => {
  const files = execFileSync('git', ['ls-files', 'src'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .filter((file) => /\.tsx?$/.test(file) && !/__tests__|\.test\./.test(file));
  expect(files.length).toBeGreaterThan(3000);
  expect(files.filter((file) => changes(file, readFileSync(join(repoRoot, file), 'utf8')))).toEqual(
    [],
  );
});

it('tells such SQL from a comment and from a sentence', () => {
  expect(changes('a.ts', 'const sql = `CREATE TABLE IF NOT EXISTS tasks (id uuid);`;')).toBe(true);
  expect(changes('a.ts', "run('create or replace function f() returns void as $$ $$');")).toBe(
    true,
  );
  expect(changes('a.ts', "// CREATE TABLE kv (key text)\nexport const a = 'kv';")).toBe(false);
  expect(changes('a.ts', "toast('Failed to create policy'); label('Create table');")).toBe(false);
});
