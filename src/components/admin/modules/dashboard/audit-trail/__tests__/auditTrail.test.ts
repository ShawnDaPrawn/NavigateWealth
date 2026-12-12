import { describe, expect, it } from 'vitest';
import {
  actorLabel,
  actorLines,
  auditEntriesToCsv,
  cleanDate,
  metadataRows,
  periodRange,
  roleLabel,
  shortId,
} from '../auditTrail';
import type { AdminAuditEntry } from '../../types';

const entry = (over: Partial<AdminAuditEntry> = {}): AdminAuditEntry => ({
  id: 'a1',
  timestamp: '2026-11-13T10:00:00.000Z',
  actorId: '237f11af-71d5-4c74-80c1-ff7bd78eb03f',
  actorType: 'staff',
  actorRole: 'super_admin',
  actorName: 'Thandi Mokoena',
  category: 'security',
  action: 'account_suspended',
  summary: 'Account suspended',
  severity: 'warning',
  ...over,
});

describe('who an entry names', () => {
  it('names the person, with their role under it', () => {
    expect(actorLines(entry())).toEqual({ primary: 'Thandi Mokoena', secondary: 'Super admin' });
    expect(actorLabel(entry())).toBe('Thandi Mokoena');
  });

  it('says so when an older entry recorded no person', () => {
    const legacy = entry({ actorId: 'system', actorRole: 'admin', actorName: undefined });
    expect(actorLines(legacy)).toEqual({ primary: 'Admin', secondary: 'Name not recorded' });
    expect(actorLabel(legacy)).toBe('Admin (Name not recorded)');
  });

  it('tells a connected agent and a scheduled job from a person', () => {
    expect(
      actorLines(
        entry({
          actorId: 'connection:822cf81d-f9ba-4d7e-9a11-000000000000',
          actorType: 'service',
          actorRole: 'service',
          actorName: undefined,
        }),
      ),
    ).toEqual({ primary: 'Connected agent', secondary: 'connection 822cf81d' });
    expect(
      actorLines(
        entry({
          actorId: 'compliance-automation',
          actorType: 'system',
          actorRole: 'system',
          actorName: undefined,
        }),
      ),
    ).toEqual({ primary: 'Scheduled job', secondary: 'Compliance automation' });
  });

  it('labels a role it has no name for from the role itself', () => {
    expect(roleLabel('practice_manager')).toBe('Practice manager');
  });

  it('shortens long ids and leaves short ones alone', () => {
    expect(shortId('0ec8ed39-aaaa-bbbb-cccc-000000000000')).toBe('0ec8ed39');
    expect(shortId('website-disclaimer')).toBe('website-');
    expect(shortId('u1')).toBe('u1');
  });
});

describe('the period filter', () => {
  // Local time, so the assertions hold in any time zone.
  const now = new Date(2026, 11, 11, 15, 30);
  const localMidnight = (y: number, m: number, d: number) => new Date(y, m, d).toISOString();

  it('has no bounds for all time', () => {
    expect(periodRange('all', '', '', now)).toEqual({});
  });

  it('starts today at midnight', () => {
    expect(periodRange('today', '', '', now)).toEqual({ from: localMidnight(2026, 11, 11) });
  });

  it('counts today as one of the last 7, 30 and 90 days', () => {
    expect(periodRange('7d', '', '', now)).toEqual({ from: localMidnight(2026, 11, 5) });
    expect(periodRange('30d', '', '', now)).toEqual({ from: localMidnight(2026, 10, 12) });
    expect(periodRange('90d', '', '', now)).toEqual({ from: localMidnight(2026, 8, 13) });
  });

  it('includes the whole of the custom "to" day', () => {
    expect(periodRange('custom', '2026-11-01', '2026-11-14', now)).toEqual({
      from: localMidnight(2026, 10, 1),
      to: localMidnight(2026, 10, 15),
    });
    expect(periodRange('custom', '', '2026-11-14', now)).toEqual({
      to: localMidnight(2026, 10, 15),
    });
    expect(periodRange('custom', '', '', now)).toEqual({});
  });

  it('ignores custom dates under another period', () => {
    expect(periodRange('today', '2026-01-01', '2026-01-02', now)).toEqual({
      from: localMidnight(2026, 11, 11),
    });
  });

  it('accepts only a real yyyy-MM-dd date from the address', () => {
    expect(cleanDate('2026-11-14')).toBe('2026-11-14');
    expect(cleanDate('14/11/2026')).toBe('');
    expect(cleanDate('2026-13-45')).toBe('');
    expect(cleanDate(null)).toBe('');
  });
});

describe("an entry's details", () => {
  it('turns metadata into labelled values and drops empty ones', () => {
    expect(
      metadataRows({
        notifySubscribers: true,
        notificationRecipientCount: 187,
        deletedIds: ['a', 'b'],
        reason: '',
        nothing: null,
        nested: { a: 1 },
      }),
    ).toEqual([
      { label: 'Notify subscribers', value: 'Yes' },
      { label: 'Notification recipient count', value: '187' },
      { label: 'Deleted ids', value: 'a, b' },
      { label: 'Nested', value: '{\n  "a": 1\n}' },
    ]);
    expect(metadataRows(undefined)).toEqual([]);
  });
});

describe('the export', () => {
  it('writes who, when and what, quoting every cell', () => {
    const csv = auditEntriesToCsv([
      entry({
        summary: 'Suspended "an" account, at last',
        entityType: 'user',
        entityId: 'u1',
        requestId: 'req-12345678',
      }),
    ]);
    const [header, row] = csv.split('\n');
    expect(header).toBe(
      '"Date","Time","Timestamp (UTC)","Person","Role","Category","Severity","Summary","Action","Record type","Record ID","Request ID"',
    );
    expect(row).toContain(
      '"2026-11-13T10:00:00.000Z","Thandi Mokoena","Super admin","Security","Warning"',
    );
    expect(row).toContain(
      '"Suspended ""an"" account, at last","account_suspended","user","u1","req-12345678"',
    );
  });

  it('stops a spreadsheet running a summary as a formula', () => {
    const csv = auditEntriesToCsv([
      entry({ summary: '=HYPERLINK("http://x","Article published")' }),
    ]);
    expect(csv.split('\n')[1]).toContain('"\'=HYPERLINK(""http://x"",""Article published"")"');
  });

  it('exports an entry with a broken timestamp instead of failing', () => {
    const csv = auditEntriesToCsv([entry({ timestamp: 'not-a-date' })]);
    expect(csv.split('\n')[1].startsWith('"not-a-date","","not-a-date"')).toBe(true);
  });
});
