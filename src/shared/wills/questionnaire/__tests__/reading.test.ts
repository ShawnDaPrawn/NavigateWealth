import { describe, expect, it } from 'vitest';
import { WillAnswersSchema } from '../../answers';
import { assessWill } from '../../assess';
import { bequest, familyWill, person, simpleWill, TODAY } from '../../__tests__/fixtures';
import {
  firstUnanswered,
  gapsOn,
  issuesOn,
  QUESTION_STEPS,
  readQuestionnaire,
  WHOLE_WILL_ISSUES,
} from '../reading';
import { emptyPerson, emptyWorking, workingFromAnswers, type WillWorking } from '../working';

const simple = () => workingFromAnswers(simpleWill());
const family = () => workingFromAnswers(familyWill());
const read = (working: WillWorking) => readQuestionnaire(working, TODAY);
const fields = (working: WillWorking) => read(working).gaps.map((gap) => gap.field);

const NEPHEW = person({
  id: 'nephew',
  fullName: 'Kabelo Mokoena',
  relationship: 'other_relative',
  idType: 'passport',
  idNumber: 'A01234567',
  dateOfBirth: '1999-03-04',
});

/** A working copy with one change made to it. */
function changed(from: WillWorking, change: (working: WillWorking) => void): WillWorking {
  const working = structuredClone(from);
  change(working);
  return working;
}

/** A house left to the sister: every question about it answered. */
const house = () => ({
  ...workingFromAnswers(simpleWill({ bequests: [bequest({ id: 'house' })] })).bequests[0],
  type: 'fixed_property' as const,
  description: 'my house at 12 Jacaranda Street',
  bond: 'none' as const,
  jointlyOwned: false,
  farmLand: false,
});
const withHouse = () => ({ ...simple(), hasBequests: true, bequests: [house()] });

describe('a questionnaire nobody has answered', () => {
  const reading = read(emptyWorking());

  it('asks the steps that apply to everyone, then the review', () => {
    expect(reading.steps).toEqual([
      'you',
      'family',
      'executor',
      'bequests',
      'residue',
      'circumstances',
      'review',
    ]);
  });

  it('has something unanswered on every step', () => {
    for (const step of reading.steps.filter((step) => step !== 'review')) {
      expect(gapsOn(reading, step).length, step).toBeGreaterThan(0);
    }
    expect(firstUnanswered(reading)).toBe('you');
  });

  it('says nothing about the rules and gives no answers', () => {
    expect(reading.issues).toEqual([]);
    expect(reading.answers).toBeNull();
    expect(reading.assessment).toBeNull();
  });

  it('asks every question in words a person can act on', () => {
    for (const gap of reading.gaps) {
      expect(gap.message).toMatch(/^(Enter|Say|Choose|Add|Describe|Give) /);
      expect(gap.message).toMatch(/\.$/);
    }
  });
});

describe('a finished questionnaire', () => {
  it.each([
    ['a simple will', simpleWill()],
    ['a family will', familyWill()],
    [
      'a will with a gift of cash and a co-executor',
      simpleWill({
        coExecutorPersonId: 'sister',
        bequests: [bequest({ type: 'cash', description: 'a gift of cash', amount: 50_000 })],
        wishes: { funeral: 'cremation', funeralNote: 'Keep it small.', organDonor: true },
      }),
    ],
  ])('gives back %s exactly as it was answered', (_name, answers) => {
    const reading = read(workingFromAnswers(answers));
    expect(reading.gaps).toEqual([]);
    expect(reading.answers).toEqual(answers);
    expect(firstUnanswered(reading)).toBe('review');
  });

  it('carries the rules’ reading of those answers', () => {
    const answers = familyWill();
    const reading = read(workingFromAnswers(answers));
    expect(reading.assessment).toEqual(assessWill(answers, TODAY));
    expect(reading.issues).toEqual(assessWill(answers, TODAY).issues);
  });

  it('gives answers the schema accepts', () => {
    expect(WillAnswersSchema.safeParse(read(family()).answers).success).toBe(true);
  });
});

