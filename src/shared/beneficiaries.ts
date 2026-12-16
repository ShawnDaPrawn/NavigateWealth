/**
 * Beneficiaries held on a policy as rows, not as a paragraph.
 *
 * A `beneficiary_table` field stores an array of {@link BeneficiaryRow} on
 * `policy.data[fieldId]`. Shared by the admin, the client portal and the Edge
 * Function, so it imports nothing.
 *
 * Values arrive in three shapes: the array the form saves, a JSON string of it
 * (a spreadsheet that was exported and read back), and text written by a
 * person or by {@link formatBeneficiaryText}: one beneficiary per line or per
 * semicolon, as "Name, relationship, 60%". Text that does not read that way is
 * kept as it is ({@link ParsedBeneficiaries.text}) and never guessed at.
 */

export const BENEFICIARY_TABLE_TYPE = 'beneficiary_table';

export interface BeneficiaryRow {
  name: string;
  relationship: string;
  /** Share of the benefit, in percent. Null when it was not given. */
  share: number | null;
  /**
   * ID or passport number, when the structure captures it (a field setting).
   * Left out of the one-line text, so a row with one is kept as JSON wherever
   * the text would lose it.
   */
  idNumber?: string;
}

export interface ParsedBeneficiaries {
  rows: BeneficiaryRow[];
  /** Text that could not be read as rows: an older free-text entry. */
  text: string;
}

function cleanShare(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(String(value).replace(/[%\s]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function rowFrom(value: unknown): BeneficiaryRow | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const relationship = typeof record.relationship === 'string' ? record.relationship.trim() : '';
  const share = cleanShare(record.share);
  const idNumber = typeof record.idNumber === 'string' ? record.idNumber.trim() : '';
  if (!name && !relationship && share === null && !idNumber) return null;
  return idNumber ? { name, relationship, share, idNumber } : { name, relationship, share };
}

/** Whether a value is a list of beneficiary rows (the shape the form saves). */
export function isBeneficiaryList(value: unknown): value is BeneficiaryRow[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item !== null &&
        typeof item === 'object' &&
        !Array.isArray(item) &&
        ('name' in item || 'relationship' in item || 'share' in item),
    )
  );
}

const SHARE_PART = /^\d+(?:[.,]\d+)?\s*%$/;

/** Reads "Name, relationship, 60%" lines. Null when any line does not read so. */
function rowsFromText(text: string): BeneficiaryRow[] | null {
  const lines = text
    .split(/[;\n]/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const rows: BeneficiaryRow[] = [];
  for (const line of lines) {
    const parts = line.split(',').map((part) => part.trim());
    const last = parts[parts.length - 1];
    if (parts.length < 2 || !SHARE_PART.test(last) || !parts[0]) return null;
    rows.push({
      name: parts[0],
      relationship: parts.slice(1, -1).join(', '),
      share: cleanShare(last.replace(',', '.')),
    });
  }
  return rows;
}

export function parseBeneficiaries(value: unknown): ParsedBeneficiaries {
  if (value === null || value === undefined) return { rows: [], text: '' };
  if (Array.isArray(value)) {
    return { rows: value.map(rowFrom).filter((row): row is BeneficiaryRow => !!row), text: '' };
  }
  if (typeof value !== 'string') return { rows: [], text: String(value) };
  const text = value.trim();
  if (!text) return { rows: [], text: '' };
  if (text.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return parseBeneficiaries(parsed);
    } catch {
      // Not JSON: read it as text below.
    }
  }
  const rows = rowsFromText(text);
  return rows ? { rows, text: '' } : { rows: [], text };
}

export function hasBeneficiaries(value: unknown): boolean {
  const { rows, text } = parseBeneficiaries(value);
  return rows.length > 0 || text !== '';
}

export function formatShare(share: number | null): string {
  if (share === null) return '';
  return `${Number.isInteger(share) ? share : Number(share.toFixed(2))}%`;
}

/** The shares added up, or null when no row gives one. */
export function totalShare(rows: BeneficiaryRow[]): number | null {
  const shares = rows.map((row) => row.share).filter((share): share is number => share !== null);
  if (shares.length === 0) return null;
  return Math.round(shares.reduce((sum, share) => sum + share, 0) * 100) / 100;
}

/**
 * One line of text for places that show a value as a string: the client
 * portal, the spreadsheet export, comparisons. It reads back with
 * {@link parseBeneficiaries} when every row has a name and a share.
 */
export function formatBeneficiaryText(value: unknown): string {
  const { rows, text } = parseBeneficiaries(value);
  if (rows.length === 0) return text;
  return rows
    .map((row) => [row.name, row.relationship, formatShare(row.share)].filter(Boolean).join(', '))
    .join('; ');
}

/**
 * A spreadsheet cell for beneficiary rows: the readable text when it reads
 * back as exactly the same rows, otherwise JSON. A name with a comma, or a row
 * without a share, would not survive the text, and an unchanged spreadsheet
 * must never rewrite what it was given.
 */
export function beneficiaryCellValue(value: unknown): string {
  const { rows, text } = parseBeneficiaries(value);
  if (rows.length === 0) return text;
  const line = formatBeneficiaryText(rows);
  const same = JSON.stringify(parseBeneficiaries(line).rows) === JSON.stringify(rows);
  return same ? line : JSON.stringify(rows);
}
