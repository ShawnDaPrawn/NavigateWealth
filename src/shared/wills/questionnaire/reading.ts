/**
 * What the questionnaire makes of a working copy: which steps apply to this
 * person, what is still unanswered, what the rules say so far, and, once
 * nothing is left unanswered, the finished answers a will is drafted from.
 *
 * TWO KINDS OF FINDING
 * --------------------
 * A gap is a question that has not been answered: no marital status chosen,
 * no address typed. Gaps are found here, because the rules (`../assess.ts`)
 * only read a finished set.
 *
 * An issue is what the rules say about answers that are there: an identity
 * number that is not valid, shares that add up to 80%. To have the rules read
 * a half-finished questionnaire, every unanswered question is filled with a
 * harmless stand-in first. A stand-in is never shown and never drafted from:
 *
 *  - a step's issues are shown only once that step and every step before it
 *    have no gaps. A step reads the ones before it (the executor step names
 *    a person the family step describes), so every issue shown was raised
 *    from the person's own answers;
 *  - the finished answers are given only when no step has a gap, so no
 *    stand-in is left in them.
 *
 * A few issues are about the will as a whole, such as a spouse who is left
 * nothing. They are held back until every step is answered, because half way
 * through the gifts have simply not been given yet.
 *
 * Pure. The caller passes today's date as YYYY-MM-DD.
 */
import { hasPartner, WillAnswersSchema, WillTestatorSchema, type WillAnswers } from '../answers.ts';
import { assessWill, type WillAssessment } from '../assess.ts';
import { deriveFacts } from '../facts.ts';
import type { WillIssue, WillIssueCode, WillSection } from '../issues.ts';
import { WILL_LAW } from '../willLaw.ts';
import type { WillWorking, WorkingBequest, WorkingPerson } from './working.ts';

/** The steps that ask something, in the order they are asked. */
export const QUESTION_STEPS = [
  'you',
  'family',
  'executor',
  'guardians',
  'bequests',
  'residue',
  'minors',
  'circumstances',
] as const satisfies readonly WillSection[];

export type QuestionStep = (typeof QUESTION_STEPS)[number];
export type StepId = QuestionStep | 'review';

/** A question that has not been answered yet. */
export interface Gap {
  step: QuestionStep;
  /** The field the question belongs to, such as `testator.address`. */
  field: string;
  /** What to do about it, in plain words. */
  message: string;
  /** The person or gift it is about. */
  subjectId?: string;
}

export interface QuestionnaireReading {
  /** The steps that apply to this person, in order, ending with the review. */
  steps: StepId[];
  gaps: Gap[];
  /** What the rules say, where it can be told yet. */
  issues: WillIssue[];
  /** The answers a will is drafted from. Null while anything is unanswered. */
  answers: WillAnswers | null;
  /** The rules' reading of the finished answers. Null until there are some. */
  assessment: WillAssessment | null;
}

/**
 * Issues that depend on what the will leaves to whom. They mean nothing
 * until the gifts and the rest of the estate have been given.
 */
export const WHOLE_WILL_ISSUES: ReadonlySet<WillIssueCode> = new Set([
  'SPOUSE_NOT_PROVIDED_FOR',
  'LIFE_PARTNER_ONLY_IF_NAMED',
  'FORMER_SPOUSE_BENEFITS',
]);

const isDate = (value: string): boolean =>
  WillTestatorSchema.shape.dateOfBirth.safeParse(value).success;
const filled = (value: string, least: number): boolean => value.trim().length >= least;
const nameOf = (person: WorkingPerson): string =>
  filled(person.fullName, 2) ? person.fullName.trim() : 'this person';

// ── Gaps ─────────────────────────────────────────────────────────────

function youGaps({ testator }: WillWorking): Gap[] {
  const gaps: Gap[] = [];
  const gap = (field: string, message: string) => gaps.push({ step: 'you', field, message });
  if (!filled(testator.fullName, 2)) {
    gap('testator.fullName', 'Enter your full name, as it appears on your identity document.');
  }
  if (!filled(testator.idNumber, 5)) {
    gap(
      'testator.idNumber',
      testator.idType === 'sa_id'
        ? 'Enter your South African identity number.'
        : 'Enter your passport number.',
    );
  }
  if (!isDate(testator.dateOfBirth)) gap('testator.dateOfBirth', 'Enter your date of birth.');
  if (!filled(testator.address, 5)) gap('testator.address', 'Enter the address where you live.');
  if (!testator.domicile) {
    gap('testator.domicile', 'Say whether South Africa is your permanent home.');
  }
  return gaps;
}

