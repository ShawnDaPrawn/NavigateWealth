import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FILTER_PRESETS_STORAGE_KEY } from '../../constants';
import { FilterPresetBar, type CurrentFilterState } from '../FilterPresetBar';

const key = `${FILTER_PRESETS_STORAGE_KEY}_p1`;
const filters: CurrentFilterState = {
  search: 'review',
  archiveFilter: 'active',
  colorFilter: 'all',
  sortBy: 'updatedAt',
  selectedTags: [],
  clientFilter: 'all',
};
const stored = () => JSON.parse(localStorage.getItem(key) ?? '[]');
const onApplyPreset = vi.fn();

/** Opens the menu with the keyboard and gives its entry. */
async function entry(name: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: /^Preset/ }), { key: 'Enter' });
  return within(await screen.findByRole('menu')).getByRole('menuitem', { name });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  localStorage.setItem(
    key,
    JSON.stringify([
      { id: 'a', name: 'Reviews', filters: { ...filters, search: 'old' }, createdAt: '' },
    ]),
  );
  render(
    <FilterPresetBar personnelId="p1" currentFilters={filters} onApplyPreset={onApplyPreset} />,
  );
});

// Rename, update and delete were buttons inside the entry that applies a preset.
// The arrow keys of a menu go from entry to entry, so only a mouse reached them.
describe('a saved filter in its menu', () => {
  it('is applied by its own entry', async () => {
    fireEvent.keyDown(await entry('Reviews "old"'), { key: 'Enter' });
    expect(onApplyPreset).toHaveBeenCalledWith({ ...filters, search: 'old' });
  });

  it('has an entry for each thing that can be done with it', async () => {
    const apply = await entry('Reviews "old"');
    for (const name of ['Rename Reviews', 'Delete Reviews']) {
      const other = screen.getByRole('menuitem', { name });
      expect(apply.contains(other)).toBe(false);
    }
    expect(apply.querySelector('button')).toBeNull();
  });

  it('is renamed in the menu, which stays open for it', async () => {
    fireEvent.keyDown(await entry('Rename Reviews'), { key: 'Enter' });
    const name = await screen.findByRole('textbox', { name: 'Preset name' });
    fireEvent.change(name, { target: { value: 'Yearly' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(stored()[0].name).toBe('Yearly');
    expect(onApplyPreset).not.toHaveBeenCalled();
  });

  it('takes the current filters over', async () => {
    fireEvent.keyDown(await entry('Update Reviews with the current filters'), { key: 'Enter' });
    expect(stored()[0].filters.search).toBe('review');
    expect(onApplyPreset).not.toHaveBeenCalled();
  });

  it('is not called updated when the browser refuses to keep it', async () => {
    const said = { good: vi.spyOn(toast, 'success'), bad: vi.spyOn(toast, 'error') };
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    fireEvent.keyDown(await entry('Update Reviews with the current filters'), { key: 'Enter' });
    refuse.mockRestore();
    expect(said.good).not.toHaveBeenCalled();
    expect(said.bad.mock.lastCall?.[0]).toBe('This browser did not store the change');
    expect(stored()[0].filters.search).toBe('old');
  });

  it('is deleted after a question', async () => {
    fireEvent.keyDown(await entry('Delete Reviews'), { key: 'Enter' });
    const ask = await screen.findByRole('alertdialog');
    expect(stored()).toHaveLength(1);
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(stored()).toEqual([]));
  });
});
