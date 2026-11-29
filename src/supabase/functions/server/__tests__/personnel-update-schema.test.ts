/**
 * Personnel › Profile and Commission save fields the old schema silently
 * stripped: job title, reporting manager and commission entity. zod drops
 * unknown keys, so a save "succeeded" while losing them.
 */
import { describe, expect, it } from 'vitest';
import { UpdatePersonnelSchema } from '../client-management-personnel-validation-enhanced.ts';

describe('UpdatePersonnelSchema', () => {
  it('keeps job title, manager and commission entity', () => {
    const parsed = UpdatePersonnelSchema.safeParse({
      jobTitle: '  Senior Adviser ',
      managerId: 'mgr-1',
      commissionEntity: 'company',
      commissionSplit: 0.7,
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({
      jobTitle: 'Senior Adviser',
      managerId: 'mgr-1',
      commissionEntity: 'company',
      commissionSplit: 0.7,
    });
  });

  it('accepts null to clear the reporting manager', () => {
    const parsed = UpdatePersonnelSchema.safeParse({ managerId: null });
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({ managerId: null });
  });

  it('rejects an unknown commission entity and an over-long job title', () => {
    expect(UpdatePersonnelSchema.safeParse({ commissionEntity: 'trust' }).success).toBe(false);
    expect(UpdatePersonnelSchema.safeParse({ jobTitle: 'x'.repeat(121) }).success).toBe(false);
  });

  it('does not default the status on an edit (a suspended record stays suspended)', () => {
    const parsed = UpdatePersonnelSchema.safeParse({ jobTitle: 'Adviser' });
    expect(parsed.success).toBe(true);
    expect(parsed.data).not.toHaveProperty('status');
  });

  describe('identity fields (staff screening)', () => {
    const VALID_ID = '8001015009087';

    it('keeps a valid SA ID, passport number, date of birth and nationality', () => {
      const parsed = UpdatePersonnelSchema.safeParse({
        idNumber: ` ${VALID_ID} `,
        passportNumber: ' A1234567 ',
        dateOfBirth: '1980-01-01',
        nationality: ' South African ',
      });
      expect(parsed.success).toBe(true);
      expect(parsed.data).toEqual({
        idNumber: VALID_ID,
        passportNumber: 'A1234567',
        dateOfBirth: '1980-01-01',
        nationality: 'South African',
      });
    });

    it('accepts empty strings, so a saved value can be cleared', () => {
      const parsed = UpdatePersonnelSchema.safeParse({
        idNumber: '',
        passportNumber: '',
        dateOfBirth: '',
        nationality: '',
      });
      expect(parsed.success).toBe(true);
      expect(parsed.data).toEqual({
        idNumber: '',
        passportNumber: '',
        dateOfBirth: '',
        nationality: '',
      });
    });

    it('accepts a passport holder with no SA ID', () => {
      expect(
        UpdatePersonnelSchema.safeParse({ idNumber: '', passportNumber: 'ZP-998 877' }).success,
      ).toBe(true);
    });

    it('rejects an SA ID that is the wrong length or fails the check digit', () => {
      expect(UpdatePersonnelSchema.safeParse({ idNumber: '80010150090' }).success).toBe(false);
      expect(UpdatePersonnelSchema.safeParse({ idNumber: '8001015009086' }).success).toBe(false);
    });

    it('rejects a date of birth that is malformed, impossible or in the future', () => {
      expect(UpdatePersonnelSchema.safeParse({ dateOfBirth: '01/01/1980' }).success).toBe(false);
      expect(UpdatePersonnelSchema.safeParse({ dateOfBirth: '1980-02-31' }).success).toBe(false);
      expect(UpdatePersonnelSchema.safeParse({ dateOfBirth: '2999-01-01' }).success).toBe(false);
    });

    it('rejects an over-long passport number or nationality, and stray characters', () => {
      expect(UpdatePersonnelSchema.safeParse({ passportNumber: 'A'.repeat(31) }).success).toBe(
        false,
      );
      expect(UpdatePersonnelSchema.safeParse({ passportNumber: 'A123<script>' }).success).toBe(
        false,
      );
      expect(UpdatePersonnelSchema.safeParse({ nationality: 'x'.repeat(81) }).success).toBe(false);
    });

    it('does not echo the ID number in a validation error', () => {
      const parsed = UpdatePersonnelSchema.safeParse({ idNumber: '8001015009086' });
      expect(JSON.stringify(parsed.error?.issues)).not.toContain('8001015009086');
    });
  });
});