function familyGaps({ marital, people }: WillWorking): Gap[] {
  const gaps: Gap[] = [];
  const gap = (field: string, message: string, subjectId?: string) =>
    gaps.push({ step: 'family', field, message, ...(subjectId ? { subjectId } : {}) });

  if (!marital.status) gap('marital.status', 'Choose your marital status.');
  if (marital.status === 'married') {
    if (!marital.marriageType) gap('marital.marriageType', 'Say how you were married.');
    if (!marital.regime) {
      gap('marital.regime', 'Say which property arrangement your marriage has.');
    }
    if (marital.partnerPersonIds.length === 0) gap('marital.partnerPersonIds', 'Add your spouse.');
  }
  if (marital.status === 'life_partner' && marital.partnerPersonIds.length === 0) {
    gap('marital.partnerPersonIds', 'Add your partner.');
  }
  if (marital.maintenanceOrder === null) {
    gap('marital.maintenanceOrder', 'Say whether a court has ordered you to pay maintenance.');
  }

  for (const person of people) {
    if (!filled(person.fullName, 2)) {
      gap(`people.${person.id}.fullName`, 'Enter this person’s full name.', person.id);
    }
    if (!person.relationship) {
      gap(
        `people.${person.id}.relationship`,
        `Say how ${nameOf(person)} is related to you.`,
        person.id,
      );
    }
    if (person.kind === 'person' && person.dateOfBirth && !isDate(person.dateOfBirth)) {
      gap(
        `people.${person.id}.dateOfBirth`,
        `The date of birth for ${nameOf(person)} is not a real date.`,
        person.id,
      );
    }
  }
  return gaps;
}

function executorGaps({ coExecutor }: WillWorking): Gap[] {
  if (coExecutor.wanted === null) {
    return [
      {
        step: 'executor',
        field: 'coExecutor.wanted',
        message: 'Say whether you want to add a co-executor.',
      },
    ];
  }
  if (coExecutor.wanted && !coExecutor.personId) {
    return [
      { step: 'executor', field: 'coExecutor.personId', message: 'Choose your co-executor.' },
    ];
  }
  return [];
}

function guardianGaps({ guardians }: WillWorking): Gap[] {
  if (guardians.otherParentAlive) return [];
  return [
    {
      step: 'guardians',
      field: 'guardians.otherParentAlive',
      message: 'Say whether your children’s other parent is alive.',
    },
  ];
}

function bequestGaps({ hasBequests, bequests }: WillWorking): Gap[] {
  const gaps: Gap[] = [];
  const gap = (field: string, message: string, subjectId?: string) =>
    gaps.push({ step: 'bequests', field, message, ...(subjectId ? { subjectId } : {}) });

  if (hasBequests === null) {
    gap('hasBequests', 'Say whether you want to leave anything particular to someone.');
  }
  if (hasBequests !== true) return gaps;
  if (bequests.length === 0) gap('bequests', 'Add a gift, or say that you have none to leave.');

  for (const bequest of bequests) {
    const at = (field: string) => `bequests.${bequest.id}.${field}`;
    if (!bequest.type) gap(at('type'), 'Say what kind of gift this is.', bequest.id);
    if (!filled(bequest.description, 3)) gap(at('description'), 'Describe this gift.', bequest.id);
    // Who a gift is for, and how much a sum of money is, are questions of the
    // gift's own. Asked here, they are asked whatever is open on other steps.
    if (bequest.type === 'cash' && !(bequest.amount !== null && bequest.amount > 0)) {
      gap(at('amount'), 'Give the amount of this gift in rand.', bequest.id);
    }
    if (bequest.beneficiaryPersonIds.length === 0) {
      gap(at('beneficiaryPersonIds'), 'Say who receives this gift.', bequest.id);
    }
    if (
      bequest.type !== 'cash' &&
      bequest.right !== 'ownership' &&
      bequest.bareOwnerPersonIds.length === 0
    ) {
      gap(at('bareOwnerPersonIds'), 'Say who owns this in the end.', bequest.id);
    }
    if (!bequest.ifBeneficiaryPredeceases) {
      gap(
        at('ifBeneficiaryPredeceases'),
        'Say what happens to this gift if the person it is for dies before you.',
        bequest.id,
      );
    }
    if (bequest.ifBeneficiaryPredeceases === 'substitute' && !bequest.substitutePersonId) {
      gap(at('substitutePersonId'), 'Say who receives this gift then.', bequest.id);
    }
    if (bequest.type === 'fixed_property') {
      if (!bequest.bond) {
        gap(at('bond'), 'Say whether there is a bond on this property.', bequest.id);
      }
      if (bequest.jointlyOwned === null) {
        gap(at('jointlyOwned'), 'Say whether you own this property with someone.', bequest.id);
      }
      if (bequest.farmLand === null) {
        gap(at('farmLand'), 'Say whether this property is farm land.', bequest.id);
      }
    }
    if (bequest.type === 'business_interest' && bequest.buySellAgreement === null) {
      gap(
        at('buySellAgreement'),
        'Say whether a buy-and-sell agreement covers this interest.',
        bequest.id,
      );
    }
  }
  return gaps;
}

