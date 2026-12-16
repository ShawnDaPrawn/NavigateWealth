/**
 * Send to fill in (`shell/SendFormDialog.tsx`): the builder's Send button and
 * the dialog that makes a link to the form for one person.
 *
 * Pinned here: only super admins see Send until the answers can be read in
 * the admin; the form is saved before a link is made, and a failed save makes
 * none; the link names the client or the person typed in, and the address it
 * gives is the site's /requests/:id; a refused link says why and keeps what
 * was typed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const perm = vi.hoisted(() => ({ isSuperAdmin: true }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/components/admin/modules/personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: perm.isSuperAdmin }),
}));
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

import { SendFormButton } from '../shell/SendFormDialog';
import { formRequestUrl } from '@/utils/formRequests';

const ID = '7d1f2a4e-0b3c-4d5e-8f60-123456789abc';
const EXPIRES = '2027-01-15T10:00:00.000Z';
const writeText = vi.fn(async () => {});

beforeEach(() => {
  vi.clearAllMocks();
  perm.isSuperAdmin = true;
  api.post.mockResolvedValue({ request: { id: ID, expiresAt: EXPIRES } });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

async function openDialog(prepare = vi.fn(async (): Promise<string | undefined> => 'form-1')) {
  render(<SendFormButton formName="Client Consent Form" prepare={prepare} />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Send/ }));
  });
  return prepare;
}

describe('Send to fill in', () => {
  it('is not offered to anyone but a super admin yet', () => {
    perm.isSuperAdmin = false;
    render(<SendFormButton formName="F" prepare={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull();
  });

  it('is marked Soon', () => {
    render(<SendFormButton formName="F" prepare={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Send/ }).textContent).toContain('Soon');
  });

  it('makes no link when the form could not be saved', async () => {
    const prepare = await openDialog(vi.fn(async () => undefined));
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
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
