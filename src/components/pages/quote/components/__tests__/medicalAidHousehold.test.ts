import { afterEach, expect, it } from 'vitest';
import {
  getInitialHealth,
  getInitialMembers,
  getMemberLabels,
  healthForMembers,
  loadDraft,
  membersComplete,
  saveDraft,
  validHealth,
  getInitialHistory,
  getInitialPreferences,
} from '../medicalAid/model';

const family = {
  ...getInitialMembers(),
  membership_type: 'family',
  children: [
    { age: '0', dob: '' },
    { age: '6', dob: '' },
  ],
};
const health = {
  ...getInitialHealth(),
  has_chronic_conditions: true,
  selected_conditions: ['Asthma'],
  applies_to_members: ['Main', 'Child 1'],
};
afterEach(() => sessionStorage.clear());

it('requires a new choice when removing a child changes the numbering', () => {
  const members = { ...family, children: family.children.slice(1) };
  const updated = healthForMembers(health, members, family);
  expect(updated.applies_to_members).toEqual([]);
  expect(validHealth(updated)).toBe(false);
  expect(validHealth({ ...updated, applies_to_members: ['Main'] })).toBe(true);
  expect(
    healthForMembers(
      health,
      { ...family, children: [...family.children, { dob: '', age: '5' }] },
      family,
    ),
  ).toEqual(health);
});

it('sends an outdated saved review back to Health instead of sending removed members', () => {
  saveDraft({
    currentStep: 5,
    members: { ...getInitialMembers(), membership_type: 'main_only' },
    preferences: getInitialPreferences(),
    medical_aid_history: getInitialHistory(),
    health,
  });
  expect(loadDraft()).toMatchObject({ currentStep: 4, health: { applies_to_members: [] } });
});

const aged = (age: string) => ({ dob: '', age });
const nobody = aged('');

it('lets a parent without a partner ask for a family quote', () => {
  const alone = { ...family, main: aged('36') };
  expect(membersComplete(alone)).toBe(true);
  expect(getMemberLabels(alone)).toEqual(['Main', 'Child 1', 'Child 2']);
  expect(getMemberLabels({ ...alone, spouse: aged('0') })).toContain('Spouse');
});

it('still asks for the age of everyone else on the quote', () => {
  const alone = { ...family, main: aged('36') };
  expect(membersComplete({ ...alone, main: nobody })).toBe(false);
  expect(membersComplete({ ...alone, children: [aged('4'), nobody] })).toBe(false);
  expect(membersComplete({ ...alone, children: [] })).toBe(false);
  const couple = { ...getInitialMembers(), membership_type: 'main_spouse', main: aged('36') };
  expect(membersComplete(couple)).toBe(false);
  expect(membersComplete({ ...couple, spouse: aged('38') })).toBe(true);
  expect(membersComplete({ ...couple, membership_type: 'main_only' })).toBe(true);
  expect(membersComplete({ ...couple, membership_type: '' })).toBe(false);
});

it('asks again about a condition of a partner who was taken off the quote', () => {
  const both = { ...family, main: aged('36'), spouse: aged('38') };
  const theirs = { ...health, applies_to_members: ['Spouse'] };
  expect(healthForMembers(theirs, both, both)).toEqual(theirs);
  expect(healthForMembers(theirs, { ...both, spouse: nobody }, both).applies_to_members).toEqual(
    [],
  );
});
