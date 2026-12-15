/**
 * The portfolio-table contract suite's book: one provider (Allan Gray) with two
 * employee benefits policies on the general structure, and an unrelated risk
 * policy at another provider.
 */
import { kvStore } from './contract-harness.ts';

/**
 * The general employee benefits structure is retired from the built-in
 * defaults; a book that still has one saved keeps working, so the test saves
 * the structure these rows were written for.
 */
const EB_STRUCTURE = {
  categoryId: 'employee_benefits',
  updatedAt: '2026-01-01T00:00:00.000Z',
  fields: [
    { id: 'eb_1', name: 'Policy Number', type: 'text', required: true },
    {
      id: 'eb_inception',
      name: 'Date of Inception',
      type: 'date',
      required: false,
      keyId: 'eb_date_of_inception',
    },
    { id: 'eb_2', name: 'Employer', type: 'text', required: true },
    {
      id: 'eb_3',
      name: 'Benefit Type',
      type: 'dropdown',
      required: true,
      options: ['Group Life', 'Group Disability', 'Group Income Protection', 'Funeral Cover'],
    },
    {
      id: 'eb_4',
      name: 'Cover Amount',
      type: 'currency',
      required: false,
      keyId: 'eb_group_life_cover',
    },
    {
      id: 'eb_5',
      name: 'Monthly Contribution',
      type: 'currency',
      required: false,
      keyId: 'eb_monthly_premium',
    },
    { id: 'eb_6', name: 'Notes', type: 'long_text', required: false },
  ],
};

/** Clears the store and lays the book down. */
export const seed = () => {
  kvStore.clear();
  kvStore.set('config:schema:employee_benefits', EB_STRUCTURE);
  kvStore.set('provider:p1', {
    id: 'p1',
    name: 'Allan Gray',
    category_ids: ['employee_benefits', 'retirement_pre'],
  });
  kvStore.set('provider:p2', { id: 'p2', name: 'Brightrock', categoryIds: ['risk_planning'] });
  kvStore.set('user_profile:c1:personal_info', { firstName: 'Thandi', lastName: 'Nkosi' });
  kvStore.set('user_profile:c2:personal_info', {
    personalInformation: { firstName: 'John', surname: 'Smith' },
  });
  kvStore.set('policies:client:c1', [
    {
      id: 'pol1',
      clientId: 'c1',
      categoryId: 'employee_benefits',
      providerId: 'p1',
      providerName: 'Allan Gray',
      data: { eb_1: 'EB-001', eb_2: 'Acme', eb_3: 'Group Life', eb_4: 100000, eb_5: 500 },
      createdAt: '2025-12-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      lockedFields: ['eb_5'],
      document: {
        storageKey: 'c1/pol1/print.pdf',
        fileName: 'print.pdf',
        fileSize: 1234,
        mimeType: 'application/pdf',
        provider: 'Allan Gray',
        productType: 'Employee Benefits',
        documentType: 'policy_schedule',
        uploadDate: '2026-02-01T00:00:00.000Z',
        uploadedBy: 'admin',
      },
    },
    {
      id: 'pol-risk',
      clientId: 'c1',
      categoryId: 'risk_planning',
      providerId: 'p2',
      providerName: 'Brightrock',
      data: { rp_1: 'RP-1' },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]);
  kvStore.set('policies:client:c2', [
    {
      id: 'pol2',
      clientId: 'c2',
      categoryId: 'employee_benefits',
      providerId: 'p1',
      providerName: 'Allan Gray',
      data: { eb_1: 'EB-002', eb_4: 50000 },
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
    },
  ]);
};
