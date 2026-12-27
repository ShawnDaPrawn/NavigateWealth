import { beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, screen, render, waitFor } from '@/test/utils';
import { WillDraftingWizard } from '../WillDraftingWizard';
import { createDefaultLivingWillData, createDefaultWillData } from '../WillDraftingTypes';
import { validateWizardStep, validateWillForSubmit } from '../willWizardValidation';
import { SectionBeneficiaries } from '../willPdf/WillSections';
import { WillManagementView } from '../WillManagementView';
import { WillChatInterface } from '../WillChatInterface';
import { generateTextPdf } from '../willChat/willTextPdf';
import { getEstatePlanningAuthToken } from '../../utils/auth';
import { EstateDocumentsSection } from '../EstateDocumentsSection';
import { TaxDocumentsSection } from '../../../tax-planning-fna/components/TaxDocumentsSection';

const api = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
  getAccessToken: vi.fn(),
}));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('@/utils/api/client', () => ({ api }));
const pdf = vi.hoisted(() => ({
  save: vi.fn(),
  text: vi.fn(),
  addPage: vi.fn(),
  setFontSize: vi.fn(),
  setFont: vi.fn(),
  setDrawColor: vi.fn(),
  setLineWidth: vi.fn(),
  setTextColor: vi.fn(),
  line: vi.fn(),
  splitTextToSize: (text: string) => text.split('\n'),
}));
vi.mock('jspdf', () => ({
  default: class {
    constructor() {
      Object.assign(this, pdf);
    }
  },
}));

const client = { clientId: 'c4', clientName: 'Ali Example' };
const personalDetails = {
  fullName: client.clientName,
  idNumber: '8801010000000',
  physicalAddress: '10 Test Road',
  dateOfBirth: '1988-01-01',
  maritalStatus: 'single' as const,
};
beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockResolvedValue({ success: true });
  api.put.mockResolvedValue({ success: true });
});
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
function fill(placeholder: RegExp, value: string) {
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
}
function next() {
  click('Next');
}

