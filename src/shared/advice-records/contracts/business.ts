/** Businesses and their people. The client is then the business. */
import { question, type AdviceContract } from '../contract.ts';
import {
  CODE_ADVICE,
  CODE_COSTS,
  CODE_REPLACE,
  COVER_LAPSES,
  LIMITS,
  MARKET_RISK,
  NO_TAX_ADVICE,
  PPR_LIFE,
  TELL_THE_INSURER,
  UNDERWRITING,
} from './wording.ts';

const PENSION_FUNDS = 'Pension Funds Act 24 of 1956, s13A, s37C and the default regulations';

const staff = question(
  'staff',
  'Staff covered',
  'How many people, of what ages and pay, are covered?',
);
const benefits = question(
  'benefits',
  'Benefits needed',
  'Which benefits does the business want to give, and why?',
);
const budget = question(
  'budget',
  'What the business can afford',
  'What can the business afford, and do staff pay a part?',
);

const GROUP_COSTS = [
  'Cost as a share of payroll',
  'Cost in rand a month',
  'Administration fee',
  'Commission to Navigate Wealth',
  'Advice fee',
];

const FREE_COVER =
  'Above a certain amount the insurer asks for medical evidence. Until it has accepted that evidence, the person is covered only up to the free cover limit.';

const ACTIVELY_AT_WORK =
  'A person who is off sick when the cover starts is normally covered only once they are back at work.';

