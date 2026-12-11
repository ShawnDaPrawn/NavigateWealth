/**
 * The clauses of a will that code writes and no model touches.
 *
 * These are the clauses a will stands or falls on: the revocation, the
 * executor and its fee, how words are read, what happens to a young heir's
 * inheritance, the guardian, and the attestation. Their wording is fixed here
 * and only the names, the choices and the figures from `willLaw.ts` vary.
 *
 * Each function returns the clause with people as tokens (see `tokens.ts`), or
 * null when the answers do not call for it.
 *
 * For the attorney who reads this file. These are drafting decisions, made in
 * plain language, that the statute does not settle and that are yours to
 * confirm or change before the builder is switched on for clients:
 *
 *  - Survivorship: an heir must outlive the testator by the days in
 *    `WILL_LAW.survivorshipDays`, and dying together counts as dying first.
 *  - The firm acts "through the person it nominates in writing", has the power
 *    of assumption, and no executor gives security.
 *  - The whole executor's fee goes to the firm; no other executor is paid.
 *  - A young heir's trust: the inheritance is held until the chosen age, the
 *    trustees may spend income and capital on the heir, give no security, and
 *    on the heir's earlier death what remains goes to the heir's descendants
 *    and then to the heir's estate. The trust catches every heir under the
 *    chosen age, so at 21 or 25 it holds the inheritance of a young adult too.
 *  - Where the guardian holds a minor's inheritance, the guardian gives no
 *    security.
 *  - A guardian is nominated only for a child who has no other parent or
 *    guardian alive (Children's Act 38 of 2005 s27).
 *  - Everyone signs every page, which is more than the Wills Act 7 of 1953
 *    s2(1)(a) asks of the witnesses.
 *
 * Pure.
 */
import type { WillAnswers } from '../answers.ts';
import type { WillFacts } from '../facts.ts';
import { PRIMARY_EXECUTOR, WILL_LAW } from '../willLaw.ts';
import type { WillTokens } from './tokens.ts';
import { identityOf, listOf, percent } from './wording.ts';

export type FixedClauseId =
  | 'revocation'
  | 'family'
  | 'executor'
  | 'meaning'
  | 'young_heirs'
  | 'guardian'
  | 'protection'
  | 'wishes';

export interface FixedClause {
  id: FixedClauseId;
  kind: 'fixed';
  heading: string;
  /** Numbered paragraphs, with tokens for the people named. */
  paragraphs: string[];
}

export interface ClauseContext {
  answers: WillAnswers;
  facts: WillFacts;
  tokens: WillTokens;
}

const clause = (id: FixedClauseId, heading: string, paragraphs: string[]): FixedClause => ({
  id,
  kind: 'fixed',
  heading,
  paragraphs,
});

/** The sentence a will opens with. The testator is never a token: no model drafts this. */
export function openingWords({ testator }: WillAnswers): string {
  const identity = identityOf({
    id: 'testator',
    kind: 'person',
    relationship: 'other',
    fullName: testator.fullName,
    idType: testator.idType,
    idNumber: testator.idNumber,
  });
  return `This is the last will of ${testator.fullName} (${identity}), of ${testator.address}.`;
}

export function revocationClause({ answers }: ClauseContext): FixedClause {
  if (answers.circumstances.hasForeignWill) {
    return clause('revocation', 'Earlier wills', [
      'I revoke every will, codicil and other testamentary document that I made before this one, except a will that deals only with assets I own outside the Republic of South Africa.',
      'This will deals only with my assets in the Republic of South Africa.',
    ]);
  }
  return clause('revocation', 'Earlier wills', [
    'I revoke every will, codicil and other testamentary document that I made before this one.',
  ]);
}

const MARRIAGE_FORM = {
  civil: '',
  civil_union: 'in a civil union',
  customary: 'under customary law',
  religious: 'by religious rites',
} as const;

const REGIME = {
  in_community: 'in community of property',
  accrual: 'out of community of property, with the accrual system',
  no_accrual: 'out of community of property, without the accrual system',
  foreign: 'under the matrimonial property law of another country',
} as const;

