import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { MediaAccessModal } from '../MediaAccessModal';
import { VideoModal } from '../VideoModal';
import { PortfolioReportModal } from '../PortfolioReportModal';
import { ServiceRequestModal, SERVICE_REQUEST_CONFIGS } from '../ServiceRequestModal';
import { changeRequestKeys } from '../../pages/productsServices/changeRequestApi';
import { renderWithQueryClient } from '../../../test/utils';

const { user, toast, post } = vi.hoisted(() => ({
  post: vi.fn(),
  user: { firstName: 'Sample', lastName: 'Client', email: 'client@example.test' },
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/utils/api', () => ({ api: { post } }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('rejects incomplete or blocked requests, keeps the request available after a failure and submits on retry', async () => {
  post
    .mockRejectedValueOnce(new Error('Service busy'))
    .mockResolvedValueOnce({ success: true, data: { id: 's1', submittedAt: '2026-12-01' } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { queryClient } = renderWithQueryClient(
    <ServiceRequestModal
      isOpen
      config={SERVICE_REQUEST_CONFIGS.general}
      requestType="general"
      productCategory="retirement-planning"
      onClose={vi.fn()}
    />,
  );
  queryClient.setQueryData(changeRequestKeys.mine, []);
  const submit = screen.getByRole('button', { name: 'Send Request' });
  fireEvent.click(submit);
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Subject'));
  fireEvent.change(screen.getByPlaceholderText('What is this about?'), {
    target: { value: 'Review' },
  });
  fireEvent.change(screen.getByPlaceholderText('Please describe what you need...'), {
    target: { value: 'Adjust contribution' },
  });
  user.email = 'example@test.com';
  fireEvent.click(submit);
  expect(post).not.toHaveBeenCalled();
  user.email = 'client@example.test';
  fireEvent.click(submit);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Service busy'));
  expect(screen.queryByText('Request Submitted')).toBeNull();
  expect(queryClient.getQueryState(changeRequestKeys.mine)?.isInvalidated).toBe(false);
  fireEvent.click(submit);
  expect(await screen.findByText('Request Submitted')).toBeTruthy();
  // The client is sent to "Your instructions", so that list has to ask again.
  expect(queryClient.getQueryState(changeRequestKeys.mine)?.isInvalidated).toBe(true);
  expect(post).toHaveBeenCalledTimes(2);
  const [url, sent] = post.mock.calls[1];
  expect(url).toBe('/client-portal/change-requests');
  // client-change-requests.test.ts sends the route a request of this shape.
  expect(sent).toEqual({
    clientName: 'Sample Client',
    service: 'retirement-planning',
    serviceLabel: 'Retirement Planning',
    changeType: 'general',
    changeTypeLabel: 'General Request',
    additionalNotes: 'Subject: Review\nDetails: Adjust contribution',
  });
});

it('offers an addressed media request and embeds only the selected video in its dialog', () => {
  const close = vi.fn();
  const { rerender } = render(<MediaAccessModal isOpen onClose={close} />);
  const request = screen.getByRole('link');
  expect(request.getAttribute('href')).toMatch(/^mailto:.+\?subject=Media%20kit%20request$/);
  fireEvent.click(screen.getByText('Close', { selector: 'button' }));
  expect(close).toHaveBeenCalled();
  rerender(
    <VideoModal isOpen onClose={close} title="Advice" videoUrl="https://example.test/demo" />,
  );
  expect(screen.getByTitle('Advice').getAttribute('src')).toBe('https://example.test/demo');
  rerender(<VideoModal isOpen={false} onClose={close} />);
  expect(screen.queryByTitle('Advice')).toBeNull();
});

it.each(['Print', 'Download PDF'])(
  'uses the correct portfolio filename for %s and restores the original title',
  (action) => {
    vi.useFakeTimers();
    const original = document.title;
    const titles: string[] = [];
    vi.spyOn(window, 'print').mockImplementation(() => {
      titles.push(document.title);
    });
    const clientData = {
      clientName: 'Example',
      clientId: '1',
      age: 42,
      email: 'client@example.test',
      phone: '',
      adviserName: 'Adviser',
      adviserEmail: '',
      adviserPhone: '',
      adviserFSP: '',
      portfolioValue: 25000,
      monthlyPremiums: 130,
      cashbackValue: 0,
      cashbackProjected: 0,
      products: { life: [], retirement: [], investment: [], medicalAid: [], shortTerm: [] },
      aiInsights: { strengths: [], opportunities: [], recommendations: [] },
      reportDate: '2026-06-01',
      nextReviewDate: '2027-06-01',
    };
    render(<PortfolioReportModal isOpen onClose={vi.fn()} clientData={clientData} />);
    fireEvent.click(screen.getByRole('button', { name: action }));
    expect(titles).toEqual(['Navigate Wealth - Portfolio Report - Example (2026-06-01)']);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(document.title).toBe(original);
  },
);