export const BUSINESS_CONTRACTS: AdviceContract[] = [
  {
    id: 'business-cover',
    group: 'Business',
    title: 'Business cover: buy-and-sell, key person or loans',
    about: 'Cover on owners and key people of a business',
    questions: [
      question(
        'purpose',
        'Purpose of the cover',
        'Is it for a buy-and-sell, a key person, a loan or a credit account?',
      ),
      question('owners', 'Owners and shares', 'Who owns the business, and in what shares?'),
      question(
        'value',
        'Value used',
        'What is the business, person or debt worth, and how was that worked out?',
      ),
      question(
        'agreement',
        'Agreements in place',
        'Is there a signed buy-and-sell or loan agreement, and does it match the cover?',
      ),
      question(
        'policies',
        'Who owns and pays for each policy',
        'Who owns each policy, whose life is insured, and who pays the premium?',
      ),
      question(
        'existing',
        'Cover in place now',
        'What business cover is in place already, and is any of it replaced?',
      ),
      question(
        'health',
        'Health of the people insured',
        'Is there anything in their health or habits that affects cover or cost?',
      ),
    ],
    covers: [
      'What happens to the business if an owner or key person dies or is disabled, without and with the cover',
      'How the cover amount was worked out for each person',
      'How ownership and premiums must be set up for the result that is wanted',
      'The tax treatment of premiums and payouts, in general terms',
      'The agreement that has to be signed for the cover to do its work',
    ],
    compares: [],
    costs: [
      'Premium',
      'How the premium increases',
      'Policy fee',
      'Commission to Navigate Wealth',
      'Advice fee',
    ],
    disclosures: [
      'Cover for a buy-and-sell does its work only with a signed agreement between the owners. Have an attorney draw it up, and check the cover every year against the value of the business.',
      'Whether premiums are deducted and payouts are taxed, or count in an estate, depends on who owns the policy, who pays and what the policy says. Have your tax practitioner confirm it before the policy starts.',
      UNDERWRITING,
      TELL_THE_INSURER,
      COVER_LAPSES,
    ],
    documents: ['Quotes', 'Buy-and-sell or loan agreement', 'Financial statements or valuation'],
    rules: [CODE_ADVICE, CODE_COSTS, PPR_LIFE, 'Income Tax Act, s11(w); Estate Duty Act, s3(3)(a)'],
  },
  {
    id: 'group-benefits',
    group: 'Business',
    title: 'New group risk or retirement scheme',
    about: 'Life, disability, funeral and retirement benefits for staff',
    questions: [
      staff,
      benefits,
      budget,
      question('fund', 'Retirement fund', 'Is a retirement fund wanted, and at what contribution?'),
      question('rules', 'Who must join', 'Is membership compulsory, and from when?'),
      question(
        'agreement',
        'Wage agreements',
        'Does a bargaining council or an employment contract require any benefit?',
      ),
      question('existing', 'What staff have now', 'What benefits do staff have now?'),
    ],
    covers: [
      'Why these benefits and this insurer or fund suit the business and its staff',
      'How cover amounts and contributions are set',
      'What the business must do each month, and what happens if it pays late',
      'How staff are told about their benefits and choices',
    ],
    compares: [],
    costs: GROUP_COSTS,
    disclosures: [
      FREE_COVER,
      ACTIVELY_AT_WORK,
      'The rate is normally guaranteed for a year and then reviewed on the claims, ages and pay of the group.',
      'Retirement contributions must reach the fund within seven days after the end of the month they are for. The people who run the business can be held personally liable if they do not.',
      `Death cover paid through the fund is shared out by its trustees. Nominations guide them but do not bind them.`,
      MARKET_RISK,
      COVER_LAPSES,
    ],
    documents: ['Quotes', 'Staff list with ages and pay', 'Scheme rules'],
    rules: [CODE_ADVICE, CODE_COSTS, PENSION_FUNDS, PPR_LIFE],
  },
  {
    id: 'group-benefits-change',
    group: 'Business',
    title: 'Move group benefits to another provider',
    about: 'Replacing the insurer, fund or administrator of a staff scheme',
    questions: [
      question(
        'why',
        'Why you want to move',
        'Why is the business moving, and who raised it first?',
      ),
      question(
        'existing',
        'The scheme you have now',
        'Which insurer, fund, benefits and cost are in place now?',
      ),
      question(
        'keep',
        'Could it stay',
        'Was the present provider asked for better terms, and why is staying not better?',
      ),
      staff,
      question(
        'claims',
        'Claims and people off sick',
        'Who is off sick or has a claim open, and who keeps covering them?',
      ),
      question(
        'medical',
        'Cover accepted before',
        'Who has cover above the free cover limit, and does the new insurer take it over?',
      ),
      budget,
      question('timing', 'When it moves', 'When does the old cover stop and the new one start?'),
    ],
    covers: [
      'Why the new scheme suits the business and staff better than the present one',
      'Every benefit that gets smaller, not only those that improve',
      'How people with open claims, past illness or high cover are protected in the move',
      'How staff are told, and how retirement savings move',
    ],
    compares: [
      'Insurer or fund',
      'Life cover',
      'Disability cover',
      'Severe illness cover',
      'Funeral cover',
      'Free cover limit',
      'Exclusions',
      'Retirement contribution',
      'Funds offered',
      'Cost as a share of payroll',
      'Rate guarantee',
      'Commission or fees to the adviser',
    ],
    costs: GROUP_COSTS,
    disclosures: [
      'Do not cancel the present scheme until the new insurer has confirmed in writing that it takes over everyone covered now, and on what terms.',
      'Moving retirement savings to another fund is a transfer under section 14 of the Pension Funds Act. It needs the consent process of both funds and can take months.',
      FREE_COVER,
      ACTIVELY_AT_WORK,
      'The rate is normally guaranteed for a year and then reviewed on the claims, ages and pay of the group.',
      MARKET_RISK,
    ],
    documents: [
      'Present policy or scheme schedule',
      'Quotes',
      'Claims history',
      'Staff list with ages and pay',
    ],
    rules: [
      CODE_REPLACE,
      CODE_ADVICE,
      CODE_COSTS,
      `${PENSION_FUNDS}; s14 for the transfer`,
      PPR_LIFE,
    ],
  },
];

const will = question(
  'will',
  'Your will',
  'Is there a valid will, when was it signed, and where is the original?',
);

