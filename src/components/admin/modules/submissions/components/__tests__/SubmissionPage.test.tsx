/** One submission as a page: header actions, status picker, notes, delete. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import type { Submission } from '../../types';

const toastError = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({
  toast: { success: (m: string) => toastSuccess(m), error: toastError },
}));

import { SubmissionPage } from '../SubmissionPage';

const submission = {
  id: 'abcd-8f21',
  type: 'client_signup',
  status: 'new',
  sourceChannel: 'website_form',
  payload: { firstName: 'Sipho', userId: 'u-1', applicationNumber: 'APP-2026-0004' },
  submitterName: 'Sipho Ndlovu',
  submitterEmail: 'sipho.n@example.com',
  submittedAt: '2026-03-24T10:00:00Z',
  updatedAt: '2026-03-24T10:00:00Z',
} as unknown as Submission;

const onStatusChange = vi.fn().mockResolvedValue(undefined);
const onNotesChange = vi.fn().mockResolvedValue({ success: true });
const onMakeTask = vi.fn().mockResolvedValue(undefined);
const onDelete = vi.fn();
const onClose = vi.fn();

beforeEach(() => vi.clearAllMocks());

function Address() {
  return <output data-testid="address">{useLocation().search}</output>;
}

function page(record: Submission) {
  return (
    <MemoryRouter initialEntries={['/admin?module=submissions&id=abcd-8f21']}>
      <Address />
      <SubmissionPage
        submission={record}
        onClose={onClose}
        onStatusChange={onStatusChange}
        onNotesChange={onNotesChange}
        onMakeTask={onMakeTask}
        onDelete={onDelete}
      />
    </MemoryRouter>
  );
}

function renderPage(changes: Partial<Submission> = {}) {
  return render(page({ ...submission, ...changes }));
}

describe('SubmissionPage', () => {
  it('is a page with the status picker beside the title and actions in the header', () => {
    renderPage();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Sipho Ndlovu' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Status' })).toBeTruthy();
    expect(screen.getByText(/SUB-•••8f21/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to board' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More submission actions' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View in Applications' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open client profile' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeTruthy();
  });

  it('marks it completed and archives it from the header', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Mark completed' }));
    expect(onStatusChange).toHaveBeenCalledWith('abcd-8f21', 'completed');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Archive' }).hasAttribute('disabled')).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(onStatusChange).toHaveBeenCalledWith('abcd-8f21', 'archived');
  });

  it('saves internal notes with feedback', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText('Internal notes'), { target: { value: 'Called back' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save notes' }));
    await waitFor(() => expect(onNotesChange).toHaveBeenCalledWith('abcd-8f21', 'Called back'));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Notes saved'));
  });

  it('retains an edited note across an optimistic update, rollback and retry', async () => {
    const saved = { ...submission, notes: 'Left voicemail' };
    const edited = { ...submission, notes: 'Confirmed for Monday' };
    const pending = Promise.withResolvers<{ success: boolean }>();
    onNotesChange.mockReturnValueOnce(pending.promise);
    const { rerender } = render(page(saved));
    const input = screen.getByLabelText<HTMLTextAreaElement>('Internal notes');
    fireEvent.change(input, { target: { value: edited.notes } });
    fireEvent.click(screen.getByRole('button', { name: 'Save notes' }));
    rerender(page(edited));
    rerender(page(saved));
    await act(async () => pending.resolve({ success: false }));
    expect(toastError).toHaveBeenCalledWith('Failed to save notes');
    expect(input.value).toBe(edited.notes);
    fireEvent.click(screen.getByRole('button', { name: 'Save notes' }));
    expect(onNotesChange).toHaveBeenCalledTimes(2);
    expect(onNotesChange).toHaveBeenLastCalledWith(submission.id, edited.notes);
    rerender(page(edited));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Notes saved'));
    rerender(page({ ...submission, notes: 'Another saved note' }));
    expect(input.value).toBe('Another saved note');
  });

  it('keeps text entered during a successful save and enables retry on rejection', async () => {
    const pending = Promise.withResolvers<{ success: boolean }>();
    onNotesChange.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('Offline'));
    const { rerender } = renderPage();
    const input = screen.getByLabelText<HTMLTextAreaElement>('Internal notes');
    fireEvent.change(input, { target: { value: 'First' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save notes' }));
    fireEvent.change(input, { target: { value: 'Second' } });
    rerender(page({ ...submission, notes: 'First' }));
    await act(async () => pending.resolve({ success: true }));
    expect(input.value).toBe('Second');
    fireEvent.click(screen.getByRole('button', { name: 'Save notes' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to save notes'));
    expect(input.value).toBe('Second');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save notes' }).disabled).toBe(
      false,
    );
  });

  it.each([
    [{ applicationId: '0190', applicationStatus: 'draft' }, '&status=incomplete&application=0190'],
    [{ applicationId: 'link-2', applicationStatus: 'submitted' }, '&application=link-2'],
    [{ applicationStatus: 'in_progress' }, '&status=incomplete'],
    [{ applicationId: '../other' }, ''],
    [{}, ''],
  ])('opens the linked application and clears submission parameters for %j', (payload, suffix) => {
    render(page({ ...submission, sourceChannel: 'client_portal', payload }));
    fireEvent.click(screen.getByRole('button', { name: 'View in Applications' }));
    expect(screen.getByTestId('address').textContent).toBe('?module=applications' + suffix);
  });

  it('confirms before deleting', async () => {
    renderPage();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More submission actions' }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await screen.findByRole('alertdialog');
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith('abcd-8f21'));
  });

  it('makes a task for what someone sent, but not for a sign-up', async () => {
    renderPage({ type: 'contact' });
    const make = screen.getByRole('button', { name: 'Make a task' });
    fireEvent.click(make);
    fireEvent.click(make);
    expect(onMakeTask).toHaveBeenCalledExactlyOnceWith('abcd-8f21');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Make a task' })).toBeTruthy());
    cleanup();
    renderPage();
    expect(screen.queryByRole('button', { name: 'Make a task' })).toBeNull();
  });

  it('says where its task is and opens it, and leaves the status to the task', () => {
    renderPage({ type: 'contact', status: 'pending', task: { id: 't-1', status: 'in_progress' } });
    expect(screen.getByText(/^Task: To do/)).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Status' })).toBeNull();
    for (const name of ['Make a task', 'Mark completed', 'Archive'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the task' }));
    expect(screen.getByText('?module=tasks&task=t-1')).toBeTruthy();
  });
});
