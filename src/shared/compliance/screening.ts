/**
 * Screening a person or entity against sanctions, politically-exposed-person
 * and watch lists.
 *
 * FICA s28A and s26B forbid dealing with anyone on the targeted financial
 * sanctions list the FIC publishes; s21F–21H need politically exposed persons
 * identified. The lists themselves are uploaded by the firm. This file turns a
 * list file into entries and compares one subject against them. It never
 * decides: a hit is a *possible* match that a person must rule out or confirm.
 *
 * Pure functions, no I/O. Imported by the SPA and by the Deno edge function.
 */

export type ListType = 'sanctions' | 'pep' | 'internal' | 'other';
export const LIST_TYPE_LABELS: Record<ListType, string> = {
  sanctions: 'Sanctions',
  pep: 'Politically exposed persons',
  internal: 'Internal',
  other: 'Other',
};

export interface ScreeningEntry {
  name: string;
  aliases?: string[];
  /** A year ("1971") or a full date ("1971-03-04"). */
  dob?: string;
  idNumber?: string;
  nationality?: string;
  kind?: 'individual' | 'entity';
  /** The list's own reference for the entry. */
  reference?: string;
  /** Free text: office held, programme, reason for listing. */
  details?: string;
}

export interface ScreeningSubject {
  name: string;
  aliases?: string[];
  /** YYYY-MM-DD */
  dob?: string;
  idNumber?: string;
}

export interface ScreeningMatch {
  entry: ScreeningEntry;
  /** 0–100. */
  score: number;
  /** Which of the entry's names matched. */
  matchedName: string;
  /** Plain-language notes for the person deciding. */
  notes: string[];
}

// ============================================================================
// Name comparison
// ============================================================================

/** Lower-case, unaccented, letters and digits only, single spaces. */
const NORMALISED = new Map<string, string>();
/** Letters that do not decompose into a base letter and an accent. */
const FOLD: Record<string, string> = {
  ø: 'o',
  ł: 'l',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
};

export function normaliseName(value: string): string {
  const known = NORMALISED.get(value);
  if (known !== undefined) return known;
  const out = normaliseUncached(value);
  // Screening compares the same list names against many people: remember them.
  if (NORMALISED.size > 200_000) NORMALISED.clear();
  NORMALISED.set(value, out);
  return out;
}

function normaliseUncached(value: string): string {
  return value
    .toLowerCase()
    .replace(/[øłßæœđðþı]/g, (ch) => FOLD[ch] ?? ch)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function jaro(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aHit = new Array<boolean>(a.length).fill(false);
  const bHit = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const from = Math.max(0, i - window);
    const to = Math.min(b.length - 1, i + window);
    for (let j = from; j <= to; j++) {
      if (bHit[j] || a[i] !== b[j]) continue;
      aHit[i] = true;
      bHit[j] = true;
      matches += 1;
      break;
    }
  }
  if (!matches) return 0;
  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aHit[i]) continue;
    while (!bHit[k]) k += 1;
    if (a[i] !== b[k]) transpositions += 1;
    k += 1;
  }
  return (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;
}

/** Jaro-Winkler: Jaro with a bonus for a shared prefix, which suits names. */
export function jaroWinkler(a: string, b: string): number {
  const base = jaro(a, b);
  let prefix = 0;
  while (prefix < 4 && prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }
  return base + prefix * 0.1 * (1 - base);
}

/**
 * How alike two names are, 0–100, ignoring word order, accents, punctuation
 * and single-letter initials. Each word of the shorter name is paired with its
 * best match in the longer one, so "Mokoena, Thandi" matches "Thandi P. Mokoena".
 */
export function nameSimilarity(a: string, b: string): number {
  const ta = normaliseName(a).split(' ').filter(Boolean);
  const tb = normaliseName(b).split(' ').filter(Boolean);
  if (!ta.length || !tb.length) return 0;
  const strip = (tokens: string[]) => {
    const long = tokens.filter((t) => t.length > 1);
    return long.length ? long : tokens;
  };
  const [short, long] =
    strip(ta).length <= strip(tb).length ? [strip(ta), strip(tb)] : [strip(tb), strip(ta)];
  const used = new Set<number>();
  let sum = 0;
  for (const token of short) {
    let best = 0;
    let bestAt = -1;
    long.forEach((other, i) => {
      if (used.has(i)) return;
      const s = jaroWinkler(token, other);
      if (s > best) {
        best = s;
        bestAt = i;
      }
    });
    if (bestAt >= 0) used.add(bestAt);
    sum += best;
  }
  // A one-word name that matches one word of a three-word name is weak evidence.
  const coverage = short.length === 1 && long.length > 1 ? 0.8 : 1;
  return Math.round((sum / short.length) * coverage * 100);
}

