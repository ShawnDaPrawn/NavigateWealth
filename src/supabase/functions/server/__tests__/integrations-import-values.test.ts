// @vitest-environment node
/**
 * What a provider's file or portal says, against what lands on the policy.
 * Providers write figures and dates the South African way ("569 366,18",
 * "12/03/2026"), and most mappings publish without a person looking first.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

import { coerceFieldValue } from '../integrations-field-utils.ts';
import { readSpreadsheetUpload } from '../integrations-spreadsheet.ts';

const read = (type: string, value: unknown) =>
  coerceFieldValue({ id: 'f', name: 'F', type }, value);

describe('figures', () => {
  it.each([
    ['569 366,18', 569366.18],
    ['569366,18', 569366.18],
    ['R 1.234.567,89', 1234567.89],
    ['R1,234,567.89', 1234567.89],
    ['1,500', 1500],
    ['1.234.567', 1234567],
    ['0,125', 0.125],
    ['(1 200,50)', -1200.5],
    ['1 200,50-', -1200.5],
    ['-500', -500],
    ['1.5E+05', 150000],
    [1250.5, 1250.5],
  ])('reads %s as %d', (written, amount) => {
    expect(read('currency', written)).toEqual({ value: amount });
  });

  it('reads a percentage with a decimal comma', () => {
    expect(read('percentage', '7,5%')).toEqual({ value: 7.5 });
    expect(read('percentage', '1,125 %')).toEqual({ value: 1.125 });
  });

  it.each(['R', '-', '12,34,5', '1.2.3', 'R1.2m', '12 per month'])(
    'refuses "%s" rather than guess',
    (written) => {
      expect(read('currency', written).error).toBe('F must be a valid currency');
    },
  );
});

describe('dates', () => {
  it.each([
    ['12/03/2026', '2026-03-12'],
    ['31/12/2026', '2026-12-31'],
    ['5-4-2019', '2019-04-05'],
    ['01.02.2020', '2020-02-01'],
    ['2026/03/12', '2026-03-12'],
    ['2026-03-12', '2026-03-12'],
    ['2026-03-12 00:00:00', '2026-03-12'],
    ['20260312', '2026-03-12'],
    ['15 Mar 2010', '2010-03-15'],
    ['1 April 2015', '2015-04-01'],
    [46093, '2026-03-12'],
    ['46093', '2026-03-12'],
  ])('reads %s as %s', (written, day) => {
    expect(read('date', written)).toEqual({ value: day });
  });

  it.each(['31/02/2026', '03/25/2026', '12/03/26', 'monthly'])(
    'refuses "%s" rather than guess',
    (written) => {
      expect(read('date', written).error).toBe('F must be a valid date, such as 2026-03-31');
    },
  );
});

describe('a CSV file', () => {
  const upload = (text: string) =>
    readSpreadsheetUpload(new TextEncoder().encode(text).buffer as ArrayBuffer);

  it('is read as it is written, not as a guess at numbers and dates', () => {
    const { rawRows } = upload(
      'Policy Number;Client;Value;LJP;Date\n0012345;Zoë Example;569366,18;50%;12/03/2026\n98765432109876543;B;1.234,56;5%;31/12/2026\n',
    );
    expect(rawRows).toEqual([
      {
        'Policy Number': '0012345',
        Client: 'Zoë Example',
        Value: '569366,18',
        LJP: '50%',
        Date: '12/03/2026',
      },
      {
        'Policy Number': '98765432109876543',
        Client: 'B',
        Value: '1.234,56',
        LJP: '5%',
        Date: '31/12/2026',
      },
    ]);
  });

  it('still reads one saved by Excel in the Windows character set', () => {
    const bytes = Uint8Array.from(Buffer.from('Client,Value\nZo\xeb,1\n', 'latin1'));
    expect(readSpreadsheetUpload(bytes.buffer as ArrayBuffer).rawRows).toEqual([
      { Client: 'Zoë', Value: '1' },
    ]);
  });
});
