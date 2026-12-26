import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  type StepProps,
  type ApplicationData,
  INITIAL_DATA,
  Step1Personal,
  Step2Contact,
  Step3Employment,
  Step4Services,
  Step5Terms,
} from '..';

function enter(placeholder: string, value: string) {
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
}

it('preserves birth date segments and clamps a month to December', () => {
  const updateData = vi.fn();
  const data = { ...INITIAL_DATA, dateOfBirth: '1987-04-12' };
  render(<Step1Personal errors={[]} data={data} updateData={updateData} />);
  enter('MM', '19');
  expect(updateData).toHaveBeenCalledWith('dateOfBirth', '1987-12-12');
  expect(document.activeElement).toBe(screen.getByPlaceholderText('DD'));
  enter('DD', '5');
  expect(updateData).toHaveBeenLastCalledWith('dateOfBirth', '1987-04-05');
});

it('accepts a free-text region for an international address', () => {
  const updateData = vi.fn();
  render(
    <Step2Contact
      errors={[]}
      data={{ ...INITIAL_DATA, residentialCountry: 'Canada' }}
      updateData={updateData}
    />,
  );
  enter('e.g. California, Ontario, London', 'Ontario');
  expect(updateData).toHaveBeenCalledWith('residentialProvince', 'Ontario');
});

it.each([
  ['contract', 'Company Name', 'employerName'],
  ['self-employed', 'Your Business Name', 'selfEmployedCompanyName'],
])('routes company details to the %s application field', (employmentStatus, placeholder, field) => {
  const updateData = vi.fn();
  render(
    <Step3Employment
      errors={[]}
      data={{ ...INITIAL_DATA, employmentStatus }}
      updateData={updateData}
    />,
  );
  enter(placeholder, 'Example Co');
  expect(updateData).toHaveBeenCalledWith(field, 'Example Co');
});

it('clears provider details when an applicant reports no existing products', () => {
  const updateData = vi.fn();
  render(
    <Step4Services
      errors={[]}
      data={{
        ...INITIAL_DATA,
        existingProducts: ['Unit Trust'],
        existingProductProviders: { 'Unit Trust': 'Example Co' },
      }}
      updateData={updateData}
    />,
  );
  expect(screen.getByDisplayValue('Example Co')).toBeTruthy();
  fireEvent.click(screen.getByText('None of the above'));
  expect(updateData).toHaveBeenCalledWith('existingProducts', ['None of the above']);
  expect(updateData).toHaveBeenCalledWith('existingProductProviders', {});
});

it('requires all legal names but tolerates case and surrounding spaces in the signature', () => {
  const data = {
    ...INITIAL_DATA,
    firstName: 'Ada',
    middleName: 'Kay',
    lastName: 'Smith',
    signatureFullName: 'Ada Smith',
  };
  const updateData = vi.fn();
  const view = render(<Step5Terms errors={[]} data={data} updateData={updateData} />);
  expect(screen.getByText(/Your signature must match/)).toBeTruthy();
  view.rerender(
    <Step5Terms
      errors={[]}
      data={{ ...data, signatureFullName: ' ADA KAY smith ' }}
      updateData={updateData}
    />,
  );
  expect(screen.queryByText(/Your signature must match/)).toBeNull();
});

const openDocument = vi.hoisted(() => vi.fn());
vi.mock('../../../shared/LegalDocumentViewer', () => ({
  useLegalDocumentViewer: () => ({ openDocument, loadingSlug: null }),
  LegalDocumentDialog: () => null,
}));

function review(initial: Partial<ApplicationData>) {
  const updates = vi.fn();
  function Application() {
    const [data, setData] = useState<ApplicationData>({ ...INITIAL_DATA, ...initial });
    const updateData: StepProps['updateData'] = (field, value) => {
      updates(field, value);
      setData((previous) => ({ ...previous, [field]: value }));
    };
    return <Step5Terms errors={[]} data={data} updateData={updateData} />;
  }
  render(<Application />);
  return updates;
}

it('masks the passport number and lets applicants check contact, work and advice summaries', () => {
  review({
    firstName: 'Kai',
    lastName: 'Example',
    preferredName: 'K',
    idType: 'passport',
    idNumber: 'TEST1234567',
    isSATaxResident: false,
    dateOfBirth: '1991-02-10',
    maritalRegime: 'In Community of Property',
    spouseFirstName: 'Sam',
    spouseLastName: 'Example',
    emailAddress: 'kai@example.test',
    preferredContactMethod: 'SMS',
    bestTimeToContact: 'No preference',
    employmentStatus: 'self-employed',
    selfEmployedIndustry: 'Education',
    grossMonthlyIncome: 'Prefer not to say',
    monthlyExpensesEstimate: 'Under R10,000',
    accountReasons: ['Estate Planning', 'Tax Planning'],
    urgency: 'within_3_months',
    existingProducts: ['Unit Trust', 'Life Insurance'],
  });
  expect(screen.getByText('TEST...567')).toBeTruthy();
  expect(screen.queryByText('TEST1234567')).toBeNull();
  expect(screen.getByText('Sam Example')).toBeTruthy();
  const expand = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  expand('Personal Information');
  expect(screen.queryByText('TEST...567')).toBeNull();
  expand('Contact Information');
  expect(screen.getByText('kai@example.test')).toBeTruthy();
  expand('Employment & Financial');
  expect(screen.getByText('Self employed')).toBeTruthy();
  expect(screen.getByText('Education')).toBeTruthy();
  expand('Services & Interests');
  expect(screen.getByText('Estate Planning, Tax Planning')).toBeTruthy();
  expect(screen.getByText('Within 3 months')).toBeTruthy();
  expect(screen.getByText('Unit Trust, Life Insurance')).toBeTruthy();
});

it('keeps consent choices independent and opens disclosure documents without accepting them', () => {
  const updates = review({ firstName: 'Kai', lastName: 'Example' });
  fireEvent.click(screen.getByRole('button', { name: 'Privacy Policy' }));
  expect(openDocument).toHaveBeenCalledWith('privacy-notice');
  expect(updates).not.toHaveBeenCalled();
  for (const [name, field] of [
    ['Terms and Conditions', 'termsAccepted'],
    ['POPIA Consent', 'popiaConsent'],
    ['Disclosure Acknowledgment', 'disclosureAcknowledged'],
    ['FAIS Disclosure', 'faisAcknowledged'],
    ['Electronic Communication Consent', 'electronicCommunicationConsent'],
    ['marketing communications', 'communicationConsent'],
  ]) {
    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(name) }));
    expect(updates).toHaveBeenLastCalledWith(field, true);
  }
  fireEvent.click(screen.getByRole('checkbox', { name: /marketing communications/ }));
  expect(updates).toHaveBeenLastCalledWith('communicationConsent', false);
  expect(
    screen
      .getByRole('checkbox', { name: /Electronic Communication Consent/ })
      .getAttribute('aria-checked'),
  ).toBe('true');
  enter('Kai Example', 'Kai Example');
  expect(updates).toHaveBeenLastCalledWith('signatureFullName', 'Kai Example');
});
