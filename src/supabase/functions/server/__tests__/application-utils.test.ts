/** The client profile that an approval makes from the application's answers. */
import { describe, expect, it } from 'vitest';
import { buildClientProfileFromApplication } from '../application-utils.ts';
import type { ApplicationData } from '../types.ts';

const profileOf = (answers: Record<string, unknown>) =>
  buildClientProfileFromApplication({
    firstName: 'Thandi',
    lastName: 'Mokoena',
    ...answers,
  } as ApplicationData) as Record<string, unknown[]>;

const spouse = { spouseFirstName: 'Sipho', spouseLastName: 'Mokoena' };

describe('the profile of an approved application', () => {
  it.each(['Married', 'married', 'Life Partner', 'life-partner'])(
    'names the partner of somebody recorded as "%s"',
    (maritalStatus) => {
      const [member] = profileOf({ maritalStatus, ...spouse }).familyMembers;
      expect(member).toMatchObject({ fullName: 'Sipho Mokoena', relationship: 'spouse' });
    },
  );

  it('leaves out the spouse of a marriage that the applicant took back', () => {
    expect(profileOf({ maritalStatus: 'Single', ...spouse }).familyMembers).toEqual([]);
  });

  it.each(['employed', 'Employed', 'contract', 'Contract Worker'])(
    'keeps the employer of somebody recorded as "%s"',
    (employmentStatus) => {
      const { employers } = profileOf({ employmentStatus, employerName: 'Acme', jobTitle: 'Cook' });
      expect(employers).toEqual([
        expect.objectContaining({ employerName: 'Acme', jobTitle: 'Cook' }),
      ]);
    },
  );

  it('does not say that a client is healthy, which the application never asked', () => {
    const profile = profileOf({ maritalStatus: 'Single' });
    expect(profile.smokerStatus).toBeUndefined();
    expect(profile.hasChronicConditions).toBeUndefined();
  });

  it('hands on the products of an imported client as a list', () => {
    const { _applicationMeta: answers } = profileOf({
      existingProducts: 'Life cover (A-1); Medical aid',
    });
    expect(answers).toMatchObject({
      existingProducts: ['Life cover (A-1)', 'Medical aid'],
      servicesRequested: [],
    });
  });

  it('leaves out an employer that no longer applies', () => {
    const answers = { employmentStatus: 'retired', employerName: 'Acme', jobTitle: 'Cook' };
    expect(profileOf(answers).employers).toEqual([]);
  });
});
