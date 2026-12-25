import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ReadingAccuracy } from '../ReadingAccuracy';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api', () => ({ api: { get } }));

it('shows the provider confidence and low-confidence fields, then leaves the inbox for Providers', async () => {
  get.mockResolvedValue({
    overview: {
      completedExtractions: 9,
      failedExtractions: 1,
      avgConfidence: 0.865,
      successRate: 90,
      totalWithDocuments: 10,
      totalLockedFields: 2,
    },
    providerStats: [
      {
        providerId: 'a',
        providerName: 'Example Life',
        avgConfidence: 0.865,
        withDocuments: 10,
        completedExtractions: 9,
        failedExtractions: 1,
      },
    ],
    lowConfidenceFields: [
      {
        fieldId: 'cover',
        fieldName: 'Cover amount',
        occurrences: 10,
        avgConfidence: 0.51,
        lowConfidenceRate: 30,
      },
    ],
  });
  const router = createMemoryRouter([{ path: '/admin', element: <ReadingAccuracy /> }], {
    initialEntries: ['/admin?tab=inbox&view=accuracy'],
  });
  render(<RouterProvider router={router} />);
  const meter = await screen.findByRole('meter', { name: 'Example Life average confidence' });
  expect(meter.getAttribute('aria-valuenow')).toBe('87');
  expect(screen.queryByText('Cover amount')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Low-confidence fields/ }));
  expect(screen.getByText('Cover amount')).toBeTruthy();
  expect(screen.getByText('51% · 30% low')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Open Providers' }));
  expect(router.state.location.search).toBe('?tab=providers');
});
