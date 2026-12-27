import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils';
import { FNAManagementView } from '../FNAManagementView';

const ROWS = [
  {
    id: 'old',
    status: 'published',
    version: 1,
    createdAt: '2026-01-01T08:00:00Z',
    updatedAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'new',
    status: 'published',
    version: 2,
    createdAt: '2026-10-01T08:00:00Z',
    updatedAt: '2026-10-01T08:00:00Z',
  },
];

function renderList(props: Partial<React.ComponentProps<typeof FNAManagementView>> = {}) {
  const loadFNAs = vi.fn(async () => ROWS);
  const view = render(
    <FNAManagementView
      clientName="Thandi Nkosi"
      title="Retirement Planning FNAs"
      fnaName="Retirement FNA"
      loadFNAs={loadFNAs}
      onViewFNA={vi.fn()}
      {...props}
    />,
  );
  return { loadFNAs, ...view };
}

describe('FNAManagementView', () => {
  it('lists the FNAs it is given, newest first', async () => {
    renderList();
    const rows = await screen.findAllByRole('row');
    // header row, then newest (v2) before oldest (v1)
    expect(rows[1].textContent).toContain('2');
    expect(rows[2].textContent).toContain('1');
  });

  it('names who made an analysis, never by their sign-in code', async () => {
    const code = '99999999-8888-4777-8666-555555555555';
    renderList({
      loadFNAs: async () => [
        { ...ROWS[1], createdBy: code, createdByName: 'Lerato Dube' },
        { ...ROWS[0], createdBy: code },
      ],
    });
    const [, named, unnamed] = await screen.findAllByRole('row');
    expect(named.textContent).toContain('Lerato Dube');
    expect(unnamed.textContent).toContain('—');
    expect(document.body.textContent).not.toContain(code);
  });

  it('says that the list did not load, not that there is none, and loads it on request', async () => {
    const loadFNAs = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(ROWS);
    renderList({ loadFNAs });
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded');
    expect(screen.queryByText(/No FNAs yet/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByRole('row')).toHaveLength(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('highlights the FNA that was just published', async () => {
    renderList({ highlightFnaId: 'new' });
    await screen.findByText('Just published');
    const highlighted = document.querySelectorAll('[data-highlighted]');
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0].textContent).toContain('Just published');
  });

  it('loads once, even when the parent passes a new loader each render', async () => {
    const { loadFNAs, rerender } = renderList();
    await waitFor(() => expect(loadFNAs).toHaveBeenCalledTimes(1));
    const next = vi.fn(async () => ROWS);
    rerender(
      <FNAManagementView
        clientName="Thandi Nkosi"
        title="Retirement Planning FNAs"
        fnaName="Retirement FNA"
        loadFNAs={next}
        onViewFNA={vi.fn()}
      />,
    );
    await screen.findAllByRole('row');
    expect(loadFNAs).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });

  it('names the FNA type in the empty state', async () => {
    renderList({ loadFNAs: vi.fn(async () => []) });
    expect(await screen.findByText(/Run the first Retirement FNA for Thandi Nkosi/)).toBeTruthy();
  });

  // "Run new FNA" is the category header's primary action when this view is
  // open, so the list does not repeat it.
  it('is a card on the category page: its title, no run button, no way "back"', async () => {
    renderList();
    expect(await screen.findByRole('region', { name: 'Retirement Planning FNAs' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /back/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Run new/ })).toBeNull();
  });

  it('reports how many FNAs it loaded, for the count on the view switch', async () => {
    const onLoaded = vi.fn();
    renderList({ onLoaded });
    await waitFor(() => expect(onLoaded).toHaveBeenCalledWith(2));
  });

  it('opens an FNA from its row', async () => {
    const onViewFNA = vi.fn();
    renderList({ onViewFNA });
    (await screen.findByRole('button', { name: 'View FNA version 2' })).click();
    expect(onViewFNA).toHaveBeenCalledWith('new');
  });
});