export const ESTATE_CONTRACTS: AdviceContract[] = [
  {
    id: 'estate-plan',
    group: 'Estate and reviews',
    title: 'Estate plan and cash at death',
    about: 'Who inherits, what it costs, and where the cash comes from',
    questions: [
      will,
      question(
        'assets',
        'What you own and owe',
        'What are the client’s assets and debts, and who owns what?',
      ),
      question(
        'marriage',
        'Marriage and property',
        'How is the client married, and is there an accrual or maintenance claim?',
      ),
      question(
        'heirs',
        'Who must inherit',
        'Who must inherit, and is anyone a minor or in need of special care?',
      ),
      question(
        'executor',
        'Executor and guardian',
        'Who is the executor, and who is the guardian of minor children?',
      ),
      question('cash', 'Cash in the estate', 'Is there enough cash for debts, tax, duty and fees?'),
      question('trust', 'Trusts and businesses', 'Are there trusts, companies or foreign assets?'),
    ],
    covers: [
      'An estimate of estate duty, capital gains tax and executor’s fees',
      'The cash available, and the shortfall if there is one',
      'What falls outside the will: policies with beneficiaries, retirement funds and trusts',
      'What has to change: the will, beneficiaries, ownership or cover',
    ],
    compares: [],
    costs: [
      'Estimated estate duty',
      'Estimated executor’s fee',
      'Advice fee',
      'Commission to Navigate Wealth',
    ],
    disclosures: [
      'The amounts are estimates on today’s values and today’s law. They will be different when you die.',
      'A plan does its work only once your will is signed correctly by you and two witnesses who do not benefit from it.',
      'Retirement funds are shared out by the trustees of the fund and not by your will.',
      NO_TAX_ADVICE,
    ],
    documents: ['Will', 'Statement of assets and debts', 'Policy schedules'],
    rules: [
      CODE_ADVICE,
      CODE_COSTS,
      'Estate Duty Act 45 of 1955',
      'Administration of Estates Act 66 of 1965',
      'Wills Act 7 of 1953',
    ],
  },
  {
    id: 'annual-review',
    group: 'Estate and reviews',
    title: 'Review: keep things as they are',
    about: 'A yearly review where no change, or only small steps, are advised',
    questions: [
      question(
        'reviewed',
        'What was reviewed',
        'Which policies, investments and plans were looked at?',
      ),
      question(
        'changes',
        'What has changed for you',
        'Has anything changed in work, income, family, health or plans?',
      ),
      question('goals', 'Are you on track', 'Is the client on track for each goal?'),
      question(
        'cover',
        'Is the cover still enough',
        'Is risk and medical cover still enough and affordable?',
      ),
      question(
        'beneficiaries',
        'Beneficiaries and will',
        'Are beneficiaries and the will still right?',
      ),
      question(
        'open',
        'What is still open',
        'What was raised that the client wants to come back to?',
      ),
    ],
    covers: [
      'Why keeping the present products is suitable',
      'Any gap that was found, and what the client chose to do about it',
      'What would make an earlier review necessary',
    ],
    compares: [],
    costs: ['Ongoing advice fee', 'Advice fee'],
    disclosures: [
      'This review is based on what you told us and on the values we had on the day. Tell us if something important changes before the next review.',
      MARKET_RISK,
    ],
    documents: ['Policy summary', 'Latest statements'],
    rules: [CODE_ADVICE, CODE_COSTS],
  },
  {
    id: 'other-advice',
    group: 'Estate and reviews',
    title: 'Other advice',
    about: 'Anything that fits none of the other topics',
    questions: [
      question('need', 'What you need', 'What does the client need, and why now?'),
      question(
        'existing',
        'What you have now',
        'What does the client have now that bears on this?',
      ),
      question(
        'product',
        'What is advised',
        'Which product or step is advised, with whom and for how much?',
      ),
      question('others', 'What else was considered', 'What else was considered, and why not?'),
      question('risks', 'Risks', 'What could go wrong, and what would it cost?'),
      question(
        'replaces',
        'Is anything being replaced',
        'Does this take the place of something the client has?',
      ),
    ],
    covers: [
      'Why this suits the client’s need, means and risk profile',
      'The main terms, risks and limits',
      'What the client has to do and by when',
    ],
    compares: [],
    costs: ['Price or premium', 'Commission to Navigate Wealth', 'Advice fee', 'Other charges'],
    disclosures: [
      `Ask us to explain anything in this record that is not clear before you sign it. Tax amounts are those of the ${LIMITS.taxYear} tax year.`,
      NO_TAX_ADVICE,
    ],
    documents: ['Quote or brochure'],
    rules: [CODE_ADVICE, CODE_COSTS],
  },
];
