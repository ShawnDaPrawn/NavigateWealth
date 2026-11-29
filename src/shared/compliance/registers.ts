/**
 * The registers a Category I financial services provider keeps, as data: what
 * each one is, the law behind it, and its columns. The admin page renders any
 * register from its definition, and the Excel export uses the same columns, so
 * a register on screen and its download can never disagree.
 *
 * Imported by the SPA and by the Deno edge function: no aliases, no runtime
 * imports.
 */

export type ColumnType = 'text' | 'long' | 'date' | 'money' | 'number' | 'choice' | 'status';

export interface RegisterColumn {
  key: string;
  label: string;
  type: ColumnType;
  options?: readonly string[];
  required?: boolean;
}

export interface RegisterDefinition {
  id: string;
  group: 'Advice' | 'Conduct' | 'People' | 'Money laundering control' | 'Privacy' | 'Practice';
  name: string;
  basis: string;
  /**
   * `manual`: staff add entries. `reports`: built from finalised risk reports.
   * `entities`: built from the company and trust records. The built ones are
   * never edited by hand.
   */
  source: 'manual' | 'reports' | 'entities';
  /** Only the compliance officer may open it (FICA s29: no tipping off). */
  restricted?: boolean;
  /** One sentence shown under the title. */
  guidance: string;
  columns: RegisterColumn[];
}

/** Status words that mean "still needs attention", for the amber styling. */
export const OPEN_STATUSES: readonly string[] = [
  'Open',
  'Fix in progress',
  'Being assessed',
  'Underwriting',
  'Behind',
  'Submitted',
];
export const BAD_STATUSES: readonly string[] = ['Missing', 'Overdue', 'Referred to the Ombud'];

const text = (key: string, label: string, required = false): RegisterColumn => ({
  key,
  label,
  type: 'text',
  ...(required ? { required } : {}),
});
const long = (key: string, label: string): RegisterColumn => ({ key, label, type: 'long' });
const date = (key: string, label: string, required = false): RegisterColumn => ({
  key,
  label,
  type: 'date',
  ...(required ? { required } : {}),
});
const money = (key: string, label: string): RegisterColumn => ({ key, label, type: 'money' });
const choice = (key: string, label: string, options: readonly string[]): RegisterColumn => ({
  key,
  label,
  type: 'choice',
  options,
});
const status = (options: readonly string[]): RegisterColumn => ({
  key: 'status',
  label: 'Status',
  type: 'status',
  options,
});
const YES_NO = ['Yes', 'No'] as const;
const LEVEL = ['Low', 'Medium', 'High'] as const;

export const GIFT_LIMIT_RAND = 1000;

