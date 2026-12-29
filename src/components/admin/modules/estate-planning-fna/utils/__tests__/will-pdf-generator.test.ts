// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { readPdfPages } from '@/test/pdfText';
import { generateTextPdf } from '../../components/willChat/willTextPdf';
import {
  downloadWillPdf,
  generateWillPdf,
  type WillDataPayload,
  type WillRecord,
} from '../will-pdf-generator';

vi.mock('../../components/willChat/willTextPdf', () => ({
  generateTextPdf: vi.fn().mockResolvedValue(undefined),
}));

const personalDetails = {
  fullName: 'Jo Nkosi',
  idNumber: 'TEST-01',
  dateOfBirth: '1980-03-01',
  maritalStatus: 'married_anc',
  spouseName: 'Sam Nkosi',
  spouseIdNumber: 'TEST-02',
  physicalAddress: '1 Example Road',
};

const record = {
  id: 'will-4',
  clientId: 'client-4',
  status: 'draft',
  version: 3,
  createdAt: '2026-02-19',
  updatedAt: '2026-02-20',
};

const lastWill: WillDataPayload = {
  personalDetails,
  executors: [],
  beneficiaries: [],
  guardians: [],
  specificBequests: [],
  residueDistribution: '',
  funeralWishes: '',
  additionalClauses: '',
};

const livingWill: WillRecord['data'] = {
  personalDetails,
  healthcareAgents: [
    {
      id: '1',
      name: 'Pat Lee',
      idNumber: 'AG-1',
      relationship: 'Sister',
      contactDetails: '012345',
      isPrimary: true,
    },
    {
      id: '2',
      name: 'Alex Lee',
      idNumber: 'AG-2',
      relationship: 'Brother',
      contactDetails: '054321',
      isPrimary: false,
    },
  ],
  lifeSustainingTreatment: {
    ventilator: 'limited',
    cpr: 'refuse',
    artificialNutrition: 'accept',
    dialysis: 'limited',
    antibiotics: 'accept',
    additionalInstructions: 'Discuss with my primary agent.',
  },
  painManagement: {
    comfortCareOnly: false,
    maximumPainRelief: true,
    additionalInstructions: 'Arrange support at home.',
  },
  organDonation: {
    isDonor: true,
    donationType: 'specific',
    specificOrgans: 'Corneas',
    additionalInstructions: 'Notify my agent.',
  },
  funeralWishes: 'Private service.',
  additionalDirectives: 'Contact the family.',
};

function renderWill(type: WillRecord['type'], data: WillRecord['data']) {
  const pdf = generateWillPdf({ ...record, type, data });
  return readPdfPages(pdf.output('arraybuffer'));
}

describe('last will and testament', () => {
  it('preserves appointments, shares, specific gifts and signing instructions across pages', async () => {
    const pages = await renderWill('last_will', {
      ...lastWill,
      executors: [
        {
          id: '1',
          name: 'Alex Lee',
          type: 'individual',
          idNumber: 'EX-1',
          contactDetails: '01234',
        },
        {
          id: '2',
          name: 'Pat Doe',
          type: 'professional',
          company: 'Estate Co',
          contactDetails: '04321',
        },
      ],
      beneficiaries: [
        { id: '1', name: 'Casey Ng', idNumber: 'BEN-1', relationship: 'Child', percentage: 62.5 },
        { id: '2', name: 'Jamie Ng', idNumber: 'BEN-2', relationship: 'Child', percentage: 37.5 },
      ],
      guardians: [
        {
          id: 'g',
          name: 'Les Lee',
          idNumber: 'GU-1',
          relationship: 'Sibling',
          address: '2 Test Road',
        },
      ],
      specificBequests: [
        {
          id: 'b',
          itemDescription: 'Family piano',
          beneficiaryName: 'Jamie Ng',
          beneficiaryIdNumber: 'BEN-2',
        },
      ],
      funeralWishes: 'Private service.',
      additionalClauses: 'Preserve the family archive.',
    });
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0]).toContain('LAST WILL AND TESTAMENT — DRAFT');
    expect(pages[0]).toContain('Status DRAFT Version 3');
    expect(pages[0]).toContain('Married ANC with Accrual Spouse Sam Nkosi (ID: TEST-02)');
    const text = pages.join(' ');
    expect(text).toContain('Alex Lee Individual EX-1 01234');
    expect(text).toContain('Pat Doe Professional Estate Co 04321');
    expect(text).toContain('Casey Ng BEN-1 Child 62.5%');
    expect(text).toContain('Jamie Ng BEN-2 Child 37.5% Total 100%');
    expect(text).toContain('Les Lee GU-1 Sibling 2 Test Road');
    expect(text).toContain('Family piano Jamie Ng BEN-2');
    expect(text).toContain('Private service.');
    expect(text).toContain('Preserve the family archive.');
    expect(text).toContain('Wills Act 7 of 1953');
    expect(pages.at(-1)).toContain('TESTATOR Jo Nkosi WITNESS 1 WITNESS 2');
    pages.forEach((page, i) => {
      expect(page).toContain(`Page ${i + 1} Wealthfront`);
      expect(page).toContain('FSP 54606');
      expect(page).toContain('Jo Nkosi');
    });
  });

  it('omits stale spouse details and empty sections without removing the legal notice', async () => {
    const text = (
      await renderWill('last_will', {
        ...lastWill,
        personalDetails: { ...personalDetails, maritalStatus: 'divorced', dateOfBirth: '' },
      })
    ).join(' ');
    expect(text).toContain('Date of Birth N/A Marital Status Divorced');
    expect(text).not.toMatch(
      /Sam Nkosi|TEST-02|EXECUTOR|BENEFICIARIES|GUARDIANSHIP|BEQUESTS|FUNERAL/,
    );
    expect(text).toContain('LEGAL NOTICE');
    expect(text).toContain('two competent witnesses');
  });

  it('retains each beneficiary exactly once across a long table and reports an incomplete allocation', async () => {
    const beneficiaries = Array.from({ length: 45 }, (_, i) => ({
      id: String(i),
      name: `Recipient-${i}`,
      idNumber: '',
      relationship: 'Friend',
      percentage: 2,
    }));
    const pages = await renderWill('last_will', { ...lastWill, beneficiaries });
    expect(pages.filter((page) => page.includes('Recipient-')).length).toBeGreaterThan(1);
    const text = pages.join(' ');
    expect(text.match(/Recipient-\d+/g)).toEqual(beneficiaries.map((b) => b.name));
    expect(text).toContain('Total 90%');
  });
});

