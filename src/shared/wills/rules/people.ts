/**
 * Rules about the people in a will: the testator, the marriage, the
 * co-executor and the guardians.
 *
 * Each function reads the answers and returns the issues it finds. None of
 * them changes anything, and none of them knows what day it is: `facts`
 * carries today's date.
 */
import { hasPartner, type WillAnswers, type WillPerson } from '../answers.ts';
import type { WillFacts } from '../facts.ts';
import { raise, type WillIssue } from '../issues.ts';
import { readSaId, saIdMatchesBirthDate } from '../saId.ts';
import { PRIMARY_EXECUTOR, WILL_LAW } from '../willLaw.ts';

export function identityIssues(answers: WillAnswers, facts: WillFacts): WillIssue[] {
  const issues: WillIssue[] = [];
  const { testator } = answers;

  if (facts.testatorAge < WILL_LAW.testatorMinimumAge) {
    issues.push(
      raise(
        'TESTATOR_UNDER_16',
        `The law lets a person make a will from the age of ${WILL_LAW.testatorMinimumAge}. Your date of birth makes you ${Math.max(facts.testatorAge, 0)}.`,
      ),
    );
  }
  if (testator.idType === 'sa_id') {
    if (!readSaId(testator.idNumber).valid) {
      issues.push(
        raise(
          'TESTATOR_ID_INVALID',
          'A South African identity number has 13 digits and a check digit. The number you entered does not pass that check, so please type it again.',
        ),
      );
    } else if (!saIdMatchesBirthDate(testator.idNumber, testator.dateOfBirth)) {
      issues.push(
        raise(
          'TESTATOR_ID_BIRTH_DATE_MISMATCH',
          'The first six digits of an identity number are the date of birth. Yours do not match the date of birth you gave, so one of them is mistyped.',
        ),
      );
    }
  }
  if (testator.domicile === 'other') {
    issues.push(
      raise(
        'FOREIGN_DOMICILE',
        'Where you live permanently decides which country’s law governs much of your estate. An adviser will check that a South African will does what you intend.',
      ),
    );
  }
  return issues;
}

export function peopleIssues(answers: WillAnswers, facts: WillFacts): WillIssue[] {
  const issues: WillIssue[] = [];
  const seen = new Set<string>();

  for (const person of answers.people) {
    if (seen.has(person.id)) {
      issues.push(
        raise('DUPLICATE_PERSON', `${person.fullName} appears more than once.`, person.id),
      );
    }
    seen.add(person.id);

    if (person.kind !== 'person') continue;
    if (person.dateOfBirth && person.dateOfBirth > facts.today) {
      issues.push(
        raise(
          'PERSON_BIRTH_DATE_FUTURE',
          `Check the date of birth for ${person.fullName}. It cannot be after today.`,
          person.id,
        ),
      );
      continue;
    }
    const idMistyped =
      person.idType === 'sa_id' && person.idNumber ? !readSaId(person.idNumber).valid : false;
    if (idMistyped) {
      issues.push(
        raise(
          'PERSON_ID_INVALID',
          `The identity number for ${person.fullName} does not pass the check-digit test. Please type it again.`,
          person.id,
        ),
      );
    }
    if (
      person.idType === 'sa_id' &&
      person.idNumber &&
      person.dateOfBirth &&
      readSaId(person.idNumber).valid &&
      !saIdMatchesBirthDate(person.idNumber, person.dateOfBirth)
    ) {
      issues.push(
        raise(
          'PERSON_ID_BIRTH_DATE_MISMATCH',
          `The identity number for ${person.fullName} does not match the date of birth you gave, so one of them is mistyped. Their age decides how the will treats them.`,
          person.id,
        ),
      );
    }
    // A mistyped identity number is one mistake: it is not reported twice.
    if (!idMistyped && facts.ageRequiredIds.has(person.id) && !facts.ages.has(person.id)) {
      issues.push(
        raise(
          'BIRTH_DATE_MISSING',
          `We need the date of birth of ${person.fullName}, or their South African identity number, to know whether they are 18 or older. A minor's inheritance has to be looked after for them, and a minor cannot be appointed to act.`,
          person.id,
        ),
      );
    }
  }

  if (answers.people.some((person) => person.relationship === 'stepchild')) {
    issues.push(
      raise(
        'STEPCHILD_ONLY_IF_NAMED',
        'When a will says "my children" or "my descendants", it does not include stepchildren. A stepchild inherits only what you leave them by name.',
      ),
    );
  }
  return issues;
}