const validShare = (share: number | null): share is number =>
  share !== null && share > 0 && share <= 100;

function residueGaps({ residue }: WillWorking): Gap[] {
  const gaps: Gap[] = [];
  const gap = (field: string, message: string) => gaps.push({ step: 'residue', field, message });
  if (residue.heirs.length === 0) {
    gap('residue.heirs', 'Say who inherits the rest of your estate.');
  } else if (!residue.heirs.every((heir) => validShare(heir.sharePercent))) {
    gap('residue.shares', 'Give each heir a share of more than nothing.');
  }
  if (!residue.ifHeirPredeceases) {
    gap(
      'residue.ifHeirPredeceases',
      'Say what happens to the share of an heir who dies before you.',
    );
  }
  return gaps;
}

function minorsGaps({ minors }: WillWorking, minorIsNamed: boolean): Gap[] {
  const gaps: Gap[] = [];
  const gap = (field: string, message: string) => gaps.push({ step: 'minors', field, message });
  if (!minors.method && minorIsNamed) {
    gap('minors.method', 'Choose how a child’s inheritance should be looked after.');
  }
  if (minors.method === 'testamentary_trust' && minors.vestingAge === null) {
    gap('minors.vestingAge', 'Choose the age at which the inheritance is handed over.');
  }
  return gaps;
}

function circumstanceGaps({ circumstances, protectInheritances }: WillWorking): Gap[] {
  const gaps: Gap[] = [];
  const gap = (field: string, message: string) =>
    gaps.push({ step: 'circumstances', field, message });
  if (circumstances.hasForeignAssets === null) {
    gap('circumstances.hasForeignAssets', 'Say whether you own anything outside South Africa.');
  }
  if (circumstances.hasForeignWill === null) {
    gap('circumstances.hasForeignWill', 'Say whether you have a will in another country.');
  }
  if (circumstances.hasTrustInterests === null) {
    gap('circumstances.hasTrustInterests', 'Say whether any of your assets are held in a trust.');
  }
  if (circumstances.wantsToDisinherit === null) {
    gap(
      'circumstances.wantsToDisinherit',
      'Say whether you want to leave out a spouse or a child.',
    );
  }
  if (circumstances.hasPreviousWill === null) {
    gap('circumstances.hasPreviousWill', 'Say whether you have made a will before.');
  }
  if (protectInheritances === null) {
    gap(
      'protectInheritances',
      'Say whether inheritances should stay out of your heirs’ marriages.',
    );
  }
  return gaps;
}

// ── The answers, with a stand-in wherever a question is unanswered ───

function personOf(person: WorkingPerson): WillAnswers['people'][number] {
  const base = {
    id: person.id,
    kind: person.kind,
    fullName: filled(person.fullName, 2) ? person.fullName.trim() : 'Not named yet',
    relationship: person.relationship || 'other',
    ...(person.hasDisability ? { hasDisability: true } : {}),
  };
  if (person.kind === 'organisation') {
    const registrationNumber = person.registrationNumber.trim();
    return { ...base, ...(registrationNumber ? { registrationNumber } : {}) };
  }
  const idNumber = person.idNumber.trim();
  return {
    ...base,
    ...(idNumber ? { idType: person.idType, idNumber } : {}),
    ...(isDate(person.dateOfBirth) ? { dateOfBirth: person.dateOfBirth } : {}),
  };
}

