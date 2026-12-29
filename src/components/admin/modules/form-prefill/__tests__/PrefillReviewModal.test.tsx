/** The window in which an adviser checks what the client record would fill in. */
import { expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { fireEvent, render, screen } from '@/test/utils';
import { PrefillReviewModal } from '../PrefillReviewModal';
import type { PrefillReviewResult } from '../prefillWords';

const match = (formField: string, canonicalKey: string, proposedValue: unknown, over = {}) => ({
  formField,
  label: formField,
  canonicalKey,
  proposedValue,
  source: 'profile' as const,
  confidence: 'exact' as const,
  conflict: false,
  ...over,
});

const result = (over: Partial<PrefillReviewResult> = {}): PrefillReviewResult => ({
  formId: 'risk-fna-step1',
  clientId: 'c-1',
  matches: [
    match('currentAge', 'derived:age_from_dob', '41'),
    match('grossMonthlyIncome', 'profile_gross_monthly_income', '62500.5'),
    match('totalCurrentAssets', 'derived:total_assets', '1450000', {
      conflict: true,
      currentFormValue: '900000',
    }),
    match('employmentType', 'profile_employment_type', 'self-employed'),
  ],
  unmatchedFormFields: ['netMonthlyIncome', 'spouseFullName', 'retirementAge'],
  proposedValues: {},
  resolverVersion: '1',
  ...over,
});

function open(shown: PrefillReviewResult) {
  render(<PrefillReviewModal open onOpenChange={vi.fn()} result={shown} onApply={vi.fn()} />, {
    wrapper: MemoryRouter,
  });
  fireEvent.click(screen.getByText(/matched|incomplete/));
}

it('writes amounts as amounts and stored codes as words', () => {
  open(result());
  for (const words of ['41', 'R62,500.50', 'R900,000', 'R1,450,000', 'Self-employed']) {
    expect(screen.getByText(words)).toBeTruthy();
  }
});

it('names the fields that found nothing, and asks only for what this form needs', () => {
  open(result());
  expect(
    screen.getByText('Net monthly income, Spouse name, Retirement age', { exact: true }),
  ).toBeTruthy();
  // The age came from the date of birth, and this form asks for no tax number.
  expect(
    screen.getByText('Missing from profile: Retirement age, Net monthly income, Spouse name'),
  ).toBeTruthy();
});

it('shows a date as a day', () => {
  open(
    result({
      formId: 'investment-ina-step1',
      matches: [match('dateOfBirth', 'profile_date_of_birth', '1985-06-15')],
    }),
  );
  expect(screen.getByText('15 Jun 1985')).toBeTruthy();
});

it('writes a marriage out, and the date of birth an age comes from', () => {
  open(
    result({
      formId: 'estate-fna-step1',
      matches: [
        match('familyInfo.maritalStatus', 'profile_marital_status', 'married_anc', {
          conflict: true,
          currentFormValue: 'married_cop',
        }),
        match('familyInfo.age', 'derived:age_from_dob', 41, {
          source: 'derived',
          sourceDetail: 'DOB: 1985-06-15',
        }),
      ],
    }),
  );
  expect(screen.getByText('Married out of community (ANC)')).toBeTruthy();
  expect(screen.getByText('Married in community of property')).toBeTruthy();
  expect(screen.getByText('DOB: 15 Jun 1985')).toBeTruthy();
});

it('shows the value of a PDF field as it will be printed', () => {
  open(
    result({
      formId: undefined,
      matches: [match('IDNo', 'profile_id_number', '1985-06-15')],
      unmatchedFormFields: ['start date'],
    }),
  );
  expect(screen.getByText('1985-06-15')).toBeTruthy();
  expect(screen.getByText('start date')).toBeTruthy();
  expect(screen.queryByText(/Missing from profile/)).toBeNull();
});
