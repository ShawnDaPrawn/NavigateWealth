// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fetchClientList, type Client } from '../../client-management';
import type { Personnel } from '../../personnel';
import { clientToPerson, staffToPerson, usePeople } from '../subjects';

vi.mock('../../client-management', () => ({ fetchClientList: vi.fn() }));
vi.mock('../../personnel', () => ({
  usePersonnel: () => ({ data: [staff()], isLoading: false, isError: false }),
}));

const VALID_ID = '8001015009087';

function staff(overrides: Partial<Personnel> = {}): Personnel {
  return {
    id: 'staff-1',
    name: 'Naledi Khumalo',
    firstName: 'Naledi',
    lastName: 'Khumalo',
    email: 'naledi@example.com',
    role: 'adviser',
    phone: '',
    status: 'active',
    commissionSplit: 0.7,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function client(
  personalInformation: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
): Client {
  return {
    id: 'client-1',
    firstName: 'Thabo',
    lastName: 'Mokoena',
    email: 'thabo@example.com',
    // The client list folds a passport number into this.
    idNumber: 'A1234567',
    preferredName: '',
    createdAt: '2026-01-01T00:00:00Z',
    applicationStatus: 'approved',
    deleted: false,
    suspended: false,
    profile: { personalInformation },
    ...overrides,
  } as unknown as Client;
}

describe('staffToPerson', () => {
  it('fills identity from the staff record, so the wizard and screening can use it', () => {
    const person = staffToPerson(
      staff({
        idNumber: ' 800101 5009 087 ',
        passportNumber: ' A1234567 ',
        dateOfBirth: '1980-01-01T00:00:00.000Z',
        nationality: ' South African ',
        jobTitle: 'Senior adviser',
      }),
    );
    expect(person).toMatchObject({
      id: 'staff-1',
      kind: 'staff',
      name: 'Naledi Khumalo',
      email: 'naledi@example.com',
      idNumber: VALID_ID,
      passportNumber: 'A1234567',
      dateOfBirth: '1980-01-01',
      nationality: 'South African',
      occupation: 'Senior adviser',
      roleLabel: 'Senior adviser',
    });
  });

  it('leaves identity empty when the record has none (or the server withheld it)', () => {
    const person = staffToPerson(staff());
    expect(person.idNumber).toBe('');
    expect(person.passportNumber).toBe('');
    expect(person.dateOfBirth).toBe('');
    expect(person.nationality).toBe('');
    // Without a job title, the role they have on the system.
    expect(person.roleLabel).toBe('Financial Adviser');
    expect(person.declared).toEqual([]);
    expect(person.proofOfAddressOnFile).toBe(false);
  });

  it('builds a name from the parts when there is no computed name', () => {
    expect(staffToPerson(staff({ name: '' })).name).toBe('Naledi Khumalo');
    expect(staffToPerson(staff({ name: '', firstName: '', lastName: '' })).name).toBe('Staff');
  });
});

describe('clientToPerson', () => {
  it("reads the profile's own ID number, not the list's folded one", () => {
    const person = clientToPerson(
      client({
        idNumber: VALID_ID,
        dateOfBirth: '1980-01-01T00:00:00.000Z',
        nationality: 'South African',
        residentialAddressLine1: '12 Vilakazi Street',
        residentialSuburb: 'Orlando West',
        residentialCity: 'Soweto',
        residentialPostalCode: '1804',
        residentialCountry: 'South Africa',
        proofOfResidenceUploaded: true,
        proofOfResidencePath: 'client-1/1766000000000_bill.pdf',
        adviserId: 'staff-1',
      }),
    );
    expect(person).toMatchObject({
      id: 'client-1',
      kind: 'individual',
      name: 'Thabo Mokoena',
      email: 'thabo@example.com',
      idNumber: VALID_ID,
      passportNumber: '',
      dateOfBirth: '1980-01-01',
      nationality: 'South African',
      address: '12 Vilakazi Street, Orlando West, Soweto, 1804',
      city: 'Soweto',
      country: 'South Africa',
      roleLabel: 'Client',
      adviserId: 'staff-1',
      proofOfAddressOnFile: true,
    });
  });

  it('does not count a proof of address whose file was never stored', () => {
    for (const proofOfResidencePath of [undefined, '', 'blob:https://example.test/1']) {
      const person = clientToPerson(
        client({ proofOfResidenceUploaded: true, proofOfResidencePath }),
      );
      expect(person.proofOfAddressOnFile).toBe(false);
    }
  });

  it('keeps a passport holder apart: passport number set, ID number empty', () => {
    const person = clientToPerson(
      client({ passportNumber: ' ZP998877 ' }, { idNumber: 'ZP998877' }),
    );
    expect(person.passportNumber).toBe('ZP998877');
    expect(person.idNumber).toBe('');
  });

  it('takes the occupation from the first employer, then the fallbacks', () => {
    expect(
      clientToPerson(
        client({
          employers: [{ jobTitle: ' Civil engineer ' }, { jobTitle: 'Lecturer' }],
          occupation: 'Other',
        }),
      ).occupation,
    ).toBe('Civil engineer');
    expect(clientToPerson(client({ employers: [{ position: 'Director' }] })).occupation).toBe(
      'Director',
    );
    expect(
      clientToPerson(client({ employers: [], selfEmployedDescription: 'Plumber' })).occupation,
    ).toBe('Plumber');
    expect(clientToPerson(client({ occupation: 'Teacher' })).occupation).toBe('Teacher');
    expect(clientToPerson(client({})).occupation).toBe('');
  });

  it('puts what the client declared into plain lines', () => {
    const person = clientToPerson(
      client({
        complianceDeclarations: {
          schemaVersion: 1,
          isPep: 'yes',
          pepCategory: 'domestic',
          pepPosition: 'Member of Parliament',
          sourceOfFunds: ['salary'],
          sourceOfFundsDetails: 'Monthly pay',
          sourceOfWealth: ['inheritance'],
          taxResidencies: [{ country: 'South Africa' }, { country: 'United Kingdom' }],
          isUsPerson: 'yes',
          confirmedAt: '2026-11-02T09:30:00.000Z',
        },
      }),
    );
    const declared = person.declared ?? [];
    expect(declared[0]).toMatch(/^Politically exposed: yes/);
    expect(declared[0]).toContain('Member of Parliament');
    expect(declared.find((l) => l.startsWith('Source of funds:'))).toContain('Monthly pay');
    expect(declared.find((l) => l.startsWith('Source of wealth:'))).toBeDefined();
    expect(declared).toContain('Tax resident in: South Africa, United Kingdom');
    expect(declared).toContain('US person: yes');
    expect(declared.at(-1)).toBe('Confirmed by the client on 2026-11-02');
  });

  it('says so when the client declared they are not politically exposed', () => {
    const person = clientToPerson(
      client({ complianceDeclarations: { schemaVersion: 1, isPep: 'no', isPepRelated: 'no' } }),
    );
    expect(person.declared).toEqual([
      'Politically exposed: no, and not related to or associated with one',
    ]);
  });

  it('has no declared lines when nothing was declared, and a fallback name', () => {
    const person = clientToPerson(client({}, { firstName: '', lastName: '', email: '' }));
    expect(person.declared).toEqual([]);
    expect(person.name).toBe('Unnamed client');
  });
});

describe('usePeople', () => {
  it('says that the client list did not load, although the staff did', async () => {
    vi.mocked(fetchClientList).mockRejectedValue(new Error('offline'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    const { result } = renderHook(() => usePeople(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.people.map((p) => p.name)).toEqual(['Naledi Khumalo']);
    expect(result.current).toMatchObject({ clientsFailed: true, staffFailed: false });
  });
});
