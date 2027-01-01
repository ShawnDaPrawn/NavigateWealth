import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SubmissionRow } from '../SubmissionRow';
import { SubmissionSent } from '../SubmissionSent';
import type { Submission } from '../../types';

vi.mock('../../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => true }),
}));

const submittedAt = '2026-04-20T11:00:00Z';
function row(payload: Submission['payload'], overrides: Partial<Submission> = {}) {
  const submission: Submission = {
    id: 'quote-12',
    type: 'quote',
    sourceChannel: 'website_form',
    status: 'new',
    submittedAt,
    updatedAt: submittedAt,
    payload,
    ...overrides,
  };
  const props = {
    submission,
    making: false,
    onView: vi.fn(),
    onMakeTask: vi.fn(),
    onStatusChange: vi.fn(),
    onDelete: vi.fn(),
  };
  render(
    <table>
      <tbody>
        <SubmissionRow {...props} />
      </tbody>
    </table>,
  );
  return props;
}

const hidden = { person_id: 'private', policy_ids: ['private'], metadata: { name: 'private' } };
const financial_snapshot = { income: 2765.5, ...hidden };

describe('quote submissions', () => {
  it.each([
    {
      vertical: 'MedicalAid',
      preview: 'Family',
      details: {
        members: { membership_type: 'Family', dependants: 2 },
        preferences: { cover: ['Hospital', 'Dental'] },
        medical_aid_history: { existing: false },
        health: { diagnosed: 'Not sure', ...hidden },
      },
      values: ['Family', '2', 'Hospital', 'Dental', 'No', 'Not sure'],
    },
    {
      vertical: 'Investment',
      preview: '2 types',
      details: {
        selected_types: ['TFSA', 'Unit trusts'],
        contributions: {
          tfsa: {
            contribution_type: 'Both',
            lump_sum: { amount: 4000 },
            monthly: { amount_per_month: 450 },
          },
          trust: {
            lump_sum: { adviser_assist: true, amount: 2323 },
            monthly: { adviser_assist: true },
          },
          undecided: {},
        },
        objective: { goal: 'Education' },
        financial_snapshot,
      },
      values: [
        'TFSA',
        'Lump sum: R4,000 · Monthly: R450 /month',
        'Lump sum: Adviser assistance requested · Monthly: Adviser assistance requested',
        '—',
        'Education',
        'R2,765.50',
      ],
    },
    {
      vertical: 'Retirement',
      preview: 'RA',
      details: {
        selected_product: 'RA',
        funding: { transfer: { value: 35000 }, ...hidden },
        timeline: { retire_at: 65 },
        financial_snapshot,
      },
      values: ['RA', 'R35,000', '65', 'R2,765.50'],
    },
    {
      vertical: 'EmployeeBenefits',
      preview: 'Group life',
      details: {
        benefit_type: 'Group life',
        business: { company: 'Cape Works', ...hidden },
        budget: { limit: 5300 },
        workforce: { size: 9 },
      },
      values: ['Cape Works', 'Group life', '5300', '9'],
    },
    {
      vertical: 'EstatePlanning',
      preview: 'Will',
      details: {
        selected_document: 'Will',
        existing_documents: { trust: true },
        personal_context: { marital_status: 'Single', ...hidden },
      },
      values: ['Will', 'Yes', 'Single'],
    },
    {
      vertical: 'TaxPlanning',
      preview: '2 tax types',
      details: {
        selected_types: ['PAYE', 'Provisional'],
        taxpayer_context: { age: 42 },
        financial_scope: {
          income: 96000,
          foreign: false,
          rental: true,
          dividends: 'Not sure',
          ...hidden,
        },
      },
      values: ['PAYE', 'Provisional', '42', 'R96,000', 'No', 'Yes', 'Not sure'],
    },
    {
      vertical: undefined,
      preview: '4 covers',
      details: {
        risk_needs: {
          income: { selected: true, amount_per_month: 8400 },
          life: { selected: true, amount: 820000 },
          disability: { selected: true, adviser_assist: true, amount: 2323 },
          illness: { selected: true },
          funeral: { selected: false, amount: 94000 },
        },
        health_disclosures: {
          has_conditions: true,
          selected_conditions: ['Asthma'],
          free_text: 'Seasonal',
        },
        personal_details: { smoker: false, ...hidden },
      },
      values: [
        'R8,400 /month',
        'R820,000',
        'Adviser assistance requested',
        'Amount not specified',
        'No',
        'Yes',
        'Asthma',
        'Seasonal',
      ],
    },
  ])(
    'keeps the $preview summary consistent with details',
    ({ vertical, preview, details, values }) => {
      const productDetails = { phase: 2, vertical, ...details };
      const { submission } = row({ stage: 'full', productName: 'Advice', productDetails });
      expect(screen.getByText('Quote request · Advice')).toBeTruthy();
      expect(screen.getByText('Full quote · ' + preview)).toBeTruthy();
      const { container } = render(<SubmissionSent submission={submission} />);
      for (const value of values) expect(container.textContent).toContain(value);
      expect(container.textContent).not.toMatch(/private|2,323|94,000/);
    },
  );

  it('names every child of a family, as the form asked for them', () => {
    const children = [{ dob: '2015-03-02' }, { dob: null, age: 4 }];
    const { submission } = row({ productDetails: { members: { children } } });
    render(<SubmissionSent submission={submission} />);
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Child 1',
      'Child 2',
    ]);
    expect(screen.getByText('02 Mar 2015')).toBeTruthy();
    expect(screen.getByText('Age 4')).toBeTruthy();
  });

  it('opens the original request even without submitter details', () => {
    const { submission, onView } = row({ stage: 'initial', service: 'medical-aid' });
    expect(screen.getByText('Quote request · Medical aid')).toBeTruthy();
    expect(screen.getByText('First step only')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'No name given' }));
    expect(onView).toHaveBeenCalledWith(submission);
  });

  it.each([
    ['Mark handled without a task', 'pending', 'completed'],
    ['Archive', 'pending', 'archived'],
    ['Archive', 'completed', 'archived'],
    ['Reopen', 'completed', 'new'],
    ['Reopen', 'archived', 'new'],
    ['Delete', 'new', null],
  ] as const)('%s, on one that is %s, does not also open it', async (action, status, to) => {
    const { submission, onView, onDelete, onStatusChange } = row(
      {},
      { status, submitterName: 'Lindi' },
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions for Lindi' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: action }));
    if (to) expect(onStatusChange).toHaveBeenCalledWith(submission.id, to);
    else expect(onDelete).toHaveBeenCalledWith(submission);
    expect(onView).not.toHaveBeenCalled();
  });
});
