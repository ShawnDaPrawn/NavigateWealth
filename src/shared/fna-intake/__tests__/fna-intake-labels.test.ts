import { describe, expect, it } from 'vitest';
import {
  getFnaStatusDescription,
  getFnaStatusLabel,
  resolveFnaHubView,
} from '@/shared/fna-intake/fna-intake-labels';

describe('fna-intake-labels', () => {
  it('resolves hub views by batch status', () => {
    expect(resolveFnaHubView('published')).toBe('results');
    expect(resolveFnaHubView('client_draft')).toBe('start');
    expect(resolveFnaHubView('submitted')).toBe('waiting');
    expect(resolveFnaHubView('draft')).toBe('waiting');
  });

  it('shows request-info copy when returned to client', () => {
    const description = getFnaStatusDescription('client_draft', 'client', {
      requestInfoAt: '2026-05-01T00:00:00.000Z',
    });
    expect(description).toContain('needs more information');
  });
});

it.each([
  ['client_draft', 'Continue', 'Client draft'],
  ['submitted', 'With your adviser', 'Review queue'],
  ['draft', 'Under review', 'Draft'],
  ['published', 'Complete', 'Published'],
  ['error', 'Unavailable', 'Error'],
] as const)('explains %s to clients and advisers separately', (status, client, adviser) => {
  expect(getFnaStatusLabel(status, 'client')).toBe(client);
  expect(getFnaStatusLabel(status, 'adviser')).toBe(adviser);
});