describe('a question left unanswered', () => {
  const cases: Array<[string, WillWorking, (working: WillWorking) => void]> = [
    ['testator.fullName', simple(), (w) => (w.testator.fullName = ' ')],
    ['testator.idNumber', simple(), (w) => (w.testator.idNumber = '')],
    ['testator.dateOfBirth', simple(), (w) => (w.testator.dateOfBirth = '')],
    ['testator.dateOfBirth', simple(), (w) => (w.testator.dateOfBirth = '1980-02-30')],
    ['testator.address', simple(), (w) => (w.testator.address = '')],
    ['testator.domicile', simple(), (w) => (w.testator.domicile = '')],
    ['marital.status', simple(), (w) => (w.marital.status = '')],
    ['marital.marriageType', family(), (w) => (w.marital.marriageType = '')],
    ['marital.regime', family(), (w) => (w.marital.regime = '')],
    ['marital.partnerPersonIds', family(), (w) => (w.marital.partnerPersonIds = [])],
    ['marital.maintenanceOrder', simple(), (w) => (w.marital.maintenanceOrder = null)],
    ['people.sister.fullName', simple(), (w) => (w.people[0].fullName = '')],
    ['people.sister.relationship', simple(), (w) => (w.people[0].relationship = '')],
    ['people.sister.dateOfBirth', simple(), (w) => (w.people[0].dateOfBirth = '31/12/1985')],
    ['coExecutor.wanted', simple(), (w) => (w.coExecutor.wanted = null)],
    ['coExecutor.personId', simple(), (w) => (w.coExecutor = { wanted: true, personId: '' })],
    ['guardians.otherParentAlive', family(), (w) => (w.guardians.otherParentAlive = '')],
    ['hasBequests', simple(), (w) => (w.hasBequests = null)],
    ['bequests', simple(), (w) => (w.hasBequests = true)],
    ['bequests.house.type', withHouse(), (w) => (w.bequests[0].type = '')],
    ['bequests.house.description', withHouse(), (w) => (w.bequests[0].description = 'x')],
    [
      'bequests.house.ifBeneficiaryPredeceases',
      withHouse(),
      (w) => (w.bequests[0].ifBeneficiaryPredeceases = ''),
    ],
    ['bequests.house.bond', withHouse(), (w) => (w.bequests[0].bond = '')],
    ['bequests.house.jointlyOwned', withHouse(), (w) => (w.bequests[0].jointlyOwned = null)],
    ['bequests.house.farmLand', withHouse(), (w) => (w.bequests[0].farmLand = null)],
    [
      'bequests.house.buySellAgreement',
      withHouse(),
      (w) => (w.bequests[0].type = 'business_interest'),
    ],
    ['residue.heirs', simple(), (w) => (w.residue.heirs = [])],
    ['residue.shares', simple(), (w) => (w.residue.heirs[0].sharePercent = null)],
    ['residue.shares', simple(), (w) => (w.residue.heirs[0].sharePercent = 0)],
    ['residue.shares', simple(), (w) => (w.residue.heirs[0].sharePercent = 101)],
    ['residue.ifHeirPredeceases', simple(), (w) => (w.residue.ifHeirPredeceases = '')],
    ['minors.method', family(), (w) => (w.minors.method = '')],
    ['minors.vestingAge', family(), (w) => (w.minors.vestingAge = null)],
    ['circumstances.hasForeignAssets', simple(), (w) => (w.circumstances.hasForeignAssets = null)],
    ['circumstances.hasForeignWill', simple(), (w) => (w.circumstances.hasForeignWill = null)],
    [
      'circumstances.hasTrustInterests',
      simple(),
      (w) => (w.circumstances.hasTrustInterests = null),
    ],
    [
      'circumstances.wantsToDisinherit',
      simple(),
      (w) => (w.circumstances.wantsToDisinherit = null),
    ],
    ['circumstances.hasPreviousWill', simple(), (w) => (w.circumstances.hasPreviousWill = null)],
    ['protectInheritances', simple(), (w) => (w.protectInheritances = null)],
  ];

  it.each(cases)('%s is asked for, and no will can be drafted', (field, from, change) => {
    expect(read(from).gaps, 'complete before the change').toEqual([]);
    const reading = read(changed(from, change));
    expect(reading.gaps.map((gap) => gap.field)).toEqual([field]);
    expect(reading.answers).toBeNull();
    expect(reading.assessment).toBeNull();
  });

  it('names the person or the gift the question is about', () => {
    const noName = read(changed(simple(), (w) => (w.people[0].fullName = '')));
    expect(noName.gaps[0]).toMatchObject({ step: 'family', subjectId: 'sister' });
    const noBond = read(changed(withHouse(), (w) => (w.bequests[0].bond = '')));
    expect(noBond.gaps[0]).toMatchObject({ step: 'bequests', subjectId: 'house' });
  });

  it('asks for a passport number by that name', () => {
    const reading = read(
      changed(simple(), (w) => (w.testator = { ...w.testator, idType: 'passport', idNumber: '' })),
    );
    expect(reading.gaps[0].message).toBe('Enter your passport number.');
  });

  it('does not ask about a marriage of someone who is not married', () => {
    expect(fields(changed(simple(), (w) => (w.marital.status = 'widowed')))).toEqual([]);
  });

  it('does not ask about gifts once the person says there are none', () => {
    const none = changed(withHouse(), (w) => {
      w.hasBequests = false;
      w.bequests[0].type = '';
    });
    expect(fields(none)).toEqual([]);
    expect(read(none).answers?.bequests).toEqual([]);
  });

  it('asks who receives a gift and how much a sum of money is', () => {
    const cash = changed(withHouse(), (w) => {
      w.bequests[0] = { ...w.bequests[0], type: 'cash', amount: null, beneficiaryPersonIds: [] };
    });
    expect(fields(cash)).toEqual(['bequests.house.amount', 'bequests.house.beneficiaryPersonIds']);
    expect(fields(changed(cash, (w) => (w.bequests[0].amount = 0)))).toContain(
      'bequests.house.amount',
    );
  });

  it('asks who is named wherever the answers say someone is', () => {
    const use = changed(withHouse(), (w) => {
      w.bequests[0].right = 'usufruct';
      w.bequests[0].ifBeneficiaryPredeceases = 'substitute';
    });
    expect(fields(use)).toEqual([
      'bequests.house.bareOwnerPersonIds',
      'bequests.house.substitutePersonId',
    ]);
    const named = changed(use, (w) => {
      w.bequests[0].bareOwnerPersonIds = ['charity'];
      w.bequests[0].substitutePersonId = 'charity';
    });
    expect(fields(named)).toEqual([]);
  });

  it('asks about a gift whatever is open on an earlier step', () => {
    const cash = changed(withHouse(), (w) => {
      w.testator.address = '';
      w.bequests[0] = { ...w.bequests[0], type: 'cash', amount: null, beneficiaryPersonIds: [] };
    });
    expect(gapsOn(read(cash), 'bequests').map((gap) => gap.field)).toEqual([
      'bequests.house.amount',
      'bequests.house.beneficiaryPersonIds',
    ]);
  });
});

