/**
 * ResourcesModule: the tabs that remain (Tools, Calculators, Key manager,
 * Corporate identity) and the redirects for links to the two tabs that moved
 * to Compliance (forms and legal documents).
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { movedResourcesLink } from '../movedLinks';

vi.mock('../tools/ToolsTab', () => ({
  ToolsTab: ({ formTemplatesClientId }: { formTemplatesClientId?: string }) => (
    <div>Tools stub {formTemplatesClientId}</div>
  ),
}));
vi.mock('../calculators/CalculatorsManager', () => ({
  CalculatorsManager: () => <div>Calculators stub</div>,
}));
vi.mock('../UniversalKeyManager', () => ({
  UniversalKeyManager: () => <div>Keys stub</div>,
}));
vi.mock('../components/CorporateIdentityTab', () => ({
  CorporateIdentityTab: () => <div>Brand stub</div>,
}));

import { ResourcesModule } from '../ResourcesModule';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

function renderModule(initial = '/admin?module=resources') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <ResourcesModule />
      <LocationProbe />
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId('location').textContent ?? '';

describe('ResourcesModule', () => {
  it('shows the Resources heading and opens on Tools', async () => {
    renderModule();
    expect(screen.getByRole('heading', { level: 1, name: 'Resources' })).toBeTruthy();
    expect(screen.getByText(/Forms and legal documents are in Compliance/)).toBeTruthy();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Tools',
      'Calculators',
      'Key manager',
      'Corporate identity',
    ]);
    expect(await screen.findByText(/Tools stub/)).toBeTruthy();
  });

  it('keeps the open tab in the address and closes pages that belonged to the last tab', async () => {
    renderModule('/admin?module=resources&tool=will&formTemplatesClientId=c1');
    expect(await screen.findByText('Tools stub c1')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Calculators' }));
    expect(await screen.findByText('Calculators stub')).toBeTruthy();
    expect(where()).toContain('resourcesTab=calculators');
    expect(where()).not.toContain('tool=');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Tools' }));
    await waitFor(() => expect(where()).not.toContain('resourcesTab'));
  });

  it('opens the tab named in the address, and falls back to Tools for an unknown one', async () => {
    const first = renderModule('/admin?module=resources&resourcesTab=keys');
    expect(await screen.findByText('Keys stub')).toBeTruthy();
    first.unmount();
    const second = renderModule('/admin?module=resources&resourcesTab=brand');
    expect(await screen.findByText('Brand stub')).toBeTruthy();
    second.unmount();
    renderModule('/admin?module=resources&resourcesTab=nonsense');
    expect(await screen.findByText(/Tools stub/)).toBeTruthy();
  });

  it.each([
    ['/admin?module=resources&resourcesTab=legal-docs', '/admin?module=compliance&tab=legal'],
    [
      '/admin?module=resources&resourcesTab=legal-docs&legalDoc=privacy-notice&legalView=history',
      '/admin?module=compliance&tab=legal&legalDoc=privacy-notice&legalView=history',
    ],
    [
      '/admin?module=resources&legalDoc=paia-manual',
      '/admin?module=compliance&tab=legal&legalDoc=paia-manual',
    ],
    ['/admin?module=resources&build=form', '/admin?module=compliance&tab=forms&build=form'],
    ['/admin?module=resources&build=abc-123', '/admin?module=compliance&tab=forms&build=abc-123'],
    ['/admin?module=resources&resourcesTab=forms', '/admin?module=compliance&tab=forms'],
  ])('sends the old link %s to Compliance', async (from, to) => {
    renderModule(from);
    await waitFor(() => expect(where()).toBe(to));
  });
});

describe('movedResourcesLink', () => {
  it('leaves links that still belong to Resources alone', () => {
    expect(movedResourcesLink(new URLSearchParams('module=resources'))).toBeNull();
    expect(
      movedResourcesLink(new URLSearchParams('module=resources&resourcesTab=tools&tool=will')),
    ).toBeNull();
  });

  it('prefers Legal when a link names both', () => {
    expect(movedResourcesLink(new URLSearchParams('legalView=live&build=form'))).toBe(
      '/admin?module=compliance&tab=legal&legalView=live',
    );
  });
});
