import { beforeEach, describe, expect, it } from 'vitest';
import { REPORT_SOURCES } from '../../../../components/admin/modules/reporting/reportSources.ts';
import { get, read } from './helpers/reporting-contract.ts';
import { exportSizes, fixtureId, serveExport } from './helpers/reporting-export-fixture.ts';
import { profile, security, auditBook, auditGuards } from './helpers/reporting-audits.ts';

const path = '/clients/lifecycle-audit';
const ids = (rows: Record<string, unknown>[]) => rows.map((r) => r['User ID']);

beforeEach(() => {
  read.mockReset();
});

describe('client lifecycle audit spreadsheet', () => {
  auditGuards(path);

  it.each(exportSizes)('keeps every one of %i matched IDs exactly once', async (size) => {
    const calls = serveExport([
      ...auditBook(size),
      { key: 'user_profile:extra:personalXinfo', value: null },
      { key: 'userXprofile:irrelevant:personal_info', value: {} },
      { key: 'security-other:ignored', value: { deleted: true } },
    ]);
    const response = await get(path);
    expect(response.status).toBe(200);
    const { rows, count } = await response.json();
    expect(count).toBe(size);
    expect(ids(rows)).toEqual(Array.from({ length: size }, (_, i) => fixtureId(i)));
    for (const prefix of ['user_profile:', 'security:']) {
      const pages = calls.filter((p) => p.prefix === prefix);
      expect(pages).toHaveLength(Math.max(1, Math.ceil(size / 1000)));
      for (const page of pages) {
        if (prefix === 'user_profile:')
          expect(page.projection.split(',')).toEqual([
            'key',
            'firstName:value->firstName',
            'lastName:value->lastName',
            'email:value->email',
            'accountStatus:value->accountStatus',
            'createdAt:value->createdAt',
            'created_at:value->created_at',
          ]);
        else expect(page.projection).toBe('key,deleted:value->deleted,suspended:value->suspended');
      }
    }
    for (const i of [0, 999, 1000, 1999, 2000, size - 1]) {
      if (i < 0 || i >= size) continue;
      expect(Object.keys(rows[i])).toEqual(REPORT_SOURCES['lifecycle-audit'].columns);
      expect(rows[i]).toMatchObject({
        'Client Name': 'Test ' + i,
        'Issue Type': 'Consistent',
        Severity: 'None',
        'Derived Status': 'Active',
      });
    }
  });

  it('joins across page boundaries and lists both missing counterparts without false positives', async () => {
    const records = auditBook(1001).filter((r) => r.key !== 'security:' + fixtureId(1000));
    records.push(security('000-orphan', { suspended: true }));
    records.find((r) => r.key === 'security:' + fixtureId(999))!.value = {
      deleted: true,
      suspended: true,
    };
    const calls = serveExport(records);
    const { rows, count } = await (await get(path)).json();
    expect(calls.map((c) => c.keys.length)).toEqual([1000, 1, 1000, 1]);
    expect(count).toBe(1002);
    expect(ids(rows)).toEqual([
      fixtureId(999),
      fixtureId(1000),
      '000-orphan',
      ...Array.from({ length: 999 }, (_, i) => fixtureId(i)),
    ]);
    expect(rows[0]).toMatchObject({
      'Issue Type': 'Status Mismatch',
      Severity: 'Critical',
      'Derived Status': 'Closed',
      'Security Deleted': 'Yes',
    });
    expect(rows[1]).toMatchObject({
      'Issue Type': 'Missing Security',
      Severity: 'High',
      'Security Deleted': 'N/A',
      'Security Suspended': 'N/A',
    });
    expect(rows[2]).toMatchObject({
      'Issue Type': 'Orphaned Security',
      Severity: 'Medium',
      'Profile Account Status': 'N/A',
      'Derived Status': 'Suspended',
    });
  });

  it('preserves case handling, complete IDs, severity order and sparse records', async () => {
    const createdAt = '2026-04-01T12:00:00Z';
    serveExport(
      [
        profile('a:sub', {
          accountStatus: 'CLOSED',
          created_at: createdAt,
          firstName: 'Pat',
          lastName: 'Example',
          email: 'test@example.invalid',
        }),
        security('a:sub', { deleted: true }),
        profile('b', { accountStatus: 'closed' }),
        security('b', {}),
        profile('c', { accountStatus: 'suspended' }),
        security('c', {}),
        profile('d', null),
        security('d', null),
        profile('e', { accountStatus: 'active' }),
        security('e', { suspended: true }),
      ],
      { cap: 2 },
    );
    const { rows } = await (await get(path)).json();
    expect(ids(rows)).toEqual(['b', 'e', 'c', 'a:sub', 'd']);
    expect(rows.map((r: Record<string, unknown>) => r.Severity)).toEqual([
      'High',
      'High',
      'Medium',
      'None',
      'None',
    ]);
    expect(rows[0].Details).toContain('security.deleted=false');
    expect(rows[1]['Derived Status']).toBe('Suspended');
    expect(rows[2].Details).toContain('security.suspended=false');
    expect(rows[3]).toEqual({
      'User ID': 'a:sub',
      'Client Name': 'Pat Example',
      Email: 'test@example.invalid',
      'Profile Account Status': 'CLOSED',
      'Security Deleted': 'Yes',
      'Security Suspended': 'No',
      'Derived Status': 'Closed',
      'Issue Type': 'Consistent',
      Severity: 'None',
      Details: 'Profile and security entries are aligned',
      'Recommended Action': 'No action required',
      'Profile Created': new Date(createdAt).toLocaleDateString('en-ZA'),
    });
    expect(rows[4]).toMatchObject({
      'Issue Type': 'Consistent',
      'Security Deleted': 'No',
      'Profile Created': '',
    });
  });

  it('reports orphaned flags even if the entire profile side is empty', async () => {
    serveExport([security('unmatched', { deleted: true })]);
    const { rows } = await (await get(path)).json();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ 'User ID': 'unmatched', 'Issue Type': 'Orphaned Security' });
  });
});
