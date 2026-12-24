import { describe, expect, it } from 'vitest';
import {
  createAsset,
  createBankAccount,
  createChronicCondition,
  createEmployer,
  createFamilyMember,
  createLiability,
} from '../../profileHandlers';
import {
  isAssetEmpty,
  isBankAccountEmpty,
  isChronicConditionEmpty,
  isEmployerEmpty,
  isFamilyMemberEmpty,
  isLiabilityEmpty,
  validateAsset,
  validateBankAccount,
  validateChronicCondition,
  validateEmployer,
  validateFamilyMember,
  validateLiability,
} from '../entityConfigs';

describe('Bank accounts', () => {
  const account = {
    ...createBankAccount(),
    accountHolderName: 'Alex Lee',
    accountNumber: '0123456789',
    bankName: 'FNB',
    branchCode: '250655',
  };

  it.each(['accountHolderName', 'accountNumber', 'bankName', 'accountType'])(
    'keeps a draft missing %s but refuses to save it',
    (field) => {
      const draft = { ...account, [field]: '' };
      expect(isBankAccountEmpty(draft)).toBe(false);
      expect(validateBankAccount(draft)).toMatch(/required fields/i);
    },
  );

  it('requires a branch code for listed banks even if an old custom code is present', () => {
    expect(validateBankAccount(account)).toBeNull();
    expect(validateBankAccount({ ...account, branchCode: '', customBranchCode: '123456' })).toMatch(
      /branch code/i,
    );
  });

  it('requires both custom details for an unlisted bank and ignores the listed branch code', () => {
    const other = { ...account, bankName: 'Other' };
    const customBankName = 'Local Mutual';
    const customBranchCode = '654321';
    expect(validateBankAccount({ ...other, customBankName })).toMatch(/custom branch code/i);
    expect(validateBankAccount({ ...other, customBranchCode })).toMatch(/custom bank name/i);
    expect(
      validateBankAccount({ ...other, branchCode: '', customBankName, customBranchCode }),
    ).toBeNull();
  });

  it('distinguishes cleared fields from a draft with only an account number', () => {
    const cleared = { ...createBankAccount(), accountType: '' };
    expect(isBankAccountEmpty(cleared)).toBe(true);
    expect(isBankAccountEmpty({ ...cleared, accountNumber: '0123456789' })).toBe(false);
  });
});

describe('Assets and liabilities', () => {
  const asset = { ...createAsset(), name: 'Home', type: 'Property', ownershipType: 'Joint' };
  const liability = { ...createLiability(), name: 'Home loan', type: 'Mortgage', provider: 'FNB' };

  it('discards blank drafts on cancel but retains partial entries for correction', () => {
    expect(isAssetEmpty(createAsset())).toBe(true);
    expect(isLiabilityEmpty(createLiability())).toBe(true);
    expect(isAssetEmpty({ ...createAsset(), ownershipType: 'Joint' })).toBe(false);
    expect(isLiabilityEmpty({ ...createLiability(), provider: 'FNB' })).toBe(false);
  });

  it.each(['type', 'name', 'ownershipType'])('requires an asset %s', (field) => {
    expect(validateAsset({ ...asset, [field]: '' })).toMatch(/required fields/i);
  });

  it.each(['type', 'name', 'provider'])('requires a liability %s', (field) => {
    expect(validateLiability({ ...liability, [field]: '' })).toMatch(/required fields/i);
  });

  it('requires a custom asset type only when Other is selected', () => {
    const other = { ...asset, type: 'Other' };
    expect(validateAsset(asset)).toBeNull();
    expect(validateAsset(other)).toMatch(/custom asset type/i);
    expect(validateAsset({ ...other, customType: 'Art collection' })).toBeNull();
  });

  it('requires a custom liability type only when Other is selected', () => {
    const other = { ...liability, type: 'Other' };
    expect(validateLiability(liability)).toBeNull();
    expect(validateLiability(other)).toMatch(/custom liability type/i);
    expect(validateLiability({ ...other, customType: 'Family loan' })).toBeNull();
  });
});

describe('Other profile entries', () => {
  it('retains a partially entered family member and needs both name and relationship to save', () => {
    const member = { ...createFamilyMember(), relationship: 'Spouse' };
    expect(isFamilyMemberEmpty(createFamilyMember())).toBe(true);
    expect(isFamilyMemberEmpty(member)).toBe(false);
    expect(validateFamilyMember(member)).toMatch(/full name/i);
    expect(validateFamilyMember({ ...createFamilyMember(), fullName: 'Sam Lee' })).toMatch(
      /relationship/i,
    );
    expect(validateFamilyMember({ ...member, fullName: 'Sam Lee' })).toBeNull();
  });

  it('accepts a named chronic condition without diagnosis dates or treatment details', () => {
    const condition = createChronicCondition();
    expect(isChronicConditionEmpty(condition)).toBe(true);
    expect(validateChronicCondition(condition)).toMatch(/name of the condition/i);
    const named = { ...condition, conditionName: 'Asthma' };
    expect(isChronicConditionEmpty(named)).toBe(false);
    expect(validateChronicCondition(named)).toBeNull();
  });

  it('keeps an employer draft until the name, title and industry are complete', () => {
    const employer = {
      ...createEmployer(),
      employerName: 'Acme',
      jobTitle: 'Analyst',
      industry: 'Retail',
    };
    expect(isEmployerEmpty(createEmployer())).toBe(true);
    expect(validateEmployer(employer)).toBeNull();
    for (const field of ['employerName', 'jobTitle', 'industry']) {
      const draft = { ...employer, [field]: '' };
      expect(isEmployerEmpty(draft)).toBe(false);
      expect(validateEmployer(draft)).toMatch(/required fields/i);
    }
  });
});
