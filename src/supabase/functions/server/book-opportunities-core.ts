/**
 * Book opportunities — the conversations worth having.
 *
 * The book figures say what the practice looks after. This says where the
 * next piece of work is: the clients whose record, read plainly, gives an
 * adviser a reason to pick up the phone.
 *
 * Every rule is a SCREEN over captured data, not a needs analysis. "No life
 * cover on record" is a fact about the record; whether the client needs cover
 * is the adviser's call after a conversation. The wording throughout keeps to
 * that: titles describe the record, and nothing here says "should".
 *
 * A rule answers one of three things for a person:
 *
 *   true    the record shows it
 *   false   the record shows it does not apply
 *   null    the record cannot say, because a detail is missing
 *
 * The third is counted and reported (`notAssessed`), so a short list reads as
 * "few people" or as "few people we could check", whichever is true.
 *
 * Pure, like the book arithmetic it sits beside: no store is read here.
 */

import { NOT_RECORDED, type BookFact } from './book-insights-core.ts';

export const OPPORTUNITY_IDS = [
  'approaching-retirement',
  'life-cover-below-income',
  'no-life-cover',
  'no-income-protection',
  'no-retirement-savings',
  'nothing-on-record',
  'applicants-waiting',
] as const;

export type OpportunityId = (typeof OPPORTUNITY_IDS)[number];

/** The screen for "life cover is thin": cover below this many years of income. */
export const LIFE_COVER_INCOME_YEARS = 5;

interface Assessment {
  applies: boolean | null;
  /** A rand figure for the conversation, where the rule has one. */
  size: number;
  /** One line about this person, for the list. */
  detail: string;
}

interface OpportunityRule {
  id: OpportunityId;
  /** What the record shows, as a heading. */
  title: string;
  /** Why it is worth a call, in a sentence an adviser would say. */
  conversation: string;
  /** What `size` adds up, or null when the rule only counts people. */
  sizeLabel: string | null;
  /** The detail a person must have recorded to be checked, for the note. */
  needs: string | null;
  assess: (fact: BookFact) => Assessment;
}

const NO: Assessment = { applies: false, size: 0, detail: '' };
const unknown = (): Assessment => ({ applies: null, size: 0, detail: '' });

/** "R 4.2 m", "R 950 k" — short enough for a list line. */
export function shortRand(amount: number): string {
  const size = Math.abs(amount);
  const trim = (value: number) =>
    String(Number(value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)));
  if (size >= 1e9) return `R ${trim(size / 1e9)} bn`;
  if (size >= 1e6) return `R ${trim(size / 1e6)} m`;
  if (size >= 1e3) return `R ${trim(size / 1e3)} k`;
  return `R ${Math.round(size)}`;
}

const isClient = (fact: BookFact) => fact.dimensions.relationship === 'Client';
const personal = (fact: BookFact) => fact.personalCover ?? fact.measures;
const working = (fact: BookFact) =>
  fact.dimensions.employmentStatus === 'Employed' ||
  fact.dimensions.employmentStatus === 'Self-employed';
const notEarning = (fact: BookFact) =>
  ['Retired', 'Student', 'Unemployed'].includes(fact.dimensions.employmentStatus);
const ageLine = (fact: BookFact) => (fact.age === null ? '' : `Age ${fact.age} · `);

