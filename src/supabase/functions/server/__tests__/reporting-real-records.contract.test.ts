/**
 * The spreadsheets of Reporting, read from records as the app writes them.
 *
 * Every person here signed up, sent an application in, was approved, was
 * imported or signed in for the first time with the values that code stores
 * (`auth-signup.ts`, `admin-client-onboarding-service.ts`,
 * `client-applications-service.ts`, `application-utils.ts`,
 * `FirstLoginTermsGate.tsx`). Three of these reports once looked for a name, a
 * consent and a date where nobody writes them. Their tests passed, because the
 * records in the tests had been made up in that same shape.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { get, read } from './helpers/reporting-contract.ts';
import { serveExport } from './helpers/reporting-export-fixture.ts';
import { clientApplicationsService } from '../client-applications-service.ts';
import { buildClientProfileFromApplication } from '../application-utils.ts';
import { mergeProfileOnApproval } from '../profile-application-sync.ts';
import type { ApplicationData } from '../types.ts';
import { completeAnswers } from '../../../../shared/client-application/__tests__/completeAnswers.ts';

type Fields = Record<string, unknown>;
const JOINED = '2026-03-02T09:00:00.000Z';
const APPLIED = '2026-03-04T22:30:00.000Z'; // 5 March in South Africa
const NOW = '2026-03-12T08:00:00.000Z';

const profileKey = (id: string) => `user_profile:${id}:personal_info`;
const stored = (key: string) => kvStore.get(key) as Fields;

/** What the sign-up stores about a person. */
function signUp(id: string, firstName: string, lastName: string, more: Fields = {}) {
  kvStore.set(profileKey(id), {
    profileType: 'personal',
    userId: id,
    role: 'client',
    accountType: 'personal',
    accountStatus: 'no_application',
    applicationStatus: 'draft',
    adviserAssigned: false,
    personalInformation: {
      title: '',
      firstName,
      lastName,
      email: `${id}@example.test`,
      cellphone: '+27820000000',
      grossIncome: 0,
      netIncome: 0,
      identityDocuments: [],
    },
    metadata: { createdAt: JOINED, updatedAt: JOINED, deletedAt: null },
    ...more,
  });
}

/** That person fills in the whole application, and has not sent it in yet. */
async function begin(id: string, answers: Fields = {}): Promise<string> {
  const { firstName, lastName, email } = stored(profileKey(id)).personalInformation as Record<
    string,
    string
  >;
  const applicationId = String((await clientApplicationsService.create(id)).id);
  const filledIn = {
    ...completeAnswers,
    firstName,
    lastName,
    emailAddress: email,
    signatureFullName: `${firstName} ${lastName}`,
    electronicCommunicationConsent: true,
    communicationConsent: false,
    ...answers,
  };
  await clientApplicationsService.saveProgress(applicationId, filledIn, id);
  return applicationId;
}

const sendIn = (id: string, applicationId: string) =>
  clientApplicationsService.submit(applicationId, { type: 'client', userId: id, timestamp: NOW });

async function apply(id: string, answers: Fields = {}): Promise<string> {
  const applicationId = await begin(id, answers);
  await sendIn(id, applicationId);
  return applicationId;
}

/** What an approval makes of the profile and the application. */
function approve(id: string, applicationId: string) {
  const application = stored(`application:${applicationId}`);
  const answers = application.application_data as ApplicationData;
  kvStore.set(profileKey(id), {
    ...mergeProfileOnApproval(
      stored(profileKey(id)),
      buildClientProfileFromApplication(answers),
      true,
    ),
    accountStatus: 'approved',
    applicationStatus: 'approved',
  });
  kvStore.set(`application:${applicationId}`, {
    ...application,
    status: 'approved',
    reviewed_at: NOW,
  });
}

/** Serve what is stored to the reports, and read one of them. */
async function report(path: string): Promise<Fields[]> {
  serveExport([...kvStore].map(([key, value]) => ({ key, value: value as Fields })));
  const response = await get(path);
  expect(response.status).toBe(200);
  return (await response.json()).rows;
}
const rowOf = (rows: Fields[], id: string) => rows.find((row) => row['User ID'] === id);

beforeEach(() => {
  read.mockReset();
  kvStore.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(APPLIED) });
});
afterEach(() => vi.useRealTimers());

