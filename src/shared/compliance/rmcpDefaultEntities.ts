/**
 * Default RMCP frameworks for companies and trusts (drafts until approved). See `rmcpDefaults.ts` for what
 * these are and why none of the numbers are prescribed.
 */
import { factor, question, requirement } from './rmcpDefaultHelpers.ts';
import type { RmcpFramework } from './rmcp.ts';

export const COMPANY_FRAMEWORK: RmcpFramework = {
  kind: 'company',
  status: 'draft',
  mediumFrom: 30,
  highFrom: 55,
  factors: [
    factor('c1', 'Entity profile', 'What kind of entity it is and what it does.', 15, [
      question('k1', 'What type of entity is it?', [
        ['Listed company or regulated financial institution', 0],
        ['Private company or close corporation', 3],
        ['Partnership or sole proprietor', 4],
        ['Non-profit organisation', 6],
        ['Shelf or dormant company with no operations', 10],
      ]),
      question('k2', 'What sector does it operate in?', [
        ['Professional services, manufacturing, agriculture', 1],
        ['Property, construction, motor trade', 5],
        ['Cash-intensive (retail, hospitality, taxi)', 8],
        ['High-risk (mining rights, arms, gambling, crypto, scrap metal, money remittance)', 10],
      ]),
    ]),
    factor('c2', 'Ownership and control', 'Who ultimately owns and controls the entity.', 25, [
      question('k3', 'How is the entity owned?', [
        ['Natural persons hold the shares directly', 0],
        ['Through one South African holding entity', 4],
        ['Through a foreign holding entity or a trust', 7],
        ['Nominee shareholders, bearer shares, or ownership cannot be established', 10, true],
      ]),
      question('k4', 'Is any beneficial owner or director politically exposed?', [
        ['No', 0],
        ['Domestic politically exposed person or prominent influential person', 7],
        ['Foreign politically exposed person', 10, true],
      ]),
      question(
        'k5',
        'Have all beneficial owners holding 5% or more been identified and verified?',
        [
          ['Yes, all', 0],
          ['Identified, verification outstanding for some', 6],
          ['No', 10],
        ],
      ),
    ]),
    factor('f2', 'Geography', 'Where the client lives, works and holds money.', 10, [
      question('q4', 'Where is the entity tax resident?', [
        ['South Africa only', 0],
        ['South Africa and another low-risk country', 3],
        ['A country under increased FATF monitoring', 8],
        ['A FATF high-risk (call for action) country', 10, true],
      ]),
      question('q5', 'Do funds come from, or go to, another country?', [
        ['No', 0],
        ['Yes, a low-risk country', 3],
        ['Yes, a higher-risk country', 9],
      ]),
    ]),
    factor(
      'f3',
      'Source of funds and wealth',
      'Where the money comes from and whether it can be shown.',
      20,
      [
        question('q6', 'What is the source of the funds being invested?', [
          ['Salary or pension, paid from own bank account', 0],
          ['Sale of property or investments, documented', 2],
          ['Inheritance or gift, documented', 4],
          ['Business proceeds', 5],
          ['Cash deposits, or cannot be explained', 10],
        ]),
        question('q7', 'Does the entity’s wealth match what you know about them?', [
          ['Yes, consistent with occupation and age', 0],
          ['Mostly, with reasonable explanation', 4],
          ['No, wealth is unexplained', 10],
        ]),
        question('q8', 'Who pays the premiums or contributions?', [
          ['The client', 0],
          ['Spouse or employer', 2],
          ['An unrelated third party', 9],
        ]),
      ],
    ),
    factor(
      'f4',
      'Products and services',
      'What the client is buying and how easily it moves money.',
      10,
      [
        question('q9', 'Which products is the entity taking up?', [
          ['Risk cover, medical aid or gap cover only', 0],
          ['Retirement annuity, pension or tax-free savings', 1],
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
    ),
    factor(
      'f5',
      'How we deal with the client',
      'Meeting the client in person lowers the risk of impersonation.',
      5,
      [
        question('q11', 'How was the entity onboarded?', [
          ['In person, by an adviser', 0],
          ['Video call with ID shown on camera', 2],
          ['Online only, never seen', 6],
          ['Through an introducer we have not vetted', 8],
        ]),
      ],
    ),
    factor('f6', 'Behaviour', 'Warning signs seen while dealing with the client.', 15, [
      question('q12', 'Has the entity shown any of these warning signs?', [
        ['None', 0],
        ['Unusual urgency, or little interest in costs and returns', 5],
        ['Reluctant to give information or documents', 7],
        ['Asked about early withdrawal, or structured amounts under reporting limits', 10],
      ]),
    ]),
  ],
  bandRules: {
    low: {
      dueDiligence: 'Simplified due diligence',
      reviewMonths: 36,
      approver: 'Adviser',
      note: 'Identity verified from the original document. Address and source of funds as declared by the client.',
    },
    medium: {
      dueDiligence: 'Standard due diligence',
      reviewMonths: 24,
      approver: 'Adviser',
      note: 'ID verified, proof of address on file, source of funds confirmed with one document.',
    },
    high: {
      dueDiligence: 'Enhanced due diligence',
      reviewMonths: 12,
      approver: 'Key individual',
      note: 'Everything in standard, plus source of wealth evidence, adverse media check, senior approval and closer monitoring.',
    },
  },
  requirements: [
    requirement('reg', 'CIPC registration documents', 'FICA s21', 'rrr', true),
    requirement('bo', 'Beneficial owners holding 5% or more identified', 'FICA s21B', 'rrr', true),
    requirement(
      'boid',
      'Each beneficial owner verified as an individual',
      'FICA s21B',
      'rrr',
      true,
    ),
    requirement('dirs', 'Directors identified', 'FICA s21B', 'rrr', true),
    requirement('auth', 'Authority of the person acting for the entity', 'FICA s21', 'rrr', true),
    requirement('chart', 'Ownership structure chart', 'RMCP', 'orr'),
    requirement('purpose', 'Purpose of the relationship recorded', 'FICA s21A', 'rrr', true),
    requirement('sof', 'Source of funds confirmed with a document', 'FICA s21A', 'orr'),
    requirement(
      'tfs',
      'Sanctions screening of entity, owners and directors',
      'FICA s26B',
      'rrr',
      true,
    ),
    requirement(
      'pep',
      'Politically exposed person screening of owners and directors',
      'FICA s21F–H',
      'rrr',
      true,
    ),
    requirement('fin', 'Latest financial statements', 'RMCP', 'nor'),
    requirement('approve', 'Senior management approval', 'FICA s21F–G', 'nnr'),
  ],
  overrides: [
    {
      id: 'o1',
      when: 'Foreign politically exposed beneficial owner',
      outcome: 'Rated High. Senior management approval and source of wealth for that owner.',
      basis: 'FICA s21F',
      locked: true,
    },
    {
      id: 'o2',
      when: 'Confirmed sanctions match on the entity, an owner or a director',
      outcome: 'Not a rating. Onboarding stops, assets are frozen and a report goes to the FIC.',
      basis: 'FICA s26B, s28A',
      locked: true,
    },
    {
      id: 'o3',
      when: 'Beneficial owners cannot be established',
      outcome: 'Report cannot be finalised. Consider a suspicious activity report.',
      basis: 'FICA s21B, s21E',
      locked: true,
    },
  ],
};

export const TRUST_FRAMEWORK: RmcpFramework = {
  kind: 'trust',
  status: 'draft',
  mediumFrom: 30,
  highFrom: 55,
  factors: [
    factor('t1', 'Trust profile', 'What kind of trust it is and why it exists.', 15, [
      question('r1', 'What type of trust is it?', [
        ['Testamentary trust', 1],
        ['Family (inter vivos) trust', 3],
        ['Business or trading trust', 6],
        ['Foreign trust', 9],
      ]),
      question('r2', 'Is the purpose of the trust clear from the deed?', [
        ['Yes, estate planning or protecting dependants', 0],
        ['Yes, holding business assets', 4],
        ['Unclear', 9],
      ]),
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
            ['Yes, all', 0],
            ['Identified, verification outstanding for some', 6],
            ['No', 10],
          ],
        ),
        question('r4', 'Is any party politically exposed?', [
          ['No', 0],
          ['Domestic politically exposed person or prominent influential person', 7],
          ['Foreign politically exposed person', 10, true],
        ]),
        question('r5', 'Are the trustees independent of the founder?', [
          ['At least one independent trustee', 0],
          ['All trustees are family', 3],
          ['Founder controls the trust alone', 7],
        ]),
      ],
    ),
    factor('f2', 'Geography', 'Where the client lives, works and holds money.', 10, [
      question('q4', 'Where is the entity tax resident?', [
        ['South Africa only', 0],
        ['South Africa and another low-risk country', 3],
        ['A country under increased FATF monitoring', 8],
        ['A FATF high-risk (call for action) country', 10, true],
      ]),
      question('q5', 'Do funds come from, or go to, another country?', [
        ['No', 0],
        ['Yes, a low-risk country', 3],
        ['Yes, a higher-risk country', 9],
      ]),
    ]),
    factor(
      'f3',
      'Source of funds and wealth',
      'Where the money comes from and whether it can be shown.',
      20,
      [
        question('q6', 'What is the source of the funds being invested?', [
          ['Salary or pension, paid from own bank account', 0],
          ['Sale of property or investments, documented', 2],
          ['Inheritance or gift, documented', 4],
          ['Business proceeds', 5],
          ['Cash deposits, or cannot be explained', 10],
        ]),
        question('q7', 'Does the entity’s wealth match what you know about them?', [
          ['Yes, consistent with occupation and age', 0],
          ['Mostly, with reasonable explanation', 4],
          ['No, wealth is unexplained', 10],
        ]),
        question('q8', 'Who pays the premiums or contributions?', [
          ['The client', 0],
          ['Spouse or employer', 2],
          ['An unrelated third party', 9],
        ]),
      ],
    ),
    factor(
      'f4',
      'Products and services',
      'What the client is buying and how easily it moves money.',
      10,
      [
        question('q9', 'Which products is the entity taking up?', [
          ['Risk cover, medical aid or gap cover only', 0],
          ['Retirement annuity, pension or tax-free savings', 1],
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
    ),
    factor(
      'f5',
      'How we deal with the client',
      'Meeting the client in person lowers the risk of impersonation.',
      5,
      [
        question('q11', 'How was the entity onboarded?', [
          ['In person, by an adviser', 0],
          ['Video call with ID shown on camera', 2],
          ['Online only, never seen', 6],
          ['Through an introducer we have not vetted', 8],
        ]),
      ],
    ),
    factor('f6', 'Behaviour', 'Warning signs seen while dealing with the client.', 15, [
      question('q12', 'Has the entity shown any of these warning signs?', [
        ['None', 0],
        ['Unusual urgency, or little interest in costs and returns', 5],
        ['Reluctant to give information or documents', 7],
        ['Asked about early withdrawal, or structured amounts under reporting limits', 10],
      ]),
    ]),
  ],
  bandRules: {
    low: {
      dueDiligence: 'Simplified due diligence',
      reviewMonths: 36,
      approver: 'Adviser',
      note: 'Identity verified from the original document. Address and source of funds as declared by the client.',
    },
    medium: {
      dueDiligence: 'Standard due diligence',
      reviewMonths: 24,
      approver: 'Adviser',
      note: 'ID verified, proof of address on file, source of funds confirmed with one document.',
    },
    high: {
      dueDiligence: 'Enhanced due diligence',
      reviewMonths: 12,
      approver: 'Key individual',
      note: 'Everything in standard, plus source of wealth evidence, adverse media check, senior approval and closer monitoring.',
    },
  },
  requirements: [
    requirement('deed', 'Trust deed', 'FICA s21B', 'rrr', true),
    requirement('loa', 'Letters of authority from the Master', 'FICA s21B', 'rrr', true),
    requirement('founder', 'Founder identified and verified', 'FICA s21B', 'rrr', true),
    requirement('trustees', 'Every trustee identified and verified', 'FICA s21B', 'rrr', true),
    requirement(
      'benef',
      'Named beneficiaries identified, or the class described',
      'FICA s21B',
      'rrr',
      true,
    ),
    requirement('purpose', 'Purpose of the relationship recorded', 'FICA s21A', 'rrr', true),
    requirement('sof', 'Source of funds confirmed with a document', 'FICA s21A', 'orr'),
    requirement('tfs', 'Sanctions screening of all parties', 'FICA s26B', 'rrr', true),
    requirement(
      'pep',
      'Politically exposed person screening of all parties',
      'FICA s21F–H',
      'rrr',
      true,
    ),
    requirement('approve', 'Senior management approval', 'FICA s21F–G', 'nnr'),
  ],
  overrides: [
    {
      id: 'o1',
      when: 'Foreign politically exposed party',
      outcome: 'Rated High.',
      basis: 'FICA s21F',
      locked: true,
    },
    {
      id: 'o2',
      when: 'Confirmed sanctions match on any party',
      outcome: 'Not a rating. Onboarding stops.',
      basis: 'FICA s26B, s28A',
      locked: true,
    },
    {
      id: 'o3',
      when: 'Letters of authority not issued by the Master',
      outcome: 'Report cannot be finalised.',
      basis: 'Trust Property Control Act s6',
      locked: true,
    },
  ],
};
