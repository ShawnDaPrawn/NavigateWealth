/**
 * Default RMCP frameworks for companies and trusts. See `rmcpDefaults.ts` for
 * what these are and why none of the numbers are prescribed.
 *
 * They follow the individual framework's standard (the same bands, the same
 * "at least Medium" and "always High" floors) with questions a legal person or
 * a trust can actually be asked. The beneficial ownership threshold is the 5%
 * of FIC Public Compliance Communication 59 (`BENEFICIAL_OWNER_THRESHOLD`).
 *
 * A firm whose RMCP was stored before these went live keeps its own copy,
 * still marked draft, until it edits and approves a new version.
 */
import { factor, question, requirement } from './rmcpDefaultHelpers.ts';
import type { BandRule, OverrideRule, RiskBand, RmcpFactor, RmcpFramework } from './rmcp.ts';

/** The politically exposed question: its answer is checked against the entity record. */
const pepQuestion = (id: string, text: string) =>
  question(
    id,
    text,
    [
      ['No', 0],
      [
        'Domestic politically exposed person or prominent influential person, or their family member or close associate',
        7,
        'medium',
      ],
      ['Foreign politically exposed person, or their family member or close associate', 10, true],
    ],
    'entity-pep',
  );

const products = (): RmcpFactor =>
  factor(
    'f4',
    'Products and services',
    'What the entity is buying and how easily it moves money.',
    10,
    [
      question('q9', 'Which products is the entity taking up?', [
        ['Risk cover, group benefits or key person cover only', 0],
        ['Retirement fund or employee benefit arrangements', 1],
        ['Local discretionary investments', 5],
        ['Offshore investments or endowment wrappers', 8],
      ]),
      question('q10', 'What is the expected total value over the next 12 months?', [
        ['Under R250 000', 0],
        ['R250 000 to R1 million', 3],
        ['R1 million to R5 million', 6],
        ['Over R5 million', 9],
      ]),
    ],
  );

const bandRules = (who: string): Record<RiskBand, BandRule> => ({
  low: {
    dueDiligence: 'Simplified due diligence',
    reviewMonths: 36,
    approver: 'Adviser',
    note: `The registration documents are still checked, the beneficial owners are still identified and verified, and the ${who} and everyone behind it are still screened in full.`,
  },
  medium: {
    dueDiligence: 'Standard due diligence',
    reviewMonths: 24,
    approver: 'Adviser',
    note: 'Everything in simplified, plus proof of address, the ownership structure on file and the source of funds confirmed with one document.',
  },
  high: {
    dueDiligence: 'Enhanced due diligence',
    reviewMonths: 12,
    approver: 'Key individual',
    note: 'Everything in standard, plus source of wealth evidence, an adverse media check, senior approval and closer monitoring.',
  },
});

const sharedOverrides = (who: string): OverrideRule[] => [
  {
    id: 'o2',
    when: `Confirmed sanctions match on the ${who} or on any person behind it`,
    outcome:
      'Not a rating. The report stops. We must not deal with the entity or its property, and the compliance officer must report to the FIC.',
    basis: 'FICA s26B, s28A',
    locked: true,
  },
  {
    id: 'o1',
    when: 'A beneficial owner is a foreign politically exposed person, or their family member or close associate',
    outcome:
      'Rated High. Senior management approval, source of wealth and enhanced monitoring always apply.',
    basis: 'FICA s21F, s21H',
    locked: true,
  },
  {
    id: 'o9',
    when: 'A beneficial owner is a domestic politically exposed person or prominent influential person, or their family member or close associate',
    outcome: 'Rated at least Medium, and senior management approves the relationship.',
    basis: 'FICA s21G–H',
    locked: true,
  },
  { id: 'o4', when: 'FATF high-risk country', outcome: 'Rated High.', basis: 'Your rule' },
  {
    id: 'o10',
    when: 'Unexplained cash or wealth, an unrelated third party paying, or a structure with no clear reason',
    outcome: 'Rated High. Consider raising a concern with the compliance officer.',
    basis: 'Your rule',
  },
  {
    id: 'o5',
    when: 'Confirmed adverse media about financial crime',
    outcome: 'Rated High.',
    basis: 'Your rule',
  },
  {
    id: 'o6',
    when: 'Due diligence cannot be completed',
    outcome:
      'The relationship does not start, or is ended. The compliance officer considers a report to the FIC.',
    basis: 'FICA s21E',
    locked: true,
  },
  {
    id: 'o7',
    when: 'We doubt information the entity gave us before',
    outcome: 'Due diligence is done again before any new business.',
    basis: 'FICA s21D',
    locked: true,
  },
];