describe('will drafting', () => {
  it('prefills from the client profile, records each appointment, and creates a reviewed last will', async () => {
    api.get.mockResolvedValue({
      profile: {
        personalInformation: {
          firstName: 'Ali',
          lastName: 'Example',
          dateOfBirth: personalDetails.dateOfBirth,
          residentialAddressLine1: personalDetails.physicalAddress,
        },
      },
      clientKeys: { profile_id_number: personalDetails.idNumber, profile_first_name: 'Old name' },
    });
    const onComplete = vi.fn();
    render(<WillDraftingWizard open {...client} onClose={vi.fn()} onComplete={onComplete} />);
    expect(await screen.findByDisplayValue(client.clientName)).toBeTruthy();
    expect(screen.getByDisplayValue(personalDetails.idNumber)).toBeTruthy();
    next();
    click('Add Executor');
    fill(/^Full legal name/, 'Toni Example');
    next();
    click('Add Beneficiary');
    fill(/^Full legal name/, 'Sam Example');
    fill(/0-100/, '100');
    next();
    click('Add Guardian');
    fill(/^Full legal name/, 'Dakota Example');
    next();
    click('Add Bequest');
    fill(/gold watch/, 'Oak desk');
    fill(/Who will receive/, 'Sam Example');
    next();
    fill(/cremated/, 'A private service');
    next();
    expect(screen.getByText('Review Will Draft')).toBeTruthy();
    expect(screen.getByText('Oak desk')).toBeTruthy();
    click('Save draft');
    await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
    expect(api.post).toHaveBeenCalledWith('/estate-planning-fna/wills/create', {
      clientId: client.clientId,
      type: 'last_will',
      data: expect.objectContaining({
        executors: [expect.objectContaining({ name: 'Toni Example' })],
        guardians: [expect.objectContaining({ name: 'Dakota Example' })],
        beneficiaries: [expect.objectContaining({ name: 'Sam Example', percentage: 100 })],
        specificBequests: [
          expect.objectContaining({ itemDescription: 'Oak desk', beneficiaryName: 'Sam Example' }),
        ],
        funeralWishes: 'A private service',
      }),
    });
  });
  it('starts with the marriage as the record has it, and names the family’s relationships', async () => {
    api.get.mockResolvedValue({
      profile: {
        ...personalDetails,
        firstName: 'Ali',
        lastName: 'Example',
        residentialAddressLine1: '10 Test Road',
        residentialProvince: 'western-cape',
        maritalStatus: 'Married',
        maritalRegime: 'Out of Community of Property (without accrual)',
        familyMembers: [
          { id: 'm1', fullName: 'Sam Example', relationship: 'child' },
          { id: 'm2', fullName: 'Robin Up', relationship: 'Spouse', idPassportNumber: 'P-42' },
        ],
      },
    });
    render(<WillDraftingWizard open {...client} onClose={vi.fn()} onComplete={vi.fn()} />);
    expect(await screen.findByDisplayValue('10 Test Road, Western Cape')).toBeTruthy();
    expect(screen.getByRole('combobox').textContent).toBe('Married ANC without Accrual');
    expect(screen.getByDisplayValue('Robin Up')).toBeTruthy();
    expect(screen.getByDisplayValue('P-42')).toBeTruthy();
    next();
    click('Add Executor');
    fill(/^Full legal name/, 'Toni Example');
    next();
    expect(screen.getByDisplayValue('Sam Example')).toBeTruthy();
    expect(screen.getByDisplayValue('Child')).toBeTruthy();
  });
  it('blocks a living will until a decision maker is named and updates the same draft', async () => {
    api.get.mockResolvedValue({
      success: true,
      data: { type: 'living_will', data: { ...createDefaultLivingWillData(), personalDetails } },
    });
    const onComplete = vi.fn();
    render(
      <WillDraftingWizard
        open
        {...client}
        onClose={vi.fn()}
        onComplete={onComplete}
        existingWillId="living"
        willType="living_will"
      />,
    );
    await screen.findByDisplayValue(client.clientName);
    next();
    next();
    expect(screen.getByText(/At least one healthcare agent is required/)).toBeTruthy();
    click('Add Agent');
    fill(/^Full legal name/, 'Jo Example');
    next();
    fill(/additional treatment/, 'Discuss alternatives');
    next();
    fill(/additional pain/, 'Consult pain specialist');
    next();
    fill(/additional organ/, 'No donations');
    next();
    fill(/additional advance/, 'Notify my family');
    next();
    expect(screen.getByText('Review Living Will')).toBeTruthy();
    click('Update draft');
    await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).toHaveBeenCalledWith('/estate-planning-fna/wills/living', {
      data: expect.objectContaining({
        healthcareAgents: [expect.objectContaining({ name: 'Jo Example', isPrimary: true })],
        lifeSustainingTreatment: expect.objectContaining({
          additionalInstructions: 'Discuss alternatives',
        }),
        painManagement: expect.objectContaining({
          additionalInstructions: 'Consult pain specialist',
        }),
        organDonation: expect.objectContaining({
          isDonor: false,
          additionalInstructions: 'No donations',
        }),
        additionalDirectives: 'Notify my family',
      }),
    });
  });
  it('flags incomplete shares and carries the actual total into the printable distribution table', () => {
    const will = createDefaultWillData();
    will.beneficiaries = [40, 55].map((percentage, i) => ({
      percentage,
      id: String(i),
      name: 'Heir ' + i,
      idNumber: '',
      relationship: 'Child',
    }));
    expect(validateWizardStep('beneficiaries', false, will, createDefaultLivingWillData())).toEqual(
      [expect.stringContaining('95%')],
    );
    render(<SectionBeneficiaries beneficiaries={will.beneficiaries} />);
    expect(screen.getByRole('row', { name: 'Total 95%' })).toBeTruthy();
  });
  it('requires a primary agent even when bypassing step validation to save', () => {
    const living = {
      ...createDefaultLivingWillData(),
      personalDetails,
      healthcareAgents: [
        {
          name: 'Pat',
          id: 'p',
          isPrimary: false,
          idNumber: '',
          relationship: 'Friend',
          contactDetails: '',
        },
      ],
    };
    expect(validateWillForSubmit(true, createDefaultWillData(), living)).toEqual([
      'A primary healthcare agent must be designated',
    ]);
  });
  it('resumes the selected draft with its original type', async () => {
    const onResumeDraft = vi.fn();
    api.get.mockImplementation(async (path: string) => ({
      success: true,
      data: path.includes('/wills/')
        ? [
            {
              ...client,
              id: 'd4',
              type: 'living_will',
              status: 'draft',
              updatedAt: '2026-01-01',
              createdAt: '2026-01-01',
            },
          ]
        : [],
    }));
    render(
      <WillManagementView
        {...client}
        onResumeDraft={onResumeDraft}
        onDraftLastWill={vi.fn()}
        onDraftLivingWill={vi.fn()}
        onViewWill={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));
    expect(onResumeDraft).toHaveBeenCalledWith('d4', 'living_will');
  });
});

