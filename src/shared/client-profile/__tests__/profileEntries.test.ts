/**
 * The rules for the lists on a client's profile, which the client's own page
 * and the adviser's editor share.
 */
import { describe, expect, it } from 'vitest';
import {
  type EntryList,
  entryProblem,
  hasNoMainFields,
  isUntouched,
  newEntry,
  openEntryProblem,
  withoutUntouchedEntries,
} from '../profileEntries';

describe('Bank accounts', () => {
  const account = {
    ...newEntry('bankAccounts'),
    accountHolderName: 'Alex Lee',
    accountNumber: '0123456789',
    accountType: 'savings',
    bankName: 'FNB',
    branchCode: '250655',
  };

  it.each(['accountHolderName', 'accountNumber', 'bankName', 'accountType'])(
    'keeps a draft missing %s but refuses to save it',
    (field) => {
      const draft = { ...account, [field]: '' };
      expect(hasNoMainFields('bankAccounts', draft)).toBe(false);
      expect(entryProblem('bankAccounts', draft)).toMatch(/required fields/i);
    },
  );

  it('requires a branch code for listed banks even if an old custom code is present', () => {
    expect(entryProblem('bankAccounts', account)).toBeNull();
    expect(
      entryProblem('bankAccounts', { ...account, branchCode: '', customBranchCode: '123456' }),
    ).toMatch(/branch code/i);
  });

  it('requires both custom details for an unlisted bank and ignores the listed branch code', () => {
    const other = { ...account, bankName: 'Other' };
    const customBankName = 'Local Mutual';
    const customBranchCode = '654321';
    expect(entryProblem('bankAccounts', { ...other, customBankName })).toMatch(
      /custom branch code/i,
    );
    expect(entryProblem('bankAccounts', { ...other, customBranchCode })).toMatch(
      /custom bank name/i,
    );
    expect(
      entryProblem('bankAccounts', { ...other, branchCode: '', customBankName, customBranchCode }),
    ).toBeNull();
  });

  it('distinguishes cleared fields from a draft with only an account number', () => {
    const cleared = newEntry('bankAccounts');
    expect(hasNoMainFields('bankAccounts', cleared)).toBe(true);
    expect(hasNoMainFields('bankAccounts', { ...cleared, accountNumber: '0123456789' })).toBe(
      false,
    );
  });
});

describe('Assets and liabilities', () => {
  const asset = { ...newEntry('assets'), name: 'Home', type: 'Property', ownershipType: 'Joint' };
  const liability = {
    ...newEntry('liabilities'),
    name: 'Home loan',
    type: 'Mortgage',
    provider: 'FNB',
  };

  it('discards blank drafts on cancel but retains partial entries for correction', () => {
    expect(hasNoMainFields('assets', newEntry('assets'))).toBe(true);
    expect(hasNoMainFields('liabilities', newEntry('liabilities'))).toBe(true);
    expect(hasNoMainFields('assets', { ...newEntry('assets'), ownershipType: 'Joint' })).toBe(
      false,
    );
    expect(hasNoMainFields('liabilities', { ...newEntry('liabilities'), provider: 'FNB' })).toBe(
      false,
    );
  });

  it.each(['type', 'name', 'ownershipType'])('requires an asset %s', (field) => {
    expect(entryProblem('assets', { ...asset, [field]: '' })).toMatch(/required fields/i);
  });

  it.each(['type', 'name', 'provider'])('requires a liability %s', (field) => {
    expect(entryProblem('liabilities', { ...liability, [field]: '' })).toMatch(/required fields/i);
  });

  it('requires a custom asset type only when Other is selected', () => {
    const other = { ...asset, type: 'Other' };
    expect(entryProblem('assets', asset)).toBeNull();
    expect(entryProblem('assets', other)).toMatch(/custom asset type/i);
    expect(entryProblem('assets', { ...other, customType: 'Art collection' })).toBeNull();
  });

  it('requires a custom liability type only when Other is selected', () => {
    const other = { ...liability, type: 'Other' };
    expect(entryProblem('liabilities', liability)).toBeNull();
    expect(entryProblem('liabilities', other)).toMatch(/custom liability type/i);
    expect(entryProblem('liabilities', { ...other, customType: 'Family loan' })).toBeNull();
  });
});

