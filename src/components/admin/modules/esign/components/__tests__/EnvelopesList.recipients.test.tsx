/** Whom a document in the list is for, also while it is a draft. */
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import type { EsignEnvelope } from '../../types';

const day = '2026-12-28T10:00:00Z';
const thabo = { name: 'Thabo Nkosi', email: 'thabo@example.test', role: 'Signer', order: 1 };
const envelope = (id: string, more: Partial<EsignEnvelope>): EsignEnvelope => ({
  id,
  title: `Document ${id}`,
  client_id: 'c',
  status: 'draft',
  created_at: day,
  updated_at: day,
  ...more,
});
const envelopes = [
  envelope('sent', {
    status: 'sent',
    signers: [{ id: 's1', name: 'Anna Nel', email: 'anna@example.test' }] as never,
    draft_signers: [{ ...thabo, name: 'Whoever it was before' }],
  }),
  envelope('draft', { signers: [], draft_signers: [thabo] }),
  envelope('role', { signers: [], draft_signers: [{ ...thabo, name: '', email: '', order: 2 }] }),
  envelope('empty', { signers: [] }),
];
vi.mock('../../hooks/useEnvelopes', () => ({
  useEnvelopes: () => ({ envelopes, loading: false, error: null, refetch: vi.fn() }),
}));
vi.mock('../../hooks/useEnvelopeActions', () => ({ useEnvelopeActions: () => ({}) }));

import { EnvelopesList } from '../EnvelopesList';

it('names the people of a draft, which it said had none, and finds them', () => {
  render(<EnvelopesList onViewEnvelope={vi.fn()} onCreateNew={vi.fn()} />);
  const rows = () => screen.getAllByRole('row').slice(1);
  const of = (row: HTMLElement) => row.querySelector('.ds-meta')?.textContent;
  expect(rows().map(of)).toEqual(['Anna Nel', 'Thabo Nkosi', 'Signer 2', 'No recipients yet']);

  const search = screen.getByPlaceholderText('Search envelopes...');
  fireEvent.change(search, { target: { value: 'thabo@' } });
  expect(rows().map(of)).toEqual(['Thabo Nkosi']);
});
