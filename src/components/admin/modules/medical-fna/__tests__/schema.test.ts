import { describe, expect, it } from 'vitest';
import { MedicalFNAInputSchema } from '../schema';

// ---------------------------------------------------------------------------
// MedicalFNAInputSchema
// ---------------------------------------------------------------------------
/** The answers a test is about, for a client whose age is known. */
const parse = (answers: Record<string, unknown>) =>
  MedicalFNAInputSchema.safeParse({ currentAge: 45, ...answers });

describe('MedicalFNAInputSchema', () => {
  it('asks for the age, and for nothing else', () => {
    expect(parse({}).success).toBe(true);
    // Someone of unknown age was taken for 30: too young for a late joiner penalty.
    expect(
      MedicalFNAInputSchema.safeParse({}).error?.issues.map((i) => [i.path, i.message]),
    ).toEqual([[['currentAge'], 'Enter the age']]);
  });

  it('produces correct defaults when only the age is given', () => {
    const result = parse({});
    expect(result.success).toBe(true);
    if (!result.success) return;
    const data = result.data;
    expect(data.spousePartner).toBe(false);
    expect(data.childrenCount).toBe(0);
    expect(data.adultDependantsCount).toBe(0);
    expect(data.chronicPmbCount).toBe(0);
    expect(data.plannedProcedures24m).toBe(false);
    expect(data.specialistVisitFreq).toBe('0-1');
    expect(data.providerChoicePreference).toBe('Network OK');
    expect(data.annualDayToDayEstimate).toBe(0);
    expect(data.cashflowSensitivity).toBe('Medium');
    expect(data.yearsWithoutCoverAfter35).toBe(0);
  });

  it('accepts a fully populated valid object', () => {
    const result = parse({
      spousePartner: true,
      childrenCount: 2,
      adultDependantsCount: 1,
      chronicPmbCount: 3,
      plannedProcedures24m: true,
      specialistVisitFreq: '5+',
      providerChoicePreference: 'Any provider',
      annualDayToDayEstimate: 12_000,
      cashflowSensitivity: 'High',
      currentAge: 45,
      yearsWithoutCoverAfter35: 5,
      existingPlanType: 'Comprehensive',
      existingTotalPremium: 3_500,
      existingMSA: 8_000,
      existingLJP: 50_000,
      existingHospitalCover: 'Private ward',
      existingDependents: 3,
    });
    expect(result.success).toBe(true);
  });

  // --- A. Household ---

  it('accepts spousePartner = true', () => {
    expect(parse({ spousePartner: true }).success).toBe(true);
  });

  it('rejects negative childrenCount', () => {
    expect(parse({ childrenCount: -1 }).success).toBe(false);
  });

  it('rejects negative adultDependantsCount', () => {
    expect(parse({ adultDependantsCount: -1 }).success).toBe(false);
  });

  // --- B. Risk & Utilisation ---

  it('rejects negative chronicPmbCount', () => {
    expect(parse({ chronicPmbCount: -1 }).success).toBe(false);
  });

  it('accepts all valid specialistVisitFreq values', () => {
    for (const freq of ['0-1', '2-4', '5+'] as const) {
      expect(parse({ specialistVisitFreq: freq }).success).toBe(true);
    }
  });

  it('rejects invalid specialistVisitFreq', () => {
    expect(parse({ specialistVisitFreq: '6+' }).success).toBe(false);
  });

  it('accepts all valid providerChoicePreference values', () => {
    for (const pref of ['Network OK', 'Any provider'] as const) {
      expect(parse({ providerChoicePreference: pref }).success).toBe(true);
    }
  });

  it('rejects invalid providerChoicePreference', () => {
    expect(parse({ providerChoicePreference: 'Preferred network' }).success).toBe(false);
  });

  // --- C. Day-to-day ---

  it('rejects negative annualDayToDayEstimate', () => {
    expect(parse({ annualDayToDayEstimate: -500 }).success).toBe(false);
  });

  it('accepts all valid cashflowSensitivity values', () => {
    for (const sensitivity of ['Low', 'Medium', 'High'] as const) {
      expect(parse({ cashflowSensitivity: sensitivity }).success).toBe(true);
    }
  });

  it('rejects invalid cashflowSensitivity', () => {
    expect(parse({ cashflowSensitivity: 'Very High' }).success).toBe(false);
  });

  // --- D. LJP ---

  it('rejects currentAge above 120', () => {
    expect(parse({ currentAge: 121 }).success).toBe(false);
  });

  it('rejects negative currentAge', () => {
    expect(parse({ currentAge: -1 }).success).toBe(false);
  });

  it('rejects negative yearsWithoutCoverAfter35', () => {
    expect(parse({ yearsWithoutCoverAfter35: -1 }).success).toBe(false);
  });

  // --- E. Existing Policy (optional) ---

  it('accepts all existing-policy fields as undefined', () => {
    const result = parse({
      existingPlanType: undefined,
      existingTotalPremium: undefined,
      existingMSA: undefined,
      existingLJP: undefined,
      existingHospitalCover: undefined,
      existingDependents: undefined,
    });
    expect(result.success).toBe(true);
  });

  it('rejects negative existingTotalPremium', () => {
    expect(parse({ existingTotalPremium: -100 }).success).toBe(false);
  });

  it('rejects negative existingMSA', () => {
    expect(parse({ existingMSA: -1 }).success).toBe(false);
  });

  it('rejects negative existingLJP', () => {
    expect(parse({ existingLJP: -1 }).success).toBe(false);
  });

  it('rejects negative existingDependents', () => {
    expect(parse({ existingDependents: -1 }).success).toBe(false);
  });
});
