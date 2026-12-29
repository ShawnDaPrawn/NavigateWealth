import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PropertiesPanel } from '../builder/PropertiesPanel';
import { evaluateVisibility } from '@/shared/forms/blockVisibility';
import { KeySelector } from '../builder/components/KeySelector';
import { KeyAPI } from '../key-manager/api';
import { CategoryFilter } from '../key-manager/components/CategoryFilter';
import { KeyList } from '../key-manager/components/KeyList';
import { SearchFilters } from '../key-manager/components/SearchFilters';

it('edits a section heading and prevents moving the first block up', () => {
  const move = vi.fn(),
    update = vi.fn();
  render(
    <PropertiesPanel
      block={{ id: 'title', type: 'section_header', data: { number: '1', title: 'Applicant' } }}
      onUpdate={update}
      onMove={move}
      onDelete={vi.fn()}
      isFirst
    />,
  );
  fireEvent.click(screen.getByTitle(/Move up/));
  expect(move).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTitle(/Move down/));
  expect(move).toHaveBeenCalledWith('title', 'down');
  fireEvent.change(screen.getByDisplayValue('Applicant'), { target: { value: 'Joint applicant' } });
  expect(update).toHaveBeenCalledWith(
    'title',
    expect.objectContaining({ title: 'Joint applicant' }),
  );
});

it.each([
  [17, false, false],
  [17, true, true],
  [18, false, true],
] as const)('evaluates age %i with matchAny %s', (age, matchAny, visible) => {
  expect(
    evaluateVisibility(
      {
        matchAny,
        conditions: [
          { fieldKey: 'age', operator: 'greater_than', value: 17 },
          { fieldKey: 'region', operator: 'contains', value: 'cape' },
        ],
      },
      { age, region: 'Western Cape' },
    ),
  ).toBe(visible);
});

it('preserves the key identifier and display name from category search to the binding selector', () => {
  const key = KeyAPI.getAllKeys().find((item) => item.isCalculated)!;
  const category = KeyAPI.KEY_CATEGORIES.find((item) => item.id === key.category)!;
  const search = vi.fn(),
    select = vi.fn();
  render(
    <>
      <SearchFilters
        searchTerm=""
        selectedCategory="all"
        selectedDataType="all"
        onSearchChange={search}
        onCategoryChange={select}
        onDataTypeChange={vi.fn()}
      />
      <CategoryFilter keys={[key]} selectedCategory="all" onCategoryChange={select} />
    </>,
  );
  fireEvent.change(screen.getByPlaceholderText(/Search by name/), { target: { value: key.id } });
  expect(search).toHaveBeenCalledWith(key.id);
  fireEvent.click(screen.getByText(category.name + ' (1)'));
  expect(select).toHaveBeenCalledWith(key.category);
  render(<KeyList keys={[key]} />);
  expect(screen.getByText('Calculated Total')).toBeTruthy();
  expect(screen.getByText(key.id)).toBeTruthy();
  expect(screen.getByRole('heading', { name: key.name })).toBeTruthy();
  const { container } = render(<KeySelector value={key.id} onChange={vi.fn()} />);
  expect(within(container).getByRole('combobox').textContent).toBe(key.name);
});

it('offers only the details that a client’s record can fill', () => {
  Element.prototype.scrollIntoView ??= () => undefined;
  render(<KeySelector value="" onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('combobox'));
  const offered = screen.getAllByRole('option').map((option) => option.textContent ?? '');
  expect(offered.some((name) => name.includes('First Name'))).toBe(true);
  expect(offered.length).toBeLessThan(KeyAPI.getAllKeys().length);
  const policyFigure = KeyAPI.getAllKeys().find((item) => !item.id.startsWith('profile_'))!;
  expect(offered.some((name) => name.includes(policyFigure.id))).toBe(false);
});
