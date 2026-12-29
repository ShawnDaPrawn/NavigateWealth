import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Client } from '../../../types';
import { ManualSelection } from '../ManualSelection';

const clients = [
  { id: 'c1', firstName: 'Ann', surname: 'Dube', email: 'ann@example.test' },
  { id: 'c2', firstName: 'Ben', surname: 'Nel', email: 'ben@example.test' },
] as Client[];

function Picker({ search = '' }) {
  const [chosen, setChosen] = useState<string[]>(['c2']);
  return (
    <ManualSelection
      clients={clients}
      selectedIds={chosen}
      searchTerm={search}
      onSearchChange={() => {}}
      onToggle={(id) =>
        setChosen((ids) => (ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id]))
      }
    />
  );
}

/** A row was read out as a table row, with a second, nameless box to stop at in it. */
it('says which clients are chosen, and lets the keyboard choose them', () => {
  render(<Picker />);
  const rows = screen.getAllByRole('checkbox');
  expect(rows).toHaveLength(2);
  expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true']);
  const ann = screen.getByRole('checkbox', { name: /Ann Dube/ });
  fireEvent.keyDown(ann, { key: ' ' });
  expect(ann.getAttribute('aria-checked')).toBe('true');
  expect(screen.getByRole('group', { name: 'Clients' }).contains(ann)).toBe(true);
});

it('finds a client by both names', () => {
  render(<Picker search="Dube Ann" />);
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
});
