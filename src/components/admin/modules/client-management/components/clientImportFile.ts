/**
 * The spreadsheet of the client import: the template people fill in, reading
 * it back, and each row's outcome as a file. No React.
 *
 * Excel does not keep what was typed. A date becomes a count of days, and a
 * number loses the zeros in front of it and its "+". Reading a cell gives back
 * what the person meant, or says what to write instead.
 */
import * as XLSX from 'xlsx';
import { saToday } from '@/shared/compliance/calendar';
import { spreadsheetSource } from '@/shared/formatting/csv';
import { birthDateFromSaId, readSaId, saIdMatchesBirthDate } from '@/shared/wills/saId';

const COLUMNS = [
  { header: 'Title', field: 'title', required: false, hint: 'Mr, Mrs, Ms, Miss, Dr, Prof' },
  { header: 'First Name', field: 'firstName', required: true },
  { header: 'Middle Name', field: 'middleName', required: false },
  { header: 'Preferred Name', field: 'preferredName', required: false },
  { header: 'Last Name', field: 'lastName', required: true },
  { header: 'Date of Birth', field: 'dateOfBirth', required: false, hint: 'YYYY-MM-DD' },
  { header: 'Gender', field: 'gender', required: false, hint: 'Male, Female, Other' },
  {
    header: 'Nationality',
    field: 'nationality',
    required: false,
    hint: 'Default: South Africa, or open for a passport',
  },
  { header: 'ID Type', field: 'idType', required: false, hint: 'sa_id or passport' },
  { header: 'ID Number', field: 'idNumber', required: false },
  { header: 'Tax Number', field: 'taxNumber', required: false },
  {
    header: 'Marital Status',
    field: 'maritalStatus',
    required: false,
    hint: 'Single, Married, Divorced, Widowed, Life Partner',
  },
  { header: 'Email Address', field: 'emailAddress', required: true },
  { header: 'Cellphone Number', field: 'cellphoneNumber', required: true, hint: '+27...' },
  { header: 'Alternative Email', field: 'alternativeEmail', required: false },
  { header: 'WhatsApp Number', field: 'whatsappNumber', required: false },
  { header: 'Address Line 1', field: 'residentialAddressLine1', required: false },
  { header: 'City', field: 'residentialCity', required: false },
  { header: 'Province', field: 'residentialProvince', required: false },
  { header: 'Postal Code', field: 'residentialPostalCode', required: false },
  {
    header: 'Country',
    field: 'residentialCountry',
    required: false,
    hint: 'Default: South Africa',
  },
  {
    header: 'Employment Status',
    field: 'employmentStatus',
    required: false,
    hint: 'employed, self-employed, unemployed, retired, student',
  },
  { header: 'Job Title', field: 'jobTitle', required: false },
  { header: 'Employer Name', field: 'employerName', required: false },
  { header: 'Industry', field: 'industry', required: false },
  { header: 'Gross Monthly Income', field: 'grossMonthlyIncome', required: false },
  { header: 'Financial Goals', field: 'financialGoals', required: false },
  {
    header: 'Existing Products',
    field: 'existingProducts',
    required: false,
    hint: 'Comma-separated',
  },
];

/** Columns that Excel may only keep as text: it would take a number or a date apart. */
const TEXT_COLUMNS = [
  'dateOfBirth',
  'idNumber',
  'taxNumber',
  'cellphoneNumber',
  'whatsappNumber',
  'residentialPostalCode',
];
/** How many rows of the template have those columns set to text. */
const TEMPLATE_ROWS = 1000;
/** Whose address the template's example row has. Nobody is added from it. */
const EXAMPLE_EMAIL = 'john.smith@example.com';

export const MAX_BULK_IMPORT_ROWS = 10_000;
const MAX_BULK_IMPORT_FILE_MB = 20;
const MAX_BULK_IMPORT_BYTES = MAX_BULK_IMPORT_FILE_MB * 1024 * 1024;

export interface ParsedRow {
  /** The row of the sheet, as Excel numbers it. */
  rowNum: number;
  data: Record<string, string>;
  errors: string[];
  valid: boolean;
}

export interface ImportResult {
  row: number;
  email: string;
  name: string;
  status: 'success' | 'failed' | 'skipped';
  applicationNumber?: string;
  error?: string;
  /** Present when the row was created against a derived sign-in alias. */
  signInEmail?: string;
}

