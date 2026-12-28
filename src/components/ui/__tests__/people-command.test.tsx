import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import { CommandEmpty, CommandInput, CommandItem, CommandList, PeopleCommand } from '../command';

const choose = vi.fn();
const people = [
  { id: 'be-1', name: 'Jordan Botha', email: 'jordan@example.test' },
  { id: 'be-2', name: 'Thandi Nkosi', email: 'thandi@example.test' },
  { id: 'be-3', name: 'Thandi Nkosi', email: 'family@example.test' },
  { id: 'be-4', name: 'Dan Smit', email: 'dan@example.test' },
];

function openList() {
  render(
    <PeopleCommand>
      <CommandInput placeholder="Search" />
      <CommandList>
        <CommandEmpty>Nobody found.</CommandEmpty>
        {people.map(({ id, name, email }) => (
          <CommandItem key={id} value={id} keywords={[name, email]} onSelect={() => choose(id)}>
            {name}
          </CommandItem>
        ))}
      </CommandList>
    </PeopleCommand>,
  );
  const box = screen.getByPlaceholderText('Search');
  return {
    type: (value: string) => fireEvent.change(box, { target: { value } }),
    press: (key: string) => fireEvent.keyDown(box, { key }),
    names: () => screen.queryAllByRole('option').map((option) => option.textContent),
  };
}

beforeEach(() => {
  choose.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe('PeopleCommand', () => {
  it('lets the keyboard reach the second of two people with one name', () => {
    const list = openList();
    list.type('nkosi thandi');
    expect(list.names()).toEqual(['Thandi Nkosi', 'Thandi Nkosi']);
    list.press('ArrowDown');
    list.press('Enter');
    expect(choose.mock.calls).toEqual([['be-3']]);
  });

  it('does not search the record number, and says when nobody matches', () => {
    const list = openList();
    list.type('be');
    expect(list.names()).toEqual([]);
    expect(screen.getByText('Nobody found.')).toBeTruthy();
  });

  it('puts the best match first', () => {
    const list = openList();
    list.type('dan');
    expect(list.names()).toEqual(['Dan Smit', 'Jordan Botha']);
  });
});
