import { describe, expect, it } from 'vitest';
import {
  blockerStep,
  carriedAnswers,
  draftFor,
  httpsUrl,
  identityFromProfile,
  isReviewReason,
  lastFinalised,
  prefillOrigin,
  profileAnswers,
  reasonsFor,
  recordHref,
  shownRating,
  stepText,
} from '../reportHelpers';
import { allAnswers, liveConfig, makePerson, makeReport } from './reportFixtures';

const config = liveConfig();
const framework = config.frameworks.individual;

describe('report helpers', () => {
  it('words the step a draft has reached', () => {
    expect(stepText(0)).toBe('Step 1 of 5: Risk questions');
    expect(stepText(4)).toBe('Step 5 of 5: Review and finalise');
    expect(stepText(99)).toBe('Step 5 of 5: Review and finalise');
    expect(stepText(-3)).toBe('Step 1 of 5: Risk questions');
  });

  it('shows a recorded rating for a finished report and a provisional one for a draft', () => {
    expect(
      shownRating(makeReport({ status: 'finalised', band: 'high', score: 70 }), config),
    ).toEqual({
      band: 'high',
      score: 70,
      provisional: false,
    });
    expect(shownRating(makeReport(), config)).toEqual({
      band: null,
      score: null,
      provisional: true,
    });
    expect(shownRating(makeReport({ answers: allAnswers() }), null).band).toBeNull();
    const draft = shownRating(makeReport({ answers: { ...allAnswers(), q2: 4 } }), config);
    // A foreign politically exposed person is always High.
    expect(draft).toMatchObject({ band: 'high', provisional: true });
    expect(draft.score).toBeGreaterThan(0);
  });

  it('finds a person’s draft and their newest finalised report', () => {
    const reports = [
      makeReport({ id: 'a', status: 'finalised', finalisedAt: '2024-01-01T00:00:00Z' }),
      makeReport({ id: 'b', status: 'finalised', finalisedAt: '2026-01-01T00:00:00Z' }),
      makeReport({ id: 'c', status: 'draft' }),
      makeReport({ id: 'd', subjectId: 'other', status: 'draft' }),
    ];
    expect(draftFor(reports, 'c1')?.id).toBe('c');
    expect(draftFor(reports, 'nobody')).toBeNull();
    expect(lastFinalised(reports, 'c1')?.id).toBe('b');
    expect(lastFinalised(reports, 'other')).toBeNull();
  });

  it('offers reasons that fit the kind of person', () => {
    expect(reasonsFor('individual', false)[0]).toBe('New client');
    expect(reasonsFor('individual', true)[0]).toBe('Scheduled review');
    expect(reasonsFor('staff', false)).toEqual([
      'Staff onboarding',
      'Staff periodic screening',
      'Change in circumstances',
      'Trigger event',
      'Other',
    ]);
    expect(reasonsFor('staff', true)[0]).toBe('Staff periodic screening');
    expect(isReviewReason('Scheduled review')).toBe(true);
    expect(isReviewReason('New client')).toBe(false);
  });

  it('pre-fills residency only for a South African living in South Africa', () => {
    expect(profileAnswers(framework, makePerson())).toEqual({
      answers: { q3: 0 },
      prefilled: ['q3'],
    });
    expect(profileAnswers(framework, makePerson({ country: '' })).prefilled).toEqual([]);
    expect(profileAnswers(framework, makePerson({ nationality: 'Zimbabwean' })).prefilled).toEqual(
      [],
    );
    expect(profileAnswers(framework, makePerson({ country: 'United Kingdom' })).prefilled).toEqual(
      [],
    );
    // Staff questions have no profile source at all.
    expect(profileAnswers(config.frameworks.staff, makePerson()).prefilled).toEqual([]);
  });

  it('does not guess when the answers do not single one out', () => {
    const changed = structuredClone(framework);
    const residency = changed.factors[0].questions.find((q) => q.id === 'q3')!;
    residency.answers[1].label = 'South African citizen, living abroad';
    expect(profileAnswers(changed, makePerson()).prefilled).toEqual([]);
  });

  it('carries over only answers that still fit', () => {
    const last = makeReport({ answers: { q1: 1, q2: 99, gone: 0, q3: -1 } });
    expect(carriedAnswers(framework, last)).toEqual({ q1: 1 });
  });

  it('tells answers from the profile apart from answers carried over', () => {
    expect(prefillOrigin({ prefilled: ['q3'] }, framework)).toBe('profile');
    expect(prefillOrigin({ prefilled: [] }, framework)).toBe('profile');
    expect(prefillOrigin({ prefilled: ['q3', 'q1'] }, framework)).toBe('last-report');
  });

  it('copies the identity number and address from the profile', () => {
    expect(identityFromProfile(makePerson())).toEqual({
      idType: 'sa-id',
      idNumber: '8001015009087',
      address: '12 Long Street, Cape Town',
    });
    expect(identityFromProfile(makePerson({ idNumber: '', passportNumber: 'P1' }))).toMatchObject({
      idType: 'passport',
      idNumber: 'P1',
    });
    expect(identityFromProfile(makePerson({ idNumber: '', passportNumber: '' })).idType).toBe(
      'sa-id',
    );
  });

  it('links to the right record and only trusts https links', () => {
    expect(recordHref('individual', 'c 1')).toBe('/admin?module=clients&client=c%201');
    expect(recordHref('staff', 's1')).toBe('/admin?module=personnel&person=s1');
    expect(httpsUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(httpsUrl('http://example.com')).toBeNull();
    expect(httpsUrl('javascript:alert(1)')).toBeNull();
    expect(httpsUrl('not a link')).toBeNull();
    expect(httpsUrl('')).toBeNull();
  });

  it('sends each blocker to the step that fixes it', () => {
    expect(blockerStep('2 risk questions are not answered.')).toBe(0);
    expect(blockerStep('Identity has not been verified.')).toBe(1);
    expect(blockerStep('Screening has not been run.')).toBe(2);
    expect(blockerStep('A possible match is waiting for a decision.')).toBe(2);
    expect(blockerStep('A sanctions match is confirmed. This report cannot be finalised.')).toBe(2);
    expect(blockerStep('An adverse media check is required for this rating.')).toBe(3);
    expect(blockerStep('Run the adverse media check or skip it.')).toBe(3);
    expect(blockerStep('An adverse media result is waiting for a decision.')).toBe(3);
    expect(blockerStep('Give a reason for changing the rating.')).toBe(4);
  });
});
