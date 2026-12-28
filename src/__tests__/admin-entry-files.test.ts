// @vitest-environment node
/**
 * The entry file of an admin module only passes on what its other files hold.
 *
 * WHY THIS EXISTS. A page takes a part of an admin module through the module's
 * `index.ts` or `shell.ts`. In December 2026 that made the page download the
 * whole module: the public Resources page got the article editor along with
 * three hooks. `vite.config.ts` therefore tells Rollup that an entry file does
 * nothing by itself, and a page gets only the parts it uses. That is safe only
 * while it is true. Something an entry file did on loading (a store it set up, a
 * stylesheet, a call) would be missing in production, and only there: the dev
 * server and the tests load every file whole.
 *
 * WHEN THIS FAILS, it names the line. Move what it does into the file that needs
 * it, and pass that on. Allowed are: an import with names, a re-export, a
 * function, a type, and a constant that holds a function or `lazy(...)`.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';

const modules = resolve(__dirname, '../components/admin/modules');

const entryFiles = readdirSync(modules)
  .flatMap((name) => ['index.ts', 'index.tsx', 'shell.ts'].map((file) => join(name, file)))
  .filter((file) => existsSync(join(modules, file)));

/** A value that runs nothing until somebody calls it. */
function waits(value: ts.Expression | undefined): boolean {
  if (!value) return true;
  if (ts.isArrowFunction(value)) return true;
  return (
    ts.isCallExpression(value) &&
    value.expression.getText() === 'lazy' &&
    value.arguments.every(waits)
  );
}

function passesOn(statement: ts.Statement): boolean {
  if (ts.isImportDeclaration(statement)) return statement.importClause !== undefined;
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.every((d) => waits(d.initializer));
  }
  if (ts.isExportAssignment(statement)) return ts.isIdentifier(statement.expression);
  return (
    ts.isExportDeclaration(statement) ||
    ts.isFunctionDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement)
  );
}

function doesSomething(text: string, name = 'index.tsx'): string[] {
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  return source.statements
    .filter((statement) => !passesOn(statement))
    .map((statement) => {
      const { line } = source.getLineAndCharacterOfPosition(statement.getStart());
      return `${name}:${line + 1} ${statement.getText().split('\n')[0]}`;
    });
}

describe('the entry files of the admin modules', () => {
  it('only pass on what the other files hold', () => {
    expect(entryFiles.length).toBeGreaterThan(20);
    const found = entryFiles.flatMap((file) =>
      doesSomething(readFileSync(join(modules, file), 'utf8'), file),
    );
    expect(found).toEqual([]);
  });

  it('are told apart from files that do something when they load', () => {
    const fine = [
      `import { lazy } from 'react';`,
      `export * from './types';`,
      `export { useNotes } from './hooks';`,
      `export const NotesModule = lazy(() => import('./NotesModule'));`,
      `export const preloadNotes = () => import('./NotesModule');`,
      `export interface Note { id: string }`,
    ];
    expect(doesSomething(fine.join('\n'))).toEqual([]);

    const notFine = [
      `import './notes.css';`,
      `registerNotes();`,
      `export const store = createStore();`,
      `export const Lazy = lazy(loadNow());`,
      `if (window.innerWidth > 600) document.title = 'Notes';`,
    ];
    expect(doesSomething(notFine.join('\n'))).toHaveLength(notFine.length);
  });
});