const yearOf = (value: string | undefined): number | null => {
  const m = /\b(1[89]\d\d|20\d\d)\b/.exec(value ?? '');
  return m ? Number(m[1]) : null;
};

const digits = (value: string | undefined) => (value ?? '').replace(/\W/g, '').toLowerCase();

export interface ScreenOptions {
  /** Minimum name similarity, 0–100. */
  threshold: number;
  /** Lower the score when both sides have a birth year and they differ. */
  useDateOfBirth: boolean;
  /** Most matches to return per list. */
  limit?: number;
}

/**
 * Compare one subject with a list. An identical ID or passport number is a
 * match at 100 whatever the name, and is never dropped by `limit`: the limit
 * only trims name matches. A name that is close enough is always
 * returned: a different birth year lowers its score, so it sorts below likelier
 * matches, but ruling out a namesake is a person's decision, not this function's.
 */
export function screenSubject(
  subject: ScreeningSubject,
  entries: readonly ScreeningEntry[],
  options: ScreenOptions,
): ScreeningMatch[] {
  const names = [subject.name, ...(subject.aliases ?? [])].filter((n) => normaliseName(n));
  const subjectId = digits(subject.idNumber);
  const subjectYear = yearOf(subject.dob);
  const matches: ScreeningMatch[] = [];
  const identityMatches: ScreeningMatch[] = [];
  for (const entry of entries) {
    const notes: string[] = [];
    if (subjectId.length >= 6 && subjectId === digits(entry.idNumber)) {
      identityMatches.push({
        entry,
        score: 100,
        matchedName: entry.name,
        notes: ['Identity number is the same'],
      });
      continue;
    }
    let score = 0;
    let matchedName = entry.name;
    for (const candidate of [entry.name, ...(entry.aliases ?? [])]) {
      for (const name of names) {
        const s = nameSimilarity(name, candidate);
        if (s > score) {
          score = s;
          matchedName = candidate;
        }
      }
    }
    if (score < options.threshold) continue;
    if (matchedName !== entry.name) notes.push(`Matched on the alias “${matchedName}”`);
    const entryYear = yearOf(entry.dob);
    if (options.useDateOfBirth && subjectYear && entryYear) {
      const gap = Math.abs(subjectYear - entryYear);
      if (gap === 0) notes.push('Year of birth is the same');
      else {
        notes.push(`Year of birth differs by ${gap} ${gap === 1 ? 'year' : 'years'}`);
        if (gap > 1) score = Math.max(0, score - 15);
      }
    } else if (!entryYear) notes.push('The list gives no date of birth');
    matches.push({ entry, score, matchedName, notes });
  }
  const limit = options.limit ?? 10;
  const byName = matches.sort((x, y) => y.score - x.score);
  const kept = byName.slice(0, limit);
  const dropped = byName.length - kept.length;
  if (dropped > 0 && kept.length > 0) {
    kept[kept.length - 1] = {
      ...kept[kept.length - 1],
      notes: [
        ...kept[kept.length - 1].notes,
        `${dropped} more ${dropped === 1 ? 'entry has' : 'entries have'} a similar name and ${dropped === 1 ? 'is' : 'are'} not shown: search the list itself before ruling this person out`,
      ],
    };
  }
  return [...identityMatches, ...kept];
}

// ============================================================================
// Reading list files
// ============================================================================

export interface ParsedList {
  entries: ScreeningEntry[];
  /** How the file was understood, for the upload summary. */
  format: 'un-xml' | 'csv' | 'ofac-csv' | 'json';
  /** Rows that had no usable name. */
  skipped: number;
}

