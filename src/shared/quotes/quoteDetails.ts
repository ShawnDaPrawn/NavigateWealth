/**
 * A quote request in words: what the visitor answered, in the order the forms ask it.
 *
 * The office reads a quote on the submission's page, in its download, in an email and in
 * the PDF attached to that email, and all four draw what stands here.
 *
 * An answer this file does not know yet is shown too, under the words of its own key, so a
 * question added to a form is never lost.
 */
import { formatDate, formatRand } from '../formatting/format.ts';
import {
  COVER_NAMES,
  ESTATE_QUESTIONS,
  INVESTMENT_NAMES,
  MARITAL_OPTIONS,
  QUALIFICATION_OPTIONS,
  SMOKER_OPTIONS,
} from './quoteAnswers.ts';

type Fields = Record<string, unknown>;

export interface QuoteRow {
  label: string;
  value: string;
}

export interface QuoteSection {
  title: string;
  rows: QuoteRow[];
  /** Said before each label where there are no headings, as in the email's PDF. */
  prefix?: string;
}

interface Part {
  title: string;
  /** What the office calls each answer, in the order the form asks. '' leaves one out. */
  labels: Record<string, string>;
  /** How an answer is written, where `inWords` will not do. */
  write?: (answer: unknown, key: string) => string;
  prefix?: string;
}

const HEALTH = {
  has_conditions: 'Chronic conditions',
  has_chronic_conditions: 'Chronic conditions',
  selected_conditions: 'Conditions',
  applies_to_members: 'Applies to',
  free_text: 'More about them',
  notes: 'More about them',
};

/** What stands in the quote itself, and not in one of its groups. */
const REQUEST: Part = {
  title: 'Request',
  labels: {
    selected_types: 'Types',
    selected_product: 'Retirement product',
    benefit_type: 'Benefit type',
    selected_document: 'Document needed',
    estateNeed: 'Estate planning need',
    hasWill: 'Current will',
    estimatedEstateValue: 'Estimated estate value',
    hasTrust: 'Existing trusts',
  },
};

/** The groups of all the forms. No form sends every one of them. */
const GROUPS: Record<string, Part> = {
  risk_needs: { title: 'Cover', prefix: 'Cover', labels: COVER_NAMES },
  personal_details: {
    title: 'Personal details',
    labels: {
      occupation: 'Occupation',
      smoker_status: 'Smoker status',
      income_gross_monthly: 'Gross monthly income',
      income_net_monthly: 'Net monthly income',
      highest_qualification: 'Highest qualification',
      marital_status: 'Marital status',
      spouse_income_monthly: 'Partner’s monthly income',
    },
  },
  health_disclosures: { title: 'Health', labels: HEALTH },
  members: {
    title: 'Members',
    labels: {
      membership_type: 'Membership',
      main: 'Main member',
      spouse: 'Spouse or partner',
      children: 'Child',
    },
  },
  preferences: {
    title: 'Preferences',
    labels: {
      cover_type: 'Cover type',
      network: 'Network',
      budget_band: 'Monthly budget',
      province: 'Province',
    },
  },
  medical_aid_history: {
    title: 'Medical aid history',
    labels: {
      current_status: 'Current cover',
      current_scheme: 'Scheme',
      current_plan: 'Plan',
      current_tenure_band: 'Time on this scheme',
      time_without_sa_medical_aid: 'Time without a medical aid',
      lpj_time_off_since_35: 'Time off since age 35 (LPJ)',
    },
  },
  health: { title: 'Health', labels: HEALTH },
  contributions: {
    title: 'Contributions',
    prefix: 'Investment',
    labels: INVESTMENT_NAMES,
    write: contribution,
  },
  objective: {
    title: 'Objective',
    labels: {
      primary_objective: 'Primary objective',
      time_horizon: 'Time horizon',
      risk_comfort: 'Risk comfort',
    },
  },
  funding: {
    title: 'Funding',
    labels: {
      contribution_type: 'Contribution',
      // The contribution says "Not sure — adviser assistance" then.
      adviser_assist: '',
      monthly: 'Monthly contribution',
      lump_sum: 'Lump sum',
      is_transferring: 'Transferring from employer',
      transfer_amount: 'Transfer amount',
      transfer_not_sure: 'Transfer amount',
      currently_employed: 'Currently employed',
      leaving_employer_fund: 'Leaving an employer’s fund',
      want_monthly_contributions: 'Wants to contribute monthly',
    },
  },
  timeline: {
    title: 'Retirement timeline',
    labels: {
      current_age: 'Current age',
      planned_retirement_age: 'Planned retirement age',
      member_of_retirement_fund: 'Member of a retirement fund',
      fund_details: 'Which funds',
    },
  },
  financial_snapshot: {
    title: 'Finances',
    labels: {
      income_gross_monthly: 'Gross monthly income',
      income_net_monthly: 'Net monthly income',
      existing_investments: 'Existing investments',
      has_retirement_annuity: 'Has a retirement annuity',
      current_retirement_savings: 'Retirement savings',
      tax_bracket: 'Tax bracket',
    },
  },
  business: {
    title: 'Business',
    labels: {
      company_name: 'Company name',
      trading_name: 'Trading name',
      industry_sector: 'Industry',
      employee_count: 'Employees',
      province: 'Province',
    },
  },
  budget: {
    title: 'Budget',
    labels: {
      monthly_budget: 'Monthly budget',
      budget_adviser_assist: 'Monthly budget',
      contribution_structure: 'Contribution structure',
      compulsory_for_all: 'Compulsory for all staff',
    },
  },
  workforce: {
    title: 'Workforce',
    labels: {
      average_age_band: 'Average age',
      workforce_type: 'Workforce type',
      has_existing_benefits: 'Existing benefits',
      existing_benefits_description: 'Current arrangement',
    },
  },
  taxpayer_context: {
    title: 'Taxpayer',
    labels: {
      taxpayer_type: 'Taxpayer type',
      sars_registered: 'Registered with SARS',
      submission_status: 'Submission status',
      tax_years: 'Tax years',
    },
  },
  financial_scope: {
    title: 'Financial scope',
    labels: {
      turnover_band: 'Annual turnover or income',
      has_foreign_income: 'Foreign income or assets',
      under_sars_audit: 'Under SARS audit',
      has_penalties: 'Penalties or interest raised',
    },
  },
  existing_documents: {
    title: 'Existing documents',
    labels: {
      has_valid_will: 'Has a valid will',
      replace_existing_will: 'Replace the will',
      has_living_will: 'Has a living will',
      replace_existing_living_will: 'Replace the living will',
    },
  },
  personal_context: {
    title: 'Personal details',
    labels: {
      marital_status: 'Marital status',
      married_in_community: 'In community of property',
      has_minor_children: 'Minor children',
      has_trusts: 'Existing trusts',
      has_offshore_assets: 'Offshore assets',
    },
  },
};

