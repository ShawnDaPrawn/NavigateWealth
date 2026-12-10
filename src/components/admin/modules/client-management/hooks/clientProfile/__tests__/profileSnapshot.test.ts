import { describe, it, expect } from 'vitest';
import { createProfileSnapshot } from '../profileSnapshot';

const same = (a: unknown, b: unknown) => createProfileSnapshot(a) === createProfileSnapshot(b);

describe('createProfileSnapshot', () => {
  it('ignores key order', () => {
    expect(same({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true);
  });

  it('treats an empty value and a missing one as the same', () => {
    const stored = { firstName: 'Thandi' };
    expect(same(stored, { firstName: 'Thandi', middleName: '' })).toBe(true);
    expect(same(stored, { firstName: 'Thandi', middleName: null })).toBe(true);
    expect(same(stored, { firstName: 'Thandi', middleName: undefined })).toBe(true);
    expect(same(stored, { firstName: 'Thandi', employers: [] })).toBe(true);
    expect(same(stored, { firstName: 'Thandi', planningProfile: {} })).toBe(true);
    expect(same(stored, { firstName: 'Thandi', planningProfile: { notes: '' } })).toBe(true);
  });

  it('treats a number and the same number as text as the same', () => {
    expect(same({ height: 180 }, { height: '180' })).toBe(true);
    expect(same({ netMonthlyIncome: '25000' }, { netMonthlyIncome: 25000 })).toBe(true);
    // A postal code keeps its leading zero.
    expect(same({ residentialPostalCode: '0157' }, { residentialPostalCode: 157 })).toBe(false);
  });

  it('sees a real change', () => {
    expect(same({ residentialCity: 'Pretoria' }, { residentialCity: 'Irene' })).toBe(false);
    expect(same({ residentialCity: 'Pretoria' }, { residentialCity: 'Pretoria ' })).toBe(false);
    expect(same({ smokerStatus: false }, { smokerStatus: true })).toBe(false);
    expect(same({ height: 0 }, { height: '' })).toBe(false);
    expect(same({ isPrimary: false }, {})).toBe(false);
  });

  it('sees a row added, removed, changed or moved', () => {
    const a = { id: 'a', bankName: 'FNB' };
    const b = { id: 'b', bankName: 'Absa' };
    expect(same({ bankAccounts: [a] }, { bankAccounts: [a, b] })).toBe(false);
    expect(same({ bankAccounts: [a, b] }, { bankAccounts: [a] })).toBe(false);
    expect(same({ bankAccounts: [a, b] }, { bankAccounts: [b, a] })).toBe(false);
    expect(same({ bankAccounts: [a] }, { bankAccounts: [{ ...a, bankName: 'Absa' }] })).toBe(false);
    expect(same({ bankAccounts: [a] }, { bankAccounts: [{ ...a, customBankName: '' }] })).toBe(
      true,
    );
  });

  it('keeps the place of an empty row in a list', () => {
    expect(same({ rows: [{}, { id: 'a' }] }, { rows: [{ id: 'a' }] })).toBe(false);
  });
});
