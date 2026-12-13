/**
 * The list of the questionnaire's steps, how each step stands, and what the
 * rules say about a step's answers.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/stepList.test.tsx
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';
import type { WillIssue } from '../../../../shared/wills/issues';
import { readQuestionnaire } from '../../../../shared/wills/questionnaire/reading';
import { emptyWorking, workingFromAnswers } from '../../../../shared/wills/questionnaire/working';
import { stepState } from '../stepState';
import { WillIssueList } from '../WillIssueList';
import { WillStepList } from '../WillStepList';

const answered = () => readQuestionnaire(workingFromAnswers(simpleWill()), TODAY);

describe('stepState', () => {
  it('is "current" for the step the person is on, whatever its answers', () => {
    expect(stepState(readQuestionnaire(emptyWorking(), TODAY), 'you', 'you')).toBe('current');
  });

  it('is "open" while a question on the step is unanswered', () => {
    expect(stepState(readQuestionnaire(emptyWorking(), TODAY), 'you', 'family')).toBe('open');
  });

  it('is "answered" once nothing is open and the rules refuse nothing', () => {
    expect(stepState(answered(), 'you', 'family')).toBe('answered');
  });

  it('is "blocked" when every question is answered and the rules refuse one', () => {
    const working = workingFromAnswers(simpleWill());
    // A sum of money with no amount: answered, and refused.
    working.hasBequests = true;
    working.bequests = [
      {
        id: 'gift-1',
        type: 'cash',
        description: 'For her studies',
        amount: null,
        beneficiaryPersonIds: ['sister'],
        right: 'ownership',
        bareOwnerPersonIds: [],
        ifBeneficiaryPredeceases: 'residue',
        substitutePersonId: '',
        bond: '',
        jointlyOwned: null,
        farmLand: null,
        buySellAgreement: null,
      },
    ];
    expect(stepState(readQuestionnaire(working, TODAY), 'bequests', 'you')).toBe('blocked');
  });

  it('never calls the review answered: it asks nothing', () => {
    expect(stepState(answered(), 'review', 'you')).toBe('open');
  });
});

describe('WillStepList', () => {
  it('lists the steps in order, says how each stands, and marks the current one', () => {
    render(
      <WillStepList
        steps={['you', 'family', 'executor']}
        reading={answered()}
        current="family"
        onGo={vi.fn()}
      />,
    );
    const list = within(screen.getByRole('navigation', { name: 'Steps of your will' }));
    const buttons = list.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      'YouAnswered',
      '2FamilyYou are here',
      'ExecutorAnswered',
    ]);
    expect(buttons.map((button) => button.getAttribute('aria-current'))).toEqual([
      null,
      'step',
      null,
    ]);
  });

  it('says which steps are not finished', () => {
    render(
      <WillStepList
        steps={['you', 'family']}
        reading={readQuestionnaire(emptyWorking(), TODAY)}
        current="family"
        onGo={vi.fn()}
      />,
    );
    expect(screen.getAllByRole('button')[0].textContent).toBe('1YouNot finished');
  });

  it('goes to the step pressed', () => {
    const onGo = vi.fn();
    render(
      <WillStepList steps={['you', 'family']} reading={answered()} current="you" onGo={onGo} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Family/ }));
    expect(onGo).toHaveBeenCalledWith('family');
  });
});

describe('WillIssueList', () => {
  const issue = (severity: WillIssue['severity'], title: string): WillIssue => ({
    code: 'PREVIOUS_WILL_REVOKED',
    severity,
    section: 'residue',
    title,
    detail: `About ${title}.`,
  });

  it('shows nothing when the rules have nothing to say', () => {
    const { container } = render(<WillIssueList issues={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('puts what must be fixed first, and says what kind each is', () => {
    render(
      <WillIssueList
        issues={[
          issue('info', 'a note'),
          issue('warning', 'a warning'),
          issue('review', 'a reason to hold'),
          issue('blocker', 'a refusal'),
        ]}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'About your answers' })).getAllByRole(
      'listitem',
    );
    expect(items.map((item) => item.textContent)).toEqual([
      'To fixa refusalAbout a refusal.',
      'An adviser will read your will firsta reason to holdAbout a reason to hold.',
      'Worth knowinga warningAbout a warning.',
      'Notea noteAbout a note.',
    ]);
  });
});
