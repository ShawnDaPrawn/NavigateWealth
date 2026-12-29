import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ActivityLogTable } from '../ActivityLogTable';

const entry = { id: '1', type: 'login_success', timestamp: '2026-02-01T10:00:00Z', success: true };
const columns = () => screen.getAllByRole('columnheader').map((cell) => cell.textContent);

it('has a column for who did it only where the entries say so', () => {
  const { rerender } = render(<ActivityLogTable logs={[entry]} />);
  // A person's own page: it is all theirs.
  expect(columns()).toEqual(['Event', 'Status', 'Device / IP', 'Time']);
  rerender(
    <ActivityLogTable
      logs={[
        { ...entry, by: 'Client' },
        { ...entry, id: '2' },
      ]}
    />,
  );
  expect(columns()).toEqual(['Event', 'Status', 'By', 'Device / IP', 'Time']);
  const cells = screen.getAllByRole<HTMLTableRowElement>('row').slice(1);
  expect(cells.map((row) => row.cells[2].textContent)).toEqual(['Client', '—']);
});

it('names the device an entry came from, and none where that was not kept', () => {
  const userAgent =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1';
  const suspended = { ...entry, id: '2', type: 'account_suspended' };
  render(<ActivityLogTable logs={[{ ...entry, userAgent, ip: '196.25.0.11' }, suspended]} />);
  const rows = screen.getAllByRole<HTMLTableRowElement>('row').slice(1);
  expect(rows.map((row) => row.cells[2].textContent)).toEqual(['Safari on iPhone196.25.0.11', '—']);
});