export function maritalIssues(answers: WillAnswers, facts: WillFacts): WillIssue[] {
  const issues: WillIssue[] = [];
  const { marital } = answers;
  const partners = marital.partnerPersonIds;

  for (const personId of partners.filter((partnerId) => !facts.byId.has(partnerId))) {
    issues.push(
      raise('UNKNOWN_PERSON', 'Your spouse or partner is not in your list of people.', personId),
    );
  }

  if (!hasPartner(marital.status) && partners.length) {
    issues.push(
      raise(
        'PARTNER_STATUS_CONFLICT',
        'Check your marital status before naming a current spouse or partner.',
      ),
    );
  }
  if (marital.status === 'married') {
    if (partners.length === 0) {
      issues.push(
        raise('SPOUSE_MISSING', 'You said you are married. Add your spouse to your people.'),
      );
    }
    if (!marital.regime) {
      issues.push(
        raise(
          'MARITAL_REGIME_MISSING',
          'Whether you are married in or out of community of property decides how much of what you own is yours to leave.',
        ),
      );
    }
    if (partners.length > 1) {
      issues.push(
        marital.marriageType === 'customary' || marital.marriageType === 'religious'
          ? raise(
              'POLYGAMOUS_MARRIAGE',
              'Each of your marriages has its own property consequences. An adviser will check that your will treats every spouse and household as you intend.',
            )
          : raise(
              'MULTIPLE_SPOUSES_NOT_CUSTOMARY',
              'A civil marriage or a civil union has one spouse. Remove a spouse, or change the type of marriage.',
            ),
      );
    }
    if (marital.marriageType === 'religious') {
      issues.push(
        raise(
          'RELIGIOUS_MARRIAGE',
          'A marriage by religious rites alone is not always treated like a civil marriage. An adviser will confirm how your marriage is recognised and what your spouse can claim.',
        ),
      );
    }
    if (marital.regime === 'foreign') {
      issues.push(
        raise(
          'FOREIGN_MATRIMONIAL_REGIME',
          'An adviser will confirm what you own under that law before your will divides it.',
        ),
      );
    }
    if (marital.regime === 'in_community') {
      issues.push(
        raise(
          'IN_COMMUNITY_HALF_ESTATE',
          'Married in community of property, you and your spouse own everything jointly. Half already belongs to your spouse, and your will deals only with your half.',
        ),
      );
    }
    if (marital.regime === 'accrual') {
      issues.push(
        raise(
          'ACCRUAL_CLAIM',
          'If your estate has grown more than your spouse’s during the marriage, your spouse can claim half the difference. That claim is paid before any heir inherits.',
        ),
      );
    }
    if (partners.length > 0 && !partners.some((personId) => facts.beneficiaryIds.has(personId))) {
      issues.push(
        raise(
          'SPOUSE_NOT_PROVIDED_FOR',
          'A surviving spouse who cannot support themselves can claim maintenance from your estate, whatever your will says. An adviser will talk this through with you.',
        ),
      );
    }
  }

  if (marital.status === 'life_partner') {
    issues.push(
      raise(
        'LIFE_PARTNER_ONLY_IF_NAMED',
        'With a will in place, your partner receives what the will gives them. Check that the gifts and shares below include your partner as you intend.',
      ),
    );
  }

  const formerSpouse = answers.people.find(
    (person) => person.relationship === 'former_spouse' && facts.beneficiaryIds.has(person.id),
  );
  if (formerSpouse) {
    issues.push(
      raise(
        'FORMER_SPOUSE_BENEFITS',
        `Your will states that ${formerSpouse.fullName} inherits even though you are divorced, so that there is no doubt about what you meant.`,
        formerSpouse.id,
      ),
    );
  }
  if (marital.maintenanceOrder) {
    issues.push(
      raise(
        'MAINTENANCE_ORDER',
        'Maintenance you owe under a court order can continue as a claim against your estate. It is paid before your heirs inherit.',
      ),
    );
  }
  return issues;
}

