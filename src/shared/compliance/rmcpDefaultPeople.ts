/**
 * Default RMCP frameworks for individual clients and staff. See `rmcpDefaults.ts` for what
 * these are and why none of the numbers are prescribed.
 */
import { factor, question, requirement } from './rmcpDefaultHelpers.ts';
import type { RmcpFramework } from './rmcp.ts';

export const INDIVIDUAL_FRAMEWORK: RmcpFramework = {
  kind: 'individual',
  status: 'live',
  mediumFrom: 15,
  highFrom: 35,
  factors: [
    factor('f1', 'Client profile', 'Who the client is and what they do.', 20, [
      question('q1', 'What is the client’s occupation or main source of income?', [
        ['Salaried employee or pensioner', 0],
        ['Self-employed professional', 2],
        ['Business owner, standard sector', 4],
        ['Cash-intensive business (retail, taxi, hospitality)', 8, 'medium'],
        ['High-risk sector (mining rights, arms, gambling, crypto, scrap metal)', 10, 'medium'],
      ]),
      question(
        'q2',
        'Is the client a politically exposed person?',
        [
          ['No', 0],
          [
            'Family member or close associate of a domestic politically exposed or prominent influential person',
            6,
            'medium',
          ],
          ['Domestic politically exposed person', 7, 'medium'],
          ['Prominent influential person', 7, 'medium'],
          ['Family member or close associate of a foreign politically exposed person', 10, true],
          ['Foreign politically exposed person', 10, true],
        ],
        'declaration-pep',
      ),
      question(
        'q3',
        'What is the client’s residency status?',
        [
          ['South African citizen, resident', 0],
          ['Permanent resident', 2],
          ['Temporary resident or work permit', 5],
          ['Non-resident', 8],
        ],
        'profile-nationality',
      ),
    ]),
    factor('f2', 'Geography', 'Where the client lives, works and holds money.', 15, [
      question(
        'q4',
        'Where is the client tax resident?',
        [
          ['South Africa only', 0],
          ['South Africa and another low-risk country', 3],
          ['A country under increased FATF monitoring', 8],
          ['A FATF high-risk (call for action) country', 10, true],
        ],
        'declaration-tax',
      ),
      question('q5', 'Do funds come from, or go to, another country?', [
        ['No', 0],
        ['Yes, a low-risk country', 3],
        ['Yes, a higher-risk country', 9, 'medium'],
      ]),
      question('q13', 'Which country is the client a citizen of, and where do they live?', [
        ['South Africa', 0],
        ['Another low-risk country', 2],
        ['A country under increased FATF monitoring', 7, 'medium'],
        ['A FATF high-risk (call for action) country', 10, true],
      ]),
    ]),
    factor(
      'f3',
      'Source of funds and wealth',
      'Where the money comes from and whether it can be shown.',
      25,
      [
        question(
          'q6',
          'What is the source of the funds being invested?',
          [
            ['Salary or pension, paid from own bank account', 0],
            ['Sale of property or investments, documented', 2],
            ['Inheritance or gift, documented', 4],
            ['Business proceeds', 5],
            ['Cash deposits, or cannot be explained', 10, true],
          ],
          'declaration-funds',
        ),
        question('q7', 'Does the client’s wealth match what you know about them?', [
          ['Yes, consistent with occupation and age', 0],
          ['Mostly, with reasonable explanation', 4],
          ['No, wealth is unexplained', 10, true],
        ]),
        question('q8', 'Who pays the premiums or contributions?', [
          ['The client', 0],
          ['Spouse or employer', 2],
          ['An unrelated third party', 9, true],
        ]),
      ],
    ),
    factor(
      'f4',
      'Products and services',
      'What the client is buying and how easily it moves money.',
      15,
      [
        question('q9', 'Which products is the client taking up?', [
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
      10,
      [
        question('q11', 'How was the client onboarded?', [
          ['In person, by an adviser', 0],
          ['Video call with ID shown on camera', 2],
          ['Online only, never seen', 6],
          ['Through an introducer we have not vetted', 8],
        ]),
      ],
    ),
    factor('f6', 'Behaviour', 'Warning signs seen while dealing with the client.', 15, [
      question('q12', 'Has the client shown any of these warning signs?', [
        ['None', 0],
        ['Unusual urgency, or little interest in costs and returns', 5],
        ['Reluctant to give information or documents', 7, 'medium'],
        ['Asked about early withdrawal, or structured amounts under reporting limits', 10, true],
      ]),
    ]),
  ],
  bandRules: {
    low: {
      dueDiligence: 'Simplified due diligence',
      reviewMonths: 36,
      approver: 'Adviser',
      note: 'Identity is still verified and the client is still screened in full. Address and source of funds as declared by the client.',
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
    requirement('id', 'Identity verified from an identity document', 'FICA s21', 'rrr', true),
    requirement('iddoc', 'Copy of ID or passport on file', 'FICA s22', 'orr'),
    requirement('addr', 'Proof of address, less than 3 months old', 'RMCP', 'nrr'),
    requirement('purpose', 'Purpose of the relationship recorded', 'FICA s21A', 'rrr', true),
    requirement('sof', 'Source of funds declared by the client', 'FICA s21A', 'rrr', true),
    requirement('sofdoc', 'Source of funds confirmed with a document', 'RMCP', 'nrr'),
    requirement('sow', 'Source of wealth evidence', 'FICA s21F–G', 'nnr'),
    requirement('tfs', 'Sanctions screening', 'FICA s26B, s28A', 'rrr', true),
    requirement('pep', 'Politically exposed person screening', 'FICA s21F–H', 'rrr', true),
    requirement('media', 'Adverse media check', 'RMCP', 'nor'),
    requirement('tax', 'Tax residence and FATCA / CRS self-certification', 'RMCP', 'ooo'),
    requirement('approve', 'Senior management approval', 'FICA s21F–G', 'nnr'),
    requirement('monitor', 'Closer ongoing monitoring', 'FICA s21C', 'nnr'),
  ],
  overrides: [
    {
      id: 'o1',
      when: 'Foreign politically exposed person',
      outcome:
        'Rated High. Senior management approval, source of wealth and enhanced monitoring always apply.',
      basis: 'FICA s21F',
      locked: true,
    },
    {
      id: 'o2',
      when: 'Confirmed sanctions match',
      outcome:
        'Not a rating. The report stops. We must not deal with the person or their property, and the compliance officer must report to the FIC.',
      basis: 'FICA s26B, s28A',
      locked: true,
    },
    { id: 'o3', when: 'FATF high-risk country', outcome: 'Rated High.', basis: 'Your rule' },
    {
      id: 'o8',
      when: 'Family member or close associate of a foreign politically exposed person',
      outcome: 'Rated High, with the same treatment as the politically exposed person.',
      basis: 'FICA s21H',
      locked: true,
    },
    {
      id: 'o9',
      when: 'Domestic politically exposed person, prominent influential person, or their family or close associate',
      outcome: 'Rated at least Medium, and senior management approves the relationship.',
      basis: 'FICA s21G–H',
      locked: true,
    },
    {
      id: 'o10',
      when: 'Unexplained cash or wealth, an unrelated third party paying, or structuring under reporting limits',
      outcome: 'Rated High. Consider raising a concern with the compliance officer.',
      basis: 'Your rule',
    },
    {
      id: 'o4',
      when: 'Confirmed adverse media about financial crime',
      outcome: 'Rated High.',
      basis: 'Your rule',
    },
    {
      id: 'o5',
      when: 'Identity could not be verified',
      outcome: 'Report cannot be finalised.',
      basis: 'FICA s21',
      locked: true,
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
      when: 'We doubt information the client gave us before',
      outcome: 'Identity and due diligence are done again before any new business.',
      basis: 'FICA s21D',
      locked: true,
    },
  ],
};

export const STAFF_FRAMEWORK: RmcpFramework = {
  kind: 'staff',
  status: 'live',
  mediumFrom: 30,
  highFrom: 55,
  factors: [
    factor('f1', 'Role and access', 'How much damage the role could do.', 25, [
      question('q1', 'What does this person’s role give them access to?', [
        ['No client data', 0],
        ['Client data, read only', 3],
        ['Can change client records and bank details', 7],
        ['Can give advice or submit business', 8],
        ['Can approve payments or act as key individual', 10],
      ]),
      question('q2', 'Does the person handle client money or premiums?', [
        ['No', 0],
        ['Yes', 10],
      ]),
    ]),
    factor(
      'f2',
      'Honesty and integrity',
      'Fit and proper requirements for honesty, integrity and good standing.',
      35,
      [
        question('q3', 'Criminal record check result', [
          ['Clear', 0],
          ['Minor offence, not dishonesty, over 5 years ago', 4],
          ['Offence involving dishonesty, fraud or theft', 10, true],
        ]),
        question('q4', 'FSCA debarment check', [
          ['Not debarred', 0],
          ['Previously debarred, since reappointed', 8],
          ['Currently debarred', 10, true],
        ]),
        question('q5', 'Signed honesty and integrity declaration', [
          ['Signed, nothing declared', 0],
          ['Signed, with a declared matter', 5],
          ['Not signed', 10],
        ]),
      ],
    ),
    factor(
      'f3',
      'Financial soundness',
      'Financial pressure is a known driver of internal fraud.',
      15,
      [
        question('q6', 'Credit bureau check result', [
          ['Clear', 0],
          ['Accounts in arrears', 4],
          ['Judgments, or under debt review', 7],
          ['Sequestrated', 10],
        ]),
      ],
    ),
    factor('f4', 'Competence', 'Qualifications and regulatory exams for the role.', 10, [
      question('q7', 'Qualifications and regulatory exam', [
        ['Verified and current', 0],
        ['Under supervision, within deadlines', 3],
        ['Could not be verified, or deadline missed', 9],
      ]),
    ]),
    factor('f5', 'Conflicts and exposure', 'Outside interests and political exposure.', 15, [
      question('q8', 'Outside business interests', [
        ['None', 0],
        ['Declared, no conflict', 2],
        ['Declared, conflict being managed', 6],
        ['Not declared, found by us', 10],
      ]),
      question('q9', 'Is the person politically exposed, or related to someone who is?', [
        ['No', 0],
        ['Yes', 8],
      ]),
    ]),
  ],
  bandRules: {
    low: {
      dueDiligence: 'Standard screening',
      reviewMonths: 12,
      approver: 'Key individual',
      note: 'Identity, sanctions, criminal record, qualifications, debarment and declaration.',
    },
    medium: {
      dueDiligence: 'Standard screening with references',
      reviewMonths: 12,
      approver: 'Key individual',
      note: 'Everything in standard, plus a credit check and two references.',
    },
    high: {
      dueDiligence: 'Enhanced screening',
      reviewMonths: 6,
      approver: 'Key individual, in writing',
      note: 'Everything above, a documented decision, and limits on system access until cleared.',
    },
  },
  requirements: [
    requirement('id', 'Identity verified from an identity document', 'Directive 8', 'rrr', true),
    requirement('tfs', 'Sanctions screening', 'Directive 8', 'rrr', true),
    requirement('crim', 'Criminal record check', 'Directive 8; fit and proper', 'rrr', true),
    requirement('credit', 'Credit bureau check', 'Fit and proper', 'orr'),
    requirement('qual', 'Qualifications verified', 'Fit and proper', 'rrr'),
    requirement('debar', 'FSCA debarment check', 'FAIS s14', 'rrr', true),
    requirement('refs', 'Two employment references', 'Directive 8', 'orr'),
    requirement('honesty', 'Signed honesty and integrity declaration', 'Fit and proper', 'rrr'),
    requirement('train', 'FICA training completed before client contact', 'FICA s43', 'rrr', true),
    requirement('approve', 'Key individual approves appointment', 'Directive 8', 'nrr'),
  ],
  overrides: [
    {
      id: 'o1',
      when: 'Confirmed sanctions match',
      outcome: 'Appointment stops. Report to the FIC.',
      basis: 'FICA s26B, Directive 8',
      locked: true,
    },
    {
      id: 'o2',
      when: 'Currently debarred',
      outcome: 'Cannot act as a representative.',
      basis: 'FAIS s14',
      locked: true,
    },
    {
      id: 'o3',
      when: 'Dishonesty offence',
      outcome: 'Rated High. Key individual decides.',
      basis: 'Fit and proper rules',
    },
  ],
};
