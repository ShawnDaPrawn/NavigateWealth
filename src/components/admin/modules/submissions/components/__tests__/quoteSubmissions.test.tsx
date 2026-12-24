import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { getPhase2Data, isPhase2Payload, Phase2DetailRenderer } from '../Phase2DetailRenderer';
import { SubmissionCard } from '../SubmissionCard';
import type { Submission } from '../../types';

// Only the board provides a drag context. Exercise the real card and its menu.
vi.mock('@hello-pangea/dnd', () => ({
  Draggable: ({ children }: { children: (props: object, state: object) => ReactNode }) =>
    children({}, { isDragging: false }),
}));

const submittedAt = '2026-04-20T11:00:00Z';
function card(payload: Submission['payload'], overrides: Partial<Submission> = {}) {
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
    onView: vi.fn(),
    onStatusChange: vi.fn(),
    onDelete: vi.fn(),
    index: 0,
  };
  render(<SubmissionCard {...props} />);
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
        'Both · Lump sum: R4,000 · Monthly: R450',
        'Lump sum: Adviser assist · Monthly: Adviser assist',
        '—',
        'Education',
        'R2,766',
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
      values: ['RA', 'R35,000', '65', 'R2,766'],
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
      values: ['Cape Works', 'Group life', 'R5,300', '9'],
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
      const payload = { stage: 'full', productName: 'Advice', productDetails };
      expect(isPhase2Payload(payload)).toBe(true);
      expect(getPhase2Data(payload)).toEqual(productDetails);
      card(payload);
      expect(screen.getByText('Advice · Full Quote · ' + preview)).toBeTruthy();
      const { container } = render(<Phase2DetailRenderer productDetails={productDetails} />);
      for (const value of values) expect(container.textContent).toContain(value);
      expect(container.textContent).not.toMatch(/private|2,323|94,000/);
    },
  );

  it.each([
    {},
    { productDetails: null },
    { productDetails: { phase: '2' } },
    { productDetails: { phase: 1 } },
  ])('ignores incomplete or untyped phase markers', (payload) => {
    expect(isPhase2Payload(payload)).toBe(false);
    expect(getPhase2Data(payload)).toBeNull();
  });

  it('renders custom categories while keeping tracking data out of nested sections', () => {
    const { container } = render(
      <Phase2DetailRenderer
        productDetails={{
          vertical: 'Other',
          ...hidden,
          preferences: ['Phone'],
          notes: null,
          location: { province: 'Gauteng', empty: { ...hidden } },
          optional: [],
        }}
      />,
    );
    expect(screen.getByText('Phone')).toBeTruthy();
    expect(screen.getByText('Gauteng')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(container.textContent).not.toMatch(/private|Empty|Metadata|Optional/);
  });

  it('opens the original request by keyboard even without submitter details', () => {
    const { submission, onView } = card({ stage: 'initial', service: 'medical-aid' });
    const entry = screen.getByRole('button', { name: 'View Quote request from unknown submitter' });
    expect(entry.textContent).toContain('Medical Aid · Initial');
    fireEvent.keyDown(entry, { key: 'Escape' });
    expect(onView).not.toHaveBeenCalled();
    fireEvent.keyDown(entry, { key: ' ' });
    expect(onView).toHaveBeenCalledWith(submission);
  });

  it.each([
    ['Move to New', 'new'],
    ['Move to Completed', 'completed'],
    ['Archive', 'archived'],
    ['Delete', null],
  ] as const)('routes %s to the board without also opening the quote', async (action, status) => {
    const { submission, onView, onDelete, onStatusChange } = card(
      {},
      { status: 'pending', submitterName: 'Lindi' },
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions for Lindi' }), {
      key: 'ArrowDown',
    });
    const item = await screen.findByRole('menuitem', { name: action });
    expect(screen.queryByRole('menuitem', { name: 'Move to Pending' })).toBeNull();
    fireEvent.click(item);
    if (status) expect(onStatusChange).toHaveBeenCalledWith(submission.id, status);
    else expect(onDelete).toHaveBeenCalledWith(submission);
    expect(onView).not.toHaveBeenCalled();
  });
});
