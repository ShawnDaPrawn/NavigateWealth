import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GroupFilterConfig } from '../../../types';
import { FilterBuilder } from '../FilterBuilder';

// Load the real product catalogue without mounting the product management module.
vi.mock('../../../../product-management', () => import('../../../../product-management/types'));

const provider = {
  id: 'health-1',
  name: 'Example Health',
  categoryIds: ['medical_aid'],
  active: true,
  brokerConsultants: [],
  supportedProducts: [],
};

const scrollIntoView = Element.prototype.scrollIntoView;
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterAll(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
});

function editGroup(initial: GroupFilterConfig = {}) {
  const onChange = vi.fn<(config: GroupFilterConfig) => void>();
  function Editor() {
    const [config, setConfig] = useState(initial);
    return (
      <FilterBuilder
        providers={[provider]}
        filterConfig={config}
        onChange={(updated) => {
          onChange(updated);
          setConfig(updated);
        }}
      />
    );
  }
  render(<Editor />);
  return onChange;
}

describe('ranges for automatic group membership', () => {
  it.each([
    ['netWorthFilters', 'Net worth range', 'net worth', -4500.5, 10000, 25000],
    ['ageFilters', 'Age range', 'age', 18, 25, 60],
    ['incomeFilters', 'Monthly income range', 'income', 12345.67, 40000, 50000],
    ['dependantCountFilters', 'Number of dependants', 'dependant count', 0, 2, 4],
    ['retirementAgeFilters', 'Expected retirement age', 'retirement age', 55, 60, 65],
  ] as const)(
    'keeps separate %s and removes a range only when both bounds are cleared',
    (field, heading, label, min, max, secondMin) => {
      const initial = { countryFilters: ['South Africa'] };
      const onChange = editGroup(initial);
      const title = screen.getByRole('heading', { name: heading + ' (OR logic)' });
      const add = within(title.parentElement!).getByRole('button', { name: 'Add range' });
      const remove = () => screen.getAllByRole('button', { name: 'Remove ' + label + ' filter' });
      const fill = (index: number, value: string | number) => {
        fireEvent.change(screen.getAllByRole('textbox')[index], {
          target: { value: String(value) },
        });
      };

      fireEvent.click(add);
      fill(0, min);
      fill(1, max);
      expect(onChange).toHaveBeenLastCalledWith({ ...initial, [field]: [{ min, max }] });
      fireEvent.click(add);
      fill(2, secondMin);
      expect(onChange).toHaveBeenLastCalledWith({
        ...initial,
        [field]: [{ min, max }, { min: secondMin }],
      });

      fireEvent.click(remove()[1]);
      expect(onChange).toHaveBeenLastCalledWith({ ...initial, [field]: [{ min, max }] });
      fill(0, '');
      expect(onChange).toHaveBeenLastCalledWith({ ...initial, [field]: [{ max }] });
      fill(1, '');
      expect(onChange).toHaveBeenLastCalledWith({ ...initial, [field]: [] });
      expect(screen.queryByRole('textbox')).toBeNull();
    },
  );
});

it('leaves the saved group as it is until the change is saved', async () => {
  const saved = {
    ageFilters: [{ min: 30 }, { min: 60 }],
    productFilters: [{ type: 'medical_aid' }],
  };
  const before = structuredClone(saved);
  const onChange = editGroup(saved);
  const [type, minAge] = [screen.getAllByRole('combobox')[0], screen.getAllByRole('textbox')[0]];
  fireEvent.change(minAge, { target: { value: '40' } });
  await select(type, provider.name);
  expect(onChange).toHaveBeenLastCalledWith({
    ageFilters: [{ min: 40 }, { min: 60 }],
    productFilters: [{ provider: provider.name, type: 'medical_aid' }],
  });
  expect(saved).toEqual(before);
});

async function select(trigger: HTMLElement, label: string) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: label }), { key: 'Enter' });
}

describe('provider and product rules', () => {
  it('restricts product choices by provider and drops a rule when both choices are reset', async () => {
    const onChange = editGroup();
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    const [providerSelect, typeSelect] = screen.getAllByRole('combobox');
    await select(providerSelect, provider.name);
    fireEvent.keyDown(typeSelect, { key: 'ArrowDown' });
    const category = await screen.findByRole('option', { name: 'Medical Aid' });
    expect(screen.queryByRole('option', { name: 'Risk Planning' })).toBeNull();
    fireEvent.keyDown(category, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith({
      productFilters: [{ provider: provider.name, type: 'medical_aid' }],
    });

    await select(providerSelect, 'Any provider');
    expect(onChange).toHaveBeenLastCalledWith({ productFilters: [{ type: 'medical_aid' }] });
    await select(typeSelect, 'Any type');
    expect(onChange).toHaveBeenLastCalledWith({ productFilters: [] });
    screen.getByText(/No product filters applied/);
  });

  it('removes only the selected rule from an existing group', () => {
    const keep = { type: 'risk_planning' };
    const onChange = editGroup({ productFilters: [{ provider: provider.id }, keep] });
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove product filter' })[0]);
    expect(onChange).toHaveBeenLastCalledWith({ productFilters: [keep] });
    screen.getByText('Risk Planning');
  });

  it('keeps the full catalogue available when a saved provider no longer exists', async () => {
    const onChange = editGroup({ productFilters: [{ provider: 'Previous provider' }] });
    await select(screen.getAllByRole('combobox')[1], 'Risk Planning');
    expect(onChange).toHaveBeenLastCalledWith({
      productFilters: [{ provider: 'Previous provider', type: 'risk_planning' }],
    });
  });
});

it('combines demographic selections and removes a single choice without losing other filters', () => {
  const onChange = editGroup({ hasAssetsFilter: true });
  for (const option of ['Married', 'Employed', 'Female', 'Canada', 'South Africa', 'Doctor']) {
    fireEvent.click(screen.getByText(option));
  }
  const choices = {
    hasAssetsFilter: true,
    maritalStatusFilters: ['Married'],
    employmentStatusFilters: ['Employed'],
    genderFilters: ['Female'],
    countryFilters: ['Canada', 'South Africa'],
    occupationFilters: ['Doctor'],
  };
  expect(onChange).toHaveBeenLastCalledWith(choices);
  fireEvent.click(screen.getByText('Canada'));
  expect(onChange).toHaveBeenLastCalledWith({ ...choices, countryFilters: ['South Africa'] });
});

it('says which answers are chosen, also one saved under an older word', () => {
  const onChange = editGroup({ maritalStatusFilters: ['Common Law', 'Widowed'] });
  const statuses = within(screen.getByRole('group', { name: 'Marital status' }));
  const pressed = () =>
    statuses
      .getAllByRole('button', { pressed: true })
      .map((button) => button.textContent)
      .sort();
  expect(pressed()).toEqual(['Life Partner', 'Widowed']);

  fireEvent.click(statuses.getByRole('button', { name: 'Life Partner' }));
  expect(onChange).toHaveBeenLastCalledWith({ maritalStatusFilters: ['Widowed'] });
  expect(pressed()).toEqual(['Widowed']);
});