describe('the steps that apply', () => {
  it('asks about guardians only when a child is under 18', () => {
    expect(read(simple()).steps).not.toContain('guardians');
    expect(read(family()).steps).toContain('guardians');
    const grownUp = changed(family(), (w) => {
      w.people.find((p) => p.id === 'daughter')!.dateOfBirth = '2000-04-02';
    });
    expect(read(grownUp).steps).not.toContain('guardians');
  });

  it('asks about a child’s inheritance when someone under 18 may inherit', () => {
    expect(read(simple()).steps).not.toContain('minors');
    expect(read(family()).steps).toContain('minors');
  });

  it('asks about a child’s inheritance when unnamed children could inherit', () => {
    const descendants = changed(simple(), (w) => (w.residue.ifHeirPredeceases = 'descendants'));
    const reading = read(descendants);
    expect(reading.steps).toContain('minors');
    // Nobody under 18 is named, so the step may be left as it is.
    expect(reading.gaps).toEqual([]);
    expect(reading.issues.map((issue) => issue.code)).toContain('POTENTIAL_MINOR_HEIRS');
  });

  it('keeps the steps in the order they are asked', () => {
    const steps = read(family()).steps;
    expect(steps).toEqual([...QUESTION_STEPS, 'review']);
  });

  it('leaves out answers to a step that no longer applies', () => {
    // The daughter is taken off the list: no child, nobody under 18.
    const answers = familyWill();
    const working = changed(workingFromAnswers(answers), (w) => {
      w.people = w.people.filter((p) => p.id !== 'daughter');
      w.residue.substitutes = [];
      w.residue.ifHeirPredeceases = 'other_heirs';
    });
    expect(working.guardians.guardianPersonId).toBe('sister');
    expect(working.minors.method).toBe('testamentary_trust');
    const reading = read(working);
    expect(reading.gaps).toEqual([]);
    expect(reading.answers?.guardians).toBeUndefined();
    expect(reading.answers?.minors).toBeUndefined();
  });

  it('does not ask a step’s questions while the step does not apply', () => {
    const working = changed(simple(), (w) => {
      w.guardians.otherParentAlive = '';
      w.minors.method = '';
    });
    expect(read(working).gaps).toEqual([]);
  });
});

