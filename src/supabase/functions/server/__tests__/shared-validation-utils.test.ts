import { expect, it } from 'vitest';
import { dateRangeRefinement, noPathTraversalRefinement } from '../shared-validation-utils.ts';

it('requires a strictly later end date for a reporting period', () => {
  const startDate = '2024-02-29';
  for (const endDate of [startDate, '2024-02-28', 'invalid']) {
    expect(dateRangeRefinement({ startDate, endDate })).toBe(false);
  }
  expect(dateRangeRefinement({ startDate, endDate: '2024-03-01' })).toBe(true);
});

it('accepts a document path and rejects parent segments and external URLs', () => {
  expect(noPathTraversalRefinement('reports/year.pdf')).toBe(true);
  expect(noPathTraversalRefinement('../year.pdf')).toBe(false);
  expect(noPathTraversalRefinement('https://example.org/year.pdf')).toBe(false);
});
