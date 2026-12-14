/**
 * The admin's switch for the will builder.
 *
 * Run: npx vitest run src/components/admin/modules/ai-management/components/__tests__/WillBuilderSwitch.test.tsx
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  data: undefined as
    { enabled: boolean; updatedAt: string | null; updatedBy: string | null } | undefined,
  isLoading: false,
  isError: false,
  isPending: false,
  refetch: vi.fn(),
  mutate: vi.fn(),
}));

vi.mock('../../hooks', () => ({
  useWillBuilderSetting: () => ({
    data: state.data,
    isLoading: state.isLoading,
    isError: state.isError,
    refetch: state.refetch,
  }),
  useSetWillBuilder: () => ({ mutate: state.mutate, isPending: state.isPending }),
}));

import { WillBuilderSwitch } from '../WillBuilderSwitch';

const OFF = { enabled: false, updatedAt: null, updatedBy: null };
const ON = { enabled: true, updatedAt: '2026-12-13T08:00:00.000Z', updatedBy: 'admin-1' };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { data: OFF, isLoading: false, isError: false, isPending: false });
});

const toggle = () => screen.getByRole('switch', { name: 'Will builder for clients' });

describe('WillBuilderSwitch', () => {
  it('says the builder is off for clients, and that admins may still use it', () => {
    render(<WillBuilderSwitch />);
    expect(
      screen.getByRole('heading', { name: 'The will builder is switched off for clients' }),
    ).toBeTruthy();
    expect(screen.getByText(/Admins can use it either way/)).toBeTruthy();
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('says when it was last changed', () => {
    state.data = ON;
    render(<WillBuilderSwitch />);
    expect(
      screen.getByRole('heading', { name: 'The will builder is open to clients' }),
    ).toBeTruthy();
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/Last changed/)).toBeTruthy();
  });

  it('switches it on only after the admin confirms', async () => {
    render(<WillBuilderSwitch />);
    fireEvent.click(toggle());

    const dialog = await screen.findByRole('alertdialog', {
      name: 'Open the will builder to clients?',
    });
    expect(dialog.textContent).toMatch(/an attorney has read/);
    expect(state.mutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Switch on' }));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith(true));
  });

  it('changes nothing when the admin cancels', async () => {
    render(<WillBuilderSwitch />);
    fireEvent.click(toggle());
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(state.mutate).not.toHaveBeenCalled();
  });

  it('asks before switching it off too, and says what clients keep', async () => {
    state.data = ON;
    render(<WillBuilderSwitch />);
    fireEvent.click(toggle());

    const dialog = await screen.findByRole('alertdialog', {
      name: 'Switch the will builder off for clients?',
    });
    expect(dialog.textContent).toMatch(/answers and wills are kept/);
    fireEvent.click(screen.getByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith(false));
  });

  it('locks the switch while the setting is unknown, and offers to try again', () => {
    Object.assign(state, { data: undefined, isError: true });
    render(<WillBuilderSwitch />);
    expect(
      screen.getByRole('heading', { name: "Couldn't check whether the will builder is on" }),
    ).toBeTruthy();
    expect((toggle() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.refetch).toHaveBeenCalled();
  });

  it('locks the switch while it loads and while a change is being saved', () => {
    Object.assign(state, { data: undefined, isLoading: true });
    const { rerender } = render(<WillBuilderSwitch />);
    expect((toggle() as HTMLButtonElement).disabled).toBe(true);

    Object.assign(state, { data: OFF, isLoading: false, isPending: true });
    rerender(<WillBuilderSwitch />);
    expect((toggle() as HTMLButtonElement).disabled).toBe(true);
  });
});