function bequestOf(bequest: WorkingBequest): WillAnswers['bequests'][number] {
  const limited = bequest.right !== 'ownership';
  const amount = bequest.amount;
  return {
    id: bequest.id,
    type: bequest.type || 'other',
    description: filled(bequest.description, 3) ? bequest.description.trim() : 'Not described yet',
    ...(bequest.type === 'cash' && amount !== null && amount > 0 && amount <= 1_000_000_000
      ? { amount }
      : {}),
    beneficiaryPersonIds: bequest.beneficiaryPersonIds,
    right: bequest.right,
    bareOwnerPersonIds: limited ? bequest.bareOwnerPersonIds : [],
    ifBeneficiaryPredeceases: bequest.ifBeneficiaryPredeceases || 'residue',
    ...(bequest.ifBeneficiaryPredeceases === 'substitute' && bequest.substitutePersonId
      ? { substitutePersonId: bequest.substitutePersonId }
      : {}),
    ...(bequest.type === 'fixed_property'
      ? {
          property: {
            bond: bequest.bond || 'none',
            jointlyOwned: bequest.jointlyOwned ?? false,
            farmLand: bequest.farmLand ?? false,
          },
        }
      : {}),
    ...(bequest.type === 'business_interest'
      ? { buySellAgreement: bequest.buySellAgreement ?? false }
      : {}),
  };
}

/** Everything but the guardians and the provision for minors, which depend on it. */
function baseAnswers(working: WillWorking): WillAnswers {
  const { testator, marital, residue, circumstances, wishes } = working;
  const married = marital.status === 'married';
  const partnered = hasPartner(marital.status);
  const funeralNote = wishes.funeralNote.trim();

  return {
    schemaVersion: working.schemaVersion,
    testator: {
      fullName: filled(testator.fullName, 2) ? testator.fullName.trim() : 'Not given yet',
      idType: testator.idType,
      idNumber: filled(testator.idNumber, 5) ? testator.idNumber.trim() : '00000',
      dateOfBirth: isDate(testator.dateOfBirth) ? testator.dateOfBirth : '1980-01-01',
      address: filled(testator.address, 5) ? testator.address.trim() : 'Not given yet',
      domicile: testator.domicile || 'south_africa',
    },
    people: working.people.map(personOf),
    marital: {
      status: marital.status || 'single',
      ...(married && marital.marriageType ? { marriageType: marital.marriageType } : {}),
      ...(married && marital.regime ? { regime: marital.regime } : {}),
      partnerPersonIds: partnered ? marital.partnerPersonIds : [],
      maintenanceOrder: marital.maintenanceOrder ?? false,
    },
    ...(working.coExecutor.wanted && working.coExecutor.personId
      ? { coExecutorPersonId: working.coExecutor.personId }
      : {}),
    bequests: working.hasBequests ? working.bequests.map(bequestOf) : [],
    residue: {
      heirs: residue.heirs.flatMap((heir) =>
        validShare(heir.sharePercent)
          ? [{ personId: heir.personId, sharePercent: heir.sharePercent }]
          : [],
      ),
      // A stand-in that brings no unnamed child into the will.
      ifHeirPredeceases: residue.ifHeirPredeceases || 'other_heirs',
      substitutes:
        residue.ifHeirPredeceases === 'named_substitute'
          ? residue.substitutes.filter((substitute) => substitute.personId)
          : [],
      fallbackPersonIds: residue.fallbackPersonIds,
    },
    circumstances: {
      hasForeignAssets: circumstances.hasForeignAssets ?? false,
      hasForeignWill: circumstances.hasForeignWill ?? false,
      hasTrustInterests: circumstances.hasTrustInterests ?? false,
      wantsToDisinherit: circumstances.wantsToDisinherit ?? false,
      hasPreviousWill: circumstances.hasPreviousWill ?? false,
    },
    protectInheritances: working.protectInheritances ?? false,
    // "No preference" writes nothing into the will, so it stands for a
    // funeral choice not made beside a note or an organ donor answer.
    ...(wishes.funeral || funeralNote || wishes.organDonor !== null
      ? {
          wishes: {
            funeral: wishes.funeral || 'no_preference',
            ...(funeralNote ? { funeralNote } : {}),
            ...(wishes.organDonor === null ? {} : { organDonor: wishes.organDonor }),
          },
        }
      : {}),
  };
}

function guardiansOf({ guardians }: WillWorking): WillAnswers['guardians'] {
  if (!guardians.otherParentAlive) return undefined;
  return {
    otherParentAlive: guardians.otherParentAlive,
    ...(guardians.guardianPersonId ? { guardianPersonId: guardians.guardianPersonId } : {}),
    ...(guardians.guardianPersonId && guardians.alternateGuardianPersonId
      ? { alternateGuardianPersonId: guardians.alternateGuardianPersonId }
      : {}),
  };
}

