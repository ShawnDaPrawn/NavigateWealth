import { describe, expect, it } from 'vitest';
import * as form from '@/components/features/onboarding/constants';
import {
  CONTACT_METHOD_OPTIONS,
  EMPLOYMENT_STATUS_OPTIONS,
  GENDER_OPTIONS,
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  PROVINCE_OPTIONS,
  RELATIONSHIP_OPTIONS,
  TITLE_OPTIONS,
  answerLabel,
  answerOption,
  hasEmployer,
  hasPartner,
  isMarried,
  isSelfEmployed,
  sameAnswer,
  shownAnswer,
} from '../profileAnswers';

describe('the lists of the client’s record', () => {
  it.each([
    ['title', TITLE_OPTIONS],
    ['gender', GENDER_OPTIONS],
    ['marital status', MARITAL_STATUS_OPTIONS],
    ['marital regime', MARITAL_REGIME_OPTIONS],
    ['contact method', CONTACT_METHOD_OPTIONS],
    ['employment status', EMPLOYMENT_STATUS_OPTIONS],
    ['province', PROVINCE_OPTIONS],
    ['relationship', RELATIONSHIP_OPTIONS],
  ])('find each %s by its code and by its words', (_, options) => {
    for (const option of options) {
      expect(answerOption(options, option.value)).toBe(option);
      expect(answerOption(options, option.label)).toBe(option);
      expect(answerOption(options, option.label.toUpperCase())).toBe(option);
    }
  });

  it.each([
    ['titles', form.TITLES, TITLE_OPTIONS],
    ['genders', form.GENDERS, GENDER_OPTIONS],
    ['marital statuses', form.MARITAL_STATUSES, MARITAL_STATUS_OPTIONS],
    ['marital regimes', form.MARITAL_REGIMES, MARITAL_REGIME_OPTIONS],
    ['provinces', form.PROVINCES, PROVINCE_OPTIONS],
    ['contact methods', form.PREFERRED_CONTACT_METHODS, CONTACT_METHOD_OPTIONS],
  ])('know all %s of the application form', (_, answers, options) => {
    const found = answers.map((answer) => answerOption(options, answer));
    expect(found).not.toContain(undefined);
    expect(new Set(found).size).toBe(answers.length);
  });

  it('know the codes the portal used for the marital regime until 2026-12', () => {
    const regime = (code: string) => answerOption(MARITAL_REGIME_OPTIONS, code)?.value;
    expect(regime('community-of-property')).toBe('in_community');
    expect(regime('antenuptial')).toBe('out_community_no_accrual');
    expect(regime('antenuptial-with-accrual')).toBe('out_community_accrual');
    expect(regime('customary-marriage')).toBe('customary-marriage');
  });
});

describe('an answer', () => {
  it('is the same in every spelling, and nothing equals a blank', () => {
    expect(sameAnswer('Life Partner', 'life-partner')).toBe(true);
    expect(sameAnswer('Common Law', 'Life Partner')).toBe(true);
    expect(sameAnswer('Male', 'Female')).toBe(false);
    expect(sameAnswer('', '')).toBe(false);
    expect(sameAnswer(undefined, null)).toBe(false);
  });

  it('reads in words', () => {
    expect(answerLabel(EMPLOYMENT_STATUS_OPTIONS, 'contract')).toBe('Contract Worker');
    expect(answerLabel(MARITAL_STATUS_OPTIONS, 'married')).toBe('Married');
    // No option for it: a code is written out, words stay as somebody typed them.
    expect(answerLabel(MARITAL_STATUS_OPTIONS, 'domestic-partnership')).toBe(
      'Domestic partnership',
    );
    expect(answerLabel(MARITAL_STATUS_OPTIONS, 'Separated, not divorced')).toBe(
      'Separated, not divorced',
    );
    expect(answerLabel(MARITAL_STATUS_OPTIONS, undefined)).toBe('');
  });

  it('is offered as one more choice when no option matches it', () => {
    expect(shownAnswer(GENDER_OPTIONS, 'Male')).toEqual({ value: 'male', options: GENDER_OPTIONS });
    expect(shownAnswer(GENDER_OPTIONS, '')).toEqual({ value: '', options: GENDER_OPTIONS });
    const shown = shownAnswer(MARITAL_STATUS_OPTIONS, 'Separated');
    expect(shown.value).toBe('Separated');
    expect(shown.options.at(-1)).toEqual({ value: 'Separated', label: 'Separated' });
  });

  it('decides which other questions are asked', () => {
    for (const status of ['Married', 'married', 'MARRIED']) {
      expect([isMarried(status), hasPartner(status)]).toEqual([true, true]);
    }
    for (const status of ['Life Partner', 'life-partner']) {
      expect([isMarried(status), hasPartner(status)]).toEqual([false, true]);
    }
    expect(hasPartner('Divorced')).toBe(false);
    for (const status of ['employed', 'Employed', 'contract', 'Contract Worker']) {
      expect([hasEmployer(status), isSelfEmployed(status)]).toEqual([true, false]);
    }
    for (const status of ['self-employed', 'Self-Employed']) {
      expect([hasEmployer(status), isSelfEmployed(status)]).toEqual([false, true]);
    }
    expect(hasEmployer('unemployed')).toBe(false);
  });
});
