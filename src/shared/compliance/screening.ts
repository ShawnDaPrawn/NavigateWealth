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
  /** Entries already dealt with: left out before `limit` applies, so they cannot hide a new one. */
  skip?: (entry: ScreeningEntry) => boolean;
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
    if (score < options.threshold || options.skip?.(entry)) continue;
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
  const byName = matches.sort((x, y) => y.score - x.score);
  const kept = byName.slice(0, options.limit ?? 10);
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

export interface ListFileSummary {
  format: ParsedList['format'];
  skipped: number;
  entries: number;
}

/**
 * How many entries one upload request should carry.
 *
 * An edge worker has 2 seconds of CPU for its whole life. A single request
 * that parses and stores a multi-megabyte list spends that budget and the
 * runtime stops it. Callers stream the file and send about this many entries
 * at a time.
 */
export const LIST_UPLOAD_PART_ENTRIES = 500;

/** The most entries one list version may hold. A 40 MB file of real rows fits. */
export const MAX_LIST_ENTRIES = 500_000;

const NO_NAMES = 'No names were found. Use the UN consolidated XML, or a CSV with a “Name” column.';

/** Split CSV text into rows of cells, honouring quotes and embedded newlines. */
export function parseCsv(text: string): string[][] {
  return [...csvRows(text, csvDelimiter(text))];
}

function csvDelimiter(text: string): ',' | ';' {
  const first = text.split('\n', 1)[0];
  return (first.match(/;/g) ?? []).length > (first.match(/,/g) ?? []).length ? ';' : ',';
}

function* csvRows(text: string, delimiter: string): Generator<string[]> {
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const finish = (): string[] | null => {
    row.push(cell);
    cell = '';
    const done = row;
    row = [];
    return done.some((c) => c.trim()) ? done : null;
  };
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
      const done = finish();
      if (done) yield done;
    } else cell += ch;
  }
  const tail = finish();
  if (tail) yield tail;
}

const HEADER_KEYS: Array<[keyof ScreeningEntry | 'first' | 'last', RegExp]> = [
  ['name', /^(full ?names?|names?|entity ?name|primary ?name)$/],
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

const cleanCell = (v: string | undefined) => (v ?? '').trim();

function columnMap(header: string[]): Map<string, number> | null {
  const map = new Map<string, number>();
  header.forEach((cell, i) => {
    const hit = HEADER_KEYS.find(([, re]) => re.test(normaliseName(cell)));
    if (hit && !map.has(hit[0])) map.set(hit[0], i);
  });
  return map.has('name') || (map.has('first') && map.has('last')) ? map : null;
}

function namedCsvEntry(row: string[], map: Map<string, number>): ScreeningEntry | null {
  const at = (key: string) => (map.has(key) ? cleanCell(row[map.get(key)!]) : '');
  // “Name” beside “Surname” holds first names: join them, unless the surname is in it already.
  const [full, last] = [at('name'), at('last')];
  const whole = full !== last && ` ${normaliseName(full)} `.includes(` ${normaliseName(last)} `);
  const name = whole ? full : [full || at('first'), last].filter(Boolean).join(' ');
  if (!name) return null;
  const aliases = at('aliases')
    .split(/\s*[;|]\s*/)
    .filter(Boolean);
  const kind = at('kind');
  return {
    name,
    ...(aliases.length ? { aliases } : {}),
    ...(at('dob') ? { dob: at('dob') } : {}),
    ...(at('idNumber') ? { idNumber: at('idNumber') } : {}),
    ...(at('nationality') ? { nationality: at('nationality') } : {}),
    ...(kind
      ? { kind: /entity|company|organisation|org/i.test(kind) ? 'entity' : 'individual' }
      : {}),
    ...(at('reference') ? { reference: at('reference') } : {}),
    ...(at('details') ? { details: at('details') } : {}),
  };
}

/** Header-less OFAC SDN row: id, name, type, programme, … */
function ofacCsvEntry(row: string[]): ScreeningEntry | null {
  const name = cleanCell(row[1]);
  if (!name || name === '-0-') return null;
  const kind = /individual/i.test(cleanCell(row[2])) ? 'individual' : 'entity';
  const details = [cleanCell(row[3]), cleanCell(row[11])]
    .filter((v) => v && v !== '-0-')
    .join(' · ');
  return { name, kind, reference: cleanCell(row[0]), ...(details ? { details } : {}) };
}

function missingNameColumn(header: string[]): string {
  return `No name column was found. The first row reads: ${header
    .map((h) => `“${cleanCell(h)}”`)
    .slice(0, 8)
    .join(', ')}. Rename the column that holds the names to “Name” and upload the file again.`;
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

function unEntry(block: string, kind: 'individual' | 'entity'): ScreeningEntry | null {
  const name = ['FIRST_NAME', 'SECOND_NAME', 'THIRD_NAME', 'FOURTH_NAME']
    .map((t) => tag(block, t))
    .filter(Boolean)
    .join(' ');
  if (!name) return null;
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
  return {
    name,
    kind,
    ...(aliases.length ? { aliases } : {}),
    ...(dob ? { dob } : {}),
    ...(idNumber ? { idNumber } : {}),
    ...(nationality ? { nationality } : {}),
    ...(tag(block, 'REFERENCE_NUMBER') ? { reference: tag(block, 'REFERENCE_NUMBER') } : {}),
    ...(details ? { details } : {}),
  };
}

function* xmlBlocks(xml: string, name: string): Generator<string> {
  const re = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) yield match[1];
}

/** A number or a string, trimmed. Anything else is empty. */
const jsonText = (v: unknown) =>
  typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';

function jsonEntry(item: unknown): ScreeningEntry | null {
  const e = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
  const name = jsonText(e.name);
  if (!name) return null;
  // Take only the fields screening reads, each as text: a number where a
  // string is expected would otherwise break every later screening run.
  const aliases = Array.isArray(e.aliases) ? e.aliases.map(jsonText).filter(Boolean) : [];
  const optional = {
    idNumber: jsonText(e.idNumber),
    dob: jsonText(e.dob),
    nationality: jsonText(e.nationality),
    reference: jsonText(e.reference),
    details: jsonText(e.details),
  };
  return {
    name,
    ...(aliases.length ? { aliases } : {}),
    ...(e.kind === 'entity' || e.kind === 'individual' ? { kind: e.kind } : {}),
    ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v)),
  };
}

