/**
 * An uploaded Markdown file becomes a knowledge entry in a library. These pin
 * the two things that must not drift: the text is kept as written, and the
 * library decides exactly which surfaces may be told it.
 */
import { describe, expect, it } from 'vitest';
import { entriesForDocument, parseMarkdownDocument } from '../markdownImport';
import { KB_MAX_CONTENT_CHARS, KB_MAX_LONG_CONTENT_CHARS } from '../constants';

describe('parseMarkdownDocument', () => {
  it('titles a document by its first heading and keeps the Markdown as written', () => {
    const raw =
      '# Retirement annuities\r\n\r\n## Limits\r\n\r\n- 27.5% of income\r\n  - capped at R350 000\r\n';
    const doc = parseMarkdownDocument('ra-house-view.md', raw);
    expect(doc.title).toBe('Retirement annuities');
    expect(doc.fileName).toBe('ra-house-view.md');
    // Line endings are normalised; indentation and structure are not touched.
    expect(doc.content).toBe(
      '# Retirement annuities\n\n## Limits\n\n- 27.5% of income\n  - capped at R350 000',
    );
  });

  it('prefers a title declared in front matter, and leaves the front matter out of the text', () => {
    const raw =
      '---\ntitle: "Estate duty: the house view"\naudience: clients\n---\n\n# Overview\n\nBody.';
    const doc = parseMarkdownDocument('estate.md', raw);
    expect(doc.title).toBe('Estate duty: the house view');
    expect(doc.content).toBe('# Overview\n\nBody.');
  });

  it('falls back to a readable version of the file name', () => {
    expect(parseMarkdownDocument('tfsa_annual-limits.md', 'No heading here.').title).toBe(
      'Tfsa annual limits',
    );
    expect(parseMarkdownDocument('.md', 'No heading here.').title).toBe('Untitled');
  });

  it('ignores a second-level heading and a closing run of hashes when titling', () => {
    expect(parseMarkdownDocument('a.md', '## Not the title\n\n# The title ##\n').title).toBe(
      'The title',
    );
  });

  it('treats an unterminated front-matter fence as ordinary text', () => {
    const doc = parseMarkdownDocument('notes.txt', '---\nJust a rule, then text.');
    expect(doc.content).toBe('---\nJust a rule, then text.');
  });

  it('strips a byte-order mark', () => {
    expect(parseMarkdownDocument('a.md', '﻿# Fees\n\nText').title).toBe('Fees');
  });
});

describe('entriesForDocument', () => {
  const doc = { fileName: 'fees.md', title: 'Fees', content: '# Fees\n\nOur fees.' };

  it('puts a document in General for everyone', () => {
    expect(entriesForDocument(doc, 'general', 'active')).toEqual([
      {
        title: 'Fees',
        type: 'article',
        content: '# Fees\n\nOur fees.',
        category: 'General',
        tags: [],
        agentScope: 'all',
        priority: 5,
        status: 'active',
        sourceFileName: 'fees.md',
      },
    ]);
  });

  it('keeps Advanced away from the website and Team only away from clients', () => {
    expect(entriesForDocument(doc, 'advanced', 'active')[0].agentScope).toEqual([
      'vasco-authenticated',
      'advice-engine',
    ]);
    expect(entriesForDocument(doc, 'team', 'draft')[0]).toMatchObject({
      agentScope: ['advice-engine'],
      status: 'draft',
    });
  });

  it('stores a document longer than an ordinary entry in the long format, whole', () => {
    const long = { ...doc, content: 'x'.repeat(KB_MAX_CONTENT_CHARS + 1) };
    const entries = entriesForDocument(long, 'advanced', 'active');
    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe('reference');
    expect(entries[0].title).toBe('Fees');
    expect(entries[0].content.length).toBe(KB_MAX_CONTENT_CHARS + 1);
  });

  it('splits a document longer than any one entry into numbered parts, losing nothing', () => {
    const paragraph = `${'word '.repeat(2000).trim()}\n\n`;
    const content = paragraph.repeat(
      Math.ceil((KB_MAX_LONG_CONTENT_CHARS * 1.5) / paragraph.length),
    );
    const entries = entriesForDocument({ ...doc, content }, 'team', 'active');

    expect(entries.length).toBeGreaterThan(1);
    expect(entries[0].title).toBe(`Fees (part 1 of ${entries.length})`);
    expect(entries.every((entry) => entry.content.length <= KB_MAX_LONG_CONTENT_CHARS)).toBe(true);
    expect(entries.every((entry) => entry.agentScope[0] === 'advice-engine')).toBe(true);
    const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
    expect(entries.reduce((sum, entry) => sum + words(entry.content), 0)).toBe(words(content));
  });
});
