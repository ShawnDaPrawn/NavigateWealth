/**
 * The tokens that stand for people, assets, amounts and shares in a will
 * before it is written out.
 *
 * Every clause is first written with tokens: `[[P2]]` for a person, `[[A1]]`
 * for an asset as the client described it, `[[R1]]` for a rand amount and
 * `[[S1]]` for a share of the residue. Two things follow.
 *
 *  - A model that drafts a clause sees tokens only. No name, identity number,
 *    address or asset description reaches it (GUIDELINES §24.2), and it cannot
 *    change a figure, because it never writes one.
 *  - One pass writes the whole will out, so a person is identified in full the
 *    first time they are named and by name after that, whoever wrote the clause.
 *
 * Numbering follows the order of the answers, so the same answers always give
 * the same tokens.
 *
 * Pure.
 */
import type { WillAnswers } from '../answers.ts';
import { percent, personInFull, randAmount } from './wording.ts';

export type WillTokenMeaning =
  | { kind: 'person'; personId: string }
  | { kind: 'asset'; bequestId: string }
  | { kind: 'amount'; bequestId: string }
  | { kind: 'share'; personId: string };

export interface WillTokens {
  person(personId: string): string;
  /** The asset of a bequest, in the client's own words. */
  asset(bequestId: string): string;
  /** The rand amount of a cash bequest. */
  amount(bequestId: string): string;
  /** A residuary heir's share. */
  share(personId: string): string;
  meaning: ReadonlyMap<string, WillTokenMeaning>;
}

const TOKEN = /\[\[[A-Z]+\d+\]\]/g;

export function tokensFor(answers: WillAnswers): WillTokens {
  const meaning = new Map<string, WillTokenMeaning>();
  const tokenOf = new Map<string, string>();
  const add = (letter: string, number: number, value: WillTokenMeaning, key: string) => {
    const token = `[[${letter}${number}]]`;
    // The rules refuse a duplicated id (DUPLICATE_PERSON, DUPLICATE_BEQUEST,
    // RESIDUE_DUPLICATE_HEIR), and `planWill` refuses answers the rules refuse.
    if (!tokenOf.has(key)) {
      tokenOf.set(key, token);
      meaning.set(token, value);
    }
  };

  answers.people.forEach((person, index) =>
    add('P', index + 1, { kind: 'person', personId: person.id }, `person:${person.id}`),
  );
  answers.bequests.forEach((bequest, index) => {
    add('A', index + 1, { kind: 'asset', bequestId: bequest.id }, `asset:${bequest.id}`);
    if (bequest.amount !== undefined) {
      add('R', index + 1, { kind: 'amount', bequestId: bequest.id }, `amount:${bequest.id}`);
    }
  });
  answers.residue.heirs.forEach((heir, index) =>
    add('S', index + 1, { kind: 'share', personId: heir.personId }, `share:${heir.personId}`),
  );

  const lookUp = (key: string) => {
    const token = tokenOf.get(key);
    if (!token) throw new Error(`The will has no token for ${key}`);
    return token;
  };
  return {
    person: (personId) => lookUp(`person:${personId}`),
    asset: (bequestId) => lookUp(`asset:${bequestId}`),
    amount: (bequestId) => lookUp(`amount:${bequestId}`),
    share: (personId) => lookUp(`share:${personId}`),
    meaning,
  };
}

/** Every token in a piece of text, in order, repeats included. */
export function tokensIn(text: string): string[] {
  return text.match(TOKEN) ?? [];
}

/**
 * Returns the function that writes tokenised text out in full.
 *
 * It remembers who it has already named, so call it on the will's paragraphs
 * in the order they are read. A token it does not know is an error: a clause
 * with one must never reach a client.
 */
export function createResolver(answers: WillAnswers, tokens: WillTokens): (text: string) => string {
  const people = new Map(answers.people.map((person) => [person.id, person]));
  const bequests = new Map(answers.bequests.map((bequest) => [bequest.id, bequest]));
  const shares = new Map(answers.residue.heirs.map((heir) => [heir.personId, heir.sharePercent]));
  const named = new Set<string>();

  return (text) =>
    text.replace(TOKEN, (token) => {
      const meaning = tokens.meaning.get(token);
      if (!meaning) throw new Error(`Unknown token ${token}`);
      if (meaning.kind === 'person') {
        const person = people.get(meaning.personId);
        if (!person) throw new Error(`${token} names a person who is not in the answers`);
        if (named.has(person.id)) return person.fullName;
        named.add(person.id);
        return personInFull(person);
      }
      if (meaning.kind === 'share') return percent(shares.get(meaning.personId) ?? 0);
      const bequest = bequests.get(meaning.bequestId);
      if (!bequest) throw new Error(`${token} names a bequest that is not in the answers`);
      return meaning.kind === 'amount' ? randAmount(bequest.amount ?? 0) : bequest.description;
    });
}
