/**
 * Home (design: `Main`) is the plan summary alone: the adviser's detail
 * panels are not repeated under it, and a failed load shows no figures.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const overview = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
}));
const refreshAll = vi.fn();

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'c1', firstName: 'Thandi', email: 't@example.com' } }),
}));
vi.mock('../../admin/modules/client-management', () => ({
  useClientOverviewData: () => overview.current,
}));
vi.mock('../../portal/TwoFactorPromptModal', () => ({ TwoFactorPromptModal: () => null }));
vi.mock('../../portal/home/HomeSummary', () => ({
  HomeSummary: ({ firstName }: { firstName: string }) => <p>Summary for {firstName}</p>,
}));
vi.mock('../../portal/home/useClientPlan', () => ({ clientFromUser: (u: unknown) => u }));

const { HomeDashboardPage } = await import('../HomeDashboardPage');

const loaded = { loading: false, loadError: null, refreshAll };

afterEach(cleanup);

describe('HomeDashboardPage', () => {
  it('shows the plan summary and nothing of the adviser’s detail panels', () => {
    overview.current = loaded;
    render(<HomeDashboardPage />);
    expect(screen.getByText('Summary for Thandi')).toBeTruthy();
    expect(screen.queryByText('My Policies')).toBeNull();
    expect(screen.queryByText('My Net Worth')).toBeNull();
  });

  it('shows no figures while they load', () => {
    overview.current = { ...loaded, loading: true };
    render(<HomeDashboardPage />);
    expect(screen.queryByText(/Summary for/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows no figures when they could not be loaded, and offers to try again', () => {
    overview.current = { ...loaded, loadError: new Error('down') };
    render(<HomeDashboardPage />);
    expect(screen.getByRole('alert').textContent).toContain('Your plan could not be loaded');
    expect(screen.queryByText(/Summary for/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refreshAll).toHaveBeenCalledTimes(1);
  });
});
