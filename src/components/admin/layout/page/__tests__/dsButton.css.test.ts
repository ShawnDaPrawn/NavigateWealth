/**
 * The admin button style (`.ds-btn` in src/styles/admin-ds.css).
 *
 * Found in the browser (the form builder's undo and redo, 2026-12-19): a
 * button wider than its label, a square icon button, held its icon at the
 * left of the square. Three cards' menu buttons forced `!justify-center` to
 * get round it.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync(path.resolve(__dirname, '../../../../../styles/admin-ds.css'), 'utf8');

/** The declarations of the first rule for exactly this selector. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
  return match?.[1] ?? '';
}

describe('.ds-btn', () => {
  it('keeps its label or icon in the middle of a button wider than it', () => {
    const declarations = rule('.ds-btn');
    expect(declarations).toMatch(/display:\s*inline-flex/);
    expect(declarations).toMatch(/align-items:\s*center/);
    expect(declarations).toMatch(/justify-content:\s*center/);
  });
});
