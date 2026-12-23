import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EnvelopesList } from '../EnvelopesList';

vi.mock('../../hooks/useEnvelopes', () => ({
  useEnvelopes: () => ({
    envelopes: ['Alpha', 'Beta'].map((title) => ({
      title,
      id: title,
      status: 'sent',
      created_at: '2026-12-01',
      signers: [],
    })),
    loading: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('../../hooks/useEnvelopeActions', () => ({ useEnvelopeActions: () => ({}) }));
vi.mock('../BulkActionDialogs', () => ({
  BulkRemindDialog: () => null,
  BulkVoidDialog: () => null,
}));
vi.mock('../DiscardEnvelopeDialog', () => ({ DiscardEnvelopeDialog: () => null }));
vi.mock('../VoidEnvelopeDialog', () => ({ VoidEnvelopeDialog: () => null }));
it('counts only the selected visible envelopes after filtering', () => {
  render(<EnvelopesList onCreateNew={vi.fn()} onViewEnvelope={vi.fn()} />);
  const search = screen.getByPlaceholderText(/Search envelopes/i);
  fireEvent.change(search, { target: { value: 'Alpha' } });
  fireEvent.click(screen.getAllByRole('checkbox')[0]);
  expect(screen.getByText('1 selected')).toBeTruthy();
  fireEvent.change(search, { target: { value: 'Beta' } });
  expect(screen.queryByText('1 selected')).toBeNull();
  expect(screen.getAllByRole('checkbox')[0].getAttribute('aria-checked')).toBe('false');
  fireEvent.click(screen.getAllByRole('checkbox')[0]);
  expect(screen.getAllByRole('checkbox')[1].getAttribute('aria-checked')).toBe('true');
});
