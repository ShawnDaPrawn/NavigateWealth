// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerById, REGISTERS } from '../../../../../../shared/compliance';
import {
  buildRegisterSheet,
  FIRM_LINE,
  registerFilename,
  saveWorkbook,
  SHEET_HEADER_ROW,
  sheetName,
  writeRegistersWorkbook,
} from '../excel';
import {
  cellText,
  entryYears,
  filterEntries,
  formatRand,
  giftTotalText,
  matchesSearch,
  overGiftLimit,
  searchRegisters,
  statusColumn,
  statusTone,
  suggestionKind,
} from '../registerHelpers';
import { entryFixture } from './harness';

const complaints = registerById('complaints')!;
const gifts = registerById('gifts')!;
const dueDiligence = registerById('due-diligence')!;

describe('sheetName', () => {
  it('strips characters Excel refuses and keeps to 31 characters', () => {
    expect(sheetName('Risk: a/b [x]?*')).toBe('Risk a b x');
    expect(sheetName('A very long register name that goes on and on')).toHaveLength(31);
    expect(sheetName('  ')).toBe('Register');
  });

  it('numbers a name that is already taken', () => {
    expect(sheetName('Complaints', new Set(['complaints']))).toBe('Complaints 2');
    expect(sheetName('Complaints', new Set(['complaints', 'complaints 2']))).toBe('Complaints 3');
  });
});

describe('buildRegisterSheet', () => {
  it('builds typed rows from the same columns as the screen', () => {
    const sheet = buildRegisterSheet(
      complaints,
      [
        entryFixture('complaints', 'e1', {
          reference: 'C-001',
          received: '2026-10-02',
          client: 'Elsa van Wyk',
          about: 'x'.repeat(200),
          status: 'Open',
        }),
      ],
      { exportedOn: '2026-11-29', year: '2026' },
    );
    expect(sheet.sheetName).toBe('Complaints');
    expect(sheet.title).toBe('Complaints register');
    expect(sheet.basis).toBe(`${FIRM_LINE} · FAIS General Code s16–20`);
    expect(sheet.meta).toBe('Downloaded 29 Nov 2026 · 1 entry for 2026');
    expect(sheet.columns.map((c) => c.header)).toEqual(complaints.columns.map((c) => c.label));
    const [row] = sheet.rows;
    expect(row[0]).toBe('C-001');
    expect(row[1]).toEqual(new Date(Date.UTC(2026, 9, 2)));
    expect(row[5]).toBeNull();
    const about = sheet.columns[3];
    expect(about.kind).toBe('long');
    expect(about.width).toBe(60);
    expect(sheet.columns[1].width).toBe(14);
    expect(sheet.columns[4].kind).toBe('text');
  });

  it('carries gift running totals and whether the limit is passed', () => {
    const sheet = buildRegisterSheet(
      gifts,
      [
        entryFixture('gifts', 'g1', {
          date: '2026-02-01',
          person: 'T',
          thirdParty: 'Acme',
          value: 'R 800',
        }),
        entryFixture('gifts', 'g2', {
          date: '2026-03-01',
          person: 'T',
          thirdParty: 'Acme',
          value: '700.50',
        }),
        entryFixture('gifts', 'g3', {
          date: 'soon',
          person: 'M',
          thirdParty: 'Beta',
          value: 'a voucher',
        }),
      ],
      { exportedOn: 'today' },
    );
    expect(sheet.columns.slice(-2).map((c) => c.header)).toEqual([
      'Total this year',
      'Over the yearly limit',
    ]);
    expect(sheet.rows[0].slice(-2)).toEqual([1500.5, 'Over the limit']);
    expect(sheet.rows[0][5]).toBe(800);
    expect(sheet.rows[2].slice(-2)).toEqual([0, 'Within the limit']);
    expect(sheet.rows[2][0]).toBe('soon');
    expect(sheet.rows[2][5]).toBe('a voucher');
    expect(sheet.meta).toBe('Downloaded today · 3 entries');
  });

  it('marks registers built from reports and reads numbers as numbers', () => {
    const sheet = buildRegisterSheet(
      dueDiligence,
      [
        entryFixture('due-diligence', 'r1', { client: 'A', score: '12,5' }),
        entryFixture('due-diligence', 'r2', { client: 'B', score: 'n/a' }),
      ],
      { exportedOn: '2026-11-29', year: 'all', taken: new Set(['client due diligence']) },
    );
    expect(sheet.sheetName).toBe('Client due diligence 2');
    expect(sheet.meta).toBe(
      'Downloaded 29 Nov 2026 · 2 entries · built from finalised risk reports',
    );
    // Client, Type, then the score.
    expect(sheet.columns.slice(0, 3).map((c) => c.header)).toEqual([
      'Client',
      'Type',
      'Risk score',
    ]);
    expect(sheet.rows[0][2]).toBe(12.5);
    expect(sheet.rows[1][2]).toBe('n/a');
  });

  it('exports the beneficial ownership register and says where it is built from', () => {
    const register = registerById('beneficial-ownership')!;
    expect(register.source).toBe('entities');
    const sheet = buildRegisterSheet(
      register,
      [
        entryFixture('beneficial-ownership', 'e1~p1', {
          entity: 'Acme Trading (Pty) Ltd',
          kind: 'Company',
          registration: '2015/123456/07',
          owner: 'Ayanda Zulu',
          basis: 'Holds 60% directly',
          percentage: '60%',
          identity: 'Verified: Smart ID card, 20 Nov 2026',
          identified: '2026-11-10',
          relationship: 'Active',
        }),
      ],
      { exportedOn: '2026-11-29' },
    );
    expect(sheet.meta).toBe(
      'Downloaded 29 Nov 2026 · 1 entry · built from the company and trust records as they stood at download',
    );
    expect(sheet.columns.map((c) => c.header)).toEqual(
      expect.arrayContaining([
        'Entity',
        'Beneficial owner',
        'Basis of ownership or control',
        'Percentage held',
        'Date identified',
      ]),
    );
    expect(sheet.rows[0]).toEqual(
      expect.arrayContaining([
        'Acme Trading (Pty) Ltd',
        'Ayanda Zulu',
        'Holds 60% directly',
        '60%',
      ]),
    );
  });

  it('gives every register a sheet with a heading row even when empty', () => {
    for (const definition of REGISTERS) {
      const sheet = buildRegisterSheet(definition, [], { exportedOn: '2026-11-29' });
      expect(sheet.rows).toEqual([]);
      expect(sheet.columns.length).toBeGreaterThanOrEqual(definition.columns.length);
      expect(sheet.title).toMatch(/register/i);
    }
  });
});