/** Split CSV text into rows of cells, honouring quotes and embedded newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const delimiter =
    (text.split('\n', 1)[0].match(/;/g) ?? []).length >
    (text.split('\n', 1)[0].match(/,/g) ?? []).length
      ? ';'
      : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

const HEADER_KEYS: Array<[keyof ScreeningEntry | 'first' | 'last', RegExp]> = [
  ['name', /^(full ?name|name|entity ?name|primary ?name|names?)$/],
  ['first', /^(first ?names?|given ?names?|forenames?)$/],
  ['last', /^(surname|last ?name|family ?name)$/],
  ['aliases', /^(alias(es)?|aka|also known as|other names?)$/],
  ['dob', /^(dob|date of birth|birth ?date|year of birth)$/],
  [
    'idNumber',
    /^(id ?(number|no)?|identity ?(number|no)|passport( ?(number|no))?|document ?(number|no))$/,
  ],
  ['nationality', /^(nationality|country|citizenship)$/],
  ['kind', /^(type|kind|entity ?type)$/],
  ['reference', /^(ref(erence)?( ?(number|no))?|list ?id|uid|entry ?id)$/],
  ['details', /^(details?|position|office|designation|programme?|remarks?|comments?|reason)$/],
];

function fromCsv(rows: string[][]): ParsedList {
  const clean = (v: string | undefined) => (v ?? '').trim();
  const header = rows[0].map((h) => normaliseName(h));
  const map = new Map<string, number>();
  header.forEach((h, i) => {
    const hit = HEADER_KEYS.find(([, re]) => re.test(h));
    if (hit && !map.has(hit[0])) map.set(hit[0], i);
  });
  const entries: ScreeningEntry[] = [];
  let skipped = 0;
  // A header row names its columns; the OFAC SDN file has none (id, name, type, programme…).
  if (!map.has('name') && !(map.has('first') || map.has('last'))) {
    // Only read it as the OFAC file when it looks like one: a numeric id in the
    // first column on (nearly) every row. Anything else is a file with a header
    // this reader does not know, and guessing its columns would load rubbish
    // that then counts as a sanctions check.
    const numbered = rows.filter((r) => /^\d+$/.test(clean(r[0]))).length;
    if (rows.length === 0 || numbered / rows.length < 0.9) {
      throw new Error(
        `No name column was found. The first row reads: ${rows[0]
          .map((h) => `“${clean(h)}”`)
          .slice(0, 8)
          .join(
            ', ',
          )}. Rename the column that holds the names to “Name” and upload the file again.`,
      );
    }
    for (const r of rows) {
      const name = clean(r[1]);
      if (!name || name === '-0-') {
        skipped += 1;
        continue;
      }
      const kind = /individual/i.test(clean(r[2])) ? 'individual' : 'entity';
      const details = [clean(r[3]), clean(r[11])].filter((v) => v && v !== '-0-').join(' · ');
      entries.push({ name, kind, reference: clean(r[0]), ...(details ? { details } : {}) });
    }
    return { entries, format: 'ofac-csv', skipped };
  }
  const at = (r: string[], key: string) => (map.has(key) ? clean(r[map.get(key)!]) : '');
  for (const r of rows.slice(1)) {
    const name = at(r, 'name') || [at(r, 'first'), at(r, 'last')].filter(Boolean).join(' ');
    if (!name) {
      skipped += 1;
      continue;
    }
    const aliases = at(r, 'aliases')
      .split(/[;|]/)
      .map((a) => a.trim())
      .filter(Boolean);
    const kind = at(r, 'kind');
    entries.push({
      name,
      ...(aliases.length ? { aliases } : {}),
      ...(at(r, 'dob') ? { dob: at(r, 'dob') } : {}),
      ...(at(r, 'idNumber') ? { idNumber: at(r, 'idNumber') } : {}),
      ...(at(r, 'nationality') ? { nationality: at(r, 'nationality') } : {}),
      ...(kind
        ? { kind: /entity|company|organisation|org/i.test(kind) ? 'entity' : 'individual' }
        : {}),
      ...(at(r, 'reference') ? { reference: at(r, 'reference') } : {}),
      ...(at(r, 'details') ? { details: at(r, 'details') } : {}),
    });
  }
  return { entries, format: 'csv', skipped };
}

const decodeXml = (v: string) =>
  v
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const tag = (block: string, name: string) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? decodeXml(m[1]) : '';
};
const tags = (block: string, name: string) =>
  [...block.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'gi'))].map((m) => m[1]);

/** The UN Security Council consolidated list, which is what the FIC republishes. */
function fromUnXml(text: string): ParsedList {
  const entries: ScreeningEntry[] = [];
  let skipped = 0;
  const read = (block: string, kind: 'individual' | 'entity') => {
    const name = ['FIRST_NAME', 'SECOND_NAME', 'THIRD_NAME', 'FOURTH_NAME']
      .map((t) => tag(block, t))
      .filter(Boolean)
      .join(' ');
    if (!name) {
      skipped += 1;
      return;
    }
    const aliasTag = kind === 'individual' ? 'INDIVIDUAL_ALIAS' : 'ENTITY_ALIAS';
    const aliases = tags(block, aliasTag)
      .map((a) => tag(a, 'ALIAS_NAME'))
      .filter(Boolean);
    const birth = tags(block, 'INDIVIDUAL_DATE_OF_BIRTH')[0] ?? '';
    const dob = (tag(birth, 'DATE') || tag(birth, 'YEAR') || tag(birth, 'FROM_YEAR')).slice(0, 10);
    const idNumber = tag(tags(block, 'INDIVIDUAL_DOCUMENT')[0] ?? '', 'NUMBER');
    const nationality = tag(tags(block, 'NATIONALITY')[0] ?? '', 'VALUE');
    const details = [tag(block, 'UN_LIST_TYPE'), tag(tags(block, 'DESIGNATION')[0] ?? '', 'VALUE')]
      .filter(Boolean)
      .join(' · ');
    entries.push({
      name,
      kind,
      ...(aliases.length ? { aliases } : {}),
      ...(dob ? { dob } : {}),
      ...(idNumber ? { idNumber } : {}),
      ...(nationality ? { nationality } : {}),
      ...(tag(block, 'REFERENCE_NUMBER') ? { reference: tag(block, 'REFERENCE_NUMBER') } : {}),
      ...(details ? { details } : {}),
    });
  };
  tags(text, 'INDIVIDUAL').forEach((b) => read(b, 'individual'));
  tags(text, 'ENTITY').forEach((b) => read(b, 'entity'));
  return { entries, format: 'un-xml', skipped };
}

