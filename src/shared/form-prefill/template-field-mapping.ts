import type { FormTemplateField } from './types.ts';

export interface TemplateMappingOption {
  canonicalKey: string;
  label: string;
  /** What a box for it is called in a provider's form, in lower case and without signs. */
  aliases: string[];
}

export const TEMPLATE_MAPPING_OPTIONS: TemplateMappingOption[] = [
  {
    canonicalKey: 'profile_first_name',
    label: 'First name',
    aliases: [
      'first name',
      'first names',
      'given name',
      'given names',
      'forename',
      'forenames',
      'client first name',
    ],
  },
  {
    canonicalKey: 'profile_last_name',
    label: 'Last name',
    aliases: ['last name', 'surname', 'family name', 'client surname'],
  },
  {
    canonicalKey: 'derived:full_name',
    label: 'Full name',
    aliases: [
      'full name',
      'full names',
      'client full name',
      'name surname',
      'name and surname',
      'names and surname',
      'first name and surname',
      'first names and surname',
      'full name and surname',
      'full names and surname',
    ],
  },
  {
    canonicalKey: 'profile_email',
    label: 'Email',
    aliases: ['email', 'email address', 'e mail', 'e mail address'],
  },
  {
    canonicalKey: 'profile_phone_number',
    label: 'Phone',
    aliases: [
      'phone',
      'mobile',
      'mobile phone',
      'cellphone',
      'cell phone',
      'cell number',
      'cell no',
      'telephone',
      'tel',
      'contact number',
      'contact no',
    ],
  },
  {
    canonicalKey: 'profile_id_number',
    label: 'ID number',
    aliases: [
      'id number',
      'id no',
      'id nr',
      'sa id',
      'identity number',
      'identity no',
      'identity document number',
      // One box for either: it gets the passport number of somebody without an ID.
      'id passport',
      'id or passport',
      'id number passport',
      'id number or passport',
      'identity passport',
      'identity or passport',
      'identity number passport',
      'identity number or passport',
      'passport id',
      'passport or id',
    ],
  },
  {
    canonicalKey: 'profile_passport_number',
    label: 'Passport number',
    aliases: ['passport number', 'passport no', 'passport nr'],
  },
  {
    canonicalKey: 'profile_tax_number',
    label: 'Tax number',
    aliases: [
      'tax number',
      'tax no',
      'tax nr',
      'tax reference',
      'income tax number',
      'income tax no',
      'income tax reference',
    ],
  },
  {
    canonicalKey: 'profile_date_of_birth',
    label: 'Date of birth',
    aliases: ['date of birth', 'birth date', 'dob'],
  },
  {
    canonicalKey: 'profile_marital_status',
    label: 'Marital status',
    aliases: ['marital status', 'marriage status'],
  },
  {
    canonicalKey: 'derived:age_from_dob',
    label: 'Age',
    aliases: ['age', 'current age', 'client age'],
  },
  {
    canonicalKey: 'profile_gross_monthly_income',
    label: 'Gross monthly income',
    aliases: [
      'gross monthly income',
      'gross income',
      'gross salary',
      'monthly gross income',
      'gross monthly salary',
      'gross income per month',
    ],
  },
  {
    canonicalKey: 'profile_net_monthly_income',
    label: 'Net monthly income',
    aliases: [
      'net monthly income',
      'net income',
      'take home pay',
      'monthly net income',
      'net monthly salary',
      'net income per month',
    ],
  },
  {
    canonicalKey: 'profile_retirement_age',
    label: 'Retirement age',
    aliases: ['retirement age', 'planned retirement age', 'intended retirement age'],
  },
  {
    canonicalKey: 'profile_spouse_name',
    label: 'Spouse name',
    aliases: [
      'spouse name',
      'spouse full name',
      'spouse full names',
      'name of spouse',
      'full name of spouse',
      'full names of spouse',
      'partner name',
    ],
  },
  {
    canonicalKey: 'derived:dependant_count',
    label: 'Number of dependants',
    aliases: [
      'dependant count',
      'dependent count',
      'number of dependants',
      'number of dependents',
      'no of dependants',
      'no of dependents',
    ],
  },
  {
    canonicalKey: 'retirement_monthly_contribution',
    label: 'Retirement monthly contribution',
    aliases: [
      'retirement contribution',
      'monthly retirement contribution',
      'retirement monthly contribution',
    ],
  },
  {
    canonicalKey: 'retirement_fund_value_total',
    label: 'Retirement fund value',
    aliases: [
      'retirement capital',
      'current retirement capital',
      'retirement fund value',
      'current retirement savings',
    ],
  },
  {
    canonicalKey: 'risk_life_cover_total',
    label: 'Total life cover in force',
    // Not "life cover" by itself: on an application that is the cover applied for.
    aliases: [
      'existing life cover',
      'current life cover',
      'total life cover',
      'life cover total',
      'life cover in force',
    ],
  },
];

