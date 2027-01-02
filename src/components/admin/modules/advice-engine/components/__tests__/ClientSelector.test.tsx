import { expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen } from '@/test/utils';
import { ClientSelector } from '../ClientSelector';

it('says that the clients could not be searched, and searches again', () => {
  const retry = vi.fn();
  renderWithQueryClient(
    <ClientSelector
      searchTerm="Chris"
      onSearchChange={vi.fn()}
      results={[]}
      searchFailed
      onRetrySearch={retry}
      selectedClient={null}
      onSelectClient={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('combobox'));
  expect(screen.getByRole('alert').textContent).toContain("Couldn't search the clients");
  expect(screen.queryByText('No clients found')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
});