it('threads interview replies without exposing the private profile prompt', async () => {
  api.get.mockImplementation(async (path: string) =>
    path.endsWith('/status') ? { configured: true } : { success: true, data: [] },
  );
  api.post
    .mockResolvedValueOnce({
      success: true,
      data: { sessionId: 'chat-1', profileContext: 'Private summary' },
    })
    .mockResolvedValueOnce({
      success: true,
      data: { assistantReply: 'Who should be executor?' },
    })
    .mockResolvedValueOnce({
      success: true,
      data: { assistantReply: 'Appointment recorded' },
    });
  const original = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = vi.fn();
  try {
    render(<WillChatInterface {...client} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Begin Interview' }));
    expect(await screen.findByText('Who should be executor?')).toBeTruthy();
    expect(api.post).toHaveBeenCalledWith('/will-chat/sessions/chat-1/send', {
      message: expect.stringContaining('Private summary'),
    });
    expect(screen.queryByText(/Private summary/)).toBeNull();
    const composer = screen.getByRole('textbox');
    fireEvent.change(composer, { target: { value: 'Jo Example' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    expect(await screen.findByText('Appointment recorded')).toBeTruthy();
    expect(api.post).toHaveBeenLastCalledWith('/will-chat/sessions/chat-1/send', {
      message: 'Jo Example',
    });
  } finally {
    cleanup();
    HTMLElement.prototype.scrollTo = original;
  }
});

it('strips markdown and numbers both pages of a long will export', async () => {
  generateTextPdf(
    ['**1. Executors**', ...Array(50).fill('Additional clause')].join('\n'),
    client.clientName,
  );
  await waitFor(() =>
    expect(pdf.save).toHaveBeenCalledWith(expect.stringMatching(/Ali Example.*\.pdf$/)),
  );
  expect(pdf.addPage).toHaveBeenCalledOnce();
  expect(pdf.text.mock.calls.map(([line]) => line)).toEqual(
    expect.arrayContaining(['1. Executors', 'Page 1', 'Page 2']),
  );
});

it.each([null, 'test-session'])(
  'passes through the session token (%s) without a fallback',
  async (token) => {
    api.getAccessToken.mockResolvedValue(token);
    expect(await getEstatePlanningAuthToken()).toBe(token);
  },
);

it.each([
  ['Estate', EstateDocumentsSection, '/estate-planning-fna/estate-docs/c4'],
  ['Tax', TaxDocumentsSection, '/tax-planning-fna/tax-docs/c4'],
] as const)(
  'opens the %s upload form for the selected empty client record',
  async (label, Section, path) => {
    api.get.mockResolvedValue({ success: true, data: [] });
    render(<Section {...client} />);
    expect(await screen.findByText('No ' + label + ' Documents')).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith(path);
    click('Upload First Document');
    expect(screen.getByRole('heading', { name: 'Upload ' + label + ' Document' })).toBeTruthy();
  },
);

it('blocks a missing date of birth, then saves corrected identity and spouse details to the draft', async () => {
  api.get.mockResolvedValue({
    profile: { firstName: 'Ali', lastName: 'Example', dateOfBirth: '1988-01-01' },
  });
  const onComplete = vi.fn();
  render(<WillDraftingWizard open {...client} onClose={vi.fn()} onComplete={onComplete} />);
  const dob = await screen.findByDisplayValue('1988-01-01');
  fill(/Enter full legal name/, 'Ali Testator');
  fill(/8501015009087/, 'Passport-11');
  fill(/Enter full residential/, '12 Example Road');
  fireEvent.change(dob, { target: { value: '' } });
  next();
  expect(screen.getByText('Date of birth is required')).toBeTruthy();
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.change(dob, { target: { value: '1988-03-27' } });
  expect(screen.queryByText('Spouse Information')).toBeNull();
  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  try {
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Married ANC with Accrual' }), {
      key: 'Enter',
    });
  } finally {
    Element.prototype.scrollIntoView = scroll;
  }
  fill(/Spouse's full legal name/, 'Sam Testator');
  fill(/Spouse's ID number/, 'Passport-12');
  next();
  expect(screen.getByRole('button', { name: 'Add Executor' })).toBeTruthy();
  click('Save & exit');
  await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
  expect(api.post).toHaveBeenCalledWith(
    '/estate-planning-fna/wills/create',
    expect.objectContaining({
      data: expect.objectContaining({
        personalDetails: {
          fullName: 'Ali Testator',
          idNumber: 'Passport-11',
          dateOfBirth: '1988-03-27',
          physicalAddress: '12 Example Road',
          maritalStatus: 'married_anc',
          spouseName: 'Sam Testator',
          spouseIdNumber: 'Passport-12',
        },
      }),
    }),
  );
});