export const REGISTERS: readonly RegisterDefinition[] = [
  {
    id: 'new-business',
    group: 'Advice',
    name: 'New business',
    basis: 'FAIS General Code s3(2), s9',
    source: 'manual',
    guidance: 'Every product sold or changed, and whether a record of advice was issued.',
    columns: [
      date('date', 'Date', true),
      text('client', 'Client', true),
      text('product', 'Product', true),
      text('provider', 'Provider'),
      choice('type', 'Type', ['New', 'Transfer', 'Top-up', 'Replacement']),
      text('amount', 'Premium or amount'),
      text('recordOfAdvice', 'Record of advice'),
      text('adviser', 'Adviser'),
      status(['Submitted', 'Underwriting', 'Issued', 'Missing']),
    ],
  },
  {
    id: 'replacements',
    group: 'Advice',
    name: 'Replacements',
    basis: 'FAIS General Code s8(1)(d)',
    source: 'manual',
    guidance: 'Each product replaced, and proof the client saw the comparison.',
    columns: [
      date('date', 'Date', true),
      text('client', 'Client', true),
      text('replaced', 'Product replaced', true),
      text('replacement', 'New product', true),
      text('comparison', 'Comparison given'),
      choice('signed', 'Client signed', YES_NO),
      text('adviser', 'Adviser'),
    ],
  },
  {
    id: 'complaints',
    group: 'Conduct',
    name: 'Complaints',
    basis: 'FAIS General Code s16–20',
    source: 'manual',
    guidance:
      'Acknowledge within 3 business days and answer within 6 weeks. After that the client may go to the FAIS Ombud.',
    columns: [
      text('reference', 'Ref'),
      date('received', 'Received', true),
      text('client', 'Client', true),
      long('about', 'About'),
      choice('category', 'Category', [
        'Advice',
        'Fees and costs',
        'Service',
        'Administration',
        'Product performance',
        'Other',
      ]),
      text('adviser', 'Adviser'),
      date('answered', 'Answered'),
      long('outcome', 'Outcome'),
      status(['Open', 'Resolved', 'Referred to the Ombud']),
    ],
  },
  {
    id: 'conflicts',
    group: 'Conduct',
    name: 'Conflicts of interest',
    basis: 'FAIS General Code s3A',
    source: 'manual',
    guidance: 'Every actual or potential conflict, and how it is managed and disclosed.',
    columns: [
      date('date', 'Date', true),
      text('person', 'Person', true),
      long('conflict', 'Conflict'),
      text('thirdParty', 'Third party'),
      long('managed', 'How it is managed'),
      choice('disclosed', 'Disclosed to clients', YES_NO),
      date('reviewed', 'Reviewed'),
    ],
  },
  {
    id: 'gifts',
    group: 'Conduct',
    name: 'Gifts and financial interests',
    basis: `FAIS General Code s3A (R${GIFT_LIMIT_RAND.toLocaleString('en-ZA')} a year per third party)`,
    source: 'manual',
    guidance:
      'The running total per person and third party is worked out for you. Over the yearly limit is flagged.',
    columns: [
      date('date', 'Date', true),
      text('person', 'Staff member', true),
      choice('direction', 'Given or received', ['Received', 'Given']),
      text('thirdParty', 'Third party', true),
      text('description', 'Description'),
      money('value', 'Value'),
      text('approvedBy', 'Approved by'),
    ],
  },
  {
    id: 'associates',
    group: 'Conduct',
    name: 'Ownership interests and associates',
    basis: 'FAIS General Code s3A(2)',
    source: 'manual',
    guidance: 'Ownership interests held or given, and third parties we are associated with.',
    columns: [
      text('entity', 'Entity', true),
      text('relationship', 'Relationship'),
      long('interest', 'Nature of the interest'),
      text('share', 'Share held'),
      choice('disclosed', 'Disclosed to clients', ['Yes', 'No', 'Not needed']),
      date('reviewed', 'Reviewed'),
    ],
  },
  {
    id: 'advertising',
    group: 'Conduct',
    name: 'Advertising approvals',
    basis: 'FAIS General Code s14',
    source: 'manual',
    guidance: 'Each advertisement or public post, what was checked, and who approved it.',
    columns: [
      date('date', 'Date', true),
      text('material', 'Material', true),
      text('channel', 'Where it ran'),
      long('checked', 'Claims checked'),
      text('approvedBy', 'Approved by'),
      status(['Approved', 'Withdrawn']),
    ],
  },
  {
    id: 'breaches',
    group: 'Conduct',
    name: 'Breaches and non-compliance',
    basis: 'FAIS s17; Financial Sector Regulation Act',
    source: 'manual',
    guidance: 'Anything that went wrong against a rule, what it affected and how it was fixed.',
    columns: [
      date('found', 'Date found', true),
      text('rule', 'Rule', true),
      long('what', 'What happened'),
      text('impact', 'Impact'),
      long('fix', 'Fix'),
      choice('reported', 'Reported to regulator', ['Not required', 'Yes']),
      status(['Fix in progress', 'Closed']),
    ],
  },
  {
    id: 'representatives',
    group: 'People',
    name: 'Representatives and key individuals',
    basis: 'FAIS s13(3); s8',
    source: 'manual',
    guidance: 'Tell the FSCA within 15 days when this register changes.',
    columns: [
      text('name', 'Name', true),
      text('role', 'Role'),
      text('categories', 'Product categories'),
      date('appointed', 'Appointed'),
      text('supervision', 'Supervision'),
      text('exam', 'Regulatory exam'),
      text('debarment', 'Debarment check'),
      status(['Active', 'Supervised', 'Removed']),
    ],
  },
  {
    id: 'training',
    group: 'People',
    name: 'Training and CPD',
    basis: 'Fit and proper requirements (BN 194 of 2017); FICA s43',
    source: 'manual',
    guidance: 'Hours for the CPD cycle (1 June to 31 May) and FICA training for everyone.',
    columns: [
      date('date', 'Date', true),
      text('person', 'Person', true),
      text('training', 'Training', true),
      text('provider', 'Provider'),
      { key: 'hours', label: 'CPD hours', type: 'number' },
      text('evidence', 'Evidence'),
    ],
  },
  {
    id: 'debarments',
    group: 'People',
    name: 'Debarments',
    basis: 'FAIS s14',
    source: 'manual',
    guidance: 'Each debarment, the process followed and when the FSCA was told.',
    columns: [
      date('date', 'Date', true),
      text('representative', 'Representative', true),
      long('reason', 'Reason'),
      long('process', 'Process followed'),
      date('notified', 'FSCA notified'),
      text('outcome', 'Outcome'),
    ],
  },
  {
    id: 'due-diligence',
    group: 'Money laundering control',
    name: 'Client due diligence',
    basis: 'FICA s21–21H, s22',
    source: 'reports',
    guidance: 'Built from finalised risk reports. Open a report to see its evidence.',
    columns: [
      text('client', 'Client'),
      text('kind', 'Type'),
      { key: 'score', label: 'Risk score', type: 'number' },
      text('rating', 'Rating'),
      text('identity', 'Identity verified'),
      text('pep', 'PEP result'),
      text('sanctions', 'Sanctions result'),
      text('report', 'Report'),
      date('nextReview', 'Next review'),
    ],
  },
  {
    id: 'pep',
    group: 'Money laundering control',
    name: 'Politically exposed persons',
    basis: 'FICA s21F–21H',
    source: 'reports',
    guidance: 'Built from reports where a politically exposed person was confirmed.',
    columns: [
      text('client', 'Client'),
      text('kind', 'Type'),
      text('position', 'Position or listing'),
      text('approvedBy', 'Approved by'),
      text('report', 'Report'),
      date('since', 'Since'),
      date('nextReview', 'Next review'),
    ],
  },
  {
    id: 'beneficial-ownership',
    group: 'Money laundering control',
    name: 'Beneficial ownership',
    basis: 'FICA s21B; PCC 59; Trust Property Control Act s11A',
    source: 'entities',
    guidance:
      'Built from the company and trust records as they stand today. Open an entity to change who is behind it.',
    columns: [
      text('entity', 'Entity'),
      text('kind', 'Type'),
      text('registration', 'Registration or IT number'),
      text('owner', 'Beneficial owner'),
      text('basis', 'Basis of ownership or control'),
      text('percentage', 'Percentage held'),
      text('identity', 'Identity'),
      date('identified', 'Date identified'),
      text('relationship', 'Relationship'),
    ],
  },
  {
    id: 'fic-reports',
    group: 'Money laundering control',
    name: 'Reports to the FIC',
    basis: 'FICA s28, s28A, s29',
    source: 'manual',
    restricted: true,
    guidance: 'Concerns raised by staff and what was filed. Never tell a client a report was made.',
    columns: [
      text('reference', 'goAML ref'),
      choice('type', 'Type', [
        'Suspicious transaction',
        'Cash over R49 999.99',
        'Terrorist property',
      ]),
      text('subject', 'About'),
      long('what', 'What was seen'),
      date('found', 'Found', true),
      date('deadline', 'Deadline'),
      date('filed', 'Filed'),
      status(['Being assessed', 'Filed in time', 'Filed late', 'No report needed']),
    ],
  },
  {
    id: 'staff-screening',
    group: 'Money laundering control',
    name: 'Staff screening',
    basis: 'FIC Directive 8',
    source: 'reports',
    guidance: 'Built from finalised staff reports.',
    columns: [
      text('person', 'Person'),
      { key: 'score', label: 'Score', type: 'number' },
      text('rating', 'Rating'),
      text('sanctions', 'Sanctions'),
      text('report', 'Report'),
      date('screened', 'Last screened'),
      date('nextReview', 'Next due'),
    ],
  },
  {
    id: 'data-incidents',
    group: 'Privacy',
    name: 'Data incidents',
    basis: 'POPIA s22',
    source: 'manual',
    guidance:
      'Tell the Information Regulator and the people affected as soon as reasonably possible.',
    columns: [
      date('date', 'Date', true),
      long('what', 'What happened'),
      text('data', 'Data affected'),
      text('people', 'People affected'),
      text('regulator', 'Regulator told'),
      text('subjects', 'People told'),
      status(['Open', 'Closed']),
    ],
  },
  {
    id: 'data-requests',
    group: 'Privacy',
    name: 'Data requests',
    basis: 'POPIA s23–25; PAIA',
    source: 'manual',
    guidance: 'Requests to see, correct or delete personal information. Answer within 30 days.',
    columns: [
      date('received', 'Received', true),
      text('from', 'From', true),
      choice('request', 'Request', [
        'Copy of personal information held',
        'Correct personal information',
        'Delete personal information',
        'Stop marketing',
        'Other',
      ]),
      date('due', 'Due'),
      date('answered', 'Answered'),
      status(['Open', 'Done']),
    ],
  },
  {
    id: 'records-destroyed',
    group: 'Privacy',
    name: 'Records destroyed',
    basis: 'POPIA s14; FICA s23',
    source: 'manual',
    guidance: 'What was destroyed once its retention period ended, and who authorised it.',
    columns: [
      date('date', 'Date', true),
      text('whose', 'Whose records', true),
      long('what', 'What was destroyed'),
      text('why', 'Why'),
      text('how', 'How'),
      text('authorisedBy', 'Authorised by'),
    ],
  },
  {
    id: 'suppliers',
    group: 'Practice',
    name: 'Suppliers and outsourcing',
    basis: 'FAIS General Code s3; POPIA s20–21',
    source: 'manual',
    guidance: 'Anyone who does work for us or holds client data, and the agreement in place.',
    columns: [
      text('supplier', 'Supplier', true),
      text('service', 'What they do'),
      choice('data', 'Client data shared', YES_NO),
      text('agreement', 'Agreement'),
      text('dueDiligence', 'Due diligence'),
      date('nextReview', 'Next review'),
    ],
  },
  {
    id: 'risks',
    group: 'Practice',
    name: 'Business risks',
    basis: 'FAIS General Code s11',
    source: 'manual',
    guidance:
      'Operational risks to the practice, who owns each one and when it was last looked at.',
    columns: [
      text('risk', 'Risk', true),
      choice('likelihood', 'Likelihood', LEVEL),
      choice('impact', 'Impact', LEVEL),
      long('controls', 'Controls'),
      text('owner', 'Owner'),
      date('reviewed', 'Reviewed'),
    ],
  },
];

