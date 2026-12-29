import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Personnel } from '../../../types';

const suspend = vi.hoisted(() => vi.fn());
const restore = vi.hoisted(() => vi.fn());
const sendReset = vi.hoisted(() => vi.fn());
const cancelInvite = vi.hoisted(() => vi.fn());
const perms = vi.hoisted(() => ({
  isSuperAdmin: false,
  canDo: (_m: string, _c: string): boolean => true,
}));

vi.mock('../../../hooks', () => ({
  useResendPersonnelInvite: () => ({ mutate: vi.fn(), isPending: false }),
  useCancelPersonnelInvite: () => ({ mutate: cancelInvite, isPending: false }),
  useSuspendPersonnelAccess: () => ({ mutate: suspend, isPending: false }),
  useRestorePersonnelAccess: () => ({ mutate: restore, isPending: false }),
  useSendPersonnelPasswordReset: () => ({ mutate: sendReset, isPending: false }),
  usePersonnel: () => ({ data: [] }),
}));
vi.mock('../../../hooks/usePermissions', () => ({
  useCurrentUserPermissions: () => ({
    canDo: perms.canDo,
    isSuperAdmin: perms.isSuperAdmin,
    permissions: { personnelId: 'me' },
  }),
}));

import { TabProfile } from '../TabProfile';
import { sentAgo } from '../sentAgo';

function person(overrides: Partial<Personnel> = {}): Personnel {
  return {
    id: 'p-naledi',
    name: 'Naledi Khumalo',
    firstName: 'Naledi',
    lastName: 'Khumalo',
    email: 'naledi@example.com',
    role: 'adviser',
    phone: '',
    status: 'active',
    commissionSplit: 0.7,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  } as Personnel;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  perms.isSuperAdmin = false;
  perms.canDo = () => true;
});