describe('Other profile entries', () => {
  it('retains a partially entered family member and needs both name and relationship to save', () => {
    const member = { ...newEntry('familyMembers'), relationship: 'Spouse' };
    expect(hasNoMainFields('familyMembers', newEntry('familyMembers'))).toBe(true);
    expect(hasNoMainFields('familyMembers', member)).toBe(false);
    expect(entryProblem('familyMembers', member)).toMatch(/full name/i);
    expect(
      entryProblem('familyMembers', { ...newEntry('familyMembers'), fullName: 'Sam Lee' }),
    ).toMatch(/relationship/i);
    expect(entryProblem('familyMembers', { ...member, fullName: 'Sam Lee' })).toBeNull();
  });

  it('accepts a named chronic condition without diagnosis dates or treatment details', () => {
    const condition = newEntry('chronicConditions');
    expect(hasNoMainFields('chronicConditions', condition)).toBe(true);
    expect(entryProblem('chronicConditions', condition)).toMatch(/name of the condition/i);
    const named = { ...condition, conditionName: 'Asthma' };
    expect(hasNoMainFields('chronicConditions', named)).toBe(false);
    expect(entryProblem('chronicConditions', named)).toBeNull();
  });

  it('keeps an employer draft until the name, title and industry are complete', () => {
    const employer = {
      ...newEntry('employers'),
      employerName: 'Acme',
      jobTitle: 'Analyst',
      industry: 'Retail',
    };
    expect(hasNoMainFields('employers', newEntry('employers'))).toBe(true);
    expect(entryProblem('employers', employer)).toBeNull();
    for (const field of ['employerName', 'jobTitle', 'industry']) {
      const draft = { ...employer, [field]: '' };
      expect(hasNoMainFields('employers', draft)).toBe(false);
      expect(entryProblem('employers', draft)).toMatch(/required fields/i);
    }
  });
});

describe('Identity documents', () => {
  const start = newEntry('identityDocuments');

  it.each([
    ['national-id', { number: '1' }, /ID number and upload/],
    ['national-id', { fileName: 'id.pdf' }, /ID number and upload/],
    ['national-id', { number: '1', fileName: 'id.pdf' }, null],
    ['proof-of-residence', { number: '1' }, /upload the document/],
    ['utility-bill', { fileName: 'bill.pdf' }, null],
    ['passport', {}, /document number or upload/],
    ['passport', { number: 'A1' }, null],
    ['drivers-license', { fileName: 'card.jpg' }, null],
  ])('says what a %s with %o still needs', (type, fields, problem) => {
    const found = entryProblem('identityDocuments', { ...start, type, ...fields });
    if (problem) expect(found).toMatch(problem);
    else expect(found).toBeNull();
  });
});

const LISTS: EntryList[] = [
  'bankAccounts',
  'familyMembers',
  'assets',
  'liabilities',
  'chronicConditions',
  'employers',
  'identityDocuments',
];

describe.each(LISTS)('a form that "Add" opened for %s', (list) => {
  const fields = Object.keys(newEntry(list)).filter((field) => field !== 'id');

  it('is untouched until somebody fills in any part of it', () => {
    expect(isUntouched(list, newEntry(list))).toBe(true);
    for (const field of fields) {
      expect(isUntouched(list, { ...newEntry(list), [field]: 'x' }), field).toBe(false);
      expect(isUntouched(list, { ...newEntry(list), [field]: '  ' }), field).toBe(true);
    }
  });

  it('is left out while it is open and untouched, and only then', () => {
    const profile = { [list]: [{ id: 'kept' }, { ...newEntry(list), id: 'new' }] };
    const open = { [list]: new Set(['new']) };
    expect(withoutUntouchedEntries(profile, open)).toEqual({ [list]: [{ id: 'kept' }] });
    // A nameless entry that is already stored has to stay in sight to be removed.
    expect(withoutUntouchedEntries(profile, {})).toEqual(profile);
    const typed = { [list]: [{ ...newEntry(list), id: 'new', [fields[0]]: 'x' }] };
    expect(withoutUntouchedEntries(typed, open)).toEqual(typed);
  });
});

describe('what nobody typed does not make a form filled in', () => {
  it.each([
    ['identityDocuments', { type: 'passport' }],
    ['employers', { isPrimary: true }],
    ['employers', { occupationalDuties: { admin: 0, manual: 0 }, benefits: { subsidy: '' } }],
    ['assets', { value: 0, customType: undefined }],
  ] as const)('%s with %o', (list, fields) => {
    expect(isUntouched(list, { ...newEntry(list), ...fields })).toBe(true);
  });
});

describe('what an open entry still needs before the profile is stored', () => {
  const partner = { ...newEntry('familyMembers'), id: 'f', fullName: 'Sam Lee' };
  const open = { familyMembers: new Set(['f']) };

  it('is asked for as by its own Save', () => {
    expect(openEntryProblem({ familyMembers: [partner] }, open)).toMatch(/Relationship/);
    const complete = { ...partner, relationship: 'Spouse' };
    expect(openEntryProblem({ familyMembers: [complete] }, open)).toBeNull();
  });

  it('is not asked for in an entry that is closed, or that nobody has filled in', () => {
    expect(openEntryProblem({ familyMembers: [partner] }, {})).toBeNull();
    const untouched = { ...newEntry('familyMembers'), id: 'f' };
    expect(openEntryProblem({ familyMembers: [untouched] }, open)).toBeNull();
  });

  it('does not hold back the number of an identity document without its scan', () => {
    const id = { ...newEntry('identityDocuments'), id: 'd', type: 'national-id', number: '1' };
    const documents = { identityDocuments: new Set(['d']) };
    expect(openEntryProblem({ identityDocuments: [id] }, documents)).toBeNull();
  });
});