export function registerById(id: string): RegisterDefinition | undefined {
  return REGISTERS.find((r) => r.id === id);
}

export interface RegisterEntry {
  id: string;
  registerId: string;
  /** Column key → value. Dates are YYYY-MM-DD. */
  values: Record<string, string>;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

/** The calendar year an entry belongs to: its first date column, else when it was added. */
export function entryYear(definition: RegisterDefinition, entry: RegisterEntry): number {
  const first = definition.columns.find((c) => c.type === 'date');
  const value = (first && entry.values[first.key]) || entry.createdAt;
  const year = Number(String(value).slice(0, 4));
  return Number.isFinite(year) && year > 1900 ? year : new Date(entry.createdAt).getUTCFullYear();
}

/**
 * A rand amount as a number. South Africans write the same amount as
 * "R 1 200,50", "1,200.50" and "1200.5": the last comma or point is the
 * decimal mark when one or two digits follow it, otherwise it groups thousands.
 */
export function parseRand(value: string | undefined): number {
  const raw = String(value ?? '').replace(/[^0-9.,-]/g, '');
  const mark = Math.max(raw.lastIndexOf(','), raw.lastIndexOf('.'));
  const decimals = mark >= 0 ? raw.length - mark - 1 : 0;
  const digits = (s: string) => s.replace(/[^0-9]/g, '');
  const text =
    mark >= 0 && decimals >= 1 && decimals <= 2
      ? `${digits(raw.slice(0, mark))}.${digits(raw.slice(mark + 1))}`
      : digits(raw);
  const n = Number(text);
  return Number.isFinite(n) ? (raw.startsWith('-') ? -n : n) : 0;
}

/** Whether a typed amount has a number in it at all. */
export function isRandAmount(value: string | undefined): boolean {
  return /\d/.test(String(value ?? ''));
}

/**
 * Running total of gifts for each person and third party within a calendar
 * year, keyed by entry id. General Code s3A caps it per third party per year.
 */
export function giftTotals(entries: readonly RegisterEntry[]): Record<string, number> {
  const sums = new Map<string, number>();
  const totals: Record<string, number> = {};
  const key = (e: RegisterEntry) =>
    [
      String(e.values.date ?? '').slice(0, 4),
      (e.values.person ?? '').trim().toLowerCase(),
      (e.values.thirdParty ?? '').trim().toLowerCase(),
      // Gifts given and gifts received are separate limits, never one total.
      (e.values.direction ?? '').trim().toLowerCase(),
    ].join('|');
  for (const e of entries) sums.set(key(e), (sums.get(key(e)) ?? 0) + parseRand(e.values.value));
  for (const e of entries) totals[e.id] = sums.get(key(e)) ?? 0;
  return totals;
}

/**
 * Business days after a date, for the FIC reporting deadlines. Weekends are
 * skipped; public holidays are not, so the date can fall a day or two early
 * around a holiday, never late.
 */
export function addBusinessDays(date: string, days: number): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

/** FICA reporting deadlines, in business days from when the firm became aware. */
export const FIC_DEADLINE_DAYS: Record<string, number> = {
  'Suspicious transaction': 15,
  'Cash over R49 999.99': 3,
  'Terrorist property': 5,
};

/** Missing required columns, by label. */
export function validateEntry(
  definition: RegisterDefinition,
  values: Record<string, string>,
): string[] {
  return definition.columns
    .filter((c) => {
      const value = String(values[c.key] ?? '').trim();
      if (c.required && !value) return true;
      // An amount that has no number in it would be stored as nought.
      return c.type === 'money' && value !== '' && !isRandAmount(value);
    })
    .map((c) => c.label);
}

// ============================================================================
// Obligations and file reviews
// ============================================================================

export interface Obligation {
  id: string;
  regulator: 'FIC' | 'FSCA' | 'Information Regulator' | 'Other';
  name: string;
  frequency: string;
  owner: string;
  /** YYYY-MM-DD, empty when it has no fixed date. */
  nextDue: string;
  lastDone: string;
  evidence: string;
}

/** A starting list of recurring duties. Dates are left empty for the firm to set. */
export const DEFAULT_OBLIGATIONS: ReadonlyArray<Omit<Obligation, 'id' | 'lastDone' | 'evidence'>> =
  [
    {
      regulator: 'FIC',
      name: 'Review and approve the RMCP',
      frequency: 'Every 12 months',
      owner: 'Key individual',
      nextDue: '',
    },
    {
      regulator: 'FIC',
      name: 'FICA training for all staff',
      frequency: 'Every 12 months',
      owner: 'Compliance officer',
      nextDue: '',
    },
    {
      regulator: 'FIC',
      name: 'Screen all staff',
      frequency: 'Every 12 months',
      owner: 'Key individual',
      nextDue: '',
    },
    {
      regulator: 'FIC',
      name: 'Keep goAML registration details current',
      frequency: 'When details change',
      owner: 'Compliance officer',
      nextDue: '',
    },
    {
      regulator: 'FIC',
      name: 'Update the screening lists',
      frequency: 'When a list changes',
      owner: 'Compliance officer',
      nextDue: '',
    },
    {
      regulator: 'FSCA',
      name: 'Compliance officer’s monitoring report to the key individual',
      frequency: 'Every month',
      owner: 'Compliance officer',
      nextDue: '',
    },
    {
      regulator: 'FSCA',
      name: 'Submit financial statements',
      frequency: '6 months after year end',
      owner: 'Key individual',
      nextDue: '',
    },
    {
      regulator: 'FSCA',
      name: 'Pay annual levies',
      frequency: 'On invoice',
      owner: 'Key individual',
      nextDue: '',
    },
    {
      regulator: 'FSCA',
      name: 'Update the representative register',
      frequency: 'Within 15 days of a change',
      owner: 'Key individual',
      nextDue: '',
    },
    {
      regulator: 'FSCA',
      name: 'Continuous professional development',
      frequency: 'By 31 May each year',
      owner: 'Each representative',
      nextDue: '',
    },
    {
      regulator: 'FSCA',
      name: 'Review the conflict of interest policy',
      frequency: 'Every 12 months',
      owner: 'Key individual',
      nextDue: '',
    },
    {
      regulator: 'FSCA',
      name: 'Renew professional indemnity cover',
      frequency: 'Every 12 months',
      owner: 'Key individual',
      nextDue: '',
    },
    {
      regulator: 'Information Regulator',
      name: 'Keep the information officer registered',
      frequency: 'When details change',
      owner: 'Information officer',
      nextDue: '',
    },
    {
      regulator: 'Information Regulator',
      name: 'Review the PAIA manual',
      frequency: 'Every 12 months',
      owner: 'Information officer',
      nextDue: '',
    },
  ];

export const DEFAULT_FILE_CHECKS: readonly string[] = [
  'Risk report finalised before the application',
  'Identity verified and sanctions screened',
  'Disclosure notice given before advice',
  'Needs analysis on file',
  'Record of advice issued and matches the product sold',
  'Replacement comparison signed, where a product was replaced',
  'Fees and commission disclosed in rand',
  'Client consent and privacy notice signed',
  'Source of funds evidence, where the rating needs it',
];

export interface FileReview {
  id: string;
  adviser: string;
  period: string;
  checks: string[];
  files: Array<{ client: string; failed: number[]; note: string }>;
  createdBy: string;
  createdAt: string;
}

export function fileReviewFindings(review: FileReview): number {
  return review.files.reduce((sum, f) => sum + f.failed.length, 0);
}
