/**
 * A structure's field settings (units and unit price, ID numbers, the
 * beneficiaries heading) are saved as `settings` on the field. zod drops
 * unknown keys unless told not to, so a save must keep them.
 */
import { describe, expect, it } from 'vitest';
import { SaveSchemaInputSchema } from '../integrations-validation.ts';

describe('SaveSchemaInputSchema', () => {
  it('keeps the settings a field holds', () => {
    const parsed = SaveSchemaInputSchema.safeParse({
      categoryId: 'retirement_pre',
      fields: [
        { id: 'f', name: 'Funds', type: 'fund_table', required: false, settings: { units: true } },
        {
          id: 'b',
          name: 'Beneficiaries',
          type: 'beneficiary_table',
          required: false,
          settings: { idNumber: true, heading: 'nominated' },
        },
      ],
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.fields.map((field) => field.settings)).toEqual([
      { units: true },
      { idNumber: true, heading: 'nominated' },
    ]);
  });
});
