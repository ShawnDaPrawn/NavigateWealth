/**
 * How a family member reads on the client's profile (design: `Profile`,
 * Family): "Spouse · 44 · born 2 Feb 1982", and how many depend on the client.
 */
import { differenceInYears, format, isValid, parseISO } from 'date-fns';

export interface FamilyMemberLike {
  fullName?: string;
  relationship?: string;
  dateOfBirth?: string;
  isFinanciallyDependent?: boolean;
}

const RELATIONSHIP: Record<string, string> = {
  spouse: 'Spouse',
  child: 'Child',
  parent: 'Parent',
  sibling: 'Sibling',
  other: 'Family',
};

export function relationshipLabel(value: string | undefined): string {
  const key = (value ?? '').trim().toLowerCase();
  if (!key) return '';
  return RELATIONSHIP[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

function birthDate(value: string | undefined): Date | null {
  if (!value) return null;
  const date = parseISO(value);
  return isValid(date) ? date : null;
}

/** "Spouse · 44 · born 2 Feb 1982", leaving out what is not recorded. */
export function familyMemberLine(member: FamilyMemberLike, now: Date = new Date()): string {
  const born = birthDate(member.dateOfBirth);
  const parts = [relationshipLabel(member.relationship)];
  if (born && born <= now) {
    parts.push(String(differenceInYears(now, born)), `born ${format(born, 'd MMM yyyy')}`);
  }
  return parts.filter(Boolean).join(' · ');
}

export function familyInitials(name: string | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

/** "3 people depend on you financially", or null when no one does. */
export function dependantsLine(members: ReadonlyArray<FamilyMemberLike>): string | null {
  const n = members.filter((m) => m.isFinanciallyDependent).length;
  if (n === 0) return null;
  return `${n} ${n === 1 ? 'person depends' : 'people depend'} on you financially`;
}
