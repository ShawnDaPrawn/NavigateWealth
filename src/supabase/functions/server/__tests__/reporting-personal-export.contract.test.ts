import { beforeEach, describe, expect, it } from 'vitest';
import { REPORT_SOURCES } from '../../../../components/admin/modules/reporting/reportSources.ts';
import { get, read, result } from './helpers/reporting-contract.ts';
import { exportSizes, fixtureId, serveExport } from './helpers/reporting-export-fixture.ts';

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

beforeEach(() => {
  read.mockReset();
});

describe('personal client spreadsheet', () => {
  it('fills missing contact fields from signup without overwriting later profile edits', async () => {
    const personalInformation = {
      firstName: 'Mira',
      lastName: 'Stone',
      email: 'mira@example.test',
      cellphone: '+27820000001',
    };
    serveExport([
      { key: key(0), value: { personalInformation } },
      {
        key: key(1),
        value: {
          personalInformation,
          firstName: 'Amira',
          email: 'updated@example.test',
          phoneNumber: '0210000000',
        },
      },
    ]);
    const { rows } = await (await get(path)).json();
    expect(rows[0]).toMatchObject({
      'First Name': 'Mira',
      'Last Name': 'Stone',
      Email: personalInformation.email,
      Phone: personalInformation.cellphone,
    });
    expect(rows[1]).toMatchObject({
      'First Name': 'Amira',
      'Last Name': 'Stone',
      Email: 'updated@example.test',
      Phone: '0210000000',
    });
  });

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
    expect(calls.map((p) => p.cursor)).toEqual([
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
            employers: [{ employerName: 'First', jobTitle: 'Job' }, { employerName: 'Ignored' }],
            familyMembers: [
              null,
              { relationship: 'Child' },
              { relationship: 'Spouse', fullName: 'Second' },
            ],
            identityDocuments: [{ type: 'id', countryOfIssue: 'ZA', isVerified: true }],
            _applicationMeta: {
              isSATaxResident: false,
              servicesRequested: ['A', 'B'],
              popiaConsent: true,
            },
          },
        },
        { key: key(2), value: null },
        { key: key(3), value: { employers: [null], identityDocuments: [null] } },
      ],
      { cap: 1 },
    );
    const response = await get(path);
    const { rows } = await response.json();
    expect(calls).toHaveLength(3);
    expect(rows[2]).toMatchObject({ Employer: '', 'ID Doc Type': '' });
    expect(rows[0]).toMatchObject({
      'User ID': 'alpha:with:colons',
      'First Name': 'A',
      'Last Name': 'B',
      'Gross Monthly Income': 3900,
      Smoker: 'No',
      Employer: 'First',
      'Job Title': 'Job',
      'Spouse Name': 'Second',
      'ID Doc Type': 'id',
      'ID Verified': 'Yes',
      'ID Doc Country': 'ZA',
      'SA Tax Resident': 'No',
      'Services Requested': 'A; B',
      'POPIA Consent': 'Yes',
    });
    expect(rows[1]).toMatchObject({
      'User ID': fixtureId(2),
      'First Name': '',
      'SA Tax Resident': '',
      'Gross Monthly Income': 0,
      'ID Verified': 'No',
    });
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
