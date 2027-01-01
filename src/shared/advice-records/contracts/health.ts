/** Medical schemes and gap cover. */
import { question, type AdviceContract } from '../contract.ts';
import { CODE_ADVICE, CODE_COSTS, CODE_REPLACE } from './wording.ts';

const MSA = 'Medical Schemes Act 131 of 1998';

const family = question(
  'members',
  'Who must be covered',
  'Who must be covered, and how old is each person?',
);
const conditions = question(
  'conditions',
  'Health and medicine',
  'Which conditions, medicine or planned treatment matter for the choice?',
);
const doctors = question(
  'doctors',
  'Doctors and hospitals',
  'Which doctors and hospitals does the client want to use, and is a network acceptable?',
);
const budget = question(
  'budget',
  'What you can afford',
  'What contribution can the client afford?',
);
const history = question(
  'history',
  'Medical scheme history',
  'On which schemes, and between which dates, was each person covered before?',
);

const WAITING =
  'A scheme may set a general waiting period of up to three months and a waiting period of up to twelve months for a condition you already have. Which ones apply depends on how long you were covered before and on any break in cover.';

const LATE_JOINER =
  'A person who joins after the age of 35 without enough years on a scheme may pay a late-joiner penalty, as a percentage on top of the contribution, for as long as they are a member.';

const PMB =
  'Every scheme must pay for the prescribed minimum benefits, but may ask you to use its own doctors and hospitals and its medicine list. If you use others, you may have to pay part of the cost.';

const SHORTFALL =
  'Specialists may charge more than the scheme pays. You have to pay the difference yourself unless other cover pays it.';

const HEALTH_HONESTY =
  'Give the full medical history of every person who joins. If something important is left out, the scheme may refuse claims or end the membership.';

const COSTS = [
  'Monthly contribution',
  'Savings account included in it',
  'Co-payments and deductibles',
  'Late-joiner penalty',
  'Commission to Navigate Wealth',
  'Advice fee',
];

export const HEALTH_CONTRACTS: AdviceContract[] = [
  {
    id: 'medical-scheme',
    group: 'Health',
    title: 'Join a medical scheme',
    about: 'First membership, or returning after a break',
    questions: [
      family,
      conditions,
      doctors,
      budget,
      history,
      question(
        'daytoday',
        'Day-to-day cover',
        'How much cover is needed for doctor visits, dentistry and glasses?',
      ),
    ],
    covers: [
      'Why this scheme and plan fit the family’s health needs and budget',
      'How hospital, chronic medicine and day-to-day cover work on the plan',
      'Networks the client must use, and the cost of not using them',
      'Waiting periods and penalties that are likely to apply',
    ],
    compares: [],
    costs: COSTS,
    disclosures: [
      WAITING,
      LATE_JOINER,
      PMB,
      SHORTFALL,
      HEALTH_HONESTY,
      'Contributions normally rise every year, and the scheme may change the benefits of a plan from 1 January.',
    ],
    documents: ['Plan brochures', 'Membership certificates from earlier schemes'],
    rules: [
      CODE_ADVICE,
      CODE_COSTS,
      `${MSA}, s29A (waiting periods), s65 (broker remuneration) and Regulation 13 (late joiners)`,
    ],
  },
  {
    id: 'medical-scheme-change',
    group: 'Health',
    title: 'Change medical scheme or plan',
    about: 'Moving to another scheme, or up or down a plan',
    questions: [
      question(
        'why',
        'Why you want the change',
        'Why does the client want to change: cost, benefits, service or a new employer?',
      ),
      question(
        'existing',
        'The plan you have now',
        'Which scheme, plan and contribution does the client have now, and since when?',
      ),
      family,
      conditions,
      doctors,
      budget,
      question(
        'timing',
        'When it changes',
        'When does the change start, and is there a break in cover?',
      ),
      question('gap', 'Gap cover', 'Is there gap cover, and does it still work with the new plan?'),
    ],
    covers: [
      'Why the new plan suits the family better than keeping the old one',
      'Benefits that get smaller, not only those that improve',
      'Waiting periods that apply on a new scheme',
      'Chronic medicine and treatment already approved, and how it carries over',
    ],
    compares: [
      'Scheme and plan',
      'Monthly contribution',
      'Hospital cover',
      'Specialist rate paid',
      'Hospital and doctor network',
      'Chronic medicine',
      'Day-to-day cover',
      'Savings account',
      'Co-payments',
      'Waiting periods',
      'Late-joiner penalty',
    ],
    costs: COSTS,
    disclosures: [
      'Do not resign from your present scheme until the new one has accepted you in writing and given a start date.',
      'You can normally change plans on the same scheme only from 1 January. You can leave a scheme with notice, usually one to three months.',
      WAITING,
      LATE_JOINER,
      PMB,
      SHORTFALL,
      HEALTH_HONESTY,
    ],
    documents: ['Present membership certificate', 'Brochures of both plans', 'Comparison'],
    rules: [CODE_REPLACE, CODE_ADVICE, CODE_COSTS, `${MSA}, s29A, s65 and Regulation 13`],
  },
  {
    id: 'gap-cover',
    group: 'Health',
    title: 'Gap cover',
    about: 'Cover for what a medical scheme does not pay in hospital',
    questions: [
      question('scheme', 'Your medical scheme', 'Which scheme and plan is the client on?'),
      family,
      conditions,
      question(
        'existing',
        'Cover you have now',
        'Is there gap cover already, and is it being replaced?',
      ),
      question(
        'needs',
        'Shortfalls to cover',
        'Which shortfalls matter most: specialists, co-payments, cancer treatment or casualty?',
      ),
      budget,
    ],
    covers: [
      'Which shortfalls on the client’s own plan the policy pays and which it does not',
      'Waiting periods and exclusions, with the client’s known conditions in mind',
      'The yearly limit for each person',
    ],
    compares: [],
    costs: ['Premium', 'How the premium increases', 'Commission to Navigate Wealth', 'Advice fee'],
    disclosures: [
      'Gap cover is insurance, not a medical scheme, and does not take the place of one. You must stay on a medical scheme for it to pay.',
      'The law limits what a gap policy pays for each person in a year. The policy also has its own limits, exclusions and waiting periods, often longer for a condition you already have and for pregnancy.',
      'Give the full medical history of every person. If something important is left out, a claim may be refused.',
      'You may cancel a new policy within 14 days of receiving the policy documents, as long as no claim has been made.',
    ],
    documents: ['Quote and policy wording', 'Medical scheme plan brochure'],
    rules: [
      CODE_ADVICE,
      CODE_COSTS,
      'Insurance Act demarcation regulations (health and accident policies)',
      'Policyholder Protection Rules (Short-term Insurance), 2017',
    ],
  },
];
