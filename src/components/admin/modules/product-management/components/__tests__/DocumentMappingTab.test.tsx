/**
 * DocumentMappingTab — Document AI's two views: Extraction (the quality
 * figures) and Renewal alerts, kept in the address. The benefit names moved
 * to each provider's page; the extraction view says where and opens Providers.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils';
import { MemoryRouter, useLocation } from 'react-router';

vi.mock(
  '@/components/admin/modules/product-management/components/ExtractionQualityDashboard',
  () => ({
    ExtractionQualityDashboard: ({ children }: { children?: React.ReactNode }) => children,
  }),
);

vi.mock('@/components/admin/modules/product-management/components/RenewalAlertScanner', () => ({
  RenewalAlertScanner: () => <div>Renewal scanner stub</div>,
}));

import { DocumentMappingTab } from '../DocumentMappingTab';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

function renderTab(initial = '/') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <DocumentMappingTab />
      <LocationProbe />
    </MemoryRouter>,
  );
}

describe('DocumentMappingTab', () => {
  it("says the benefit names are on each provider's page, and opens Providers", async () => {
    renderTab('/?tab=docai');
    expect(screen.getByText('Benefit names')).toBeTruthy();
    expect(screen.queryByText('Terminology mappings')).toBeNull();
    expect(screen.queryByText('Renewal scanner stub')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open Providers' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('?tab=providers'));
  });

  it('opens Renewal alerts as its own view, kept in the address', async () => {
    renderTab();
    const trigger = screen.getByRole('tab', { name: 'Renewal alerts' });
    fireEvent.mouseDown(trigger);
    fireEvent.click(trigger);

    await waitFor(() => expect(screen.getByText('Renewal scanner stub')).toBeTruthy());
    expect(screen.getByTestId('location').textContent).toContain('docai=renewals');
  });

  it('lands on Renewal alerts from a pasted link', async () => {
    renderTab('/?docai=renewals');
    await waitFor(() => expect(screen.getByText('Renewal scanner stub')).toBeTruthy());
  });
});