describe('what the rules say, while the questionnaire is unfinished', () => {
  const badId = (w: WillWorking) => (w.testator.idNumber = '8001015009080');

  it('shows an issue on a step once that step is answered', () => {
    const working = changed(simple(), (w) => {
      badId(w);
      w.circumstances.hasPreviousWill = null;
    });
    const reading = read(working);
    expect(issuesOn(reading, 'you').map((issue) => issue.code)).toEqual(['TESTATOR_ID_INVALID']);
    expect(reading.answers).toBeNull();
  });

  it('holds a step’s issues back while that step has a question open', () => {
    const working = changed(simple(), (w) => {
      badId(w);
      w.testator.address = '';
    });
    expect(issuesOn(read(working), 'you')).toEqual([]);
  });

  it('holds a step’s issues back while an earlier step has a question open', () => {
    // The executor step reads the person the family step describes. With her
    // name not typed, an issue there would call her by the stand-in.
    const named = changed(simple(), (w) => (w.coExecutor = { wanted: true, personId: 'sister' }));
    expect(issuesOn(read(named), 'executor').map((issue) => issue.code)).toEqual([
      'CO_EXECUTOR_MUST_NOT_WITNESS',
    ]);

    const unnamed = changed(named, (w) => (w.people[0].fullName = ''));
    const reading = read(unnamed);
    expect(gapsOn(reading, 'executor')).toEqual([]);
    expect(issuesOn(reading, 'executor')).toEqual([]);
  });

  it('never quotes a stand-in, whichever person is left unnamed', () => {
    const full = changed(family(), (w) => {
      w.coExecutor = { wanted: true, personId: w.people[0].id };
    });
    for (const [index] of full.people.entries()) {
      const working = changed(full, (w) => (w.people[index].fullName = ''));
      const shown = read(working).issues.map((issue) => `${issue.title} ${issue.detail}`);
      expect(shown.filter((text) => /Not (named|given) yet/.test(text))).toEqual([]);
    }
  });

  it('shows the steps before the first open question, and none after it', () => {
    const working = changed(simple(), (w) => {
      badId(w);
      w.coExecutor = { wanted: true, personId: 'sister' };
      w.people[0].fullName = '';
    });
    const reading = read(working);
    expect(reading.issues.map((issue) => issue.section)).toEqual(['you']);
  });

  it('never raises an issue from an answer the person has not given', () => {
    // Every stand-in is on a step with a question open, so nothing shows.
    expect(read(emptyWorking()).issues).toEqual([]);
    const onlyYou = { ...emptyWorking(), testator: simple().testator };
    expect(read(onlyYou).issues).toEqual([]);
  });

  it('holds back what depends on the whole will until every step is answered', () => {
    // Married, the family step answered, the gifts not given yet.
    const unfinished = changed(family(), (w) => {
      w.residue.heirs = [];
      w.residue.substitutes = [];
    });
    const reading = read(unfinished);
    expect(gapsOn(reading, 'family')).toEqual([]);
    expect(reading.issues.map((issue) => issue.code)).not.toContain('SPOUSE_NOT_PROVIDED_FOR');
  });

  it('raises it once every step is answered', () => {
    const finished = changed(family(), (w) => {
      w.residue.heirs = [{ personId: 'sister', sharePercent: 100 }];
      w.residue.substitutes = [];
      w.residue.ifHeirPredeceases = 'other_heirs';
      w.residue.fallbackPersonIds = ['charity'];
    });
    const reading = read(finished);
    expect(reading.gaps).toEqual([]);
    expect(reading.issues.map((issue) => issue.code)).toContain('SPOUSE_NOT_PROVIDED_FOR');
  });

  it('holds back only issues that are about what the will leaves to whom', () => {
    expect([...WHOLE_WILL_ISSUES].sort()).toEqual([
      'FORMER_SPOUSE_BENEFITS',
      'LIFE_PARTNER_ONLY_IF_NAMED',
      'SPOUSE_NOT_PROVIDED_FOR',
    ]);
  });

  it('shows shares that do not add up as an issue, not as a question', () => {
    const working = changed(simple(), (w) => (w.residue.heirs[0].sharePercent = 80));
    expect(fields(working)).toEqual([]);
    expect(issuesOn(read(working), 'residue').map((issue) => issue.code)).toContain(
      'RESIDUE_NOT_100',
    );
  });
});