export const COMPANY_FRAMEWORK: RmcpFramework = {
  kind: 'company',
  status: 'live',
  mediumFrom: 15,
  highFrom: 35,
  factors: [
    factor('c1', 'Entity profile', 'What kind of entity it is and what it does.', 15, [
      question('k1', 'What type of entity is it?', [
        ['Listed company or regulated financial institution', 0],
        ['Private company or close corporation', 3],
        ['Partnership', 4],
        ['Non-profit company', 6],
        ['Foreign company', 8, 'medium'],
      ]),
      question('k2', 'What sector does it operate in?', [
        ['Professional services, manufacturing, agriculture', 1],
        ['Property, construction, motor trade', 5],
        ['Cash-intensive (retail, hospitality, taxi)', 8, 'medium'],
        [
          'High-risk (mining rights, arms, gambling, crypto, scrap metal, money remittance)',
          10,
          'medium',
        ],
      ]),
      question('k6', 'Is the entity registered and trading?', [
        ['Registered and actively trading', 0],
        ['Registered in the last 12 months', 3],
        ['Dormant or shelf company with no operations', 8, 'medium'],
        ['Not registered, deregistered, or registration cannot be confirmed', 10, true],
      ]),
    ]),
    factor('c2', 'Ownership and control', 'Who ultimately owns and controls the entity.', 25, [
      question('k3', 'How is the entity owned?', [
        ['Natural persons hold the shares or interests directly', 0],
        ['Through one South African holding entity', 4],
        ['Through several layers of South African entities or a trust', 6, 'medium'],
        ['Through a foreign holding entity or an offshore layer', 8, 'medium'],
        ['Nominee shareholders or bearer shares', 10, true],
        ['The ownership structure is opaque, or cannot be established', 10, true],
      ]),
      pepQuestion(
        'k4',
        'Is any beneficial owner, director or person acting for it politically exposed?',
      ),
      question('k5', 'Have the beneficial owners been identified and their identities verified?', [
        ['Yes, all of them', 0],
        ['The senior managing official, because nobody owns or controls it', 4],
        ['Identified, verification outstanding for some', 6, 'medium'],
        ['Beneficial ownership cannot be established', 10, true],
      ]),
    ]),
    factor('f2', 'Geography', 'Where the entity is registered, operates and holds money.', 15, [
      question('q4', 'Where is the entity incorporated and tax resident?', [
        ['South Africa only', 0],
        ['South Africa and another low-risk country', 3],
        ['A country under increased FATF monitoring', 8, 'medium'],
        ['A FATF high-risk (call for action) country', 10, true],
      ]),
      question('q5', 'Do funds come from, or go to, another country?', [
        ['No', 0],
        ['Yes, a low-risk country', 3],
        ['Yes, a higher-risk country', 9, 'medium'],
      ]),
      question('q13', 'Where do the beneficial owners live?', [
        ['South Africa', 0],
        ['Another low-risk country', 2],
        ['A country under increased FATF monitoring', 7, 'medium'],
        ['A FATF high-risk (call for action) country', 10, true],
      ]),
    ]),
    factor(
      'f3',
      'Source of funds and wealth',
      'Where the entity’s money comes from and whether it can be shown.',
      20,
      [
        question('q6', 'What is the source of the funds being invested?', [
          ['Trading income, shown in financial or bank statements', 0],
          ['Sale of business assets or investments, documented', 2],
          ['Capital or loans from shareholders or members, documented', 4],
          ['Funds from a related entity or the group', 5],
          ['Cash deposits, or cannot be explained', 10, true],
        ]),
        question('q7', 'Do the funds match the entity’s business and size?', [
          ['Yes, consistent with its financial statements', 0],
          ['Mostly, with a reasonable explanation', 4],
          ['No, the funds are unexplained', 10, true],
        ]),
        question('q8', 'Who pays the premiums or contributions?', [
          ['The entity, from its own bank account', 0],
          ['A beneficial owner or a company in the same group', 3],
          ['An unrelated third party', 9, true],
        ]),
      ],
    ),
    products(),
    factor(
      'f5',
      'How we deal with the entity',
      'Meeting the people behind an entity lowers the risk of a front.',
      5,
      [
        question('q11', 'How was the entity onboarded?', [
          ['A director or beneficial owner met in person', 0],
          ['Video call with a director or beneficial owner', 2],
          ['Online only, nobody behind it ever seen', 6],
          ['Through an introducer we have not vetted', 8],
        ]),
      ],
    ),
    factor('f6', 'Behaviour', 'Warning signs seen while dealing with the entity.', 10, [
      question('q12', 'Has the entity shown any of these warning signs?', [
        ['None', 0],
        ['Unusual urgency, or little interest in costs and returns', 5],
        ['Reluctant to give ownership information or documents', 7, 'medium'],
        [
          'A structure with no clear business reason, or amounts structured under reporting limits',
          10,
          true,
        ],
      ]),
    ]),
  ],
  bandRules: bandRules('company'),
  requirements: [
    requirement(
      'reg',
      'Registration documents (CIPC certificate or founding statement)',
      'FICA s21B',
      'rrr',
      true,
    ),
    requirement('addr', 'Proof of the registered or operating address', 'RMCP', 'nrr'),
    requirement(
      'bo',
      'Beneficial owners established: 5% or more, control, or the senior managing official',
      'FICA s21B; PCC 59',
      'rrr',
      true,
    ),
    requirement(
      'chart',
      'Beneficial ownership register or ownership structure chart',
      'Companies Act s56; RMCP',
      'orr',
    ),
    requirement('boid', 'Identity of each beneficial owner verified', 'FICA s21B', 'rrr', true),
    requirement(
      'auth',
      'Authority of the person acting on behalf (resolution or mandate)',
      'FICA s21',
      'rrr',
      true,
    ),
    requirement('purpose', 'Purpose of the relationship recorded', 'FICA s21A', 'rrr', true),
    requirement('sof', 'Source of funds recorded', 'FICA s21A', 'rrr', true),
    requirement('sofdoc', 'Source of funds confirmed with a document', 'RMCP', 'nrr'),
    requirement('sow', 'Source of wealth evidence', 'FICA s21F–G', 'nnr'),
    requirement(
      'tfs',
      'Sanctions screening of the entity and every related person',
      'FICA s26B, s28A',
      'rrr',
      true,
    ),
    requirement(
      'pep',
      'Politically exposed person check of the beneficial owners',
      'FICA s21F–H',
      'rrr',
      true,
    ),
    requirement('media', 'Adverse media check', 'RMCP', 'nor'),
    requirement('fin', 'Latest financial statements', 'RMCP', 'nor'),
    requirement('approve', 'Senior management approval', 'FICA s21F–G', 'nnr'),
    requirement('monitor', 'Closer ongoing monitoring', 'FICA s21C', 'nnr'),
  ],
  overrides: [
    ...sharedOverrides('company'),
    {
      id: 'o3',
      when: 'Beneficial ownership cannot be established',
      outcome:
        'Rated High, and the report cannot be finalised until a beneficial owner, or the senior managing official as the last step of the cascade, is recorded.',
      basis: 'FICA s21B, s21E; PCC 59',
      locked: true,
    },
    {
      id: 'o8',
      when: 'Nominee shareholders, bearer shares, or an opaque ownership structure',
      outcome: 'Rated High.',
      basis: 'Your rule',
    },
    {
      id: 'o11',
      when: 'Not registered, deregistered, or registration cannot be confirmed',
      outcome: 'Rated High. The details must still be confirmed against a registration document.',
      basis: 'Your rule',
    },
  ],
};