/** Where a box stands in the form. The number after one of these is not a person's. */
const PLACES = new Set(
  'page section part form subform topmost question item step field text txt box input'.split(' '),
);

/** Words that change nothing: who the client is, and how to fill in the box. */
const HARMLESS = new Set(
  (
    'client clients applicant member investor customer taxpayer proposer policy policyholder holder ' +
    'planholder owner life assured insured main principal primary personal contact details detail ' +
    'information particulars your my the of number no nr s sa rsa south african sars r rand zar ' +
    'years please print in full block capital letters'
  ).split(' '),
);

const isNumber = (word: string) => /^\d+$/.test(word);

/** "IDNumber_2" is said with the words "id", "number" and "2". */
function wordsOf(text: string): string[] {
  const spaced = text
    .replace(/['’]s\b/g, '')
    // A box for the whole date says how. One for the day alone ("DOB DD") is another box.
    .replace(/\b(?:dd|mm|ccyy|yyyy)(?:[\s/.-]*(?:dd|mm|ccyy|yyyy)){2}\b/i, ' ')
    // Adobe's designer counts boxes of one name from nought: "[1]" is the second.
    .replace(/\[(\d+)\]/g, (_, index: string) => ` ${Number(index) + 1} `)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
  return spaced.toLowerCase().match(/\p{L}+|\d+/gu) ?? [];
}

function isHarmless(words: string[], at: number): boolean {
  const word = words[at];
  if (!isNumber(word)) return HARMLESS.has(word) || PLACES.has(word);
  if (Number(word) <= 1) return true;
  // "Surname 2" and "Applicant 2 surname" are the next person's, "2.3 Surname" is not.
  const before = words.slice(0, at).filter((earlier) => !isNumber(earlier));
  return before.length === 0 || PLACES.has(before[before.length - 1]);
}

/** Whether the words are the alias, together or apart, and nothing else that matters. */
function isCalled(words: string[], alias: string): boolean {
  const apart = alias.split(' ');
  return [apart, [apart.join('')]].some((name) =>
    words.some(
      (_, from) =>
        name.every((word, i) => words[from + i] === word) &&
        words.every((__, i) => (i >= from && i < from + name.length) || isHarmless(words, i)),
    ),
  );
}

function linkFor(text: string): string | undefined {
  const words = wordsOf(text);
  return TEMPLATE_MAPPING_OPTIONS.find(({ aliases }) =>
    aliases.some((alias) => isCalled(words, alias)),
  )?.canonicalKey;
}

/**
 * The detail of the client a box is linked to by itself.
 *
 * Only a box whose words say that detail and nothing more: "Spouse ID number",
 * "Beneficiary 1 first name" and "Adviser email address" ask for somebody
 * else's. A box that is left open costs a click; a wrong link puts the
 * client's own ID number beside another person's name on a form they sign.
 */
export function suggestTemplateFieldMapping(
  field: Pick<FormTemplateField, 'name' | 'label'>,
): string | undefined {
  const [first, ...others] = [field.label, field.name]
    .filter((text) => typeof text === 'string' && text.trim())
    .map(linkFor);
  return others.every((other) => other === first) ? first : undefined;
}

export function autoMapTemplateFields<
  T extends Pick<FormTemplateField, 'name' | 'label' | 'canonicalKey'>,
>(
  fields: T[],
  options: { onlyUnmapped?: boolean } = {},
): { fields: Array<T & { canonicalKey?: string }>; assignedCount: number } {
  const onlyUnmapped = options.onlyUnmapped ?? false;
  let assignedCount = 0;

  const mappedFields = fields.map((field) => {
    if (onlyUnmapped && field.canonicalKey) return field;

    const canonicalKey = suggestTemplateFieldMapping(field);
    if (!canonicalKey || canonicalKey === field.canonicalKey) return field;

    assignedCount += 1;
    return { ...field, canonicalKey };
  });

  return { fields: mappedFields, assignedCount };
}
