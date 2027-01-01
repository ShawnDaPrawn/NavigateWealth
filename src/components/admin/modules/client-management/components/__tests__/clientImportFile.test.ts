// @vitest-environment jsdom
/**
 * The client import's spreadsheet. Excel keeps a date as a count of days and
 * drops the zeros in front of a number, so a cell is not what the person typed.
 * These rows are written the way Excel writes them.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { downloadTemplate, readClientFile } from '../clientImportFile';

type Cells = Record<string, string | number>;
const person = {
  'First Name': 'Alex',
  'Last Name': 'Smith',
  'Email Address': 'alex@example.test',
  'Cellphone Number': '+27820000000',
};

function fileOf(sheet: XLSX.WorkSheet, date1904 = false) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Clients');
  book.Workbook = { WBProps: { date1904 } };
  return new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], 'clients.xlsx');
}

const read = (...rows: Cells[]) =>
  readClientFile(fileOf(XLSX.utils.json_to_sheet(rows.map((row) => ({ ...person, ...row })))));

async function readOne(cells: Cells) {
  const [row] = await read(cells);
  return row;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('reads the names in a CSV as they were typed, whichever program saved it', async () => {
  const lines = [Object.keys(person), ['André', 'Éloff', 'a@example.test', '+27820000000']];
  const names = async (file: File) => (await readClientFile(file)).map(({ data }) => data);
  const read = { firstName: 'André', lastName: 'Éloff' };
  const sheets = lines.map((line) => line.join(',')).join('\n');
  expect(await names(new File([sheets], 'sheets.csv'))).toMatchObject([read]);
  const excel = Uint8Array.from(lines.map((line) => line.join(';')).join('\r\n'), (letter) =>
    letter.charCodeAt(0),
  );
  expect(await names(new File([excel], 'excel.csv'))).toMatchObject([read]);
});

describe('a date of birth', () => {
  it.each([
    ['a date cell', 31213, '1985-06-15'],
    ['a date with a time', 31213.5, '1985-06-15'],
    ['text', '1985-06-15', '1985-06-15'],
    ['text with slashes', '1985/6/5', '1985-06-05'],
    ['text with a time', '1985-06-15 00:00', '1985-06-15'],
    ['a leap day', '1984-02-29', '1984-02-29'],
  ])('reads %s', async (_, cell, day) => {
    const row = await readOne({ 'Date of Birth': cell });
    expect(row).toMatchObject({ valid: true, data: { dateOfBirth: day } });
  });

  it.each([
    ['the month and the day could be swapped', '06/07/1985'],
    ['only the year is given, which Excel takes for a day in 1905', 1985],
    ['there is no such day', '1985-02-30'],
    ['there is no such month', '1985-13-01'],
    ['nothing was known', '00/00/0000'],
    ['it lies ahead', '2999-01-01'],
    ['nobody is that old', '1850-01-01'],
    ['the number is no day at all', -5],
  ])('asks for another way of writing it when %s', async (_, cell) => {
    const row = await readOne({ 'Date of Birth': cell });
    expect(row.errors).toEqual(['Date of birth must be written like 1985-06-15']);
    expect(row.valid).toBe(false);
  });

  it('counts the days of a workbook from an old Mac from 1904', async () => {
    const rows = [31213 - 1462, 1985].map((day) => ({ ...person, 'Date of Birth': day }));
    const [right, onlyYear] = await readClientFile(fileOf(XLSX.utils.json_to_sheet(rows), true));
    expect(right.data.dateOfBirth).toBe('1985-06-15');
    expect(onlyYear.valid).toBe(false);
  });
});

describe('a number that lost its first digits', () => {
  it.each([
    ['Tax Number', 123456789, 'taxNumber', '0123456789'],
    ['Tax Number', 1234567890, 'taxNumber', '1234567890'],
    ['Tax Number', 'not known', 'taxNumber', 'not known'],
    ['Postal Code', 1, 'residentialPostalCode', '0001'],
    ['Postal Code', 'SW1A 1AA', 'residentialPostalCode', 'SW1A 1AA'],
    ['Cellphone Number', 820000000, 'cellphoneNumber', '0820000000'],
    ['Cellphone Number', '820000000', 'cellphoneNumber', '0820000000'],
    ['Cellphone Number', 27820000000, 'cellphoneNumber', '+27820000000'],
    ['Cellphone Number', '+44 20 7946 0000', 'cellphoneNumber', '+44 20 7946 0000'],
    ['WhatsApp Number', 820000000, 'whatsappNumber', '0820000000'],
    ['Gross Monthly Income', 0, 'grossMonthlyIncome', '0'],
  ])('reads %s %s', async (header, cell, field, text) => {
    const row = await readOne({ [header]: cell });
    expect(row.errors).toEqual([]);
    expect(row.data[field]).toBe(text);
  });

  it('gives an identity number its zeros back only where that makes a real one', async () => {
    const [born2001, short, long] = await read(
      { 'ID Type': 'sa_id', 'ID Number': 101015000082 },
      { 'ID Type': 'sa_id', 'ID Number': 101015000084 },
      { 'ID Type': 'passport', 'ID Number': 101015000084 },
    );
    expect(born2001).toMatchObject({ valid: true, data: { idNumber: '0101015000082' } });
    expect(short.errors).toEqual(['SA ID number must be exactly 13 digits']);
    expect(long).toMatchObject({ valid: true, data: { idNumber: '101015000084' } });
  });

  // The first of these would be a real identity number with a zero in front.
  it.each([101015000082, '010101 5000 082'])('leaves a passport number alone: %s', async (cell) => {
    const row = await readOne({ 'ID Type': 'Foreign passport', 'ID Number': cell });
    expect(row).toMatchObject({ valid: true, data: { idType: 'passport', idNumber: `${cell}` } });
  });

  it('takes the spaces out of an identity number', async () => {
    const row = await readOne({ 'ID Type': 'sa_id', 'ID Number': '010101 5000 082' });
    expect(row).toMatchObject({ valid: true, data: { idNumber: '0101015000082' } });
  });
});

describe('the type of an identity number', () => {
  it.each([
    ['sa_id', 'sa_id'],
    ['SA ID', 'sa_id'],
    ['South African ID', 'sa_id'],
    ['ID Number', 'sa_id'],
    ['Passport', 'passport'],
    ['Foreign passport', 'passport'],
  ])('reads "%s" as %s', async (written, idType) => {
    const row = await readOne({ 'ID Type': written, 'ID Number': '0101015000082' });
    expect(row).toMatchObject({ valid: true, data: { idType } });
  });

  // An approval drops a number without a type, so it has to be settled here.
  it('works it out for a real identity number, and asks for it otherwise', async () => {
    const [id, unclear, unknown, none] = await read(
      { 'ID Number': '0101015000082' },
      { 'ID Number': 'A01234567' },
      { 'ID Type': 'Driving licence', 'ID Number': '0101015000082' },
      { 'ID Number': '' },
    );
    expect(id).toMatchObject({ valid: true, data: { idType: 'sa_id' } });
    expect(unclear.errors).toEqual(['ID type must be sa_id or passport']);
    expect(unknown.errors).toEqual(['ID type must be sa_id or passport']);
    expect(none).toMatchObject({ valid: true });
  });
});

describe('an identity number and a date of birth', () => {
  it('refuses a number with a wrong digit, and a date that is not the one in the number', async () => {
    const [typo, other, both] = await read(
      { 'ID Type': 'sa_id', 'ID Number': '8506155012081' },
      { 'ID Type': 'sa_id', 'ID Number': '8506155012089', 'Date of Birth': '1985-06-16' },
      { 'ID Type': 'sa_id', 'ID Number': '8506155012089', 'Date of Birth': '15/06/1985' },
    );
    expect(typo.errors).toEqual(['SA ID number has a wrong digit']);
    expect(other.errors).toEqual(['Date of birth is not the one in the SA ID number']);
    expect(both.errors).toEqual(['Date of birth must be written like 1985-06-15']);
  });

  it('takes a date of birth that was left out from the number', async () => {
    const row = await readOne({ 'ID Type': 'sa_id', 'ID Number': '8506155012089' });
    expect(row).toMatchObject({ valid: true, data: { dateOfBirth: '1985-06-15' } });
  });
});

describe('the sheet', () => {
  it('numbers the rows as Excel does, also after an empty one', async () => {
    const sheet = XLSX.utils.json_to_sheet([person]);
    XLSX.utils.sheet_add_json(sheet, [person], { origin: 'A5', skipHeader: true });
    const rows = await readClientFile(fileOf(sheet));
    expect(rows.map((row) => row.rowNum)).toEqual([2, 5]);
  });
});

describe('the template', () => {
  it('keeps what is typed as text where Excel would take it apart, and leaves out its example', async () => {
    const blobs: Blob[] = [];
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL: (blob: Blob) => (blobs.push(blob), 'blob:template'),
        revokeObjectURL: vi.fn(),
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    downloadTemplate();

    const file = new File(blobs, 'template.xlsx');
    const rows = await readClientFile(file);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      rowNum: 2,
      // Whatever else it says is right.
      errors: ['This is the example from the template'],
      data: { dateOfBirth: '1985-06-15', residentialPostalCode: '0001' },
    });

    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(file);
    });
    const book = XLSX.read(new Uint8Array(bytes), { cellNF: true, sheetStubs: true });
    const sheet = book.Sheets['Client Data'];
    const [headers] = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 });
    const isText = (header: string, row: number) =>
      sheet[XLSX.utils.encode_cell({ r: row - 1, c: headers.indexOf(header) })]?.z === '@';
    for (const header of ['Date of Birth', 'ID Number', 'Tax Number', 'Cellphone Number']) {
      expect([header, isText(header, 2), isText(header, 1001)]).toEqual([header, true, true]);
    }
    expect(isText('First Name', 2)).toBe(false);
  });
});
