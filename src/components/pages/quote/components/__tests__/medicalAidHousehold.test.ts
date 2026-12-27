import { afterEach, expect, it } from 'vitest';
import {
  getInitialHealth,
  getInitialMembers,
  healthForMembers,
  loadDraft,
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
