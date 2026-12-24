import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { MediaAccessModal } from '../MediaAccessModal';
import { VideoModal } from '../VideoModal';
import { PortfolioReportModal } from '../PortfolioReportModal';
import { ServiceRequestModal, SERVICE_REQUEST_CONFIGS } from '../ServiceRequestModal';

const { user, toast } = vi.hoisted(() => ({
  user: { firstName: 'Sample', lastName: 'Client', email: 'client@example.test' },
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('sonner', () => ({ toast }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('rejects incomplete or blocked requests, keeps the request available after a failure and submits on retry', async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ error: 'Service busy' }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ success: true }));
  vi.stubGlobal('fetch', send);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(
    <ServiceRequestModal
      isOpen
      config={SERVICE_REQUEST_CONFIGS.general}
      requestType="general"
      productCategory="Retirement"
      onClose={vi.fn()}
    />,
  );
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
  expect(send).not.toHaveBeenCalled();
  user.email = 'client@example.test';
  fireEvent.click(submit);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Service busy'));
  expect(screen.queryByText('Request Submitted')).toBeNull();
  fireEvent.click(submit);
  expect(await screen.findByText('Request Submitted')).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(2);
  const [url, options] = send.mock.calls[1];
  expect(url).toMatch(/\/quote-request\/submit$/);
  expect(options.method).toBe('POST');
  expect(JSON.parse(options.body)).toMatchObject({
    email: user.email,
    service: 'Retirement',
    productDetails: {
      requestType: 'general',
      subject: 'Review',
      description: 'Adjust contribution',
    },
    metadata: { source: 'ClientPortalServiceRequest', status: 'submitted' },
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
