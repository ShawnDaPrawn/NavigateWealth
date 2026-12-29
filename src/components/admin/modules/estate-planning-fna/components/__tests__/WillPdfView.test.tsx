/**
 * WillPdfView — Render / Characterization Test (Phase 4)
 * =======================================================
 *
 * Locks the closed-dialog guard (returns null when open is false), the dialog
 * title, Print / Download buttons, and the loading text for this 1,396-line
 * Phase 6 decomposition target.
 *
 * api.get and will-pdf-generator are mocked to prevent real HTTP calls and
 * jsPDF canvas usage (which jsdom does not implement).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils';
import { onPaper } from '@/test/print-css';

const { mockApiGet } = vi.hoisted(() => ({ mockApiGet: vi.fn() }));
vi.mock('@/utils/api', () => ({
  api: { get: mockApiGet },
}));

vi.mock('@/components/admin/modules/estate-planning-fna/utils/will-pdf-generator', () => ({
  downloadWillPdf: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { WillPdfView } from '../WillPdfView';
import { toast } from 'sonner';
import { downloadWillPdf } from '../../utils/will-pdf-generator';
import {
  createDefaultWillData,
  createDefaultLivingWillData,
  type WillData,
} from '../WillDraftingTypes';

const noop = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('WillPdfView', () => {
  it('renders nothing (returns null) when open is false', () => {
    const { container } = render(
      <WillPdfView open={false} onClose={noop} willId="will-1" clientName="Test Client" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows the "Last Will and Testament" dialog title when open', () => {
    // Never resolves — will stays null, but the title is always rendered.
    mockApiGet.mockReturnValue(new Promise(() => {}));

    render(<WillPdfView open={true} onClose={noop} willId="will-1" clientName="Test Client" />);

    expect(screen.getByText(/Last Will and Testament/i)).toBeTruthy();
  });

  it('opens as a page with Will management back, Download PDF and Print', () => {
    mockApiGet.mockReturnValue(new Promise(() => {}));
    const onClose = vi.fn();

    render(<WillPdfView open={true} onClose={onClose} willId="will-1" clientName="Test Client" />);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /^print$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /download pdf/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /will management/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the loading text while the will document is being fetched', () => {
    mockApiGet.mockReturnValue(new Promise(() => {}));

    render(<WillPdfView open={true} onClose={noop} willId="will-1" clientName="Test Client" />);

    expect(screen.getByText('Loading will document...')).toBeTruthy();
  });
});

describe('saved will preview', () => {
  const personalDetails: WillData['personalDetails'] = {
    fullName: 'Lee Testator',
    idNumber: 'Passport-1',
    dateOfBirth: '1983-02-18',
    physicalAddress: '10 Example Street',
    maritalStatus: 'married_anc',
    spouseName: 'Kit Example',
    spouseIdNumber: 'Passport-2',
  };

  function preview(data: WillData) {
    mockApiGet.mockResolvedValueOnce({
      success: true,
      data: { id: 'w4', type: 'last_will', status: 'draft', createdAt: '2026-03-01', data },
    });
    render(<WillPdfView open onClose={noop} willId="w4" clientName="Previous name" />);
    return screen.findByRole('heading', { name: 'Preamble' });
  }

  function printBody() {
    const popup = { document: document.implementation.createHTMLDocument(), print: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Print' }));
      vi.advanceTimersByTime(500);
      expect(popup.print).toHaveBeenCalledOnce();
      return popup.document.body;
    } finally {
      vi.useRealTimers();
      open.mockRestore();
    }
  }

  it('leaves the edge of every sheet free and numbers the sheets by themselves', async () => {
    await preview({ ...createDefaultWillData(), personalDetails });
    const body = printBody();
    const css = body.ownerDocument.querySelector('style')!.textContent;
    expect(onPaper(css, '@page').margin).toBe('10mm 0 14mm');
    expect(onPaper(css, '.pdf-page').height).toBe('auto');
    expect(onPaper(css, '.section')['page-break-inside']).toBe('avoid');
    expect(body.querySelector('footer')!.textContent.trim()).toMatch(/^Wealthfront/);
  });

  it('identifies the testator, prints each appointment and bequest and retains draft signing instructions', async () => {
    await preview({
      ...createDefaultWillData(),
      personalDetails,
      executors: [
        {
          id: '1',
          type: 'individual',
          name: 'Alex',
          idNumber: 'Passport-4',
          contactDetails: 'Alex Street',
        },
        {
          id: '2',
          type: 'professional',
          name: 'Ari',
          company: 'Example Trust',
          contactDetails: 'Ari Street',
        },
      ],
      beneficiaries: [
        { id: 'h1', name: 'Ana', idNumber: 'A1', relationship: 'Child', percentage: 62.5 },
        { id: 'h2', name: 'Ben', idNumber: 'B1', relationship: 'Child', percentage: 37.5 },
      ],
      guardians: [
        { id: '3', name: 'Jo', idNumber: 'J1', relationship: 'Sibling', address: 'Jo Street' },
      ],
      specificBequests: [
        {
          id: '4',
          itemDescription: 'Grand piano',
          beneficiaryName: 'Ben',
          beneficiaryIdNumber: 'B1',
        },
      ],
      funeralWishes: 'A family service.',
      additionalClauses: 'Keep letters together.',
    });
    expect(screen.queryByText(/Previous name/)).toBeNull();
    expect(screen.getByRole('row', { name: 'Full Legal Name Lee Testator' })).toBeTruthy();
    expect(
      screen.getByRole('row', { name: 'Marital Status Married ANC with Accrual' }),
    ).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Spouse Kit Example (ID: Passport-2)' })).toBeTruthy();
    expect(
      screen.getByRole('row', { name: '1 Alex Individual Passport-4 Alex Street' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('row', { name: '2 Ari Professional Example Trust Ari Street' }),
    ).toBeTruthy();
    expect(screen.getByRole('row', { name: '1 Ana A1 Child 62.5%' })).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Total 100%' })).toBeTruthy();
    expect(screen.getByRole('row', { name: '1 Jo J1 Sibling Jo Street' })).toBeTruthy();
    expect(screen.getByRole('row', { name: '1 Grand piano Ben B1' })).toBeTruthy();
    expect(screen.getByText('A family service.')).toBeTruthy();
    expect(screen.getByText('Keep letters together.')).toBeTruthy();
    expect(screen.getByText(/two competent witnesses/)).toBeTruthy();
    expect(screen.getAllByText(/^WITNESS [12]$/)).toHaveLength(2);
    expect(screen.getByText('TESTATOR')).toBeTruthy();
    const printed = printBody();
    expect(printed.textContent).toContain('Kit Example (ID: Passport-2)');
    // The footer flows under the text here. With the sheet's offsets still on it,
    // it stood 10 mm too far to the right and ran over the edge.
    const styles = (page: Document) =>
      [...page.querySelectorAll('style')].map((style) => style.textContent).join('');
    const flowing = styles(document).match(/\.pdf-footer \{[^}]*position: relative[^}]*\}/g);
    expect(flowing).toHaveLength(1);
    expect(flowing![0]).toContain('inset: auto !important');
    expect(onPaper(styles(printed.ownerDocument), '.pdf-footer').position).toBe('static');
  });

  it('omits stale spouse information and empty sections from a divorced testator’s preview and printout', async () => {
    await preview({
      ...createDefaultWillData(),
      personalDetails: { ...personalDetails, maritalStatus: 'divorced' },
      funeralWishes: '   ',
    });
    expect(screen.getByRole('row', { name: 'Marital Status Divorced' })).toBeTruthy();
    expect(screen.queryByText(/Kit Example|Passport-2/)).toBeNull();
    expect(
      screen.queryByRole('heading', {
        name: /Appointment|Guardianship|Bequests|Beneficiaries|Funeral/,
      }),
    ).toBeNull();
    expect(screen.getByRole('heading', { name: 'Signatures' })).toBeTruthy();
    const printed = printBody().textContent;
    expect(printed).toContain('Divorced');
    expect(printed).not.toMatch(/Kit Example|Passport-2/);
  });

  // A client can save a draft for themselves, and the print window shares the
  // staff member's session, so markup in any field would run as that person.
  it('prints everything a client typed as text, never as markup', async () => {
    const typed = 'Smith & <b>Sons</b><img src="x" onerror="alert(1)">';
    const person = { id: '1', name: typed, idNumber: typed, relationship: typed };
    await preview({
      personalDetails: { ...personalDetails, fullName: typed, physicalAddress: typed },
      executors: [
        { ...person, type: 'individual', contactDetails: typed },
        { ...person, id: '2', type: 'professional', company: typed, contactDetails: typed },
      ],
      beneficiaries: [{ ...person, percentage: typed as unknown as number }],
      guardians: [{ ...person, address: typed }],
      specificBequests: [
        { id: '1', itemDescription: typed, beneficiaryName: typed, beneficiaryIdNumber: typed },
      ],
      residueDistribution: 'equal',
      funeralWishes: typed,
      additionalClauses: typed,
    });

    const printed = printBody();
    expect(printed.querySelectorAll('b, img:not(.logo)')).toHaveLength(0);
    expect(printed.textContent?.split(typed).length).toBeGreaterThan(20);
  });

  it('gives the testator and both witnesses a line to sign on', async () => {
    await preview({ ...createDefaultWillData(), personalDetails });
    expect(printBody().querySelectorAll('.signature-box > .signature-line')).toHaveLength(3);
  });
});

describe('living will preview', () => {
  async function preview(data = createDefaultLivingWillData()) {
    const record = { id: 'living', type: 'living_will', status: 'published', data };
    mockApiGet.mockResolvedValueOnce({ success: true, data: record });
    render(<WillPdfView open onClose={noop} willId="living" clientName="Lee Example" />);
    await screen.findByRole('heading', { name: 'Declaration' });
    return record;
  }

  it('distinguishes primary and alternate agents and prints the saved medical directives', async () => {
    const data = createDefaultLivingWillData();
    const agent = {
      id: '1',
      name: 'Kim',
      idNumber: 'K1',
      relationship: 'Sibling',
      contactDetails: 'Cape Town',
      isPrimary: true,
    };
    data.healthcareAgents = [
      agent,
      { id: '2', name: 'Jo', idNumber: '', relationship: '', contactDetails: '', isPrimary: false },
    ];
    data.personalDetails.fullName = 'Lee';
    data.personalDetails.idNumber = 'L1';
    data.personalDetails.physicalAddress = 'First Street';
    data.personalDetails.dateOfBirth = '1980-01-01';
    data.lifeSustainingTreatment = {
      ventilator: 'limited',
      cpr: 'refuse',
      artificialNutrition: 'refuse',
      dialysis: '',
      antibiotics: 'accept',
      additionalInstructions: 'Consult the primary agent.',
    };
    data.painManagement = {
      comfortCareOnly: false,
      maximumPainRelief: false,
      additionalInstructions: 'Discuss medication.',
    };
    data.organDonation = {
      isDonor: true,
      donationType: 'specific',
      specificOrgans: 'Corneas',
      additionalInstructions: 'Notify family.',
    };
    data.funeralWishes = 'Private service.';
    data.additionalDirectives = 'Invite both agents.';
    const record = await preview(data);
    for (const name of [
      '1 Kim K1 Sibling Cape Town Primary',
      '2 Jo - - - Alternate',
      'Mechanical Ventilation Limited Trial',
      'CPR Refuse',
      // Not answered: the paper says so, and never an answer of our own.
      'Dialysis -',
      'Antibiotics Accept',
      'Comfort Care Only No',
      'Maximum Pain Relief No',
      'Donation Type Specific organs only',
      'Specific Organs Corneas',
    ]) {
      expect(screen.getByRole('row', { name })).toBeTruthy();
    }
    for (const instruction of [
      'Consult the primary agent.',
      'Discuss medication.',
      'Notify family.',
      'Private service.',
      'Invite both agents.',
    ]) {
      expect(screen.getByText(instruction)).toBeTruthy();
    }
    fireEvent.click(screen.getByText('Print'));
    expect(downloadWillPdf).toHaveBeenCalledWith(record);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('PDF generated')),
    );
  });

  it('omits empty agent, donor and wishes sections and reports a failed export', async () => {
    await preview();
    expect(screen.getByRole('row', { name: 'Organ Donor No' })).toBeTruthy();
    expect(screen.queryByText('Donation Type')).toBeNull();
    expect(screen.queryByRole('heading', { name: /Healthcare Agent|Funeral/ })).toBeNull();
    vi.mocked(downloadWillPdf).mockImplementationOnce(() => {
      throw new Error('No space');
    });
    fireEvent.click(screen.getByText('Download PDF'));
    expect(toast.error).toHaveBeenCalledWith('Failed to generate PDF');
    fireEvent.click(screen.getByText('Download PDF'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('PDF downloaded successfully'));
  });

  it('shows a will the AI builder wrote as its text, and prints that from the PDF', async () => {
    const written = {
      id: 'w9',
      type: 'last_will',
      status: 'draft',
      createdAt: '2026-03-01',
      data: { aiGenerated: true, willText: '## REVOCATION\n\nI revoke **all** earlier wills.' },
    };
    mockApiGet.mockResolvedValueOnce({ success: true, data: written });
    const open = vi.spyOn(window, 'open');
    render(<WillPdfView open onClose={noop} willId="w9" clientName="Lee" />);
    expect((await screen.findByText('REVOCATION')).textContent).toBe('REVOCATION');
    expect(screen.getByText('all').tagName).toBe('STRONG');
    expect(screen.queryByRole('heading', { name: 'Preamble' })).toBeNull();
    fireEvent.click(screen.getByText('Print'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(downloadWillPdf).toHaveBeenCalledWith(written);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('disables both export actions for an inaccessible will', async () => {
    mockApiGet.mockResolvedValueOnce({ success: false, error: 'Access denied' });
    render(<WillPdfView open onClose={noop} willId="missing" clientName="Lee" />);
    await screen.findByText('Unable to load will data.');
    expect(toast.error).toHaveBeenCalledWith('Failed to load will: Access denied');
    for (const name of ['Print', 'Download PDF']) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    }
  });
});
