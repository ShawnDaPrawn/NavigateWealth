import {
  ProfileData,
  BankAccount,
  FamilyMember,
  Asset,
  Liability,
  ChronicCondition,
  Employer,
  IdentityDocument,
} from './types';
import { newEntry } from '../../../shared/client-profile';

// What "Add" puts on the profile.
export const createBankAccount = (): BankAccount => newEntry('bankAccounts');
export const createFamilyMember = (): FamilyMember => newEntry('familyMembers');
export const createAsset = (): Asset => newEntry('assets');
export const createLiability = (): Liability => newEntry('liabilities');
export const createChronicCondition = (): ChronicCondition => newEntry('chronicConditions');
export const createEmployer = (): Employer => newEntry('employers');
export const createIdentityDocument = (type: IdentityDocument['type']): IdentityDocument => ({
  ...newEntry('identityDocuments'),
  type,
});

// Risk Assessment Calculation
export const calculateRiskAssessment = (answers: number[]) => {
  const totalScore = answers.reduce((sum, score) => sum + score, 0);
  const allAnswered = answers.length === 10 && answers.every((a) => a > 0);

  let riskCategory = '';
  if (allAnswered) {
    if (totalScore >= 10 && totalScore <= 15) {
      riskCategory = 'Conservative';
    } else if (totalScore >= 16 && totalScore <= 22) {
      riskCategory = 'Moderate';
    } else if (totalScore >= 23 && totalScore <= 30) {
      riskCategory = 'Aggressive';
    }
  }

  return {
    totalScore,
    riskCategory,
    dateCompleted: allAnswered ? new Date().toISOString() : '',
    canRetake: allAnswered,
  };
};

// Calculate totals
export const calculateTotals = (profileData: ProfileData) => {
  const totalAssets = profileData.assets.reduce((sum, asset) => sum + (asset.value || 0), 0);
  const totalLiabilities = profileData.liabilities.reduce(
    (sum, liability) => sum + (liability.outstandingBalance || 0),
    0,
  );
  const netWorth = totalAssets - totalLiabilities;

  return { totalAssets, totalLiabilities, netWorth };
};

// Validate file upload
export const validateFileUpload = (file: File): { valid: boolean; error?: string } => {
  // Validate file size (max 5MB)
  if (file.size > 5 * 1024 * 1024) {
    return { valid: false, error: 'File size must be less than 5MB' };
  }

  // Validate file type
  const validTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
  if (!validTypes.includes(file.type)) {
    return { valid: false, error: 'Please upload a PDF, JPG, or PNG file' };
  }

  return { valid: true };
};