function* jsonItems(body: string): Generator<unknown> {
  let i = 0;
  const skipWs = () => {
    while (i < body.length && jsonWs(body[i])) i += 1;
  };
  skipWs();
  if (body[i] !== '[') {
    try {
      JSON.parse(body);
    } catch {
      throw new Error('The file is not valid JSON.');
    }
    return;
  }
  i += 1;
  skipWs();
  if (body[i] === ']') {
    i += 1;
    skipWs();
    if (i < body.length) throw new Error('The file is not valid JSON.');
    return;
  }
  for (;;) {
    const start = i;
    i = endOfJsonValue(body, i);
    let item: unknown;
    try {
      item = JSON.parse(body.slice(start, i));
    } catch {
      throw new Error('The file is not valid JSON.');
    }
    yield item;
    skipWs();
    if (body[i] === ',') {
      i += 1;
      skipWs();
      continue;
    }
    if (body[i] === ']') {
      i += 1;
      skipWs();
      if (i < body.length) throw new Error('The file is not valid JSON.');
      return;
    }
    throw new Error('The file is not valid JSON.');
  }
}

const jsonWs = (ch: string | undefined) => ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t';

function endOfJsonValue(body: string, i: number): number {
  const c = body[i];
  if (c === '"') return endOfJsonString(body, i);
  if (c === '{' || c === '[') return endOfJsonContainer(body, i);
  if (c === '-' || (c >= '0' && c <= '9')) return endOfJsonNumber(body, i);
  if (body.startsWith('true', i)) return i + 4;
  if (body.startsWith('false', i)) return i + 5;
  if (body.startsWith('null', i)) return i + 4;
  throw new Error('The file is not valid JSON.');
}

function endOfJsonString(body: string, i: number): number {
  i += 1;
  while (i < body.length) {
    if (body[i] === '\\') {
      i += 2;
      continue;
    }
    if (body[i] === '"') return i + 1;
    i += 1;
  }
  throw new Error('The file is not valid JSON.');
}

