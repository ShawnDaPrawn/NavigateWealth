/** One submission as a page: header actions, status picker, notes, delete. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import type { Submission } from '../../types';

const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({
  toast: { success: (m: string) => toastSuccess(m), error: vi.fn() },
}));

vi.mock('../SubmissionClient', () => ({ SubmissionClient: () => <p>Which client</p> }));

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

const Address = () => <output>{useLocation().search}</output>;

function renderPage(changes: Partial<Submission> = {}) {
  render(
    <MemoryRouter>
      <Address />
      <SubmissionPage
        submission={{ ...submission, ...changes }}
        onClose={onClose}
        onStatusChange={onStatusChange}
        onNotesChange={onNotesChange}
        onMakeTask={onMakeTask}
        onDelete={onDelete}
      />
    </MemoryRouter>,
  );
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
    expect(screen.getByText('Which client')).toBeTruthy();
    const make = screen.getByRole('button', { name: 'Make a task' });
    fireEvent.click(make);
    fireEvent.click(make);
    expect(onMakeTask).toHaveBeenCalledExactlyOnceWith('abcd-8f21');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Make a task' })).toBeTruthy());
    cleanup();
    renderPage();
    expect(screen.queryByRole('button', { name: 'Make a task' })).toBeNull();
    // A sign-up is its own record, opened from "Open client profile".
    expect(screen.queryByText('Which client')).toBeNull();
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