function saveWorkbook(book: XLSX.WorkBook, fileName: string) {
  const buf = XLSX.write(book, { bookType: 'xlsx', type: 'array', sheetStubs: true });
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadTemplate() {
  const headers = COLUMNS.map((c) => c.header);

  const example: Record<string, string> = {
    Title: 'Mr',
    'First Name': 'John',
    'Middle Name': '',
    'Preferred Name': 'Johnny',
    'Last Name': 'Smith',
    'Date of Birth': '1985-06-15',
    Gender: 'Male',
    Nationality: 'South Africa',
    'ID Type': 'sa_id',
    'ID Number': '8506155012089',
    'Tax Number': '',
    'Marital Status': 'Married',
    'Email Address': EXAMPLE_EMAIL,
    'Cellphone Number': '+27821234567',
    'Alternative Email': '',
    'WhatsApp Number': '+27821234567',
    'Address Line 1': '12 Oak Street',
    City: 'Pretoria',
    Province: 'Gauteng',
    'Postal Code': '0001',
    Country: 'South Africa',
    'Employment Status': 'employed',
    'Job Title': 'Software Engineer',
    'Employer Name': 'TechCo',
    Industry: 'Information Technology',
    'Gross Monthly Income': 'R50,001 – R75,000',
    'Financial Goals': 'Retirement planning, investment growth',
    'Existing Products': 'Medical Aid, Retirement Annuity',
  };

  const sheet = XLSX.utils.aoa_to_sheet([headers, headers.map((h) => example[h] || '')]);
  sheet['!cols'] = headers.map((h) => ({ wch: Math.max(h.length + 4, 18) }));
  sheet['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: TEMPLATE_ROWS, c: headers.length - 1 },
  });
  for (const field of TEXT_COLUMNS) {
    const c = COLUMNS.findIndex((column) => column.field === field);
    for (let r = 1; r <= TEMPLATE_ROWS; r++) {
      const address = XLSX.utils.encode_cell({ r, c });
      sheet[address] = { ...(sheet[address] ?? { t: 'z' }), z: '@' };
    }
  }

  const guidance = XLSX.utils.aoa_to_sheet([
    ['Column', 'Required', 'Description / Allowed Values'],
    ...COLUMNS.map((c) => [c.header, c.required ? 'Yes' : 'No', c.hint || '']),
  ]);
  guidance['!cols'] = [{ wch: 24 }, { wch: 10 }, { wch: 60 }];

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Client Data');
  XLSX.utils.book_append_sheet(book, guidance, 'Instructions');
  saveWorkbook(book, 'navigate_wealth_client_import_template.xlsx');
}

/** Each row's outcome as a spreadsheet, so staff can fix and re-import failures. */
export function downloadResults(results: ImportResult[]) {
  const sheet = XLSX.utils.json_to_sheet(
    results.map((r) => ({
      Row: r.row,
      Name: r.name,
      Email: r.email,
      Result: r.status === 'success' ? 'Imported' : r.status === 'failed' ? 'Failed' : 'Skipped',
      Reason: r.error ?? '',
      'Application number': r.applicationNumber ?? '',
      'Sign-in email': r.signInEmail ?? '',
    })),
  );
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Import results');
  saveWorkbook(book, 'navigate_wealth_client_import_results.xlsx');
}

// ── Reading a filled-in template ────────────────────────────────────────────

type Cell = string | number | boolean | null | undefined;

/** A year typed as a number is a day in 1905, or in 1909 in a workbook from an old Mac. */
const OLDEST_AGE = 110;