describe('the applications pipeline', () => {
  it('names the applicant, says what they asked for and counts from the day they sent it in', async () => {
    signUp('anna', 'Anna', 'Example');
    vi.setSystemTime(new Date(JOINED));
    const applicationId = await begin('anna', {
      accountReasons: ['Medical Aid', 'Other'],
      otherReason: 'A will for my mother',
    });
    vi.setSystemTime(new Date(APPLIED));
    await sendIn('anna', applicationId);
    vi.setSystemTime(new Date(NOW));

    const [row] = await report('/clients/applications-pipeline');
    expect(row).toEqual({
      'Application ID': applicationId,
      'Applicant Name': 'Anna Example',
      Email: 'anna@example.test',
      Phone: '+27821234567',
      Status: 'Pending review',
      'Services Requested': 'Medical Aid; Other: A will for my mother',
      Urgency: 'Within 1 month',
      'Submitted Date': '2026/03/05',
      'Last Updated': '2026/03/05',
      'Days Since Submission': 7,
    });
  });

  it('gives no day of sending in, and no count, for an application that was never sent in', async () => {
    signUp('ben', 'Ben', 'Draft');
    await begin('ben');
    vi.setSystemTime(new Date(NOW));

    const [row] = await report('/clients/applications-pipeline');
    expect(row).toMatchObject({
      'Applicant Name': 'Ben Draft',
      Status: 'In progress',
      'Submitted Date': '',
      'Days Since Submission': '',
    });
  });

  it('lists an application once, and none that was set aside with a closed account', async () => {
    signUp('cara', 'Cara', 'Listed');
    signUp('dumi', 'Dumi', 'Closed');
    const listed = `application:${await apply('cara')}`;
    const aside = `application:${await apply('dumi')}`;
    // A page of the older form, and an application set aside when the account was closed.
    kvStore.set(`${listed}:step_1`, { stepNumber: 1, data: { firstName: 'Cara' } });
    kvStore.set(aside, { ...stored(aside), deprecated: true });

    const rows = await report('/clients/applications-pipeline');
    expect(rows.map((row) => row['Applicant Name'])).toEqual(['Cara Listed']);
  });

  it('takes the chosen days from the day of sending in, as the Applications page does', async () => {
    signUp('elsa', 'Elsa', 'Late');
    vi.setSystemTime(new Date(JOINED));
    const applicationId = await begin('elsa');
    vi.setSystemTime(new Date(APPLIED));
    await sendIn('elsa', applicationId);

    const days = '/clients/applications-pipeline?startDate=2026-03-0';
    expect(await report(`${days}5&endDate=2026-03-05`)).toHaveLength(1);
    // The day on which they only began.
    expect(await report(`${days}2&endDate=2026-03-02`)).toHaveLength(0);
  });
});

describe('the consent audit', () => {
  const consents = (row?: Fields) => [
    row?.['POPIA Consent'],
    row?.['FAIS Acknowledged'],
    row?.['Electronic Comms Consent'],
    row?.['Marketing Consent'],
  ];

  it('counts what somebody agreed to on the application that waits, and names them', async () => {
    signUp('anna', 'Anna', 'Example');
    await apply('anna');

    const [row] = await report('/clients/compliance-audit');
    expect(row).toEqual({
      'User ID': 'anna',
      'Client Name': 'Anna Example',
      Email: 'anna@example.test',
      'Account Status': 'Active',
      'POPIA Consent': 'Yes',
      'FAIS Acknowledged': 'Yes',
      'Electronic Comms Consent': 'Yes',
      'Marketing Consent': 'No',
      'Compliance Score': '3/4',
      'Non-Compliant Items': 'Marketing Consent',
      'Profile Created': '2026/03/02',
    });
  });

  it('counts it after the approval, also where the approval did not copy the answers', async () => {
    for (const id of ['new', 'old']) {
      signUp(id, 'Ben', 'Approved');
      approve(id, await apply(id, { communicationConsent: true }));
    }
    const { _applicationMeta: _copied, ...before } = stored(profileKey('old'));
    kvStore.set(profileKey('old'), before);

    const rows = await report('/clients/compliance-audit');
    expect(consents(rowOf(rows, 'new'))).toEqual(['Yes', 'Yes', 'Yes', 'Yes']);
    expect(consents(rowOf(rows, 'old'))).toEqual(['Yes', 'Yes', 'Yes', 'Yes']);
  });

  it('counts what an imported client agreed to at the first sign-in', async () => {
    signUp('imported', 'Cara', 'Imported', {
      _termsConsent: {
        termsAccepted: true,
        popiaConsent: true,
        faisAcknowledged: true,
        disclosureAcknowledged: true,
        acceptedAt: APPLIED,
        acceptedVersion: '1.0',
      },
    });
    const rows = await report('/clients/compliance-audit');
    expect(consents(rows[0])).toEqual(['Yes', 'Yes', 'No', 'No']);
  });

  it('lets the answer a client gave in the profile stand before all others', async () => {
    signUp('elsa', 'Elsa', 'Changed');
    approve('elsa', await apply('elsa', { communicationConsent: true }));
    const answer = (status: string) => ({ status, recordedAt: NOW });
    kvStore.set(profileKey('elsa'), {
      ...stored(profileKey('elsa')),
      complianceDeclarations: {
        version: 1,
        consents: {
          dataProcessing: answer(''),
          providerSharing: answer('granted'),
          electronicDelivery: answer('declined'),
          marketing: answer('declined'),
        },
      },
    });
    const rows = await report('/clients/compliance-audit');
    expect(consents(rows[0])).toEqual(['Yes', 'Yes', 'No', 'No']);
  });

  it('takes a tick on an application that was not sent in for no consent', async () => {
    signUp('fikile', 'Fikile', 'Begun');
    await begin('fikile', { communicationConsent: true });
    const rows = await report('/clients/compliance-audit');
    expect(consents(rows[0])).toEqual(['No', 'No', 'No', 'No']);
  });
});