describe('living will', () => {
  it('distinguishes agents, limits, refusals and donation preferences', async () => {
    const text = (await renderWill('living_will', livingWill)).join(' ');
    expect(text).toContain('LIVING WILL — DRAFT');
    expect(text).toContain('Pat Lee AG-1 Sister 012345 Primary');
    expect(text).toContain('Alex Lee AG-2 Brother 054321 Alternate');
    expect(text).toContain('Mechanical Ventilation Limited Trial');
    expect(text).toContain('Cardiopulmonary Resuscitation (CPR) Refuse');
    expect(text).toContain('Artificial Nutrition & Hydration Accept');
    expect(text).toContain('Discuss with my primary agent.');
    expect(text).toContain('Comfort Care Only (no curative treatment) No');
    expect(text).toContain('Maximum Pain Relief (even if it hastens death) Yes');
    expect(text).toContain('Arrange support at home.');
    expect(text).toContain(
      'Organ Donor Yes Donation Type Specific organs only Specific Organs Corneas',
    );
    expect(text).toContain('Notify my agent.');
    expect(text).toContain('Private service.');
    expect(text).toContain('Contact the family.');
    expect(text).toContain('9. LEGAL NOTICE');
    expect(text).toContain('10. SIGNATURES');
  });

  it.each([
    ['none', 'No Donation Type None'],
    ['all', 'Yes Donation Type All organs and tissues'],
  ] as const)(
    'omits stale organ selections for %s and renumbers the closing sections',
    async (donationType, expected) => {
      const text = (
        await renderWill('living_will', {
          ...livingWill,
          healthcareAgents: [],
          organDonation: {
            ...livingWill.organDonation,
            isDonor: donationType === 'all',
            donationType,
            additionalInstructions: '',
          },
          funeralWishes: '',
          additionalDirectives: '',
        })
      ).join(' ');
      expect(text).toContain('Organ Donor ' + expected);
      expect(text).not.toMatch(/Corneas|HEALTHCARE AGENT|FUNERAL|ADDITIONAL DIRECTIVES/);
      expect(text).toContain('7. LEGAL NOTICE');
      expect(text).toContain('8. SIGNATURES');
    },
  );
});

it('prints names and copied text the built-in fonts have no letters for', async () => {
  // A line with one such character came out as letters nobody can read.
  const pages = await renderWill('last_will', {
    ...lastWill,
    personalDetails: {
      ...personalDetails,
      fullName: 'Mulalo Ṋetshiavha',
      physicalAddress: '\u202a1 Example Road\u202c',
    },
    additionalClauses: 'Keep the farm if its value is ≥ R1 000 000.',
  });
  const text = pages.join(' ');
  expect(text).toContain('I, Mulalo Netshiavha,');
  expect(text).toContain('residing at 1 Example Road,');
  expect(text).toContain('Keep the farm if its value is >= R1 000 000.');
});

it('prints a will the AI builder wrote as the text it is', async () => {
  const data = { aiGenerated: true, willText: '1. REVOCATION' } as unknown as WillDataPayload;
  await downloadWillPdf({ ...record, type: 'last_will', clientName: 'Jo Nkosi', data });
  expect(generateTextPdf).toHaveBeenCalledWith('1. REVOCATION', 'Jo Nkosi');
});