/** A date of birth as YYYY-MM-DD, or null when the cell does not say one for certain. */
function birthDate(cell: string | number, date1904: boolean): string | null {
  let parts: number[];
  if (typeof cell === 'number') {
    const day = XLSX.SSF.parse_date_code(cell, { date1904 });
    if (!day) return null;
    parts = [day.y, day.m, day.d];
  } else {
    // "06/07/1985" is June to some and July to others, so the year comes first.
    const written = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(cell);
    if (!written) return null;
    parts = written.slice(1).map(Number);
  }
  const [year, month, day] = parts;
  const date = new Date(year, month - 1, day);
  const today = new Date();
  const isReal =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  if (!isReal || date > today || today.getFullYear() - year > OLDEST_AGE) return null;
  return [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
}

/** A South African number with the "0" or the "+" that a number format took off. */
function phoneNumber(text: string): string {
  if (/^[1-9]\d{8}$/.test(text)) return `0${text}`;
  return /^27\d{9}$/.test(text) ? `+${text}` : text;
}

/** An identity number with its zeros back, where that makes it a real one. */
function identityNumber(cell: Cell, text: string): string {
  const padded = text.padStart(13, '0');
  if (typeof cell === 'number' && readSaId(padded).valid) return padded;
  const plain = text.replace(/\s+/g, '');
  return /^\d{13}$/.test(plain) ? plain : text;
}

const lettersOf = (written = '') => written.toLowerCase().replace(/[^a-z]/g, '');
const isPassport = (written?: string) => lettersOf(written).includes('passport');

function identityType(written: string, idNumber: string): string | null {
  if (isPassport(written)) return 'passport';
  const words = lettersOf(written);
  if (/^(sa|rsa|southafrican|national)?(id|identity)(number|document|card|book)?$/.test(words)) {
    return 'sa_id';
  }
  if (words) return null;
  if (!idNumber) return '';
  return readSaId(idNumber).valid ? 'sa_id' : null;
}

function cellText(field: string, cell: Cell): string {
  const text = cell == null ? '' : String(cell).trim();
  const isNumber = typeof cell === 'number';
  if (field === 'cellphoneNumber' || field === 'whatsappNumber') return phoneNumber(text);
  if (field === 'taxNumber' && isNumber) return text.padStart(10, '0');
  if (field === 'residentialPostalCode' && isNumber) return text.padStart(4, '0');
  return text;
}

/** One row of the sheet; `columns` says in which column each answer stands. */
function readRow(
  cells: Cell[],
  columns: Map<string, number>,
  rowNum: number,
  date1904: boolean,
): ParsedRow {
  const data: Record<string, string> = {};
  const errors: string[] = [];
  for (const [field, index] of columns) data[field] = cellText(field, cells[index]);
  // A passport's number has no form to go by: it stays as it was typed.
  if (data.idNumber && !isPassport(data.idType)) {
    data.idNumber = identityNumber(cells[columns.get('idNumber')!], data.idNumber);
  }

  if (!data.firstName) errors.push('First name is required');
  if (!data.lastName) errors.push('Last name is required');
  if (!data.emailAddress) errors.push('Email address is required');
  if (data.emailAddress && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.emailAddress)) {
    errors.push('Invalid email format');
  }
  if (!data.cellphoneNumber) errors.push('Cellphone number is required');

  if (data.emailAddress === EXAMPLE_EMAIL) errors.push('This is the example from the template');

  let born: string | null = null;
  if (data.dateOfBirth) {
    const cell = cells[columns.get('dateOfBirth')!];
    born = birthDate(typeof cell === 'number' ? cell : data.dateOfBirth, date1904);
    if (born) data.dateOfBirth = born;
    else errors.push('Date of birth must be written like 1985-06-15');
  }

  const idType = identityType(data.idType ?? '', data.idNumber ?? '');
  if (idType) data.idType = idType;
  if (idType === null) errors.push('ID type must be sa_id or passport');
  if (idType === 'sa_id' && data.idNumber) {
    if (!/^\d{13}$/.test(data.idNumber)) errors.push('SA ID number must be exactly 13 digits');
    else if (!readSaId(data.idNumber).valid) errors.push('SA ID number has a wrong digit');
    else if (!data.dateOfBirth) data.dateOfBirth = birthDateFromSaId(data.idNumber, saToday())!;
    else if (born && !saIdMatchesBirthDate(data.idNumber, born)) {
      errors.push('Date of birth is not the one in the SA ID number');
    }
  }

  return { rowNum, data, errors, valid: errors.length === 0 };
}

export async function readClientFile(file: File): Promise<ParsedRow[]> {
  if (file.size > MAX_BULK_IMPORT_BYTES) {
    throw new Error(
      `The spreadsheet is too large. Please upload a file smaller than ${MAX_BULK_IMPORT_FILE_MB} MB.`,
    );
  }

  const { data, type } = spreadsheetSource(await bytesOf(file));
  const book = XLSX.read(data, { type, sheetRows: MAX_BULK_IMPORT_ROWS + 2 });
  const cells: Cell[][] = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 });

  if (cells.length < 2) {
    throw new Error(
      'The spreadsheet has no data rows. Please add client data below the header row.',
    );
  }
  if (cells.length > MAX_BULK_IMPORT_ROWS + 1) {
    throw new Error(`Maximum ${MAX_BULK_IMPORT_ROWS} clients per import. Please split your file.`);
  }

  const headers = cells[0].map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase(),
  );
  const columns = new Map<string, number>();
  for (const { header, field } of COLUMNS) {
    const index = headers.indexOf(header.toLowerCase());
    if (index >= 0) columns.set(field, index);
  }

  const date1904 = !!book.Workbook?.WBProps?.date1904;
  return cells.flatMap((row, i) =>
    i === 0 || !row || row.every((cell) => !cell && cell !== 0)
      ? []
      : [readRow(row, columns, i + 1, date1904)],
  );
}

function bytesOf(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsArrayBuffer(file);
  });
}