/**
 * Read a list file. Understands the UN consolidated XML, CSV with a header row,
 * the header-less OFAC SDN CSV, and a JSON array of entries. Throws with a
 * message the admin can act on when nothing usable is found.
 */
export function parseListFile(text: string, fileName: string): ParsedList {
  const body = text.replace(/^\uFEFF/, '').trim();
  if (!body) throw new Error('The file is empty.');
  let parsed: ParsedList;
  if (body.startsWith('<')) parsed = fromUnXml(body);
  else if (body.startsWith('[') || /\.json$/i.test(fileName)) {
    let raw: unknown;
    try {
      raw = JSON.parse(body);
    } catch {
      throw new Error('The file is not valid JSON.');
    }
    const list = Array.isArray(raw) ? raw : [];
    const text = (v: unknown) =>
      typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
    const entries: ScreeningEntry[] = [];
    for (const item of list) {
      const e = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const name = text(e.name);
      if (!name) continue;
      // Take only the fields screening reads, each as text: a number where a
      // string is expected would otherwise break every later screening run.
      const aliases = Array.isArray(e.aliases) ? e.aliases.map(text).filter(Boolean) : [];
      const optional = {
        idNumber: text(e.idNumber),
        dob: text(e.dob),
        nationality: text(e.nationality),
        reference: text(e.reference),
        details: text(e.details),
      };
      entries.push({
        name,
        ...(aliases.length ? { aliases } : {}),
        ...(e.kind === 'entity' || e.kind === 'individual' ? { kind: e.kind } : {}),
        ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v)),
      });
    }
    parsed = { entries, format: 'json', skipped: list.length - entries.length };
  } else parsed = fromCsv(parseCsv(body));
  if (!parsed.entries.length) {
    throw new Error(
      'No names were found. Use the UN consolidated XML, or a CSV with a “Name” column.',
    );
  }
  return parsed;
}

/** What changed between two versions of a list, by normalised name. */
export function diffEntries(
  before: readonly ScreeningEntry[],
  after: readonly ScreeningEntry[],
): { added: ScreeningEntry[]; removed: number } {
  const key = (e: ScreeningEntry) => `${normaliseName(e.name)}|${e.reference ?? ''}`;
  const old = new Set(before.map(key));
  const now = new Set(after.map(key));
  return {
    added: after.filter((e) => !old.has(key(e))),
    removed: before.filter((e) => !now.has(key(e))).length,
  };
}

/**
 * Whether a South African ID number is well formed: 13 digits, a real date of
 * birth and a correct check digit. This says nothing about whether Home
 * Affairs issued it.
 */
export function checkSaIdNumber(value: string): { valid: boolean; dob: string } {
  const id = value.replace(/\s/g, '');
  if (!/^\d{13}$/.test(id)) return { valid: false, dob: '' };
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    let d = Number(id[12 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  const yy = Number(id.slice(0, 2));
  const mm = Number(id.slice(2, 4));
  const dd = Number(id.slice(4, 6));
  const year = yy + (yy <= new Date().getUTCFullYear() % 100 ? 2000 : 1900);
  const date = new Date(Date.UTC(year, mm - 1, dd));
  const real = date.getUTCMonth() === mm - 1 && date.getUTCDate() === dd;
  return {
    valid: sum % 10 === 0 && real,
    dob: real ? date.toISOString().slice(0, 10) : '',
  };
}
