/**
 * What a client's record says about the things a group's rules ask for.
 *
 * Whatever the record does not say stays undefined, and a rule on it then
 * leaves the client out: somebody who never listed what they own is not
 * somebody who owns nothing.
 */
import { normalizePlanningProfile } from '../../../shared/client-profile/planning.ts';
import { ageFromDateOfBirth, field, monthlyIncome, toAmount } from './book-insights-core.ts';
import { dependantCount } from './form-prefill-data.ts';
import type { MatcherClient } from './group-matcher.ts';

type Profile = Record<string, unknown>;

const rows = (value: unknown): Profile[] =>
  Array.isArray(value) ? value.filter((row) => row && typeof row === 'object') : [];
const sum = (list: Profile[], amount: string) =>
  list.reduce((total, row) => total + toAmount(row[amount]), 0);

export function matcherAnswers(profile: Profile, today: Date): Partial<MatcherClient> {
  const answer = (name: string) => field(profile, name) || undefined;
  const assets = rows(profile.assets);
  const liabilities = rows(profile.liabilities);
  const employmentStatus = answer('employmentStatus');
  const jobs = [
    ...rows(profile.employers).map((employer) => employer.jobTitle),
    profile.selfEmployedDescription,
    profile.selfEmployedIndustry,
    // "Retired" can be chosen as an occupation too.
    employmentStatus,
  ];

  return {
    gender: answer('gender'),
    country: answer('nationality'),
    maritalStatus: answer('maritalStatus'),
    employmentStatus,
    occupations: jobs.filter((job): job is string => typeof job === 'string' && job.trim() !== ''),
    age: ageFromDateOfBirth(answer('dateOfBirth') ?? '', today) ?? undefined,
    income:
      monthlyIncome(profile) ||
      toAmount(profile.netMonthlyIncome) ||
      toAmount(answer('netIncome')) ||
      undefined,
    netWorth:
      assets.length || liabilities.length
        ? sum(assets, 'value') - sum(liabilities, 'outstandingBalance')
        : undefined,
    dependants: rows(profile.familyMembers).length ? dependantCount(profile) : undefined,
    retirementAge:
      normalizePlanningProfile(profile.planningProfile).plannedRetirementAge || undefined,
  };
}
