import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import type { AdminModule, PendingCounts } from '../types';

let role = 'super_admin';
let person: { firstName?: string; lastName?: string } = {};
let staffName = '';
const navigate = vi.fn();
const logout = vi.fn();

vi.mock('react-router', () => ({ useNavigate: () => navigate }));
vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({
    user: { ...person, role, email: 'erica@example.com' },
    logout,
  }),
}));
vi.mock('../../modules/personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ can: () => true, permissions: { name: staffName } }),
}));
vi.mock('../../moduleLoaders', () => ({ preloadAdminModule: vi.fn() }));
vi.mock('../../../../hooks/usePWAInstall', () => ({
  usePWAInstall: () => ({ installApp: vi.fn(), isInstalling: false, showInstallOption: false }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../layout/Logo', () => ({ Logo: () => <img alt="Navigate Wealth" /> }));

import { Sidebar } from '../Sidebar';
import { formatRole } from '../config';

function renderSidebar(
  props: Partial<{
    activeModule: AdminModule;
    pendingCounts: PendingCounts;
    collapsed: boolean;
    mobileOpen: boolean;
  }> = {},
) {
  const onModuleChange = vi.fn();
  const setCollapsed = vi.fn();
  const setMobileOpen = vi.fn();
  const utils = render(
    <Sidebar
      activeModule={props.activeModule ?? 'dashboard'}
      onModuleChange={onModuleChange}
      pendingCounts={props.pendingCounts ?? {}}
      collapsed={props.collapsed ?? false}
      setCollapsed={setCollapsed}
      mobileOpen={props.mobileOpen ?? false}
      setMobileOpen={setMobileOpen}
    />,
  );
  return { ...utils, onModuleChange, setCollapsed, setMobileOpen };
}

const desktopNav = () => screen.getByRole('complementary', { name: 'Admin navigation' });

describe('admin Sidebar', () => {
  beforeEach(() => {
    role = 'super_admin';
    person = { firstName: 'Erica', lastName: 'Made-Up' };
    staffName = '';
    localStorage.clear();
  });
  afterEach(() => cleanup());

  it('shows Dashboard, the five groups and Locked in the footer', () => {
    renderSidebar();
    const nav = within(desktopNav());
    expect(nav.getByRole('button', { name: 'Dashboard' })).toBeDefined();
    for (const group of ['Work', 'Clients', 'Advice', 'Marketing', 'Practice']) {
      expect(nav.getByRole('button', { name: group })).toBeDefined();
    }
    expect(nav.getByRole('button', { name: 'Locked' })).toBeDefined();
  });

  it('marks the open module and switches module on click', () => {
    const { onModuleChange } = renderSidebar({ activeModule: 'esign' });
    const nav = within(desktopNav());
    expect(nav.getByRole('button', { name: 'E-Signature' }).getAttribute('aria-current')).toBe(
      'page',
    );
    fireEvent.click(nav.getByRole('button', { name: 'To-Do' }));
    expect(onModuleChange).toHaveBeenCalledWith('tasks');
  });

  it('shows waiting counts, and an amber dot when their group is closed', () => {
    renderSidebar({ pendingCounts: { submissions: { count: 4 } } });
    const nav = within(desktopNav());
    expect(nav.getByText('4')).toBeDefined();

    const work = nav.getByRole('button', { name: 'Work' });
    expect(work.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(work);
    expect(work.getAttribute('aria-expanded')).toBe('false');
    expect(nav.queryByRole('button', { name: 'To-Do' })).toBeNull();
    expect(nav.getByRole('img', { name: 'Items waiting' })).toBeDefined();
  });

  it('shows the To-Do count grey: it is a backlog, not a new arrival', () => {
    renderSidebar({ pendingCounts: { tasks: { count: 4 } } });
    const nav = within(desktopNav());
    const badge = nav.getByText('4');
    expect(badge.className).not.toContain('amber');
    fireEvent.click(nav.getByRole('button', { name: 'Work' }));
    expect(nav.queryByRole('img', { name: 'Items waiting' })).toBeNull();
  });

  it('remembers closed groups across renders', () => {
    renderSidebar();
    fireEvent.click(within(desktopNav()).getByRole('button', { name: 'Marketing' }));
    cleanup();
    renderSidebar();
    expect(
      within(desktopNav()).getByRole('button', { name: 'Marketing' }).getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('never clips a module name', () => {
    // The admin's root font size is 14px, so a rem width (`w-62`) came out at
    // 217px, not the design's 248px, and "Product Management" was cut to
    // "Product Managem…". The width is in px, and a name that still does not
    // fit wraps and grows its row instead of being cut.
    renderSidebar();
    const aside = desktopNav();
    expect(aside.className).toContain('w-[248px]');
    expect(aside.className).not.toMatch(/\bw-62\b/);

    const item = within(aside).getByRole('button', { name: 'Product Management' });
    const label = within(item).getByText('Product Management');
    expect(label.className).not.toMatch(/truncate|text-ellipsis|whitespace-nowrap|line-clamp/);
    expect(item.className).toMatch(/\bmin-h-9\b/);
    expect(item.className).not.toMatch(/(^|\s)h-9(\s|$)/);
  });

  it('keeps the page clear of the sidebar: the same width on both', () => {
    const layout = readFileSync(
      path.join(process.cwd(), 'src/components/admin/AdminLayout.tsx'),
      'utf8',
    );
    expect(layout).toContain("const SIDEBAR_OPEN = '248px'");
    expect(layout).toContain("'lg:ml-[248px]'");
  });

  it('collapses to a rail with labelled icons', () => {
    const { setCollapsed } = renderSidebar({
      collapsed: true,
      pendingCounts: { tasks: { count: 120 } },
    });
    const nav = within(desktopNav());
    expect(nav.getByRole('button', { name: 'To-Do, 120 pending' })).toBeDefined();
    expect(nav.getByText('99+')).toBeDefined();
    fireEvent.click(nav.getByRole('button', { name: 'Expand sidebar' }));
    expect(setCollapsed).toHaveBeenCalledWith(false);
  });

  it('opens as a drawer on small screens and closes after choosing a module', () => {
    const { setMobileOpen, onModuleChange } = renderSidebar({ mobileOpen: true });
    const drawer = within(screen.getByRole('dialog', { name: 'Navigation menu' }));
    fireEvent.click(drawer.getByRole('button', { name: 'Notes' }));
    expect(onModuleChange).toHaveBeenCalledWith('notes');
    expect(setMobileOpen).toHaveBeenCalledWith(false);
    fireEvent.click(drawer.getByRole('button', { name: 'Close navigation menu' }));
    expect(setMobileOpen).toHaveBeenCalledTimes(2);
  });

  it('shows the role in words', () => {
    expect(formatRole('super_admin')).toBe('Super admin');
    expect(formatRole('compliance-officer')).toBe('Compliance officer');
    expect(formatRole(undefined)).toBe('Administrator');
    renderSidebar();
    expect(within(desktopNav()).getByText('Super admin')).toBeDefined();
  });

  it('account menu shows who is signed in and opens account settings', async () => {
    renderSidebar();
    const trigger = within(desktopNav()).getByRole('button', { name: /Erica/ });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const settings = await screen.findByRole('menuitem', { name: 'Account settings' });
    expect(screen.getByText('Super admin · erica@example.com')).toBeDefined();
    expect(screen.getByRole('menuitem', { name: 'Log out' })).toBeDefined();
    // The password manager is a sidebar module now, not an account-menu pop-up.
    expect(screen.queryByRole('menuitem', { name: /password manager/i })).toBeNull();
    fireEvent.click(settings);
    expect(navigate).toHaveBeenCalledWith('/admin?module=personnel&profile=me');
  });
  it('calls the person by the name on the staff list, on the account, or by their address', () => {
    staffName = 'Erica New-Name';
    renderSidebar();
    expect(within(desktopNav()).getByRole('button', { name: /Erica New-Name/ })).toBeDefined();
    cleanup();
    staffName = '';
    renderSidebar();
    expect(within(desktopNav()).getByRole('button', { name: /Erica Made-Up/ })).toBeDefined();
    cleanup();
    person = {};
    renderSidebar();
    expect(within(desktopNav()).getByRole('button', { name: /erica@example\.com/ })).toBeDefined();
  });
  it('lists the Agent Hub, once the Password Manager, under Practice', () => {
    renderSidebar();
    expect(within(desktopNav()).getByRole('button', { name: 'Agent Hub' })).toBeDefined();
    expect(within(desktopNav()).queryByRole('button', { name: 'Password Manager' })).toBeNull();
  });
});
