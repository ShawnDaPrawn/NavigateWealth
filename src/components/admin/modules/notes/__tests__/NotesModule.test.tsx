/**
 * NotesModule — Render / Characterization Test (Phase 4)
 * =======================================================
 *
 * Locks the mount contract and the "Notes" h1 heading for this 1,024-line
 * Phase 6 decomposition target.
 *
 * Notes hooks, useAuth, api, and NoteEditorModal are mocked. The component
 * uses useQueryClient directly, so renderWithQueryClient is required.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor, renderWithQueryClient, fireEvent } from '@/test/utils';
import { MemoryRouter, useLocation } from 'react-router';
import type { Note } from '../types';
import { FILTER_PRESETS_STORAGE_KEY } from '../constants';

const bulk = vi.hoisted(() => ({ updateNote: vi.fn(), deleteNote: vi.fn() }));
vi.mock('../api', () => ({ NotesAPI: bulk }));

const notesData = vi.hoisted(() => ({ list: [] as unknown[], error: null as Error | null }));
const toastError = vi.hoisted(() => vi.fn());

const { mutStub } = vi.hoisted(() => ({
  mutStub: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/components/admin/modules/notes/hooks', () => ({
  useNotes: () => ({
    data: notesData.list,
    isLoading: false,
    error: notesData.error,
    refetch: vi.fn(),
  }),
  useCreateNote: mutStub,
  useUpdateNote: mutStub,
  useDeleteNote: mutStub,
  useConvertNoteToTask: mutStub,
  useColourLabels: () => ({
    customLabels: {},
    setLabel: vi.fn(),
    setAllLabels: vi.fn(),
    getLabel: (color: string) => color,
    getTooltip: vi.fn().mockReturnValue(''),
  }),
}));

vi.mock('@/components/admin/modules/notes/components/NoteEditorModal', () => ({
  NoteEditorModal: (props: { note?: { title: string } | null; onClose: () => void }) => (
    <div>
      <h1>{props.note ? props.note.title : 'New note'}</h1>
      <button onClick={props.onClose}>Back to notes</button>
    </div>
  ),
}));

vi.mock('@/components/admin/modules/notes/components/ColourLabelsDialog', () => ({
  ColourLabelsDialog: () => null,
}));

vi.mock('@/components/admin/modules/notes/components/DraggablePinnedGrid', () => ({
  DraggablePinnedGrid: () => null,
}));

vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'p-1', email: 'test@example.com' } }),
}));

vi.mock('@/utils/api/client', () => ({
  api: { get: vi.fn().mockResolvedValue({ clients: [] }) },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: (m: string) => toastError(m), info: vi.fn() },
}));

import { NotesModule } from '../NotesModule';

const makeNote = (over: Partial<Note>): Note =>
  ({
    content: '',
    personnelId: 'p-1',
    personnelName: 'Erin',
    color: 'default',
    tags: [],
    isPinned: false,
    isArchived: false,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-03T00:00:00Z',
    ...over,
  }) as Note;

beforeEach(() => {
  vi.clearAllMocks();
  notesData.list = [];
  notesData.error = null;
});

function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderAt(url = '/admin?module=notes') {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[url]}>
      <NotesModule />
      <Location />
    </MemoryRouter>,
  );
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('NotesModule', () => {
  it('renders without throwing and shows the Notes heading', async () => {
    renderAt();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Notes' })).toBeTruthy();
    });
  });

  it('shows the New Note button', async () => {
    renderAt();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /new note/i })).toBeTruthy();
    });
  });

  it('does not say that there are no notes when all of them are archived', () => {
    notesData.list = [makeNote({ id: 'c', isArchived: true, convertedToTaskId: 'task-1' })];
    renderAt();
    expect(screen.getByText('No active notes')).toBeTruthy();
    expect(screen.queryByText('No notes yet')).toBeNull();
    expect(screen.getByText('Converted to tasks').parentElement?.textContent).toMatch(/0$/);
  });

  it('shows Active, Archived and All as tabs with counts, kept in the address', async () => {
    notesData.list = [
      makeNote({ id: 'a', title: 'Annual review prep', clientId: 'c1', clientName: 'Elsa' }),
      makeNote({ id: 'b', title: 'FSCA levy', isPinned: true }),
      makeNote({ id: 'c', title: 'Old provider list', isArchived: true }),
    ];
    renderAt();
    expect(screen.getByRole('tab', { name: /Active/ }).textContent).toContain('2');
    expect(screen.getByRole('tab', { name: /Archived/ }).textContent).toContain('1');
    expect(screen.getByRole('tab', { name: /All/ }).textContent).toContain('3');
    expect(screen.getByText('Total notes')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Pinned' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'All notes' })).toBeTruthy();
    expect(screen.queryByText('Old provider list')).toBeNull();

    fireEvent.mouseDown(screen.getByRole('tab', { name: /Archived/ }), { button: 0 });
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe('?module=notes&tab=archived'),
    );
    expect(screen.getByText('Old provider list')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search archived notes…')).toBeTruthy();
  });

  it('offers filter chips, sort and a Grid | List control kept in the address', async () => {
    notesData.list = [makeNote({ id: 'a', title: 'Annual review prep' })];
    renderAt();
    expect(screen.getByRole('button', { name: 'Filter by client' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filter by colour' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filter by tag' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Sort: Last updated/ })).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'List' }), { button: 0 });
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe('?module=notes&layout=list'),
    );
  });

  it('opens a note as a page with the note in the address', async () => {
    notesData.list = [makeNote({ id: 'a', title: 'Annual review prep' })];
    renderAt();
    fireEvent.click(screen.getByText('Annual review prep'));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Annual review prep' })).toBeTruthy(),
    );
    expect(screen.getByTestId('search').textContent).toBe('?module=notes&note=a');
    fireEvent.click(screen.getByRole('button', { name: 'Back to notes' }));
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?module=notes'));
  });

  it('opens a new note at ?note=new and drops an unknown note with a message', async () => {
    renderAt('/admin?module=notes&note=new');
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'New note' }));

    renderAt('/admin?module=notes&note=missing');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Note not found'));
  });

  it('shows the bulk bar in select mode', () => {
    notesData.list = [makeNote({ id: 'a', title: 'Annual review prep' })];
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    const bar = screen.getByRole('toolbar', { name: 'Bulk actions' });
    expect(bar.textContent).toContain('0 selected');
    expect(screen.getByRole('button', { name: 'Exit select' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Delete/ }).hasAttribute('disabled')).toBe(true);
  });

  it('keeps a linked note in the address while notes fail to load', () => {
    notesData.error = new Error('boom');
    renderAt('/admin?module=notes&note=a');
    expect(screen.getByRole('heading', { name: 'Unable to load notes' })).toBeTruthy();
    expect(toastError).not.toHaveBeenCalledWith('Note not found');
    expect(screen.getByTestId('search').textContent).toBe('?module=notes&note=a');
  });

  it('says when no note matches the filters, with Clear filters', () => {
    notesData.list = [makeNote({ id: 'a', title: 'Annual review prep' })];
    renderAt();
    fireEvent.change(screen.getByLabelText('Search notes'), { target: { value: 'zzz' } });
    expect(screen.getByRole('heading', { name: 'No notes match your filters' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' }).at(-1)!);
    expect(screen.getByText('Annual review prep')).toBeTruthy();
  });
});

describe('note presets and bulk changes', () => {
  const key = FILTER_PRESETS_STORAGE_KEY + '_p-1';
  const button = (name: string) => screen.getByRole('button', { name });
  const click = (name: string) => fireEvent.click(button(name));
  const openMenu = (name: string) => fireEvent.keyDown(button(name), { key: 'ArrowDown' });
  const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }));
  const search = (value: string) =>
    fireEvent.change(screen.getByLabelText('Search notes'), { target: { value } });
  const saved = () => JSON.parse(localStorage.getItem(key) ?? '[]');

  beforeEach(() => {
    bulk.updateNote.mockReset().mockResolvedValue({});
    bulk.deleteNote.mockReset().mockResolvedValue({});
    notesData.list = [
      makeNote({
        id: 'a',
        title: 'Renew policy',
        color: 'blue',
        tags: ['cover', 'urgent'],
        clientId: 'c1',
        clientName: 'Casey',
      }),
      makeNote({
        id: 'b',
        title: 'Annual review',
        color: 'green',
        tags: ['cover'],
        clientId: 'c2',
        clientName: 'Alex',
      }),
      makeNote({ id: 'c', title: 'Previous review', tags: ['old'], isArchived: true }),
    ];
  });
  afterEach(() => localStorage.removeItem(key));

  it('combines tag filters and only shows a note when all selected tags match', () => {
    renderAt();
    openMenu('Filter by tag');
    const toggle = (name: string) =>
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name }));
    toggle('cover');
    toggle('urgent');
    expect(screen.queryByText('Annual review')).toBeNull();
    expect(screen.getByText('Renew policy')).toBeTruthy();
    toggle('urgent');
    expect(screen.getByText('Annual review')).toBeTruthy();
    choose('Clear tags');
    expect(button('Filter by tag')).toBeTruthy();
  });

  it('saves a named view for this adviser, restores it after a reload and renames it', async () => {
    const first = renderAt();
    openMenu('Filter by client');
    choose('Casey');
    openMenu('Filter by colour');
    choose('blue');
    search('renew');
    openMenu('Presets');
    choose('Save current filters');
    click('Save preset');
    expect(screen.getByText('Give the preset a name')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: '  Reviews  ' } });
    click('Save preset');
    expect(saved()).toMatchObject([
      { name: 'Reviews', filters: { search: 'renew', clientFilter: 'c1', colorFilter: 'blue' } },
    ]);
    first.unmount();
    renderAt();
    openMenu('Presets');
    fireEvent.click(await screen.findByText('Reviews'));
    expect(screen.getByDisplayValue('renew')).toBeTruthy();
    expect(button('Client: Casey')).toBeTruthy();
    expect(button('Colour: blue')).toBeTruthy();
    expect(screen.queryByText('Annual review')).toBeNull();
    click('Clear search');
    openMenu('Preset: Reviews');
    choose('Update Reviews with the current filters');
    openMenu('Preset: Reviews');
    choose('Rename Reviews');
    const input = screen.getByLabelText('Preset name');
    fireEvent.change(input, { target: { value: 'Cover' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(saved()).toMatchObject([{ name: 'Cover', filters: { search: '', clientFilter: 'c1' } }]);
    choose('Delete Cover');
    expect(screen.getByText(/Your notes are not affected/)).toBeTruthy();
    click('Delete');
    await waitFor(() => expect(saved()).toEqual([]));
    expect(bulk.deleteNote).not.toHaveBeenCalled();
  });

  it.each([
    ['Archive', ['a', 'b'], true, 'Failed to archive notes'],
    ['Unarchive', ['c'], false, 'Failed to unarchive notes'],
  ] as const)(
    'retries %s with only notes needing the change',
    async (action, ids, isArchived, error) => {
      renderAt('/admin?module=notes&tab=all&layout=list');
      click('Select');
      click('Select all (3)');
      bulk.updateNote.mockRejectedValueOnce(new Error('Offline'));
      click(action);
      await waitFor(() => expect(toastError).toHaveBeenCalledWith(error));
      expect(screen.getByText('3 selected')).toBeTruthy();
      bulk.updateNote.mockClear();
      click(action);
      await waitFor(() => expect(screen.queryByRole('toolbar')).toBeNull());
      expect(bulk.updateNote.mock.calls).toEqual(ids.map((id) => [{ id, isArchived }]));
    },
  );

  it('counts only the selected notes a search still shows, the ones an action changes', () => {
    renderAt();
    click('Select');
    click('Select all (2)');
    const shown = (notesData.list[0] as { title: string }).title;
    fireEvent.change(screen.getByLabelText('Search notes'), { target: { value: shown } });
    expect(screen.getByText('1 selected')).toBeTruthy();
  });

  it('trims new tags, avoids duplicates and changes colour only where needed', async () => {
    renderAt();
    click('Select');
    click('Select all (2)');
    openMenu('Tags');
    const input = screen.getByLabelText('New tag');
    fireEvent.change(input, { target: { value: ' cover ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(bulk.updateNote).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: ' urgent ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      expect(bulk.updateNote).toHaveBeenCalledExactlyOnceWith({
        id: 'b',
        tags: ['cover', 'urgent'],
      }),
    );
    fireEvent.keyDown(input, { key: 'Escape' });
    bulk.updateNote.mockClear();
    openMenu('Colour');
    choose('green');
    await waitFor(() =>
      expect(bulk.updateNote).toHaveBeenCalledExactlyOnceWith({ id: 'a', color: 'green' }),
    );
    click('Clear selection');
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('leaves deselected notes alone and requires confirmation before deleting', async () => {
    renderAt();
    click('Select');
    for (const title of ['Renew policy', 'Annual review', 'Renew policy'])
      fireEvent.click(screen.getByText(title));
    expect(screen.getByText('1 selected')).toBeTruthy();
    click('Delete');
    expect(screen.getByText('Delete 1 note?')).toBeTruthy();
    click('Cancel');
    expect(bulk.deleteNote).not.toHaveBeenCalled();
    click('Delete');
    click('Delete');
    await waitFor(() => expect(bulk.deleteNote).toHaveBeenCalledExactlyOnceWith('b'));
    expect(screen.queryByRole('toolbar')).toBeNull();
  });
});
