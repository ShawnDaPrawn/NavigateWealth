/**
 * Reads the people in a Record of Advice: the clients from their files and
 * the adviser from their personnel profile. Nothing is taken from the browser.
 *
 * @module advice-records/people
 */
import type { RecordAdviser, RecordPerson } from '../../../shared/advice-records/record.ts';
import { readPolicySummaryInput } from '../reports/policy-summary-data.ts';
import { resolveClientAdviserUserId } from '../server/fna-intake-adviser-resolver.ts';
import { personnelProfiles } from '../server/repositories/client-adviser-repository.ts';
import { readClientFile } from '../server/repositories/client-file-repository.ts';
import { personFromFile } from './client-facts.ts';

export interface People {
  /** Null when there is no such client. */
  client(clientId: string, now: Date): Promise<RecordPerson | null>;
  /** Null when there is no such colleague. */
  adviser(userId: string): Promise<RecordAdviser | null>;
  /** The colleague a client is assigned to. */
  adviserOf(clientId: string): Promise<string | null>;
}

const words = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export const people: People = {
  async client(clientId, now) {
    const [file, policies] = await Promise.all([
      readClientFile(clientId),
      readPolicySummaryInput(clientId, now.toISOString().slice(0, 10)),
    ]);
    return file ? personFromFile(clientId, file, policies, now) : null;
  },

  async adviser(userId) {
    const profile = await personnelProfiles.get(userId);
    if (!profile) return null;
    const { firstName, lastName, jobTitle, email } = profile as Partial<
      Record<'firstName' | 'lastName' | 'jobTitle' | 'email', unknown>
    >;
    return {
      userId,
      name: [words(firstName), words(lastName)].filter(Boolean).join(' '),
      jobTitle: words(jobTitle),
      email: words(email),
    };
  },

  adviserOf: resolveClientAdviserUserId,
};