describe('the answers a will is drafted from', () => {
  const answersOf = (working: WillWorking) => {
    const reading = read(working);
    expect(reading.gaps).toEqual([]);
    return reading.answers!;
  };

  it('trims what was typed', () => {
    const answers = answersOf(
      changed(simple(), (w) => {
        w.testator.fullName = '  Thandi Mokoena ';
        w.people[0].fullName = ' Lerato Mokoena  ';
      }),
    );
    expect(answers.testator.fullName).toBe('Thandi Mokoena');
    expect(answers.people[0].fullName).toBe('Lerato Mokoena');
  });

  it('names a co-executor only when one is wanted', () => {
    const declined = changed(
      simple(),
      (w) => (w.coExecutor = { wanted: false, personId: 'sister' }),
    );
    expect(answersOf(declined).coExecutorPersonId).toBeUndefined();
    const wanted = changed(simple(), (w) => (w.coExecutor = { wanted: true, personId: 'sister' }));
    expect(answersOf(wanted).coExecutorPersonId).toBe('sister');
  });

  it('reports a missing or invalid substitute on the step where the heir is named', () => {
    const working = family();
    for (const substitutes of [[], [{ forPersonId: 'husband', personId: 'husband' }]]) {
      working.residue.substitutes = substitutes;
      const result = read(working);
      expect(result.assessment?.canIssue).toBe(false);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          section: 'residue',
          severity: 'blocker',
          subjectId: 'husband',
        }),
      );
    }
  });

  it('only excludes an active substitute from the last resort', () => {
    const w = family();
    w.residue.fallbackPersonIds = ['daughter'];
    expect(read(w).assessment?.canIssue).toBe(false);
    w.residue.ifHeirPredeceases = 'other_heirs';
    expect(read(w).assessment?.canIssue).toBe(true);
  });

  it('keeps a partner and a marriage only for someone who has one', () => {
    const divorced = changed(family(), (w) => (w.marital.status = 'divorced'));
    expect(answersOf(divorced).marital).toEqual({
      status: 'divorced',
      partnerPersonIds: [],
      maintenanceOrder: false,
    });
  });

  it('keeps an amount only on a gift of cash', () => {
    const ring = changed(withHouse(), (w) => {
      w.bequests[0] = { ...w.bequests[0], type: 'personal_item', amount: 5000 };
    });
    expect(answersOf(ring).bequests[0]).not.toHaveProperty('amount');
    expect(answersOf(ring).bequests[0]).not.toHaveProperty('property');
  });

  it('keeps the questions about a property only on a property', () => {
    expect(answersOf(withHouse()).bequests[0].property).toEqual({
      bond: 'none',
      jointlyOwned: false,
      farmLand: false,
    });
  });

  it('keeps an owner-in-waiting only where someone else has the use', () => {
    const owned = changed(withHouse(), (w) => (w.bequests[0].bareOwnerPersonIds = ['charity']));
    expect(answersOf(owned).bequests[0].bareOwnerPersonIds).toEqual([]);
    const used = changed(owned, (w) => (w.bequests[0].right = 'usufruct'));
    expect(answersOf(used).bequests[0].bareOwnerPersonIds).toEqual(['charity']);
  });

  it('keeps a substitute only where one was chosen', () => {
    const toResidue = changed(withHouse(), (w) => (w.bequests[0].substitutePersonId = 'charity'));
    expect(answersOf(toResidue).bequests[0]).not.toHaveProperty('substitutePersonId');
    const heirs = changed(simple(), (w) => {
      w.residue.substitutes = [{ forPersonId: 'sister', personId: 'charity' }];
    });
    expect(answersOf(heirs).residue.substitutes).toEqual([]);
  });

  it('holds an inheritance past 18 only in a trust', () => {
    const held = changed(family(), (w) => (w.minors.method = 'guardians_fund'));
    expect(answersOf(held).minors).toEqual({
      method: 'guardians_fund',
      vestingAge: 18,
      trusteePersonIds: [],
    });
  });

  it('records an organ donor answer given without a funeral choice', () => {
    const donor = changed(simple(), (w) => (w.wishes.organDonor = true));
    expect(answersOf(donor).wishes).toEqual({ funeral: 'no_preference', organDonor: true });
    expect(answersOf(simple()).wishes).toBeUndefined();
  });

  it('keeps an organisation’s registration number and a person’s identity', () => {
    const working = changed(simple(), (w) => {
      w.people[1] = { ...w.people[1], registrationNumber: ' NPO 123-456 ', idNumber: '999' };
      w.people.push({
        ...workingFromAnswers(simpleWill({ people: [NEPHEW] })).people[0],
        hasDisability: true,
      });
    });
    const people = answersOf(working).people;
    expect(people[1]).toEqual({
      id: 'charity',
      kind: 'organisation',
      fullName: 'Tshwane Animal Shelter',
      relationship: 'charity',
      registrationNumber: 'NPO 123-456',
    });
    expect(people[2]).toEqual({ ...NEPHEW, hasDisability: true });
  });
});

describe('an answer a will cannot hold', () => {
  it('is asked about on its own step, and stops a will being drafted', () => {
    const long = changed(simple(), (w) => (w.people[0].fullName = 'L'.repeat(121)));
    const reading = read(long);
    expect(reading.gaps).toEqual([
      {
        step: 'family',
        field: 'people.0.fullName',
        message: 'One of your answers here is too long or is not in a form we can use. Check it.',
      },
    ]);
    expect(reading.answers).toBeNull();
    expect(reading.issues).toEqual([]);
  });

  it('is never caused by a question that is only unanswered', () => {
    const partial: WillWorking[] = [
      emptyWorking(),
      { ...emptyWorking(), people: simple().people },
      {
        ...emptyWorking(),
        hasBequests: true,
        bequests: [{ ...house(), type: '', description: '' }],
      },
      { ...family(), testator: emptyWorking().testator },
      { ...family(), minors: emptyWorking().minors, guardians: emptyWorking().guardians },
      changed(simple(), (w) => w.people.push(emptyPerson('new'))),
    ];
    for (const working of partial) {
      const messages = read(working).gaps.map((gap) => gap.message);
      expect(messages.filter((message) => message.startsWith('One of your answers'))).toEqual([]);
    }
  });
});
