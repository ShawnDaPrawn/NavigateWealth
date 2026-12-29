import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

const { getVersions, restoreVersion } = vi.hoisted(() => ({
  getVersions: vi.fn(),
  restoreVersion: vi.fn(),
}));
vi.mock('../../api', () => ({
  PublicationsAPI: {
    Versions: {
      getVersions,
      restoreVersion,
      createVersion: vi.fn().mockResolvedValue({}),
    },
  },
}));

import { VersionHistory } from '../VersionHistory';

beforeEach(() => {
  vi.clearAllMocks();
  getVersions.mockResolvedValue([]);
  restoreVersion.mockResolvedValue({});
});

describe('VersionHistory', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <VersionHistory articleId="art-1" isOpen={false} onClose={vi.fn()} onRestore={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('is a page with the article as its way back', () => {
    const onClose = vi.fn();
    render(
      <VersionHistory
        articleId="art-1"
        articleTitle="Gap cover"
        isOpen
        onClose={onClose}
        onRestore={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Version history' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /gap cover/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it('offers to save a snapshot now', () => {
    render(<VersionHistory articleId="art-1" isOpen onClose={vi.fn()} onRestore={vi.fn()} />);
    expect(screen.getByRole('button', { name: /save snapshot now/i })).toBeDefined();
  });

  it('renders the empty state when there are no versions', async () => {
    render(<VersionHistory articleId="art-1" isOpen onClose={vi.fn()} onRestore={vi.fn()} />);
    expect(await screen.findByText('No versions yet')).toBeDefined();
  });

  it.each([
    [true, 'Edits you have not saved are lost.'],
    [false, 'The current content is kept as a version first.'],
  ])('asks before it restores, with unsaved edits: %s', async (unsaved, ending) => {
    const versions = [2, 1].map((version_number) => ({
      id: `v${version_number}`,
      version_number,
      title: 'Gap cover',
      created_at: '2026-01-05T08:00:00Z',
      char_count: 10,
      word_count: 2,
    }));
    getVersions.mockResolvedValue(versions);
    const onRestore = vi.fn();
    render(
      <VersionHistory
        articleId="art-1"
        isOpen
        onClose={vi.fn()}
        onRestore={onRestore}
        unsaved={unsaved}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    const question = await screen.findByRole('alertdialog');
    expect(question.textContent).toContain('Restore version 1?');
    expect(within(question).getByText((text) => text.endsWith(ending))).toBeTruthy();
    expect(restoreVersion).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(onRestore).toHaveBeenCalledOnce());
    expect(restoreVersion).toHaveBeenCalledWith('art-1', 'v1');
  });
});