function maritalSentence({ answers, tokens }: ClauseContext): string {
  const { marital } = answers;
  const partners = listOf(marital.partnerPersonIds.map(tokens.person));
  if (marital.status === 'married' && partners) {
    const how = [
      marital.marriageType ? MARRIAGE_FORM[marital.marriageType] : '',
      marital.regime ? REGIME[marital.regime] : '',
    ].filter(Boolean);
    return how.length
      ? `I am married to ${partners} ${how.join(', ')}.`
      : `I am married to ${partners}.`;
  }
  if (marital.status === 'life_partner' && partners) {
    return `I am not married. My life partner is ${partners}.`;
  }
  if (marital.status === 'divorced') return 'I am divorced.';
  if (marital.status === 'widowed') return 'I am widowed.';
  return 'I am not married.';
}

export function familyClause(context: ClauseContext): FixedClause {
  const { answers, tokens } = context;
  const paragraphs = [maritalSentence(context)];
  if (answers.marital.status === 'married' && answers.marital.regime === 'in_community') {
    paragraphs.push('This will deals with my half share of our joint estate.');
  }
  const children = answers.people
    .filter((person) => person.relationship === 'child')
    .map((person) => tokens.person(person.id));
  if (children.length === 1) paragraphs.push(`My child is ${children[0]}.`);
  if (children.length > 1) paragraphs.push(`My children are ${listOf(children)}.`);
  return clause('family', 'My family', paragraphs);
}

export function executorClause({ answers, tokens }: ClauseContext): FixedClause {
  const firm = PRIMARY_EXECUTOR.legalName;
  const { assetsRate, incomeRate } = WILL_LAW.executorFee;
  const paragraphs = [
    `I nominate ${firm} (registration number ${PRIMARY_EXECUTOR.registrationNumber}), trading as ${PRIMARY_EXECUTOR.tradingName}, or its successor in title, to be the executor of my estate. It acts through the person it nominates in writing.`,
  ];
  if (answers.coExecutorPersonId) {
    const coExecutor = tokens.person(answers.coExecutorPersonId);
    paragraphs.push(
      `I nominate ${coExecutor} to be co-executor with ${firm}. If ${coExecutor} dies before me, or cannot or will not act, ${firm} acts alone.`,
    );
  }
  paragraphs.push(
    `${firm} may assume another person or company as executor with it or in its place.`,
    'No executor of my estate has to give security to the Master of the High Court.',
    `${firm} is entitled to an executor\u2019s fee of ${percent(assetsRate * 100)} of the gross value of the assets in my estate and ${percent(incomeRate * 100)} of the income that accrues and is collected after my death, plus value-added tax where it applies. The whole of that fee is paid to ${firm}. No other executor is entitled to a share of it or to a separate fee for acting as executor.`,
    'My executor may sell any asset of my estate, by auction or by private sale, when that is needed to pay my debts or to divide my estate, and may agree with an heir that the heir takes an asset at a fair value as part of that heir’s inheritance.',
  );
  return clause('executor', 'My executor', paragraphs);
}

export function meaningClause(): FixedClause {
  return clause('meaning', 'How to read this will', [
    `A person “dies before me” if they die before I do, at the same time as I do, or within ${WILL_LAW.survivorshipDays} days after my death. A person who dies before me does not inherit under this will.`,
    'Where descendants take a person’s place, that person’s children share equally what the person would have received, and the children of a child who has died share that child’s part in the same way.',
    '“Children” and “descendants” include adopted children. They do not include stepchildren or foster children, unless I name them.',
    'Where I leave something to more than one person without stating their shares, they take it in equal shares.',
  ]);
}

const YOUNG_HEIRS = 'Inheritances of young heirs';