describe('the lifecycle audit', () => {
  it('finds nothing wrong with clients who never had a sign-in record, and names them', async () => {
    signUp('anna', 'Anna', 'Example');
    await apply('anna');

    expect(await report('/clients/lifecycle-audit')).toEqual([
      {
        'User ID': 'anna',
        'Client Name': 'Anna Example',
        Email: 'anna@example.test',
        'Profile Account Status': 'Pending review',
        'Security Deleted': 'No',
        'Security Suspended': 'No',
        'Derived Status': 'Active',
        'Issue Type': 'Consistent',
        Severity: 'None',
        Details: 'The profile and the sign-in account agree.',
        'Recommended Action': 'Nothing to do.',
        'Profile Created': '2026/03/02',
      },
    ]);
  });

  it('takes a colleague for no client without a profile', async () => {
    kvStore.set('personnel:profile:sanele', { id: 'sanele', firstName: 'Sanele' });
    kvStore.set('security:sanele', { sessionsValidFrom: JOINED });
    kvStore.set('security:nobody', { twoFactorEnabled: true });

    const rows = await report('/clients/lifecycle-audit');
    expect(rows.map((row) => [row['User ID'], row['Issue Type']])).toEqual([
      ['nobody', 'Orphaned Security'],
    ]);
  });
});

describe('the list of personal clients', () => {
  it('shows what an applicant asked for and agreed to, in the words of the form', async () => {
    signUp('anna', 'Anna', 'Example');
    await apply('anna', {
      isSATaxResident: true,
      numberOfDependants: '2',
      existingProducts: ['Medical Aid', 'Unit Trust'],
      financialGoals: 'Retire at 60',
      bestTimeToContact: 'Morning',
      whatsappNumber: '+27820000001',
    });

    const [row] = await report('/clients/personal-list');
    expect(row).toMatchObject({
      'First Name': 'Anna',
      'SA Tax Resident': 'Yes',
      'Number of Dependants': '2',
      'Services Requested': 'Investment Management',
      Urgency: 'Within 1 month',
      'Existing Products': 'Medical Aid; Unit Trust',
      'Financial Goals': 'Retire at 60',
      'Best Time to Contact': 'Morning',
      'WhatsApp Number': '+27820000001',
      'POPIA Consent': 'Yes',
      'FAIS Acknowledged': 'Yes',
      'Electronic Comms Consent': 'Yes',
      'Marketing Consent': 'No',
      'ID Doc Type': 'Identity',
    });
  });

  it('leaves an income blank that nobody gave, instead of calling it nothing', async () => {
    signUp('ben', 'Ben', 'Example');
    approve('ben', await apply('ben'));

    const [row] = await report('/clients/personal-list');
    expect(row).toMatchObject({
      'Gross Monthly Income': '',
      'Net Monthly Income': '',
      'Gross Annual Income': '',
      'Net Annual Income': '',
    });
  });

  it("keeps the approval's reading before the application's, and the client's own answer before both", async () => {
    signUp('elsa', 'Elsa', 'Changed');
    approve('elsa', await apply('elsa', { communicationConsent: true, urgency: 'exploring' }));
    const profile = stored(profileKey('elsa'));
    kvStore.set(profileKey('elsa'), {
      ...profile,
      _applicationMeta: { ...(profile._applicationMeta as Fields), urgency: 'immediately' },
      complianceDeclarations: { consents: { marketing: { status: 'declined', recordedAt: NOW } } },
    });
    const [row] = await report('/clients/personal-list');
    expect(row).toMatchObject({ Urgency: 'Immediately', 'Marketing Consent': 'No' });
  });
});