function minorsOf({ minors }: WillWorking): WillAnswers['minors'] {
  if (!minors.method) return undefined;
  const trust = minors.method === 'testamentary_trust';
  return {
    method: minors.method,
    // Only a trust holds an inheritance past 18.
    vestingAge: trust ? (minors.vestingAge ?? WILL_LAW.majorityAge) : WILL_LAW.majorityAge,
    trusteePersonIds: trust ? minors.trusteePersonIds : [],
  };
}

// ── The reading ──────────────────────────────────────────────────────

const STEP_OF_FIELD: Record<string, QuestionStep> = {
  testator: 'you',
  people: 'family',
  marital: 'family',
  coExecutorPersonId: 'executor',
  guardians: 'guardians',
  bequests: 'bequests',
  residue: 'residue',
  minors: 'minors',
  circumstances: 'circumstances',
  protectInheritances: 'circumstances',
  wishes: 'circumstances',
};

/**
 * An answer the finished set cannot hold, such as a name longer than a will
 * can print. The questions above never leave one; this is what stops a will
 * being drafted if they ever do.
 */
function unreadable(candidate: unknown): Gap[] {
  const parsed = WillAnswersSchema.safeParse(candidate);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => ({
    step: STEP_OF_FIELD[String(issue.path[0])] ?? 'you',
    field: issue.path.join('.'),
    message: 'One of your answers here is too long or is not in a form we can use. Check it.',
  }));
}

export function readQuestionnaire(working: WillWorking, today: string): QuestionnaireReading {
  const base = baseAnswers(working);
  const baseParsed = WillAnswersSchema.safeParse(base);

  // Which of the two conditional steps apply is read from the answers
  // themselves: a child under 18, an heir under 18, or children who could
  // inherit in an heir's place.
  const facts = baseParsed.success ? deriveFacts(baseParsed.data, today) : null;
  const hasMinorChild = (facts?.minorChildIds.length ?? 0) > 0;
  const minorIsNamed = (facts?.minorBeneficiaryIds.length ?? 0) > 0;
  const minorMayInherit = minorIsNamed || (facts?.descendantsMayInherit ?? false);

  const steps: StepId[] = [
    ...QUESTION_STEPS.filter(
      (step) => (step !== 'guardians' || hasMinorChild) && (step !== 'minors' || minorMayInherit),
    ),
    'review',
  ];

  const candidate = {
    ...base,
    ...(hasMinorChild ? { guardians: guardiansOf(working) } : {}),
    ...(minorMayInherit ? { minors: minorsOf(working) } : {}),
  };

  const gaps = [
    ...youGaps(working),
    ...familyGaps(working),
    ...executorGaps(working),
    ...(hasMinorChild ? guardianGaps(working) : []),
    ...bequestGaps(working),
    ...residueGaps(working),
    ...(minorMayInherit ? minorsGaps(working, minorIsNamed) : []),
    ...circumstanceGaps(working),
  ];
  gaps.push(...unreadable(candidate));

  const parsed = WillAnswersSchema.safeParse(candidate);
  if (!parsed.success) return { steps, gaps, issues: [], answers: null, assessment: null };

  const assessment = assessWill(parsed.data, today);
  const finished = gaps.length === 0;
  // The steps before the first one with a question open. Past it, an issue
  // could be about a stand-in: a co-executor whose name is not typed yet.
  const firstOpen = Math.min(...gaps.map((gap) => QUESTION_STEPS.indexOf(gap.step)));
  const issues = assessment.issues.filter(
    (issue) =>
      QUESTION_STEPS.indexOf(issue.section) < firstOpen &&
      (finished || !WHOLE_WILL_ISSUES.has(issue.code)),
  );

  return {
    steps,
    gaps,
    issues,
    answers: finished ? parsed.data : null,
    assessment: finished ? assessment : null,
  };
}

/** What is unanswered on one step. */
export const gapsOn = (reading: QuestionnaireReading, step: StepId): Gap[] =>
  reading.gaps.filter((gap) => gap.step === step);

/** What the rules say about one step. Nothing, while it has a gap. */
export const issuesOn = (reading: QuestionnaireReading, step: StepId): WillIssue[] =>
  reading.issues.filter((issue) => issue.section === step);

/** The first step with something unanswered, or the review when none has. */
export const firstUnanswered = (reading: QuestionnaireReading): StepId =>
  reading.steps.find((step) => reading.gaps.some((gap) => gap.step === step)) ?? 'review';