export function youngHeirsClause({ answers, tokens }: ClauseContext): FixedClause | null {
  const { minors } = answers;
  if (!minors) return null;
  const adult = WILL_LAW.majorityAge;

  if (minors.method === 'guardians_fund') {
    return clause('young_heirs', YOUNG_HEIRS, [
      `If a person who inherits under this will is under ${adult} when the inheritance becomes payable, my executor pays it in cash into the Guardian’s Fund, which the Master of the High Court administers.`,
      `It is kept there for the heir until the heir turns ${adult}. Until then the heir’s guardian may apply to the Master for money from it for the heir’s maintenance and education.`,
    ]);
  }
  if (minors.method === 'guardian_holds') {
    return clause('young_heirs', YOUNG_HEIRS, [
      `If a person who inherits under this will is under ${adult} when the inheritance becomes payable, my executor pays it to that heir’s guardian.`,
      `The guardian holds it for the heir, may use it for the heir’s maintenance, education and health care, and hands over what remains when the heir turns ${adult}.`,
      'The guardian does not have to give security for it.',
    ]);
  }

  const age = minors.vestingAge;
  const trustees = minors.trusteePersonIds.map(tokens.person);
  return clause('young_heirs', YOUNG_HEIRS, [
    `If a person who inherits under this will is under ${age} when the inheritance becomes payable, my executor does not pay it to that heir. My executor hands it to the trustees named in this clause, who hold it in trust for the heir. Each heir’s inheritance is held as a separate trust.`,
    trustees.length === 1
      ? `The trustee is ${trustees[0]}.`
      : `The trustees are ${listOf(trustees)}.`,
    'If a trustee dies, resigns or cannot act, the remaining trustees may appoint another person in that trustee’s place. If no trustee remains, a trustee is appointed as the Trust Property Control Act 57 of 1988 provides.',
    'No trustee has to give security to the Master of the High Court.',
    'The trustees must invest and manage the inheritance with the care that a careful person gives to the property of another. They may keep an asset as it is, or sell it and reinvest the proceeds.',
    'The trustees may use the income, and as much of the capital as they think necessary, for the heir’s maintenance, education, health care and general welfare.',
    `When the heir turns ${age}, the trustees hand over to the heir everything that remains, and that heir’s trust ends.`,
    `If the heir dies before turning ${age}, what remains goes to the heir’s descendants and, if there are none, to the heir’s estate.`,
  ]);
}

export function guardianClause({ answers, facts, tokens }: ClauseContext): FixedClause | null {
  const guardians = answers.guardians;
  if (!guardians?.guardianPersonId || facts.minorChildIds.length === 0) return null;
  const guardian = tokens.person(guardians.guardianPersonId);
  const paragraphs = [
    `If I die while a child of mine is under ${WILL_LAW.majorityAge}, and that child has no other parent or guardian alive, I nominate ${guardian} to be the child’s guardian and to care for the child.`,
  ];
  if (guardians.alternateGuardianPersonId) {
    paragraphs.push(
      `If ${guardian} dies before me, or cannot or will not act, I nominate ${tokens.person(guardians.alternateGuardianPersonId)} instead.`,
    );
  }
  return clause('guardian', 'Guardian of my children', paragraphs);
}

export function protectionClause({ answers }: ClauseContext): FixedClause | null {
  if (!answers.protectInheritances) return null;
  return clause('protection', 'Inheritances stay with my heirs', [
    'Every inheritance under this will, with its income and its growth, belongs to the heir alone.',
    'It does not form part of a joint estate if the heir is married in community of property, or marries so later, and it is left out of account in any accrual claim between the heir and a spouse.',
  ]);
}

export function wishesClause({ answers }: ClauseContext): FixedClause | null {
  const { wishes } = answers;
  if (!wishes) return null;
  const paragraphs: string[] = [];
  if (wishes.funeral === 'burial') paragraphs.push('I wish to be buried.');
  if (wishes.funeral === 'cremation') paragraphs.push('I wish to be cremated.');
  if (wishes.funeralNote) {
    paragraphs.push(`About my funeral I add, in my own words: “${wishes.funeralNote}”`);
  }
  if (wishes.organDonor) {
    paragraphs.push(
      'I wish to donate my organs and tissue after my death to help others, and I ask my family to tell my doctors so at once.',
    );
  }
  if (paragraphs.length === 0) return null;
  paragraphs.push(
    'These are my wishes. They guide my family and my executor, and nothing I leave in this will depends on them.',
  );
  return clause('wishes', 'My wishes', paragraphs);
}

/** What the testator and the witnesses sign under. A will is signed in ink (see ROADMAP §9d). */
export const ATTESTATION = {
  testator:
    'I sign this will at the place and on the date written below, in the presence of the two witnesses who sign after me. The three of us are present together, and each of us signs every page.',
  witnesses: `We sign as witnesses, in the presence of the testator and of each other. Each of us is ${WILL_LAW.witnessMinimumAge} or older. Neither of us inherits under this will, is married to a person who inherits under it, or is appointed in it.`,
} as const;