describe('TabProfile — access actions', () => {
  it('suspends access with a reason from a dialog', () => {
    render(<TabProfile selectedPersonnel={person()} onUpdate={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suspend user access' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain("Naledi Khumalo won't be able to sign in");
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Left the practice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suspend access' }));
    expect(suspend).toHaveBeenCalledWith(
      { id: 'p-naledi', reason: 'Left the practice' },
      expect.any(Object),
    );
  });

  it('sends a password reset link after confirming in a dialog', () => {
    render(<TabProfile selectedPersonnel={person()} onUpdate={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(screen.getByRole('dialog').textContent).toContain(
      'Send Naledi Khumalo a password reset link at naledi@example.com?',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(sendReset).toHaveBeenCalledWith(
      { id: 'p-naledi', email: 'naledi@example.com' },
      expect.any(Object),
    );
  });

  it('offers Restore access for a suspended staff member, after a confirmation', async () => {
    render(<TabProfile selectedPersonnel={person({ status: 'suspended' })} onUpdate={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Suspend user access' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset password' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Restore access' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore access', hidden: false }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith('p-naledi'));
  });

  it('takes its unsaved changes with it when another tab closes it', () => {
    const onFormStateChange = vi.fn();
    const { unmount } = render(
      <TabProfile
        selectedPersonnel={person()}
        onUpdate={vi.fn()}
        onFormStateChange={onFormStateChange}
      />,
    );
    fireEvent.change(screen.getByLabelText('Job title'), { target: { value: 'Partner' } });
    expect(onFormStateChange).toHaveBeenLastCalledWith({ dirty: true, saving: false });
    unmount();
    expect(onFormStateChange).toHaveBeenLastCalledWith({ dirty: false, saving: false });
  });

  it('does not offer the admin password reset on your own profile', () => {
    render(<TabProfile selectedPersonnel={person({ id: 'me' })} onUpdate={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Reset password' })).toBeNull();
  });

  it('hides suspend and reset without the capabilities, and for a super admin target', () => {
    perms.canDo = () => false;
    render(<TabProfile selectedPersonnel={person()} onUpdate={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Suspend user access' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset password' })).toBeNull();
    cleanup();

    perms.canDo = () => true;
    render(<TabProfile selectedPersonnel={person({ role: 'super_admin' })} onUpdate={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Suspend user access' })).toBeNull();
  });

  it('calls the roles what the invitation calls them, and says which cannot open the admin', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<TabProfile selectedPersonnel={person({ role: 'admin' })} onUpdate={vi.fn()} />);
    const role = screen.getByRole('combobox', { name: 'System role' });
    expect(role.textContent).toBe('Administrator');
    expect(screen.queryByText(/cannot open the admin yet/)).toBeNull();
    fireEvent.keyDown(role, { key: 'Enter' });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Administrator',
      'Financial Adviser',
      'Paraplanner',
      'Compliance Officer',
    ]);
    fireEvent.click(screen.getByRole('option', { name: 'Paraplanner' }));
    expect(screen.getByText('A Paraplanner cannot open the admin yet.')).toBeDefined();
  });

  it('confirms before cancelling a pending invitation', async () => {
    const onCancelled = vi.fn();
    render(
      <TabProfile
        selectedPersonnel={person({ status: 'pending' })}
        onUpdate={vi.fn()}
        onInviteCancelled={onCancelled}
      />,
    );
    expect(screen.getByText(/Invitation pending/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel invitation' }));
    expect(await screen.findByText('Cancel this invitation?')).toBeDefined();
    expect(cancelInvite).not.toHaveBeenCalled();
  });
});

describe('TabProfile — identity details', () => {
  const VALID_ID = '8001015009087';
  const idInput = () => screen.getByLabelText('South African ID number') as HTMLInputElement;
  const dobInput = () => screen.getByLabelText('Date of birth') as HTMLInputElement;
  const submit = (container: HTMLElement) => fireEvent.submit(container.querySelector('form')!);

  it('says what the details are for, and that nothing is checked with Home Affairs', () => {
    render(<TabProfile selectedPersonnel={person()} onUpdate={vi.fn()} />);
    expect(screen.getByText(/FIC\s+Directive 8/)).toBeDefined();
    expect(screen.getByText(/Nothing here\s+is checked with Home Affairs/)).toBeDefined();
  });

  it('shows the saved details to someone who may edit them', () => {
    render(
      <TabProfile
        selectedPersonnel={person({
          idNumber: VALID_ID,
          passportNumber: 'A1234567',
          dateOfBirth: '1980-01-01',
          nationality: 'South African',
        })}
        onUpdate={vi.fn()}
      />,
    );
    expect(idInput().value).toBe(VALID_ID);
    expect((screen.getByLabelText('Passport number') as HTMLInputElement).value).toBe('A1234567');
    expect(dobInput().value).toBe('1980-01-01');
    expect((screen.getByLabelText('Nationality') as HTMLInputElement).value).toBe('South African');
  });

  it('fills the date of birth from a valid ID number when it is empty', () => {
    render(<TabProfile selectedPersonnel={person()} onUpdate={vi.fn()} />);
    fireEvent.change(idInput(), { target: { value: VALID_ID } });
    fireEvent.blur(idInput());
    expect(dobInput().value).toBe('1980-01-01');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps a date of birth that was already entered', () => {
    render(
      <TabProfile selectedPersonnel={person({ dateOfBirth: '1979-12-31' })} onUpdate={vi.fn()} />,
    );
    fireEvent.change(idInput(), { target: { value: VALID_ID } });
    fireEvent.blur(idInput());
    expect(dobInput().value).toBe('1979-12-31');
  });

  it('flags an ID number that fails the check on blur, and does not fill the date', async () => {
    render(<TabProfile selectedPersonnel={person()} onUpdate={vi.fn()} />);
    fireEvent.change(idInput(), { target: { value: '8001015009086' } });
    fireEvent.blur(idInput());
    expect((await screen.findByRole('alert')).textContent).toContain(
      'not a valid South African ID number',
    );
    expect(dobInput().value).toBe('');

    // Clearing the field clears the error: an empty ID is allowed.
    fireEvent.change(idInput(), { target: { value: '' } });
    fireEvent.blur(idInput());
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('does not save an invalid ID number', async () => {
    const onUpdate = vi.fn().mockResolvedValue(true);
    const { container } = render(<TabProfile selectedPersonnel={person()} onUpdate={onUpdate} />);
    fireEvent.change(idInput(), { target: { value: '1234567890123' } });
    submit(container);
    expect((await screen.findByRole('alert')).textContent).toContain('not a valid');
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('saves the identity fields that changed, the ID without spaces', async () => {
    const onUpdate = vi.fn().mockResolvedValue(true);
    const { container } = render(<TabProfile selectedPersonnel={person()} onUpdate={onUpdate} />);
    fireEvent.change(idInput(), { target: { value: '800101 5009 087' } });
    fireEvent.blur(idInput());
    fireEvent.change(screen.getByLabelText('Nationality'), {
      target: { value: ' South African ' },
    });
    submit(container);
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    const [id, payload] = onUpdate.mock.calls[0];
    expect(id).toBe('p-naledi');
    expect(payload).toMatchObject({
      idNumber: VALID_ID,
      dateOfBirth: '1980-01-01',
      nationality: 'South African',
    });
    expect(payload).not.toHaveProperty('passportNumber');
  });

  it('leaves identity out of a save that did not touch it', async () => {
    const onUpdate = vi.fn().mockResolvedValue(true);
    const { container } = render(
      <TabProfile selectedPersonnel={person({ idNumber: VALID_ID })} onUpdate={onUpdate} />,
    );
    fireEvent.change(screen.getByLabelText('Job title'), { target: { value: 'Senior adviser' } });
    submit(container);
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    const payload = onUpdate.mock.calls[0][1];
    expect(payload.jobTitle).toBe('Senior adviser');
    for (const field of ['idNumber', 'passportNumber', 'dateOfBirth', 'nationality']) {
      expect(payload).not.toHaveProperty(field);
    }
  });

  it('sends an empty string to clear a saved passport number', async () => {
    const onUpdate = vi.fn().mockResolvedValue(true);
    const { container } = render(
      <TabProfile selectedPersonnel={person({ passportNumber: 'A1234567' })} onUpdate={onUpdate} />,
    );
    fireEvent.change(screen.getByLabelText('Passport number'), { target: { value: '' } });
    submit(container);
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][1].passportNumber).toBe('');
  });

  it('masks the ID and passport numbers, read-only, without the edit capability', async () => {
    perms.canDo = () => false;
    const onUpdate = vi.fn().mockResolvedValue(true);
    const { container } = render(
      <TabProfile
        selectedPersonnel={person({
          idNumber: VALID_ID,
          passportNumber: 'A1234567',
          dateOfBirth: '1980-01-01',
          nationality: 'South African',
        })}
        onUpdate={onUpdate}
      />,
    );
    expect(screen.queryByLabelText('South African ID number')).toBeNull();
    expect(container.textContent).toContain('800101 ••••');
    expect(container.textContent).not.toContain(VALID_ID);
    expect(container.textContent).not.toContain('5009087');
    expect(container.textContent).not.toContain('A1234567');
    expect(container.textContent).toContain('South African');

    // A save from here cannot carry identity fields.
    fireEvent.change(screen.getByLabelText('Job title'), { target: { value: 'Adviser' } });
    submit(container);
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][1]).not.toHaveProperty('idNumber');
  });

  it('is read-only for a super admin record opened by an ordinary admin', () => {
    const { container } = render(
      <TabProfile
        selectedPersonnel={person({ role: 'super_admin', idNumber: VALID_ID })}
        onUpdate={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText('South African ID number')).toBeNull();
    expect(container.textContent).not.toContain(VALID_ID);
    expect(container.textContent).toContain('Not recorded');
  });
});

describe('sentAgo', () => {
  const now = new Date(2026, 10, 13, 10, 0);
  it('counts calendar days', () => {
    expect(sentAgo(new Date(2026, 10, 13, 8).toISOString(), now)).toBe('today');
    expect(sentAgo(new Date(2026, 10, 12, 23).toISOString(), now)).toBe('yesterday');
    expect(sentAgo(new Date(2026, 10, 11, 9).toISOString(), now)).toBe('2 days ago');
    expect(sentAgo('not a date', now)).toBe('recently');
  });
});
