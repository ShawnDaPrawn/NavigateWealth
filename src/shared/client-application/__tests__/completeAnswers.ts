/** The finished application of a made-up client, as the form stores it. */
export const completeAnswers = {
  title: 'Mr',
  firstName: 'John',
  middleName: '',
  lastName: 'Doe',
  dateOfBirth: '1990-01-01',
  gender: 'Male',
  nationality: 'South African',
  idType: 'sa_id' as const,
  idNumber: '9001015800087',
  maritalStatus: 'Single',
  maritalRegime: '',
  emailAddress: 'john@example.test',
  cellphoneNumber: '+27821234567',
  residentialAddressLine1: '1 Main Road',
  residentialCity: 'Cape Town',
  residentialProvince: 'Western Cape',
  residentialPostalCode: '8001',
  residentialCountry: 'South Africa',
  employmentStatus: 'employed',
  jobTitle: 'Engineer',
  employerName: 'Made-up Works',
  industry: 'Technology',
  accountReasons: ['Investment Management'],
  urgency: 'within_1_month',
  termsAccepted: true,
  popiaConsent: true,
  disclosureAcknowledged: true,
  faisAcknowledged: true,
  signatureFullName: 'John Doe',
};

/** The same client, stopped after the first pages: nothing answered from `step` on. */
export function answersUntil(step: 1 | 2 | 3 | 4 | 5) {
  const firstOfStep = [
    'title',
    'emailAddress',
    'employmentStatus',
    'accountReasons',
    'termsAccepted',
  ];
  const fields = Object.entries(completeAnswers);
  return Object.fromEntries(
    fields.slice(
      0,
      fields.findIndex(([field]) => field === firstOfStep[step - 1]),
    ),
  );
}
