import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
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