export const OPPORTUNITY_RULES: readonly OpportunityRule[] = [
  {
    id: 'approaching-retirement',
    title: 'Within ten years of retirement, with retirement funds here',
    conversation:
      'The decisions that shape their retirement income are coming up: when to retire, how to draw an income, and what to do with the lump sum.',
    sizeLabel: 'Retirement assets',
    needs: 'a date of birth',
    assess: (fact) => {
      if (!isClient(fact) || !(fact.measures.retirementAssets > 0)) return NO;
      if (fact.age === null) return unknown();
      if (fact.age < 55 || fact.age >= 65) return NO;
      return {
        applies: true,
        size: fact.measures.retirementAssets,
        detail: `Age ${fact.age} · ${shortRand(fact.measures.retirementAssets)} in retirement funds`,
      };
    },
  },
  {
    id: 'life-cover-below-income',
    title: `Life cover below ${LIFE_COVER_INCOME_YEARS} years of income`,
    conversation:
      'Their cover would replace only a few years of what they earn. Worth checking against what their family would actually need.',
    sizeLabel: `Cover short of ${LIFE_COVER_INCOME_YEARS} years of income`,
    needs: 'an income',
    assess: (fact) => {
      if (!isClient(fact) || !(personal(fact).lifeCover > 0) || notEarning(fact)) return NO;
      if (!(fact.monthlyIncome > 0)) return unknown();
      const screen = fact.monthlyIncome * 12 * LIFE_COVER_INCOME_YEARS;
      if (personal(fact).lifeCover >= screen) return NO;
      return {
        applies: true,
        size: Math.round(screen - personal(fact).lifeCover),
        detail: `${ageLine(fact)}${shortRand(personal(fact).lifeCover)} cover · ${shortRand(fact.monthlyIncome)} a month income`,
      };
    },
  },
  {
    id: 'no-life-cover',
    title: 'No life cover on record',
    conversation:
      'They hold other products here, and no life cover has been captured. Either it is held elsewhere and belongs on file, or it is a gap.',
    sizeLabel: null,
    needs: 'a date of birth',
    assess: (fact) => {
      if (!isClient(fact) || fact.policyCount === 0 || personal(fact).lifeCover > 0) return NO;
      if (fact.age === null) return unknown();
      if (fact.age < 25 || fact.age >= 65) return NO;
      return { applies: true, size: 0, detail: `Age ${fact.age} · no life cover captured` };
    },
  },
  {
    id: 'no-income-protection',
    title: 'Working, with no disability or income protection on record',
    conversation:
      'Their income is what pays for everything else, and nothing on file would replace it if they could not work.',
    sizeLabel: null,
    needs: 'an employment status',
    assess: (fact) => {
      if (!isClient(fact) || fact.policyCount === 0) return NO;
      if (personal(fact).incomeProtection > 0 || personal(fact).disabilityCover > 0) return NO;
      if (fact.age !== null && fact.age >= 60) return NO;
      if (fact.dimensions.employmentStatus === NOT_RECORDED) return unknown();
      if (!working(fact)) return NO;
      return {
        applies: true,
        size: 0,
        detail: `${ageLine(fact)}${fact.dimensions.employmentStatus}${
          fact.monthlyIncome > 0 ? ` · ${shortRand(fact.monthlyIncome)} a month` : ''
        }`,
      };
    },
  },
  {
    id: 'no-retirement-savings',
    title: 'No retirement savings on record',
    conversation:
      'They are of working age and no retirement fund has been captured. Either it sits with an employer and belongs on file, or they have not started.',
    sizeLabel: null,
    needs: 'a date of birth',
    assess: (fact) => {
      if (!isClient(fact) || fact.policyCount === 0) return NO;
      if (fact.hasRetirementFund || fact.measures.retirementAssets > 0 || notEarning(fact))
        return NO;
      if (fact.age === null) return unknown();
      if (fact.age < 30 || fact.age >= 60) return NO;
      return { applies: true, size: 0, detail: `Age ${fact.age} · no retirement fund captured` };
    },
  },
  {
    id: 'nothing-on-record',
    title: 'Clients with nothing captured',
    conversation:
      'An approved client with no policy on the platform. Their existing policies still need capturing, or the whole relationship is still to be built.',
    sizeLabel: null,
    needs: null,
    assess: (fact) => {
      if (!isClient(fact) || fact.policyCount > 0) return NO;
      return { applies: true, size: 0, detail: `${ageLine(fact)}no policies captured` };
    },
  },
  {
    id: 'applicants-waiting',
    title: 'Applicants not yet clients',
    conversation:
      'They started an application and have not been approved. Each one is a client waiting on a next step.',
    sizeLabel: null,
    needs: null,
    assess: (fact) => {
      if (fact.dimensions.relationship !== 'Applicant' || fact.applicationStarted === false)
        return NO;
      return { applies: true, size: 0, detail: `${ageLine(fact)}application open` };
    },
  },
];

export interface OpportunityPerson {
  clientId: string;
  adviser: string;
  size: number;
  detail: string;
}

export interface Opportunity {
  id: OpportunityId;
  title: string;
  conversation: string;
  sizeLabel: string | null;
  /** People the record shows it for. */
  people: number;
  /** The sum of `size` across those people; 0 when the rule only counts. */
  size: number;
  /** People who could not be checked because a detail is missing. */
  notAssessed: number;
  /** The missing detail, e.g. "a date of birth". Null when nobody can be unchecked. */
  needs: string | null;
  /** Everyone it applies to, largest first. */
  clients: OpportunityPerson[];
}

export interface FindOpportunitiesOptions {
  /** Keep only this adviser's people (the label the adviser breakdown uses). */
  adviser?: string | null;
}

/**
 * Every rule run across the book. Rules with a rand size come first, largest
 * first, then the counting rules by head count; a rule nobody matches is still
 * returned, so a caller can say "none" rather than nothing.
 */
export function findOpportunities(
  facts: readonly BookFact[],
  options: FindOpportunitiesOptions = {},
): Opportunity[] {
  const adviser = options.adviser?.trim().toLowerCase() || null;
  const scoped = adviser
    ? facts.filter((fact) => fact.dimensions.adviser.toLowerCase() === adviser)
    : facts;

  const opportunities = OPPORTUNITY_RULES.map((rule): Opportunity => {
    const clients: OpportunityPerson[] = [];
    let notAssessed = 0;
    for (const fact of scoped) {
      const result = rule.assess(fact);
      if (result.applies === null) notAssessed += 1;
      else if (result.applies) {
        clients.push({
          clientId: fact.clientId,
          adviser: fact.dimensions.adviser,
          size: result.size,
          detail: result.detail,
        });
      }
    }
    clients.sort((a, b) => b.size - a.size || a.detail.localeCompare(b.detail));
    return {
      id: rule.id,
      title: rule.title,
      conversation: rule.conversation,
      sizeLabel: rule.sizeLabel,
      people: clients.length,
      size: clients.reduce((sum, client) => sum + client.size, 0),
      notAssessed,
      needs: rule.needs,
      clients,
    };
  });

  const order = new Map(OPPORTUNITY_IDS.map((id, index) => [id, index]));
  return opportunities.sort(
    (a, b) =>
      b.size - a.size || b.people - a.people || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
  );
}

/** The rules one person matches: what to raise with this client. */
export function opportunitiesFor(
  fact: BookFact,
): Array<{ id: OpportunityId; title: string; conversation: string; detail: string }> {
  return OPPORTUNITY_RULES.flatMap((rule) => {
    const result = rule.assess(fact);
    return result.applies
      ? [{ id: rule.id, title: rule.title, conversation: rule.conversation, detail: result.detail }]
      : [];
  });
}

export const OPPORTUNITY_NOTE =
  'These are screens over what has been captured on the platform, not needs analyses. ' +
  'Each is a reason for an adviser to look, and a policy held elsewhere that was never ' +
  'captured will show as missing. Describe them as worth a conversation, never as advice.';
