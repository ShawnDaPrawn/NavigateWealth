import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { FilterBuilder } from '../components/groups/FilterBuilder';

vi.mock('../../product-management', () => ({ PRODUCT_CATEGORIES: [] }));

it('allows cancelling a range edit without changing the saved rule', () => {
  const group = { filterConfig: { ageFilters: [{ min: 50, max: 80 }] } };
  const onChange = vi.fn();
  const { unmount } = render(
    <FilterBuilder filterConfig={group.filterConfig} providers={[]} onChange={onChange} />,
  );
  fireEvent.change(screen.getByDisplayValue('50'), { target: { value: '65' } });
  expect(onChange).toHaveBeenCalledWith({ ageFilters: [{ min: 65, max: 80 }] });
  unmount();
  expect(group.filterConfig.ageFilters).toEqual([{ min: 50, max: 80 }]);
});
