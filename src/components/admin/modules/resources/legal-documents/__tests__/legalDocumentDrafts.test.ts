// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { LegalDocumentDetailResponse, LegalDocumentVersionResponse } from '../../types';
import {
  buildDraftSeed,
  buildLegacyHtml,
  documentStatus,
  formatDate,
  formatDay,
  getDraftGovernance,
  getHtmlStats,
  getMigrationState,
  incrementVersion,
} from '../legalDocumentHelpers';

it('seeds the next version from legacy text and escapes numbered and fallback headings', () => {
  const published = {
    versionNumber: '2.09',
    blocks: [
      { id: '1', type: 'section_header', data: { title: 'Terms & <risks>', number: '  1. ' } },
      { id: '2', type: 'text', data: { content: '<p>First clause</p>' } },
      { id: '3', type: 'text', data: { content: 42 } },
      { id: '4', type: 'spacer', data: {} },
      { id: '5', type: 'section_header', data: {} },
    ],
  } as LegalDocumentVersionResponse;
  const detail = {
    definition: { title: 'A & B', renderMode: 'legacy_resource' },
    currentPublishedVersion: published,
  } as LegalDocumentDetailResponse;
  expect(getMigrationState(detail)).toBe('legacy-only');
  expect(buildDraftSeed(detail)).toEqual({
    versionNumber: '2.10',
    effectiveDate: '',
    changeSummary: '',
    sourceHtml: '<h2>1. Terms &amp; &lt;risks&gt;</h2><p>First clause</p><h2>A &amp; B</h2>',
    pdfConfig: { pageSize: 'A4', orientation: 'portrait' },
  });
  expect(buildLegacyHtml(null, '<Title>')).toBe('<h1>&lt;Title&gt;</h1><p></p>');
  const draft = {
    ...published,
    versionNumber: '3.0',
    contentFormat: 'normalized_rich_text' as const,
    effectiveDate: '2026-10-15T00:00:00Z',
    sourceHtml: '<p>Revised</p>',
    changeSummary: 'Review of risks',
  };
  const pending = { ...detail, currentDraftVersion: draft };
  expect(getMigrationState(pending)).toBe('draft-ready');
  expect(buildDraftSeed(pending)).toMatchObject({
    versionNumber: '3.0',
    effectiveDate: '2026-10-15',
    sourceHtml: draft.sourceHtml,
    changeSummary: draft.changeSummary,
  });
  expect(
    getMigrationState({
      ...pending,
      definition: { ...detail.definition, renderMode: 'versioned_document' },
    }),
  ).toBe('migrated');
});

it('preserves archival labels and dates even on older incomplete records', () => {
  expect(
    documentStatus({
      status: 'archived',
      renderMode: 'legacy_resource',
      currentDraftVersionId: null,
      currentPublishedVersionId: 'old',
    }),
  ).toBe('Archived');
  expect(formatDay(null)).toBe('not recorded');
  expect(formatDay('unknown')).toBe('unknown');
  expect(formatDate('unknown')).toBe('unknown');
  expect(incrementVersion()).toBe('1.0');
  expect(incrementVersion('v2')).toBe('v2');
});

it('distinguishes missing publication requirements from layout warnings', () => {
  expect(getHtmlStats('')).toEqual({ headingCount: 0, wordCount: 0 });
  expect(getHtmlStats('<h2>New heading</h2> <p>two   words</p>')).toEqual({
    headingCount: 1,
    wordCount: 4,
  });
  const empty = getDraftGovernance('', '', '   ', 'A4', 'portrait');
  expect(empty.blockers).toEqual([
    expect.stringMatching(/effective date/),
    expect.stringMatching(/change summary/),
  ]);
  expect(empty.warnings).toEqual([expect.stringMatching(/No headings/)]);
  const body = '<h2>Title</h2><table></table><p>' + 'clause '.repeat(2202) + '</p>';
  const check = (html: string) =>
    getDraftGovernance(html, '2026-01-01', 'Updated all terms', 'A3', 'landscape');
  const review = check(body);
  expect(review).toMatchObject({ blockers: [], tables: 1, longParagraphs: 1, manualBreaks: 0 });
  expect(review.warnings.map((w) => w.split('.')[0])).toEqual([
    '1 table detected',
    '1 very long paragraph detected',
    'This is a long document with no manual page breaks',
    'A3 is unusual for legal documents',
    'Landscape layout is harder to read for most legal documents',
  ]);
  const split = check(body + '<hr class="legal-page-break">' + body);
  expect(split.manualBreaks).toBe(1);
  expect(split.warnings.join(' ')).toMatch(/2 tables detected.*2 very long paragraphs detected/);
  expect(split.warnings.join(' ')).not.toContain('no manual page breaks');
});