describe('writeRegistersWorkbook', () => {
  it('writes a branded workbook that exceljs can read back', async () => {
    const full = buildRegisterSheet(
      complaints,
      [
        entryFixture('complaints', 'e1', {
          reference: 'C-1',
          received: '2026-10-02',
          status: 'Open',
        }),
        entryFixture('complaints', 'e2', { reference: 'C-2', status: 'Resolved' }),
        entryFixture('complaints', 'e3', { reference: 'C-3', status: 'Referred to the Ombud' }),
        entryFixture('complaints', 'e4', { reference: 'C-4', status: 'Something else' }),
      ],
      { exportedOn: '2026-11-29' },
    );
    const giftSheet = buildRegisterSheet(
      gifts,
      [
        entryFixture('gifts', 'g1', {
          date: '2026-02-01',
          person: 'T',
          thirdParty: 'A',
          value: '80',
        }),
      ],
      { exportedOn: '2026-11-29' },
    );
    const empty = buildRegisterSheet(dueDiligence, [], { exportedOn: '2026-11-29' });
    const buffer = await writeRegistersWorkbook([full, giftSheet, empty], (value) =>
      value === 'Something else' ? 'neutral' : statusTone(value),
    );

    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    expect(workbook.worksheets.map((w) => w.name)).toEqual([
      'Complaints',
      'Gifts and financial interests',
      'Client due diligence',
    ]);
    const ws = workbook.getWorksheet('Complaints')!;
    expect(ws.getCell(1, 1).value).toBe('Navigate Wealth');
    expect(ws.getCell(2, 1).value).toBe('Complaints register');
    expect(ws.getCell(SHEET_HEADER_ROW, 1).value).toBe('Ref');
    expect(ws.getCell(SHEET_HEADER_ROW + 1, 1).value).toBe('C-1');
    expect(ws.getCell(SHEET_HEADER_ROW + 1, 2).value).toBeInstanceOf(Date);
    expect(ws.pageSetup.orientation).toBe('landscape');
    expect(
      workbook.getWorksheet('Gifts and financial interests')!.getCell(SHEET_HEADER_ROW + 1, 6)
        .numFmt,
    ).toBe('"R" #,##0.00');
    expect(
      workbook.getWorksheet('Client due diligence')!.getCell(SHEET_HEADER_ROW + 1, 1).value,
    ).toMatch(/An empty register is still a register/);
  }, 30_000);
});