export const TRUST_FRAMEWORK: RmcpFramework = {
  kind: 'trust',
  status: 'live',
  mediumFrom: 15,
  highFrom: 35,
  factors: [
    factor('t1', 'Trust profile', 'What kind of trust it is and why it exists.', 15, [
      question('r1', 'What type of trust is it?', [
        ['Testamentary trust', 1],
        ['Family (inter vivos) trust', 3],
        ['Charitable trust', 4],
        ['Business or trading trust', 6],
        ['Foreign trust', 9, 'medium'],
      ]),
      question('r2', 'Is the purpose of the trust clear from the deed?', [
        ['Yes, estate planning or protecting dependants', 0],
        ['Yes, holding business assets', 4],
        ['Unclear', 9, 'medium'],
      ]),
      question(
        'r6',
        'Is the trust registered with the Master, with current letters of authority?',
        [
          ['Yes', 0],
          ['The letters of authority are out of date or name different trustees', 6, 'medium'],
          ['No, or it cannot be confirmed', 10, true],
        ],
      ),
    ]),
    factor(
      't2',
      'Parties to the trust',
      'Founder, trustees, beneficiaries and anyone else with control.',
      25,
      [
        question(
          'r3',
          'Have the founder, every trustee and every named beneficiary been identified and verified?',
          [
            ['Yes, all of them', 0],
            ['Yes, and the other beneficiaries are a class described in the deed', 3],
            ['Identified, verification outstanding for some', 6, 'medium'],
            ['A founder, trustee or beneficiary cannot be identified', 10, true],
          ],
        ),
        pepQuestion(
          'r4',
          'Is any founder, trustee, beneficiary or person with control politically exposed?',
        ),
        question('r5', 'Are the trustees independent of the founder?', [
          ['At least one independent trustee', 0],
          ['All trustees are family', 3],
          ['The founder controls the trust alone', 7, 'medium'],
        ]),
      ],
    ),
    factor('f2', 'Geography', 'Where the trust is registered and where its parties live.', 15, [
      question('q4', 'Where is the trust registered and tax resident?', [
        ['South Africa only', 0],
        ['South Africa and another low-risk country', 3],
        ['A country under increased FATF monitoring', 8, 'medium'],
        ['A FATF high-risk (call for action) country', 10, true],
      ]),
      question('q5', 'Do funds come from, or go to, another country?', [
        ['No', 0],
        ['Yes, a low-risk country', 3],
        ['Yes, a higher-risk country', 9, 'medium'],
      ]),
      question('q13', 'Where do the founder, trustees and beneficiaries live?', [
        ['All in South Africa', 0],
        ['A trustee or beneficiary lives in another low-risk country', 2],
        ['The founder lives outside South Africa', 6, 'medium'],
        ['One of them lives in a country under increased FATF monitoring', 8, 'medium'],
        ['One of them lives in a FATF high-risk (call for action) country', 10, true],
      ]),
    ]),
    factor(
      'f3',
      'Source of funds and wealth',
      'Where the trust’s money comes from and whether it can be shown.',
      20,
      [
        question('q6', 'What is the source of the funds being invested?', [
          ['Income from trust assets, shown in financial or bank statements', 0],
          ['An inheritance paid to the trust under a will', 1],
          ['A donation or loan from the founder, documented', 2],
          ['Sale of trust assets, documented', 2],
          ['Money from someone other than the founder or a beneficiary', 6, 'medium'],
          ['Cash deposits, or cannot be explained', 10, true],
        ]),
        question(
          'q7',
          'Do the trust’s assets match what the deed and the founder’s means explain?',
          [
            ['Yes, consistent', 0],
            ['Mostly, with a reasonable explanation', 4],
            ['No, the assets are unexplained', 10, true],
          ],
        ),
        question('q8', 'Who pays the premiums or contributions?', [
          ['The trust, from its own bank account', 0],
          ['The founder or a trustee', 3],
          ['An unrelated third party', 9, true],
        ]),
      ],
    ),
    products(),
    factor(
      'f5',
      'How we deal with the trust',
      'Meeting the trustees lowers the risk of a front.',
      5,
      [
        question('q11', 'How was the trust onboarded?', [
          ['A trustee met in person', 0],
          ['Video call with a trustee', 2],
          ['Online only, no trustee ever seen', 6],
          ['Through an introducer we have not vetted', 8],
        ]),
      ],
    ),
    factor('f6', 'Behaviour', 'Warning signs seen while dealing with the trust.', 10, [
      question('q12', 'Have the trustees shown any of these warning signs?', [
        ['None', 0],
        ['Unusual urgency, or little interest in costs and returns', 5],
        ['Reluctant to give the deed, or information about the parties', 7, 'medium'],
        [
          'A structure with no clear reason, or amounts structured under reporting limits',
          10,
          true,
        ],
      ]),
    ]),
  ],
  bandRules: bandRules('trust'),
  requirements: [
    requirement(
      'deed',
      'Trust deed and the Master’s letters of authority',
      'FICA s21B; Trust Property Control Act s6',
      'rrr',
      true,
    ),
    requirement('addr', 'Proof of the trust’s address', 'RMCP', 'nrr'),
    requirement(
      'bo',
      'Founder, every trustee and the beneficiaries established',
      'FICA s21B; PCC 59',
      'rrr',
      true,
    ),
    requirement(
      'chart',
      'Beneficial ownership register kept by the trustees',
      'Trust Property Control Act s11A',
      'orr',
    ),
    requirement('boid', 'Identity of each beneficial owner verified', 'FICA s21B', 'rrr', true),
    requirement(
      'auth',
      'Authority of the person acting on behalf (trustee resolution)',
      'FICA s21',
      'rrr',
      true,
    ),
    requirement('purpose', 'Purpose of the relationship recorded', 'FICA s21A', 'rrr', true),
    requirement('sof', 'Source of funds recorded', 'FICA s21A', 'rrr', true),
    requirement('sofdoc', 'Source of funds confirmed with a document', 'RMCP', 'nrr'),
    requirement('sow', 'Source of wealth evidence', 'FICA s21F–G', 'nnr'),
    requirement(
      'tfs',
      'Sanctions screening of the trust and every related person',
      'FICA s26B, s28A',
      'rrr',
      true,
    ),
    requirement(
      'pep',
      'Politically exposed person check of the beneficial owners',
      'FICA s21F–H',
      'rrr',
      true,
    ),
    requirement('media', 'Adverse media check', 'RMCP', 'nor'),
    requirement('approve', 'Senior management approval', 'FICA s21F–G', 'nnr'),
    requirement('monitor', 'Closer ongoing monitoring', 'FICA s21C', 'nnr'),
  ],
  overrides: [
    ...sharedOverrides('trust'),
    {
      id: 'o3',
      when: 'A founder, trustee or beneficiary cannot be identified',
      outcome:
        'Rated High, and the report cannot be finalised until the beneficial owners are recorded.',
      basis: 'FICA s21B, s21E; PCC 59',
      locked: true,
    },
    {
      id: 'o8',
      when: 'Letters of authority not issued by the Master, or not current',
      outcome: 'Rated High when they cannot be confirmed. Trustees may not act without them.',
      basis: 'Trust Property Control Act s6',
      locked: true,
    },
    {
      id: 'o11',
      when: 'The founder lives outside South Africa',
      outcome: 'Rated at least Medium.',
      basis: 'Your rule',
    },
  ],
};
