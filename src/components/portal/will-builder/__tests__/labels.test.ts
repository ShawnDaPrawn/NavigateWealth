/**
 * The words the questionnaire shows for an answer.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/labels.test.ts
 */
import { describe, expect, it } from 'vitest';

import { emptyPerson, type WorkingPerson } from '../../../../shared/wills/questionnaire/working';
import { relationshipLabel } from '../labels';

const someone = (overrides: Partial<WorkingPerson>): WorkingPerson => ({
  ...emptyPerson('p1'),
  ...overrides,
});

describe('relationshipLabel', () => {
  it('calls a person whose relationship is "other" someone else, not an organisation', () => {
    expect(relationshipLabel(someone({ kind: 'person', relationship: 'other' }))).toBe(
      'Someone else',
    );
  });

  it('calls an organisation whose relationship is "other" another organisation', () => {
    expect(relationshipLabel(someone({ kind: 'organisation', relationship: 'other' }))).toBe(
      'Another organisation',
    );
  });

  it('names a relationship only from the list for that kind', () => {
    expect(relationshipLabel(someone({ kind: 'person', relationship: 'child' }))).toBe('Child');
    expect(relationshipLabel(someone({ kind: 'organisation', relationship: 'child' }))).toBe('');
  });

  it('is empty while the relationship is unanswered', () => {
    expect(relationshipLabel(someone({ kind: 'person', relationship: '' }))).toBe('');
  });
});
