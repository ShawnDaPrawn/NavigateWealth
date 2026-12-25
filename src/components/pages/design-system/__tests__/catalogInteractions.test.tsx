import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { copyToClipboard } from '@/utils/clipboard';
import { IconsTab } from '../IconsTab';
import { ComponentsTab } from '../ComponentsTab';
import { ColorsTab } from '../ColorsTab';

vi.mock('@/utils/clipboard', () => ({ copyToClipboard: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(copyToClipboard).mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const click = (label: string | RegExp) => fireEvent.click(screen.getByText(label));
const search = (placeholder: string, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
async function copy(label: string) {
  await act(async () => {
    click(label);
  });
}
async function resetNotice() {
  await act(async () => {
    vi.advanceTimersByTime(2000);
  });
  expect(screen.queryByText('Copied!')).toBeNull();
}

it('combines icon category and search, resets an empty result and copies a usable import', async () => {
  render(<IconsTab />);
  click(/^Users & Auth \(/);
  search('Search icons...', 'SeArCh');
  expect(screen.getByText('No icons found')).toBeTruthy();
  click('Clear Filters');
  search('Search icons...', 'SeArCh');
  expect(screen.getByText('1 icon')).toBeTruthy();
  await copy('Search');
  expect(copyToClipboard).toHaveBeenCalledWith("import { Search } from 'lucide-react';");
  expect(screen.getByText('Copied!')).toBeTruthy();
  await resetNotice();
  expect(screen.getByText('Search')).toBeTruthy();
});

it('copies the code for the selected example, then collapses it', async () => {
  const { container } = render(<ComponentsTab />);
  click(/^Form \(/);
  search('Search components...', 'avatar');
  expect(screen.getByText('No components found')).toBeTruthy();
  click('Clear Filters');
  search('Search components...', 'avatar with fallback');
  click('Code');
  const snippet = container.querySelector('pre code')?.textContent;
  expect(snippet).toContain('AvatarFallback');
  await copy('Copy Code');
  expect(copyToClipboard).toHaveBeenCalledWith(snippet);
  expect(screen.getByText('Copied!')).toBeTruthy();
  await resetNotice();
  const inline = container.querySelector('pre + button')!;
  await act(async () => {
    fireEvent.click(inline);
  });
  expect(copyToClipboard).toHaveBeenNthCalledWith(2, snippet);
  click('Code');
  expect(container.querySelector('pre')).toBeNull();
});

it('copies the full Tailwind combination and the literal hex separately', async () => {
  render(<ColorsTab />);
  await copy('bg-primary');
  expect(copyToClipboard).toHaveBeenCalledWith('bg-primary text-primary border-primary');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '#6d28d9' }));
  });
  expect(copyToClipboard).toHaveBeenLastCalledWith('#6d28d9');
  await act(async () => {
    fireEvent.click(screen.getAllByText('Copy hex')[0]);
  });
  expect(screen.getByText('Copied!')).toBeTruthy();
  await resetNotice();
});

it('keeps the icon available for a retry if clipboard access fails', async () => {
  const error = new Error('Clipboard permission');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(copyToClipboard).mockRejectedValueOnce(error);
  render(<IconsTab />);
  await copy('Shield');
  expect(console.error).toHaveBeenCalledWith('Failed to copy:', error);
  expect(screen.queryByText('Copied!')).toBeNull();
  await copy('Shield');
  expect(screen.getByText('Copied!')).toBeTruthy();
});
