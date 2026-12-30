/**
 * Send to fill in (`shell/SendFormDialog.tsx`): the dialog, opened from a
 * form's page, that makes a link to the form for one person. Who is offered
 * Send is pinned in `FormsWorkspace.test.tsx` (super admins only, marked
 * Soon, never for an archived form).
 *
 * Pinned here: the link names the client or the person typed in, and the
 * address it gives is the site's /requests/:id; a refused link says why and
 * keeps what was typed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: ({
    selectedClient,
    onSelect,
  }: {
    selectedClient: { firstName: string } | null;
    onSelect: (client: unknown) => void;
  }) =>
    selectedClient ? (
      <div>Picked {selectedClient.firstName}</div>
    ) : (
      // Like the real picker, its search sits in a form of its own.
      <form aria-label="Client search" onSubmit={(event) => event.preventDefault()}>
        <input aria-label="Search clients" />
        <button
          type="button"
          onClick={() =>
            onSelect({
              id: 'client-1',
              firstName: 'Thandi',
              lastName: 'Mokoena',
              email: 'thandi@example.com',
            })
          }
        >
          Pick Thandi
        </button>
      </form>
    ),
}));

import { useState } from 'react';
import { SendFormDialog } from '../shell/SendFormDialog';
import type { FormBlock } from '../types';
import { formRequestUrl } from '@/utils/formRequests';

const ID = '7d1f2a4e-0b3c-4d5e-8f60-123456789abc';
const EXPIRES = '2027-01-15T10:00:00.000Z';
const writeText = vi.fn(async () => {});

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockResolvedValue({ request: { id: ID, expiresAt: EXPIRES } });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

/** The dialog open, as Send on a form's page opens it, and Send to open it again. */
function Opened({ blocks = [] }: { blocks?: FormBlock[] }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Send
      </button>
      <SendFormDialog
        open={open}
        onOpenChange={setOpen}
        resourceId="form-1"
        formName="Client Consent Form"
        blocks={blocks}
      />
    </>
  );
}

async function openDialog() {
  await act(async () => {
    render(<Opened />);
  });
}

describe('Send to fill in', () => {
  it('names the parts of the form that the link leaves out', async () => {
    const block = (id: string, type: string) => ({ id, type, data: {} }) as unknown as FormBlock;
    const whole = render(<Opened blocks={[block('a', 'text'), block('b', 'signature')]} />);
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    whole.unmount();
    render(<Opened blocks={[block('a', 'bank_details'), block('b', 'clause_initial')]} />);
    expect((await screen.findByRole('status')).textContent).toBe(
      'The link leaves out what can only be printed: Bank details and Initial here.',
    );
  });

  it('makes a link for a client picked from the list, and copies it', async () => {
    await openDialog();
    const dialog = screen.getByRole('dialog', { name: 'Send to fill in' });
    expect(dialog.textContent).toContain('Client Consent Form');
    const make = screen.getByRole('button', { name: 'Make link' });
    expect(make).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: 'Pick Thandi' }));
    expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Thandi Mokoena');
    expect(screen.getByLabelText('Email (optional)')).toHaveProperty('value', 'thandi@example.com');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make link' }));
    });

    expect(api.post).toHaveBeenCalledWith('/form-requests', {
      resourceId: 'form-1',
      clientId: 'client-1',
      recipientName: 'Thandi Mokoena',
      recipientEmail: 'thandi@example.com',
    });
    const link = screen.getByLabelText('Link') as HTMLInputElement;
    expect(link.value).toBe(`${window.location.origin}/requests/${ID}`);
    expect(link.value).toBe(formRequestUrl(ID));
    expect(screen.getByRole('dialog').textContent).toContain('closes on 15 January 2027');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });
    expect(writeText).toHaveBeenCalledWith(link.value);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('makes a link for someone named who is not a client, with no email', async () => {
    await openDialog();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Sipho Dlamini ' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make link' }));
    });
    expect(api.post).toHaveBeenCalledWith('/form-requests', {
      resourceId: 'form-1',
      clientId: undefined,
      recipientName: 'Sipho Dlamini',
      recipientEmail: undefined,
    });
  });

  it('makes no link when Enter is pressed in the client search', async () => {
    await openDialog();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sipho' } });
    const search = screen.getByRole('form', { name: 'Client search' });
    // The picker's form must not sit inside another form, or its submit is the dialog's.
    expect(search.parentElement?.closest('form')).toBeNull();
    await act(async () => {
      fireEvent.submit(search);
    });
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Link')).toBeNull();
  });

  it('makes the link when Enter is pressed in the name', async () => {
    await openDialog();
    const name = screen.getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Sipho' } });
    await act(async () => {
      fireEvent.keyDown(name, { key: 'Enter' });
    });
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('stays open while a link is being made, and shows that link once it is', async () => {
    let answer: (value: unknown) => void = () => {};
    api.post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await openDialog();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sipho' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make link' }));
    });
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Send to fill in' })).toBeTruthy();

    await act(async () => {
      answer({ request: { id: ID, expiresAt: EXPIRES } });
    });
    expect(screen.getByRole('dialog').textContent).toContain('The link for Sipho');
    expect(screen.getByLabelText('Link')).toHaveProperty('value', formRequestUrl(ID));

    // Done clears it: the next Send starts with nobody named.
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Send/ }));
    });
    expect(screen.queryByLabelText('Link')).toBeNull();
    expect(screen.getByLabelText('Name')).toHaveProperty('value', '');
  });

  it('says why a link was refused and keeps what was typed', async () => {
    api.post.mockRejectedValueOnce(
      new Error('This form asks no questions, so there is nothing to fill in.'),
    );
    await openDialog();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sipho' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make link' }));
    });
    expect(toast.error).toHaveBeenCalledWith('Could not make the link', {
      description: 'This form asks no questions, so there is nothing to fill in.',
    });
    expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Sipho');
    expect(screen.queryByLabelText('Link')).toBeNull();
  });
});
