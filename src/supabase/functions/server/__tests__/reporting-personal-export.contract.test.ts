import { beforeEach, describe, expect, it } from 'vitest';
import { REPORT_SOURCES } from '../../../../components/admin/modules/reporting/reportSources.ts';
import { kvStore } from './helpers/contract-harness.ts';
import { get, read, result } from './helpers/reporting-contract.ts';
import {
  exportSizes,
  fixtureId,
  serveExport,
  type PageRead,
} from './helpers/reporting-export-fixture.ts';

const path = '/clients/personal-list';
const key = (i: number) => 'user_profile:' + fixtureId(i) + ':personal_info';
const profiles = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    key: key(i),
    value: {
      firstName: 'Client ' + i,
      userId: 'wrong-id',
      accountType: 'company',
      privateNotes: 'internal',
    },
  })).reverse();

// The applications are read once the profiles are complete.
const ofProfiles = (calls: PageRead[]) => calls.filter((page) => page.prefix === 'user_profile:');

beforeEach(() => {
  read.mockReset();
  kvStore.clear();
});

describe('personal client spreadsheet', () => {
  it.each(exportSizes)('exports all %i personal records in exact key order', async (size) => {
    const calls = serveExport([
      ...profiles(size),
      { key: 'userXprofile:one:personal_info', value: {} },
      { key: 'user_profile:two:personalXinfo', value: {} },
      { key: 'user_profile:three:personal_info:attachment', value: {} },
      { key: 'user_profile:four:banking', value: {} },
    ]);
    const response = await get(path);
    expect(response.status).toBe(200);
    const { count, rows, generatedAt } = await response.json();
    expect(generatedAt).toEqual(expect.any(String));
    expect(count).toBe(size);
    expect(rows.map((row: Record<string, unknown>) => row['User ID'])).toEqual(
      Array.from({ length: size }, (_, i) => fixtureId(i)),
    );
    expect(ofProfiles(calls).map((p) => p.cursor)).toEqual([
      undefined,
      ...(size > 1000 ? [key(999)] : []),
      ...(size > 2000 ? [key(1999)] : []),
    ]);
    expect(calls[0].prefix).toBe('user_profile:');
    expect(calls[0].projection).not.toMatch(/privateNotes|accountType|userId/);
    for (const index of new Set([0, 999, 1000, 1999, 2000, size - 1])) {
      if (index < 0 || index >= size) continue;
      expect(rows[index]['First Name']).toBe('Client ' + index);
      expect(Object.keys(rows[index])).toEqual(REPORT_SOURCES['personal-clients'].columns);
    }
  });

  it('continues after a smaller service cap and keeps embedded colons and nested values', async () => {
    const calls = serveExport(
      [
        {
          key: 'user_profile:alpha:with:colons:personal_info',
          value: {
            firstName: 'A',
            lastName: 'B',
            grossMonthlyIncome: 3900,
            smokerStatus: false,
            formerSmoker: false,
            hasChronicConditions: false,
            employers: [{ employerName: 'First', jobTitle: 'Job' }, { employerName: 'Ignored' }],
            familyMembers: [
              null,
              { relationship: 'Child' },
              { relationship: 'Spouse', fullName: 'Second' },
            ],
            identityDocuments: [{ type: 'national-id', countryOfIssue: 'ZA', isVerified: true }],
            _applicationMeta: {
              isSATaxResident: false,
              servicesRequested: ['A', 'B'],
              existingProducts: 'Life cover (1, 2);Medical aid',
              popiaConsent: true,
            },
          },
        },
        { key: key(2), value: null },
        {
          key: key(3),
          value: {
            employers: [null],
            identityDocuments: [null],
            netIncome: 2100,
            // By itself this was stored for everybody whose application was approved.
            smokerStatus: false,
          },
        },
      ],
      { cap: 1 },
    );
    const response = await get(path);
    const { rows } = await response.json();
    expect(ofProfiles(calls)).toHaveLength(3);
    // The client's own entry of an income has another name.
    expect(rows[2]).toMatchObject({
      Employer: '',
      'ID Doc Type': '',
      'Net Monthly Income': 2100,
      Smoker: '',
      'Has Chronic Conditions': '',
    });
    expect(rows[0]).toMatchObject({
      'User ID': 'alpha:with:colons',
      'First Name': 'A',
      'Last Name': 'B',
      'Gross Monthly Income': 3900,
      Smoker: 'No',
      'Has Chronic Conditions': 'No',
      Employer: 'First',
      'Job Title': 'Job',
      'Spouse Name': 'Second',
      'ID Doc Type': 'Identity',
      'ID Verified': 'Yes',
      'ID Doc Country': 'ZA',
      'SA Tax Resident': 'No',
      'Services Requested': 'A; B',
      'Existing Products': 'Life cover (1, 2); Medical aid',
      'POPIA Consent': 'Yes',
    });
    expect(rows[1]).toMatchObject({
      'User ID': fixtureId(2),
      'First Name': '',
      'SA Tax Resident': '',
      'Gross Monthly Income': '',
      'ID Verified': 'No',
    });
  });

  it('writes the answers in words, and finds the spouse the profile editors stored', async () => {
    const answers = {
      gender: 'male',
      maritalStatus: 'married',
      maritalRegime: 'out_community_accrual',
      preferredContactMethod: 'phone',
      residentialProvince: 'kwazulu-natal',
      employmentStatus: 'contract',
      familyMembers: [
        { relationship: 'child', fullName: 'First' },
        { relationship: 'spouse', fullName: 'Second' },
      ],
    };
    serveExport([{ key: key(1), value: answers }]);
    const { rows } = await (await get(path)).json();
    expect(rows[0]).toMatchObject({
      Gender: 'Male',
      'Marital Status': 'Married',
      'Marital Regime': 'Out of Community of Property (with accrual)',
      'Preferred Contact Method': 'Phone',
      Province: 'KwaZulu-Natal',
      'Employment Status': 'Contract Worker',
      'Spouse Name': 'Second',
    });
  });

  it('fills in what a person gave at sign-up, until their profile has its own answer', async () => {
    const personalInformation = {
      title: 'Ms',
      firstName: 'Signup',
      lastName: 'Person',
      dateOfBirth: '1990-02-03',
      nationality: 'South African',
      taxNumber: '000',
      email: 'signup@example.invalid',
      cellphone: '0000000000',
      privateNotes: 'internal',
    };
    serveExport([
      { key: key(1), value: { personalInformation } },
      { key: key(2), value: { personalInformation, firstName: 'Edited', surname: 'Later' } },
    ]);
    const { rows } = await (await get(path)).json();
    expect(rows[0]).toMatchObject({
      Title: 'Ms',
      'First Name': 'Signup',
      'Last Name': 'Person',
      'Date of Birth': '1990-02-03',
      Nationality: 'South African',
      'Tax Number': '000',
      Email: 'signup@example.invalid',
      Phone: '0000000000',
    });
    expect(rows[1]).toMatchObject({ 'First Name': 'Edited', 'Last Name': 'Later' });
    expect(JSON.stringify(rows)).not.toContain('internal');
  });

  it('fills in what an import left on an application that still waits', async () => {
    const waiting = { applicationId: 'app-1', applicationStatus: 'submitted' };
    serveExport([
      { key: key(1), value: { ...waiting, personalInformation: { firstName: 'Sam' } } },
      { key: key(2), value: { ...waiting, firstName: 'Somebody else' } },
    ]);
    kvStore.set('application:app-1', {
      user_id: fixtureId(1),
      status: 'submitted',
      application_data: {
        idType: 'sa_id',
        idNumber: '0101015000082',
        residentialAddressLine1: '1 Oak Road',
        employmentStatus: 'employed',
        jobTitle: 'Buyer',
      },
    });
    const { rows } = await (await get(path)).json();
    expect(rows[0]).toMatchObject({
      'First Name': 'Sam',
      'ID Number': '0101015000082',
      'Address Line 1': '1 Oak Road',
      'Job Title': 'Buyer',
    });
    expect(rows[1]).toMatchObject({ 'First Name': 'Somebody else', 'ID Number': '' });
  });

  it('denies a non-admin before building a query', async () => {
    expect((await get(path, 'client')).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ['read error', () => Response.json({ message: 'database detail' }, { status: 400 })],
    ['count missing', () => Response.json([])],
    ['count changed', () => result(0)],
    ['missing rows', () => result(1, [])],
    ['cursor repeated', () => result(1, [{ key: key(999) }])],
    ['neighbouring key', () => result(1, [{ key: 'userXprofile:x:personal_info' }])],
    ['wrong suffix', () => result(1, [{ key: 'user_profile:x:private' }])],
    ['more rows than counted', () => result(1, [{ key: key(1000) }, { key: key(1001) }])],
  ] as const)('fails the whole response when the second page is invalid (%s)', async (_, reply) => {
    const calls = serveExport(profiles(1001), {
      intercept: (_, i) => (i === 1 ? reply() : undefined),
    });
    const response = await get(path);
    expect(calls).toHaveLength(2);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toMatch(/database detail|"rows":|Client 0/);
  });
});
