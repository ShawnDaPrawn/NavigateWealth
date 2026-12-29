import { beforeEach, describe, expect, it } from 'vitest';
import { REPORT_SOURCES } from '../../../../components/admin/modules/reporting/reportSources.ts';
import { get, read } from './helpers/reporting-contract.ts';
import { exportSizes, fixtureId, serveExport } from './helpers/reporting-export-fixture.ts';
import { profile, security, auditBook, auditGuards } from './helpers/reporting-audits.ts';

const path = '/clients/compliance-audit';

beforeEach(() => {
  read.mockReset();
});

describe('compliance audit spreadsheet', () => {
  auditGuards(path);

  it.each(exportSizes)('joins %i profiles across independent page boundaries', async (size) => {
    const data = auditBook(size);
    // A security-only row shifts the status of the 1,000th profile onto page two.
    data.push(security('000-before', { deleted: true }));
    if (size >= 1000)
      data.find((r) => r.key === 'security:' + fixtureId(999))!.value = { suspended: true };
    const calls = serveExport([
      ...data,
      { key: 'userXprofile:extra:personal_info', value: null },
      { key: 'user_profile:extra:personalXinfo', value: null },
      { key: 'securityX:extra', value: null },
    ]);
    const res = await get(path);
    expect(res.status).toBe(200);
    const { rows, count } = await res.json();
    expect(count).toBe(size);
    expect(rows.map((r: Record<string, unknown>) => r['User ID'])).toEqual(
      Array.from({ length: size }, (_, i) => fixtureId(i)),
    );
    expect(calls.filter((p) => p.prefix === 'user_profile:')).toHaveLength(
      Math.max(1, Math.ceil(size / 1000)),
    );
    expect(calls.filter((p) => p.prefix === 'security:')).toHaveLength(
      Math.ceil((size + 1) / 1000),
    );
    for (const call of calls) {
      if (call.prefix === 'security:')
        expect(call.projection).toBe('key,deleted:value->deleted,suspended:value->suspended');
      else if (call.prefix === 'application:')
        // Of an application only who sent it in, when, and the four consents.
        expect(call.projection).toBe(
          'key,user_id:value->user_id,deprecated:value->deprecated,' +
            'created_at:value->created_at,submitted_at:value->submitted_at,' +
            'popiaConsent:value->application_data->popiaConsent,' +
            'faisAcknowledged:value->application_data->faisAcknowledged,' +
            'electronicCommunicationConsent:value->application_data->electronicCommunicationConsent,' +
            'communicationConsent:value->application_data->communicationConsent',
        );
      else {
        expect(call.projection).toContain('popiaConsent:value->_applicationMeta->popiaConsent');
        expect(call.projection).not.toMatch(
          /bankAccount|userId|_applicationMeta:value|complianceDeclarations(?!->consents)|identityDocuments/,
        );
      }
    }
    for (const i of [0, 998, 999, 1000, 1999, 2000, size - 1]) {
      if (i < 0 || i >= size) continue;
      expect(Object.keys(rows[i])).toEqual(REPORT_SOURCES['compliance-audit'].columns);
      expect(rows[i]).toMatchObject({
        'Client Name': 'Test ' + i,
        'Account Status': i === 999 ? 'Suspended' : 'Active',
        'Compliance Score': '1/4',
      });
    }
  });

  it('preserves the exact consent checks, precedence and profile-only population', async () => {
    const consent = {
      popiaConsent: true,
      faisAcknowledged: true,
      electronicCommunicationConsent: true,
      communicationConsent: true,
    };
    const date = '2026-03-10T13:00:00Z';
    serveExport(
      [
        profile('a:child', {
          firstName: 'A',
          lastName: 'Client',
          email: 'test@example.invalid',
          accountStatus: 'suspended',
          _applicationMeta: consent,
          created_at: date,
        }),
        security('a:child', { deleted: true, suspended: true }),
        profile('b', {
          accountStatus: 'suspended',
          _applicationMeta: { ...consent, faisAcknowledged: 0, communicationConsent: 'true' },
        }),
        profile('c', { accountStatus: 'closed' }),
        security('c', { suspended: true }),
        profile('d', null),
        security('z', { suspended: true }),
      ],
      { cap: 1 },
    );
    const res = await get(path);
    const { rows, count } = await res.json();
    expect(count).toBe(4);
    expect(rows[0]).toEqual({
      'User ID': 'a:child',
      'Client Name': 'A Client',
      Email: 'test@example.invalid',
      'Account Status': 'Closed',
      'POPIA Consent': 'Yes',
      'FAIS Acknowledged': 'Yes',
      'Electronic Comms Consent': 'Yes',
      'Marketing Consent': 'Yes',
      'Compliance Score': '4/4',
      'Non-Compliant Items': 'None',
      'Profile Created': new Date(date).toLocaleDateString('en-ZA'),
    });
    expect(rows[1]).toMatchObject({
      'User ID': 'b',
      'Account Status': 'Suspended',
      'Compliance Score': '2/4',
      'Non-Compliant Items': 'FAIS Acknowledgement; Marketing Consent',
    });
    expect(rows[2]).toMatchObject({ 'User ID': 'c', 'Account Status': 'Closed' });
    expect(rows[3]).toMatchObject({
      'User ID': 'd',
      'Account Status': 'Active',
      'Client Name': 'Unknown',
      'Compliance Score': '0/4',
      'Profile Created': '',
    });
  });
});
