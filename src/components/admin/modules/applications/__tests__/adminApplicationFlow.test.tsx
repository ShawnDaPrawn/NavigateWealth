import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { answersUntil } from '@/shared/client-application/__tests__/completeAnswers';

import { MemoryRouter } from 'react-router';
import { INITIAL_DATA } from '@/components/features/onboarding/constants';
import { getIncompleteCount, type Application } from '..';
import { ApplicationPreviewPage } from '../components/ApplicationPreviewPage';
import { CompleteOnBehalfPage } from '../components/CompleteOnBehalfPage';
import { FinancialOverviewSection } from '../components/review-dialog/FinancialOverviewSection';

const { getApplication, saveApplicationProgress } = vi.hoisted(() => ({
  getApplication: vi.fn(),
  saveApplicationProgress: vi.fn(async () => ({ success: true })),
}));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'admin' } }) }));
vi.mock('@/utils/api/client', () => ({ api: { getAccessToken: async () => null } }));
vi.mock('@/utils/services/applicationService', () => ({ getApplication, saveApplicationProgress }));

it('counts draft and in-progress applications even if the cached aggregate is stale', () => {
  const stats = {
    total: 11,
    submitted_for_review: 1,
    approved: 2,
    declined: 1,
    application_in_progress: 3,
    draft: 4,
    incomplete: 2,
    no_application: 0,
    new_applications_7d: 0,
    new_this_month: 0,
    new_last_month: 0,
    new_tasks: 0,
    pending_tasks: 0,
    pending_requests: 0,
    total_requests: 0,
    pending_esignatures: 0,
    active_users: 11,
    total_clients: 11,
  };
  expect(getIncompleteCount(stats)).toBe(7);
  expect(getIncompleteCount(undefined)).toBe(0);
});

it('walks through all preview steps without allowing a real submission', () => {
  const onExit = vi.fn();
  render(
    <MemoryRouter>
      <ApplicationPreviewPage onExit={onExit} />
    </MemoryRouter>,
  );
  expect(screen.getByText('Basic Details')).toBeTruthy();
  expect(screen.getByText('Previous').closest('button')?.disabled).toBe(true);
  for (const section of [
    'Residential Address',
    'Employer Details',
    'Services of Interest',
    'Digital Signature',
  ]) {
    fireEvent.click(screen.getByText('Continue'));
    expect(screen.getByText(section)).toBeTruthy();
  }
  expect(screen.getByText('Submit Application').closest('button')?.disabled).toBe(true);
  fireEvent.click(screen.getByText('Exit preview'));
  expect(onExit).toHaveBeenCalledOnce();
});

it('resumes the applicant draft instead of the signed-in administrator profile', async () => {
  const application: Application = {
    id: 'draft',
    user_id: 'client',
    created_at: '2026-02-01',
    updated_at: '2026-02-02',
    status: 'in_progress',
    application_data: {
      ...INITIAL_DATA,
      ...answersUntil(2),
      firstName: 'Ari',
      lastName: 'Kay',
      currentStep: 2,
      cellphoneNumber: '0123456789',
    },
  };
  getApplication.mockResolvedValueOnce({ success: true, data: application });
  const onComplete = vi.fn(),
    onClose = vi.fn();
  render(
    <MemoryRouter>
      <CompleteOnBehalfPage
        application={application}
        adminUserId="admin"
        onComplete={onComplete}
        onClose={onClose}
      />
    </MemoryRouter>,
  );
  expect(await screen.findByDisplayValue('0123456789')).toBeTruthy();
  expect(getApplication).toHaveBeenCalledWith('client');
  expect(screen.getByRole('heading', { name: /Complete application for Ari Kay/ })).toBeTruthy();
  expect(screen.getByText('Contact').getAttribute('aria-current')).toBe('step');
  fireEvent.click(screen.getByText('Back to applications'));
  expect(onClose).toHaveBeenCalledOnce();
  expect(onComplete).not.toHaveBeenCalled();
});

it('marks amended income and distinguishes an omitted expense estimate', () => {
  render(
    <FinancialOverviewSection
      grossMonthlyIncome="R 50 000"
      amendedFields={new Set(['grossMonthlyIncome'])}
    />,
  );
  expect(screen.getByText('R 50 000')).toBeTruthy();
  expect(screen.getByText('Amended').parentElement?.textContent).toContain('Gross Monthly Income');
  expect(screen.getByText('Not provided')).toBeTruthy();
});