/** The answers a form keeps as a code. */
const CODES = new Map(
  [
    { id: 'smoker_status', options: SMOKER_OPTIONS },
    { id: 'highest_qualification', options: QUALIFICATION_OPTIONS },
    { id: 'marital_status', options: MARITAL_OPTIONS },
    ...ESTATE_QUESTIONS,
  ].flatMap(({ id, options = [] }) => options.map((one) => [`${id}:${one.value}`, one.label])),
);

/** Ids and markers mean nothing to a reader. */
const INTERNAL = /^(phase|vertical|metadata)$|(^|_)ids?$|[a-z]Id$/;
const AMOUNT = /amount|income|budget|savings|value|salary|premium/i;
/** The form is open to anybody, so a quote may be nested without end. */
const DEEPEST = 3;

const isGroup = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value);
/** Whether a group is one answer: it holds these and nothing else. */
const holds = (group: Fields, ...keys: string[]) =>
  Object.keys(group).length > 0 && Object.keys(group).every((key) => keys.includes(key));
const isSum = (group: Fields) =>
  holds(group, 'selected', 'adviser_assist', 'amount', 'amount_per_month');
const isPerson = (group: Fields) => holds(group, 'dob', 'age');

/** "marital_status" and "maritalStatus" → "Marital status". */
function keyInWords(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\s]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\b(id|sars|tfsa)\b/g, (short) => short.toUpperCase());
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** An amount, typed with or without its commas. Nothing for what is no number. */
function rand(said: string): string {
  const amount = /\d/.test(said) ? Number(said.replace(/[R,\s]/g, '')) : NaN;
  return Number.isFinite(amount) ? formatRand(amount) : '';
}