/** A nominee who must be an adult natural person: the shared checks. */
function nomineeProblem(
  person: WillPerson | undefined,
  facts: WillFacts,
): 'unknown' | 'not_a_person' | 'minor' | null {
  if (!person) return 'unknown';
  if (person.kind !== 'person') return 'not_a_person';
  const age = facts.ages.get(person.id);
  return age !== undefined && age < WILL_LAW.majorityAge ? 'minor' : null;
}

export function executorIssues(answers: WillAnswers, facts: WillFacts): WillIssue[] {
  const personId = answers.coExecutorPersonId;
  if (!personId) return [];
  const person = facts.byId.get(personId);
  const firm = `${PRIMARY_EXECUTOR.legalName}, trading as ${PRIMARY_EXECUTOR.tradingName}`;

  const problem = nomineeProblem(person, facts);
  if (problem === 'unknown') {
    return [raise('UNKNOWN_PERSON', 'Your co-executor is not in your list of people.', personId)];
  }
  if (problem === 'not_a_person') {
    return [
      raise(
        'CO_EXECUTOR_NOT_A_PERSON',
        `${firm}, is your executor. The co-executor you add must be an individual, not a company or a trust.`,
        personId,
      ),
    ];
  }
  if (problem === 'minor') {
    return [
      raise(
        'CO_EXECUTOR_MINOR',
        `${person?.fullName} is under 18 and cannot be appointed as an executor.`,
        personId,
      ),
    ];
  }

  const issues: WillIssue[] = [];
  if (!person?.idNumber) {
    issues.push(
      raise(
        'CO_EXECUTOR_ID_MISSING',
        `The Master of the High Court appoints executors by name and identity number, so the will must state the number for ${person?.fullName}.`,
        personId,
      ),
    );
  }
  issues.push(
    raise(
      'CO_EXECUTOR_MUST_NOT_WITNESS',
      `If ${person?.fullName} or their spouse signs your will as a witness, the appointment as co-executor falls away. Choose two other witnesses.`,
      personId,
    ),
  );
  return issues;
}

export function guardianIssues(answers: WillAnswers, facts: WillFacts): WillIssue[] {
  if (answers.guardians?.alternateGuardianPersonId && !answers.guardians.guardianPersonId) {
    return [
      raise('GUARDIAN_PRIMARY_MISSING', 'Choose a guardian or remove the alternate guardian.'),
    ];
  }
  if (facts.minorChildIds.length === 0) return [];
  const guardians = answers.guardians;
  const otherParentAlive = guardians?.otherParentAlive === 'yes';

  if (!guardians?.guardianPersonId) {
    return [
      otherParentAlive
        ? raise(
            'GUARDIAN_NOT_NAMED',
            'Your children’s other parent would care for them. If that parent dies before you or with you, a court decides who raises your children unless your will names someone.',
          )
        : raise(
            'GUARDIAN_NEEDED',
            'With no other parent to care for your children, a court decides who raises them unless your will names a guardian. An adviser will help you choose one.',
          ),
    ];
  }

  const issues: WillIssue[] = [];
  const nominees = [guardians.guardianPersonId, guardians.alternateGuardianPersonId].filter(
    (personId): personId is string => Boolean(personId),
  );
  for (const personId of nominees) {
    const person = facts.byId.get(personId);
    const problem = nomineeProblem(person, facts);
    if (problem === 'unknown') {
      issues.push(raise('UNKNOWN_PERSON', 'A guardian is not in your list of people.', personId));
    } else if (problem === 'not_a_person') {
      issues.push(
        raise('GUARDIAN_NOT_A_PERSON', 'Only an individual can be a guardian.', personId),
      );
    } else if (problem === 'minor') {
      issues.push(
        raise(
          'GUARDIAN_MINOR',
          `${person?.fullName} is under 18 and cannot be a guardian.`,
          personId,
        ),
      );
    }
  }
  if (guardians.alternateGuardianPersonId === guardians.guardianPersonId) {
    issues.push(
      raise(
        'GUARDIAN_ALTERNATE_SAME',
        'An alternate guardian steps in when your first choice cannot act, so it has to be someone else.',
      ),
    );
  }
  if (otherParentAlive) {
    issues.push(
      raise(
        'GUARDIAN_AFTER_SURVIVING_PARENT',
        'While your children’s other parent is alive and is their guardian, that parent keeps caring for them. The person you name becomes guardian only if that parent has died or cannot act.',
      ),
    );
  }
  return issues;
}
