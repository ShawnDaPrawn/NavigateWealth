import type { ProfileData } from '../../types';
import { normalizeProfileExtensionFields } from '@/shared/client-profile';

/** Fill gaps in older records without overwriting explicitly stored amounts. */
export function loadedProfile(profileData: ProfileData, stored: ProfileData): ProfileData {
  const grossAnnual = stored.grossAnnualIncome ?? (stored.grossIncome || 0) * 12;
  const netAnnual = stored.netAnnualIncome ?? (stored.netIncome || 0) * 12;

  return {
    ...profileData,
    ...stored,
    grossAnnualIncome: grossAnnual,
    netAnnualIncome: netAnnual,
    identityDocuments: stored.identityDocuments || [],
    employers: stored.employers || [],
    chronicConditions: stored.chronicConditions || [],
    familyMembers: stored.familyMembers || [],
    bankAccounts: stored.bankAccounts || [],
    assets: stored.assets || [],
    liabilities: stored.liabilities || [],
    budgetExpenses: stored.budgetExpenses || [],
    idCountry: stored.idCountry || 'South Africa',
    idNumber: stored.idNumber || '',
    passportCountry: stored.passportCountry || '',
    passportNumber: stored.passportNumber || '',
    employmentCountry: stored.employmentCountry || '',
    workPermitNumber: stored.workPermitNumber || '',
    ...normalizeProfileExtensionFields(stored as unknown as Record<string, unknown>),
  };
}

/** A partial update writes only the fields edited during this visit. */
export function changedFields(
  profile: ProfileData,
  original: ProfileData | null,
): Partial<ProfileData> {
  if (!original) return { ...profile };
  return Object.fromEntries(
    Object.entries(profile).filter(([field, value]) => {
      const before = original[field as keyof ProfileData];
      // Cancelling a row restores its original object in a new array.
      if (Array.isArray(value) && Array.isArray(before)) {
        return value.length !== before.length || value.some((row, i) => row !== before[i]);
      }
      return value !== before;
    }),
  );
}