/** A bare date is a day and no moment, so it is read as it stands in any time zone. */
function day(said: string): string {
  const date = new Date(said);
  if (Number.isNaN(date.getTime())) return said;
  return formatDate(date, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** A cover or a contribution: once, by the month, or with an adviser's help. */
function sum({ adviser_assist, amount, amount_per_month }: Fields): string {
  if (adviser_assist) return 'Adviser assistance requested';
  const said = String((amount_per_month || amount) ?? '');
  if (!said || said === '0') return 'Amount not specified';
  return (rand(said) || said) + (amount_per_month ? ' /month' : '');
}

/** What goes into one investment: the amounts, or what was said in place of them. */
function contribution(entry: unknown): string {
  if (!isGroup(entry)) return inWords(entry);
  const { lump_sum, monthly, contribution_type } = entry;
  const amounts = [
    isGroup(lump_sum) ? `Lump sum: ${sum(lump_sum)}` : '',
    isGroup(monthly) ? `Monthly: ${sum(monthly)}` : '',
  ].filter(Boolean);
  return amounts.join(' · ') || inWords(contribution_type) || '—';
}

/** An answer as text. One that was left open is empty. */
export function inWords(answer: unknown, key = '', depth = 0): string {
  if (answer === null || answer === undefined) return '';
  if (typeof answer === 'boolean') {
    if (key.endsWith('adviser_assist')) return answer ? 'Adviser assistance requested' : '';
    if (key.endsWith('not_sure')) return answer ? 'Not sure' : '';
    return answer ? 'Yes' : 'No';
  }
  if (typeof answer === 'object') {
    if (depth > DEEPEST) return '…';
    const inside = (one: unknown, name: string) => inWords(one, name, depth + 1);
    if (Array.isArray(answer)) {
      return answer
        .map((one) => inside(one, key))
        .filter(Boolean)
        .join(', ');
    }
    const group = answer as Fields;
    if (isSum(group)) return group.selected === false ? '' : sum(group);
    if (isPerson(group)) {
      // Somebody without either keeps a place, so that "Child 2" stays the second.
      if (group.dob) return day(String(group.dob));
      return group.age || group.age === 0 ? `Age ${group.age}` : '—';
    }
    return answerRows(group, { labels: {}, write: inside })
      .map(({ label, value }) => `${label}: ${value}`)
      .join(', ');
  }
  const said = String(answer).trim();
  const known = CODES.get(`${key}:${said}`) || (AMOUNT.test(key) && rand(said));
  if (known) return known;
  // The estate form sends a dash for a question it did not ask.
  if (said === '—') return '';
  if (/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(said)) return day(said);
  return /^(yes|no|[a-z]+(_[a-z0-9]+)+)$/.test(said) ? keyInWords(said) : said;
}

/** The answers of a group, a line each. A list of people or things takes a line for every one. */
function answerRows(group: Fields, { labels, write = inWords }: Omit<Part, 'title'>): QuoteRow[] {
  const known = Object.keys(labels);
  const others = Object.keys(group).filter((key) => !known.includes(key) && !INTERNAL.test(key));
  const named = [
    ...known.map((key) => [key, labels[key]]),
    ...others.map((key) => [key, keyInWords(key)]),
  ];
  return named
    .filter(([, label]) => label)
    .flatMap(([key, label]) => {
      const answer = group[key];
      return Array.isArray(answer) && answer.some(isGroup)
        ? answer.map((one, i) => ({ label: `${label} ${i + 1}`, value: write(one, key) }))
        : [{ label, value: write(answer, key) }];
    })
    .filter(({ value }) => value);
}

/** The quote's answers under their headings, without the questions that were left open. */
export function quoteSections(quote: unknown, part: Part = REQUEST, depth = 0): QuoteSection[] {
  if (!isGroup(quote)) return [];
  const groups = new Map(
    Object.entries(quote).filter(
      (entry): entry is [string, Fields] =>
        depth < DEEPEST &&
        !INTERNAL.test(entry[0]) &&
        isGroup(entry[1]) &&
        !isSum(entry[1]) &&
        !isPerson(entry[1]),
    ),
  );
  const section = (group: Fields, { title, prefix, ...rest }: Part) => ({
    title,
    prefix,
    rows: answerRows(group, rest),
  });
  const known = Object.keys(GROUPS).flatMap((key) => {
    const group = groups.get(key);
    return group ? [section(group, GROUPS[key])] : [];
  });
  const others = [...groups].flatMap(([key, group]) => {
    if (Object.hasOwn(GROUPS, key)) return [];
    const title = (depth ? `${part.title} · ` : '') + keyInWords(key);
    return quoteSections(group, { title, prefix: title, labels: {} }, depth + 1);
  });
  const answers = Object.entries(quote).filter(([key]) => !groups.has(key));
  return [section(Object.fromEntries(answers), part), ...known, ...others].filter(
    ({ rows }) => rows.length > 0,
  );
}
