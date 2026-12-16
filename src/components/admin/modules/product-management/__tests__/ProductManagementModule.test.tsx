/**
 * Product Management shell: the shared no-access state, and an open
 * integration replacing the module header and tabs (it is a page of its own).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';

const can = vi.fn();
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({ can, isLoading: false }),
}));
vi.mock('../ProviderManagementTab', () => ({ ProviderManagementTab: () => <p>providers</p> }));
vi.mock('../ProductManagementTab', () => ({ ProductManagementTab: () => <p>structure</p> }));
vi.mock('../IntegrationsTab', () => ({ IntegrationsTab: () => <p>integrations body</p> }));
vi.mock('../../resources', () => ({ UniversalKeyManager: () => <p>keys</p> }));
const waiting = vi.hoisted(() => ({ count: null as number | null }));
vi.mock('../inbox/useInbox', () => ({ useInboxWaitingCount: () => waiting.count }));
vi.mock('../inbox/InboxTab', () => ({ InboxTab: () => <p>inbox body</p> }));
vi.mock('../fund-library/FundLibraryTab', () => ({
  FundLibraryTab: () => <p>fund library body</p>,
}));

import { ProductManagementModule } from '../ProductManagementModule';

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <ProductManagementModule />
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  can.mockReturnValue(true);
  waiting.count = null;
});

describe('ProductManagementModule', () => {
  it('shows the shared no-access state without permission', () => {
    can.mockReturnValue(false);
    renderAt('/');
    expect(screen.getByText(/You don.t have access to Product Management/)).toBeTruthy();
    expect(screen.queryByText('providers')).toBeNull();
  });

  it('has four tabs: integrations are reached from their provider', () => {
    renderAt('/?tab=providers');
    expect(screen.getByRole('heading', { level: 1, name: 'Product Management' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Inbox',
      'Providers',
      'Products',
      'Fund library',
    ]);
  });

  it('opens the fund library from its tab', async () => {
    renderAt('/?tab=funds');
    expect(screen.getByRole('tab', { name: 'Fund library' })).toBeTruthy();
    expect(await screen.findByText('fund library body')).toBeTruthy();
  });

  it('names the structures tab Products and keeps the key dictionary behind a link', () => {
    renderAt('/?tab=products');
    expect(screen.getByRole('tab', { name: 'Products' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Key/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Key dictionary' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Key dictionary' })).toBeTruthy();
    expect(screen.getByText('keys')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Products' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Products' }));
    expect(screen.getByRole('tab', { name: 'Products' })).toBeTruthy();
    expect(screen.getByText('structure')).toBeTruthy();
  });

  it('gives an open product structure the whole page', () => {
    renderAt('/?tab=products&structure=retirement_pre');
    expect(screen.queryByRole('heading', { level: 1, name: 'Product Management' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Products' })).toBeNull();
    expect(screen.getByText('structure')).toBeTruthy();
  });

  it('gives an open integration the whole page (no module header or tabs)', () => {
    renderAt('/?tab=integrations&integration=p1');
    expect(screen.queryByRole('heading', { level: 1, name: 'Product Management' })).toBeNull();
    expect(screen.getByText('integrations body')).toBeTruthy();
  });

  it('puts the Inbox first, with how many arrivals are waiting', () => {
    waiting.count = 3;
    renderAt('/?tab=inbox');
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs[0]).toBe('Inbox3');
    expect(screen.getByText('inbox body')).toBeTruthy();
  });

  it('gives a run under review the whole page', () => {
    renderAt('/?tab=inbox&run=r1');
    expect(screen.queryByRole('heading', { level: 1, name: 'Product Management' })).toBeNull();
    expect(screen.getByText('inbox body')).toBeTruthy();
  });

  it('has no Document AI tab, and sends its old links to where each view went', async () => {
    renderAt('/?module=product-management&tab=document-ai');
    expect(screen.queryByRole('tab', { name: 'Document AI' })).toBeNull();
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toBe(
        '?module=product-management&tab=inbox&view=accuracy',
      ),
    );
  });

  it('sends the old Renewal alerts link to To-Do', async () => {
    renderAt('/?module=product-management&tab=document-ai&docai=renewals');
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toBe('?module=tasks&tab=renewals'),
    );
  });
});
