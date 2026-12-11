/**
 * How a will from this builder writes people, dates, money and shares.
 *
 * One place, so that a person is identified the same way in a clause the code
 * wrote and in a clause a model drafted, and so that an amount always appears
 * in figures and in words.
 *
 * Pure.
 */
import type { WillPerson } from '../answers.ts';

/** Keeps "R150 000" on one line. */
const NBSP = ' ';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** `2015-03-20` as "20 March 2015". */
export function longDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

const SMALL = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', ' thousand', ' million', ' billion'];

function belowHundred(value: number): string {
  if (value < 20) return SMALL[value];
  const units = value % 10;
  return units ? `${TENS[Math.floor(value / 10)]}-${SMALL[units]}` : TENS[Math.floor(value / 10)];
}

function belowThousand(value: number): string {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  if (!hundreds) return belowHundred(rest);
  return rest
    ? `${SMALL[hundreds]} hundred and ${belowHundred(rest)}`
    : `${SMALL[hundreds]} hundred`;
}

/** A whole number up to 999 999 999 999 in words: 1 005 is "one thousand and five". */
export function numberInWords(value: number): string {
  const whole = Math.floor(value);
  if (whole === 0) return SMALL[0];
  const groups: number[] = [];
  for (let rest = whole; rest > 0; rest = Math.floor(rest / 1000)) groups.push(rest % 1000);

  const parts: string[] = [];
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    if (groups[index] === 0) continue;
    const words = `${belowThousand(groups[index])}${SCALES[index]}`;
    // "one million and five", but "one million two hundred thousand".
    const joinsWithAnd = index === 0 && parts.length > 0 && groups[0] < 100;
    parts.push(joinsWithAnd ? `and ${words}` : words);
  }
  return parts.join(' ');
}

/** An amount in figures and in words: "R150 000 (one hundred and fifty thousand rand)". */
export function randAmount(amount: number): string {
  const totalCents = Math.round(amount * 100);
  const rand = Math.floor(totalCents / 100);
  const cents = totalCents % 100;
  const grouped = String(rand).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const figures = cents ? `R${grouped},${String(cents).padStart(2, '0')}` : `R${grouped}`;
  const words = cents
    ? `${numberInWords(rand)} rand and ${numberInWords(cents)} cents`
    : `${numberInWords(rand)} rand`;
  return `${figures} (${words})`;
}

/** A share or a rate: 50 is "50%", 3.5 is "3.5%", a third is "33.33%". */
export function percent(value: number): string {
  return `${Number(value.toFixed(2))}%`;
}

/** "A", "A and B", "A, B and C". */
export function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** What tells this person apart from another of the same name, or null. */
export function identityOf(person: WillPerson): string | null {
  if (person.kind === 'organisation') {
    return person.registrationNumber ? `registration number ${person.registrationNumber}` : null;
  }
  if (person.idNumber) {
    const label = person.idType === 'passport' ? 'passport number' : 'identity number';
    return `${label} ${person.idNumber.replace(/\s+/g, '')}`;
  }
  return person.dateOfBirth ? `born on ${longDate(person.dateOfBirth)}` : null;
}

/** A person as the will first names them: "Lerato Mokoena (identity number 8506150123089)". */
export function personInFull(person: WillPerson): string {
  const identity = identityOf(person);
  return identity ? `${person.fullName} (${identity})` : person.fullName;
}