describe('saveWorkbook and registerFilename', () => {
  afterEach(() => vi.restoreAllMocks());

  it('hands the file to the browser', () => {
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.useFakeTimers();
    saveWorkbook(new ArrayBuffer(4), 'a.xlsx');
    expect(create).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledWith('blob:x');
    vi.useRealTimers();
  });

  it('names the file after the register, year and day', () => {
    expect(registerFilename('Complaints', '2026-11-29', '2026')).toBe(
      'Navigate Wealth Complaints register 2026 2026-11-29.xlsx',
    );
    expect(registerFilename('Risk register', '2026-11-29', 'all')).toBe(
      'Navigate Wealth Risk register 2026-11-29.xlsx',
    );
    expect(registerFilename('A/B: C', '2026-11-29')).toBe(
      'Navigate Wealth A B C register 2026-11-29.xlsx',
    );
  });
});

describe('register helpers', () => {
  const entries = [
    entryFixture('complaints', 'e1', {
      received: '2026-10-02',
      client: 'Elsa van Wyk',
      status: 'Open',
    }),
    entryFixture('complaints', 'e2', {
      received: '2025-03-10',
      client: 'Sipho',
      status: 'Resolved',
    }),
  ];

  it('colours statuses', () => {
    expect(statusTone('')).toBe('neutral');
    expect(statusTone('Open')).toBe('warn');
    expect(statusTone('Filed late')).toBe('bad');
    expect(statusTone('Resolved')).toBe('ok');
  });

  it('formats rand and cells', () => {
    expect(formatRand('1250.5')).toBe('R 1 250.50');
    expect(formatRand(1000)).toBe('R 1 000');
    expect(formatRand('')).toBe('');
    expect(formatRand(undefined)).toBe('');
    const [, received] = complaints.columns;
    expect(cellText(received, '2026-10-02')).toBe('2 Oct 2026');
    expect(cellText(received, ' ')).toBe('');
    expect(cellText(gifts.columns[5], '80')).toBe('R 80');
    expect(cellText(complaints.columns[0], ' C-1 ')).toBe('C-1');
    expect(giftTotalText(1200)).toBe('R 1 200 of R 1 000');
    expect(overGiftLimit(1000)).toBe(false);
    expect(overGiftLimit(1000.01)).toBe(true);
    expect(overGiftLimit(undefined)).toBe(false);
  });

  it('searches and filters entries', () => {
    expect(matchesSearch(complaints, entries[0], '')).toBe(true);
    expect(matchesSearch(complaints, entries[0], '2 oct')).toBe(true);
    expect(matchesSearch(complaints, entries[0], 'sipho')).toBe(false);
    expect(entryYears(complaints, entries)).toEqual([2026, 2025]);
    expect(
      filterEntries(complaints, entries, { query: '', year: '2025', status: 'all' }).map(
        (e) => e.id,
      ),
    ).toEqual(['e2']);
    expect(
      filterEntries(complaints, entries, { query: 'elsa', year: 'all', status: 'Open' }).map(
        (e) => e.id,
      ),
    ).toEqual(['e1']);
    expect(
      filterEntries(complaints, entries, { query: '', year: 'all', status: 'Resolved' }),
    ).toHaveLength(1);
    expect(statusColumn(complaints)?.key).toBe('status');
    expect(statusColumn(gifts)).toBeUndefined();
  });

  it('groups registers in a fixed order and searches them', () => {
    const all = searchRegisters('');
    expect(all.map((g) => g.group)).toEqual([
      'Advice',
      'Conduct',
      'People',
      'Money laundering control',
      'Privacy',
      'Practice',
    ]);
    expect(all.reduce((n, g) => n + g.registers.length, 0)).toBe(21);
    expect(searchRegisters('FICA s28')[0].registers.map((r) => r.id)).toEqual(['fic-reports']);
    expect(searchRegisters('zzz')).toEqual([]);
  });

  it('knows which columns take a client or a staff name', () => {
    const col = (key: string) => complaints.columns.find((c) => c.key === key)!;
    expect(suggestionKind(col('client'))).toBe('client');
    expect(suggestionKind(col('adviser'))).toBe('staff');
    expect(suggestionKind(col('reference'))).toBeNull();
    expect(suggestionKind(col('received'))).toBeNull();
  });
});
