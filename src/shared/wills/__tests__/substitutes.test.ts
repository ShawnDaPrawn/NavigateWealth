/** Who inherits in someone's place: named for everyone, and never the person themselves. */
import { describe, expect, it } from 'vitest';

import { assessWill } from '../assess';
import type { WillAnswers } from '../answers';
import { TODAY, bequest, familyWill, simpleWill } from './fixtures';

const missing = (answers: WillAnswers) =>
  assessWill(answers, TODAY).issues.filter((issue) => issue.code === 'SUBSTITUTE_MISSING');

describe('a substitute', () => {
  it('that an heir still needs is asked for where the heirs are, not among the gifts', () => {
    const answers = familyWill();
    answers.residue.substitutes = [];
    expect(missing(answers)).toEqual([
      expect.objectContaining({ section: 'residue', severity: 'blocker', subjectId: 'husband' }),
    ]);
  });

  it('cannot be the person who already receives the gift', () => {
    const gift = bequest({
      beneficiaryPersonIds: ['sister'],
      ifBeneficiaryPredeceases: 'substitute',
      substitutePersonId: 'sister',
    });
    expect(missing(simpleWill({ bequests: [gift] }))).toEqual([
      expect.objectContaining({
        section: 'bequests',
        detail: expect.stringMatching(/already receives it/),
      }),
    ]);
    expect(missing(simpleWill({ bequests: [{ ...gift, substitutePersonId: 'charity' }] }))).toEqual(
      [],
    );
  });
});