function endOfJsonContainer(body: string, i: number): number {
  let depth = 0;
  while (i < body.length) {
    const c = body[i];
    if (c === '"') {
      i = endOfJsonString(body, i);
      continue;
    }
    if (c === '{' || c === '[') depth += 1;
    else if (c === '}' || c === ']') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  throw new Error('The file is not valid JSON.');
}

function endOfJsonNumber(body: string, i: number): number {
  if (body[i] === '-') i += 1;
  if (body[i] === '0') i += 1;
  else if (body[i] >= '1' && body[i] <= '9') while (body[i] >= '0' && body[i] <= '9') i += 1;
  else throw new Error('The file is not valid JSON.');
  if (body[i] === '.') {
    i += 1;
    if (!(body[i] >= '0' && body[i] <= '9')) throw new Error('The file is not valid JSON.');
    while (body[i] >= '0' && body[i] <= '9') i += 1;
  }
  if (body[i] === 'e' || body[i] === 'E') {
    i += 1;
    if (body[i] === '+' || body[i] === '-') i += 1;
    if (!(body[i] >= '0' && body[i] <= '9')) throw new Error('The file is not valid JSON.');
    while (body[i] >= '0' && body[i] <= '9') i += 1;
  }
  return i;
}

interface Batcher {
  push(entry: ScreeningEntry | null): ScreeningEntry[] | null;
  rest(): ScreeningEntry[] | null;
  readonly entries: number;
  readonly skipped: number;
}

function makeBatcher(size: number): Batcher {
  let batch: ScreeningEntry[] = [];
  let entries = 0;
  let skipped = 0;
  return {
    push(entry) {
      if (!entry) {
        skipped += 1;
        return null;
      }
      batch.push(entry);
      entries += 1;
      if (batch.length < size) return null;
      const ready = batch;
      batch = [];
      return ready;
    },
    rest() {
      if (!batch.length) return null;
      const ready = batch;
      batch = [];
      return ready;
    },
    get entries() {
      return entries;
    },
    get skipped() {
      return skipped;
    },
  };
}

interface FormatHolder {
  format: ParsedList['format'] | '';
}

function* walkCsv(
  body: string,
  size: number,
  holder: FormatHolder,
): Generator<ScreeningEntry[], ListFileSummary> {
  const delimiter = csvDelimiter(body);
  const rows = csvRows(body, delimiter);
  const first = rows.next();
  if (first.done) throw new Error(NO_NAMES);
  const map = columnMap(first.value);
  const batch = makeBatcher(size);
  if (map) {
    holder.format = 'csv';
    for (const row of rows) {
      const ready = batch.push(namedCsvEntry(row, map));
      if (ready) yield ready;
    }
  } else {
    // A header row names its columns; the OFAC SDN file has none (id, name,
    // type, programme…). Only read it as that file when a numeric id is in
    // the first column on (nearly) every row. Anything else is a header this
    // reader does not know, and guessing its columns would load rubbish that
    // then counts as a sanctions check.
    let counted = 1;
    let numbered = /^\d+$/.test(cleanCell(first.value[0])) ? 1 : 0;
    for (const row of rows) {
      counted += 1;
      if (/^\d+$/.test(cleanCell(row[0]))) numbered += 1;
    }
    if (numbered / counted < 0.9) throw new Error(missingNameColumn(first.value));
    holder.format = 'ofac-csv';
    for (const row of csvRows(body, delimiter)) {
      const ready = batch.push(ofacCsvEntry(row));
      if (ready) yield ready;
    }
  }
  const rest = batch.rest();
  if (rest) yield rest;
  if (!batch.entries) throw new Error(NO_NAMES);
  return {
    format: holder.format as ParsedList['format'],
    skipped: batch.skipped,
    entries: batch.entries,
  };
}

function* walkXml(
  body: string,
  size: number,
  holder: FormatHolder,
): Generator<ScreeningEntry[], ListFileSummary> {
  holder.format = 'un-xml';
  const batch = makeBatcher(size);
  for (const kind of ['individual', 'entity'] as const) {
    const tagName = kind === 'individual' ? 'INDIVIDUAL' : 'ENTITY';
    for (const block of xmlBlocks(body, tagName)) {
      const ready = batch.push(unEntry(block, kind));
      if (ready) yield ready;
    }
  }
  const rest = batch.rest();
  if (rest) yield rest;
  if (!batch.entries) throw new Error(NO_NAMES);
  return { format: 'un-xml', skipped: batch.skipped, entries: batch.entries };
}

function* walkJson(
  body: string,
  size: number,
  holder: FormatHolder,
): Generator<ScreeningEntry[], ListFileSummary> {
  holder.format = 'json';
  const batch = makeBatcher(size);
  for (const item of jsonItems(body)) {
    const ready = batch.push(jsonEntry(item));
    if (ready) yield ready;
  }
  const rest = batch.rest();
  if (rest) yield rest;
  if (!batch.entries) throw new Error(NO_NAMES);
  return { format: 'json', skipped: batch.skipped, entries: batch.entries };
}

function* walkListFile(
  text: string,
  fileName: string,
  batchSize: number,
  holder: FormatHolder,
): Generator<ScreeningEntry[], ListFileSummary> {
  const body = text.replace(/^\uFEFF/, '').trim();
  if (!body) throw new Error('The file is empty.');
  const size = Math.max(1, Math.floor(batchSize) || LIST_UPLOAD_PART_ENTRIES);
  if (body.startsWith('<')) return yield* walkXml(body, size, holder);
  if (body.startsWith('[') || /\.json$/i.test(fileName)) return yield* walkJson(body, size, holder);
  return yield* walkCsv(body, size, holder);
}

export interface ListFileReader {
  /** Set once the first batch is pulled. Empty when the file could not be read. */
  readonly format: ParsedList['format'] | '';
  /** Valid after {@link next} returns null. */
  readonly skipped: number;
  /** Valid after {@link next} returns null. */
  readonly entries: number;
  /**
   * The next batch, or null when the file is finished.
   * A batch is only valid until the following call.
   */
  next(): ScreeningEntry[] | null;
}

/**
 * Read a list file one batch at a time, without keeping every row.
 *
 * The first call parses only as far as the first batch (a named CSV) or the
 * whole file when the format can only be decided by looking at every row
 * (the header-less OFAC file). Throws with a message the admin can act on
 * when nothing usable is found.
 */
export function openListFile(
  text: string,
  fileName: string,
  batchSize = LIST_UPLOAD_PART_ENTRIES,
): ListFileReader {
  const holder: FormatHolder = { format: '' };
  const gen = walkListFile(text, fileName, batchSize, holder);
  let summary: ListFileSummary | null = null;
  return {
    get format() {
      return holder.format;
    },
    get skipped() {
      return summary?.skipped ?? 0;
    },
    get entries() {
      return summary?.entries ?? 0;
    },
    next() {
      if (summary) return null;
      const step = gen.next();
      if (step.done) {
        summary = step.value;
        return null;
      }
      return step.value;
    },
  };
}

/**
 * Read a list file. Understands the UN consolidated XML, CSV with a header row,
 * the header-less OFAC SDN CSV, and a JSON array of entries. Throws with a
 * message the admin can act on when nothing usable is found.
 */
export function parseListFile(text: string, fileName: string): ParsedList {
  const reader = openListFile(text, fileName, Number.MAX_SAFE_INTEGER);
  const entries: ScreeningEntry[] = [];
  for (;;) {
    const batch = reader.next();
    if (!batch) break;
    entries.push(...batch);
  }
  return { entries, format: reader.format as ParsedList['format'], skipped: reader.skipped };
}

/** The same identity {@link diffEntries} uses: normalised name plus the list's own reference. */
export function entryKey(entry: Pick<ScreeningEntry, 'name' | 'reference'>): string {
  return `${normaliseName(entry.name)}|${entry.reference ?? ''}`;
}

/**
 * Per-entry set difference on keys from {@link entryKey}.
 * Repeated keys are counted once per entry, which is what {@link diffEntries} does,
 * so splitting the keys into buckets and summing the results stays exact.
 */
export function diffEntryKeys(
  before: readonly string[],
  after: readonly string[],
): { added: number; removed: number } {
  const old = new Set(before);
  const now = new Set(after);
  let added = 0;
  let removed = 0;
  for (const key of after) if (!old.has(key)) added += 1;
  for (const key of before) if (!now.has(key)) removed += 1;
  return { added, removed };
}

/** What changed between two versions of a list, by normalised name. */
export function diffEntries(
  before: readonly ScreeningEntry[],
  after: readonly ScreeningEntry[],
): { added: ScreeningEntry[]; removed: number } {
  const old = new Set(before.map(entryKey));
  const now = new Set(after.map(entryKey));
  return {
    added: after.filter((e) => !old.has(entryKey(e))),
    removed: before.filter((e) => !now.has(entryKey(e))).length,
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
