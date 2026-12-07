/**
 * Save fields in the e-sign studio.
 *
 * The route stores an unfilled field as `value: null` and returns it that way;
 * the studio sends back what it was given, and autosaves after every change.
 * UpdateFieldsSchema refused both a null value and an empty list, so the second
 * save of a session, and deleting the last field, each answered 400
 * "Validation failed" (Issues screen, 2026-11-14 and 2026-11-23). The null case
 * was first diagnosed in PR #511.
 */
import { describe, expect, it } from 'vitest';
import { UpdateFieldsSchema } from '../esign-validation.ts';

describe('UpdateFieldsSchema', () => {
  const placed = {
    type: 'date' as const,
    page: 2,
    x: 10.282,
    y: 22.835,
    width: 90,
    height: 24,
    required: true,
  };

  it('accepts a placed field whose value is null', () => {
    const parsed = UpdateFieldsSchema.safeParse({ fields: [{ ...placed, value: null }] });
    expect(parsed.success).toBe(true);
  });

  it('accepts a field with no value and a field with a string value', () => {
    const parsed = UpdateFieldsSchema.safeParse({
      fields: [placed, { ...placed, type: 'text', value: 'signed' }],
    });
    expect(parsed.success).toBe(true);
  });

  it('accepts an empty list: the last field was deleted', () => {
    expect(UpdateFieldsSchema.safeParse({ fields: [] }).success).toBe(true);
  });

  it('still refuses a body with no fields list, and a field of an unknown type', () => {
    expect(UpdateFieldsSchema.safeParse({}).success).toBe(false);
    expect(UpdateFieldsSchema.safeParse({ fields: [{ ...placed, type: 'stamp' }] }).success).toBe(
      false,
    );
  });
});
