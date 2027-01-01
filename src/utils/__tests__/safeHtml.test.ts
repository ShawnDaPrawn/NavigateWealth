// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanHtml, cleanHtmlBody } from '../safeHtml';

describe('cleanHtml', () => {
  it('takes out what could run', () => {
    const out = cleanHtml(
      '<p onclick="go()">Hi</p><script>go()</script><img src="x" onerror="go()"><a href="javascript:go()">a</a><svg onload="go()"></svg>',
    );
    expect(out).toBe('<p>Hi</p><img src="x"><a>a</a>');
  });

  it.each([
    'position: fixed; inset: 0; z-index: 99',
    'transform: translateY(-400px)',
    'margin-top: -400px',
    'margin: 0 0 0 -90px',
    'background: url(https://elsewhere.example/seen)',
    'background: u\\72l(https://elsewhere.example/seen)',
    'width: calc(100vw)',
    'opacity: 0; float: left; pointer-events: none',
    'color',
  ])('does not let a text leave its place or call another address: %s', (style) => {
    expect(cleanHtml(`<div style="${style}">Sign in here</div>`)).toBe('<div>Sign in here</div>');
  });

  it('keeps how a text reads', () => {
    for (const style of [
      'min-width: 120px',
      'text-align: center; color: rgb(12, 34, 56)',
      'margin-left: 36pt; text-indent: -18pt; font-family: &quot;Times New Roman&quot;, serif',
      'background: #6d28d9; border-radius: 6px; padding: 12px 24px; display: inline-block',
    ]) {
      const html = `<p style="${style}">Text</p>`;
      expect(cleanHtml(html)).toBe(html);
    }
    // Only the rule that moves it goes.
    expect(cleanHtml('<p style="COLOR: red; position:absolute;font-weight:700">x</p>')).toBe(
      '<p style="COLOR: red; font-weight:700">x</p>',
    );
  });

  it('keeps the classes of our own editors, and no other of the style sheet', () => {
    for (const classes of [
      'editor-table-cell',
      'article-pull-quote',
      'legal-page-break',
      'legal-signatures',
      'editor-callout editor-callout-note article-callout article-callout-note',
      'ql-align-center',
      'variable-tag',
      'my-8 border-gray-200',
      'text-purple-600 underline hover:text-purple-700 cursor-pointer',
      'rounded-xl shadow-lg my-6 max-w-full mx-auto',
      'bg-gray-900 text-gray-100 rounded-xl p-4 font-mono text-sm',
    ]) {
      const html = `<div class="${classes}">x</div>`;
      expect(cleanHtml(html)).toBe(html);
    }
    expect(cleanHtml('<div class="fixed inset-0 z-50 -mt-96 text-sm top-[9px]">x</div>')).toBe(
      '<div class="text-sm">x</div>',
    );
    expect(cleanHtml('<div class="fixed">x</div>')).toBe('<div>x</div>');
  });

  it('draws no form and no style sheet, whatever else a caller allows', () => {
    const html =
      '<style>body{display:none}</style><form action="/login"><input name="pin"><button>Go</button>Your PIN</form>';
    expect(cleanHtml(html)).toBe('GoYour PIN');
    expect(cleanHtml(html, { ALLOWED_TAGS: ['form', 'input', 'p'] })).toBe('GoYour PIN');
  });

  it('hands over elements that belong to no page yet', () => {
    const body = cleanHtmlBody('<p onclick="go()">Hi</p>');
    expect(body.innerHTML).toBe('<p>Hi</p>');
    expect(body.ownerDocument).not.toBe(document);
  });
});

it('is the one way a stored text is cleaned', () => {
  const src = join(process.cwd(), 'src');
  const users: string[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__' && entry.name !== 'supabase') walk(path);
      } else if (/\.tsx?$/.test(entry.name)) {
        if (/from 'dompurify'/.test(readFileSync(path, 'utf8'))) users.push(relative(src, path));
      }
    }
  };
  walk(src);
  expect(users.sort()).toEqual([
    // Draws our own markup, made from Markdown, with classes that this one would take out.
    'components/admin/modules/notes/components/MarkdownPreview.tsx',
    'utils/safeHtml.ts',
  ]);
});
