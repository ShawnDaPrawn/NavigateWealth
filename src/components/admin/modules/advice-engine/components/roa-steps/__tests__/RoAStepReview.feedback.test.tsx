/**
 * Record of Advice review, export, finalisation and failure feedback.
 */
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    error: (...a: unknown[]) => toastError(...a),
    success: (...a: unknown[]) => toastSuccess(...a),
  },
}));
vi.mock('../../../hooks/useClient', () => ({
  useClient: (id?: string) => ({
    data:
      id === 'profile'
        ? { first_name: 'Lee', last_name: 'Dube', email: 'lee@example.test' }
        : undefined,
  }),
}));
vi.mock('../ModuleNarrativesEditor', () => ({ ModuleNarrativesEditor: () => null }));

const roaApi = vi.hoisted(() => ({
  validateDraft: vi.fn(),
  compileDraft: vi.fn(),
  generateDraftDocuments: vi.fn(),
  finaliseDraft: vi.fn(),
  downloadGeneratedDocument: vi.fn(),
  cloneDraftFromFinal: vi.fn(),
}));
vi.mock('../../../api', () => ({ roaApi }));

import { RoAStepReview as ReviewStep } from '../RoAStepReview';
import { useNarrativeEdits } from '../useNarrativeEdits';
import { displayText } from '../roaReviewRender';
import type { RoADraft, RoAModule, RoACompiledOutput, RoAGeneratedDocument } from '../../../types';

/** The step as the wizard shows it: the wizard keeps the narratives. */
function RoAStepReview(props: Omit<ComponentProps<typeof ReviewStep>, 'narratives'>) {
  return <ReviewStep {...props} narratives={useNarrativeEdits(props.draft, props.onUpdate)} />;
}

const draft = {
  id: 'draft-1',
  status: 'draft',
  version: 1,
  selectedModules: [],
  moduleData: {},
  clientSnapshot: { displayName: 'Elsa Venter' },
} as unknown as RoADraft;

beforeEach(() => vi.clearAllMocks());

describe('RoAStepReview feedback', () => {
  it('shows an error when Validate & Compile fails', async () => {
    roaApi.validateDraft.mockRejectedValue(new Error('Server unavailable'));
    render(<RoAStepReview draft={draft} onUpdate={vi.fn()} modules={[]} />);
    fireEvent.click(screen.getByRole('button', { name: /Validate & Compile/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Server unavailable'));
    expect(
      (screen.getByRole('button', { name: /Validate & Compile/ }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('confirms a successful compile', async () => {
    roaApi.validateDraft.mockResolvedValue({ draft: {}, validation: { valid: true } });
    roaApi.compileDraft.mockResolvedValue({ draft: {} });
    render(<RoAStepReview draft={draft} onUpdate={vi.fn()} modules={[]} />);
    fireEvent.click(screen.getByRole('button', { name: /Validate & Compile/ }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('RoA validated and compiled'));
  });

  it('says so when validation finds items to fix', async () => {
    roaApi.validateDraft.mockResolvedValue({ draft: {}, validation: { valid: false } });
    render(<RoAStepReview draft={draft} onUpdate={vi.fn()} modules={[]} />);
    fireEvent.click(screen.getByRole('button', { name: /Validate & Compile/ }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'The RoA has items to fix before it can be compiled.',
      ),
    );
    expect(roaApi.compileDraft).not.toHaveBeenCalled();
  });
});

const generatedAt = '2026-03-11T08:00:00Z';
const moduleContractVersions = { cover: 4, legacy: 2 };
const quote = { label: 'Quote', fileName: 'quote.pdf', type: 'quote' };
const recommendation = {
  moduleId: 'cover',
  title: 'Cover review',
  category: 'Protection',
  summary: 'Keep existing cover',
  outputValues: [{ label: 'Premium', value: 'R 600' }],
};
const compiledOutput: RoACompiledOutput = {
  id: 'compilation-1',
  draftId: draft.id,
  version: 1,
  status: 'draft',
  generatedAt,
  documentControl: { moduleContractVersions, moduleContractSchemaVersions: { cover: '1.2' } },
  client: null,
  adviser: null,
  scopeAndPurpose: 'Cover',
  synopsis: 'Review',
  clientProfileSummary: [],
  informationReliedUpon: [],
  needsAndObjectives: [],
  recommendationSummary: [recommendation],
  modules: [
    {
      ...recommendation,
      contractVersion: 4,
      normalizedKey: 'risk_cover',
      disclosures: [],
      sections: [{ id: 'why', title: 'Reason', content: '- Affordable' }],
      evidence: [
        { ...quote, source: 'upload', sha256: '1234567890abcdef' },
        { label: 'Schedule', fileName: 'schedule.pdf', type: 'policy_schedule' },
      ],
    },
  ],
  replacementAnalysis: [],
  feesCostsConflicts: [],
  risksAndDisclosures: [],
  implementationPlan: [],
  acknowledgements: [],
  appendices: [],
  html: '',
  documentSections: [
    { id: 'summary', title: 'Purpose', content: '# Compare cover\n-\n\n- Retain benefits' },
  ],
};
const stored: RoAGeneratedDocument = {
  id: 'doc-1',
  draftId: draft.id,
  compilationId: compiledOutput.id,
  format: 'pdf',
  documentStatus: 'draft',
  fileName: 'draft.pdf',
  contentType: 'application/pdf',
  storagePath: 'draft.pdf',
  sha256: 'abcdef0123456789',
  generatedAt,
  generatedBy: 'staff',
  moduleContractVersions,
};
const downloadable: RoAGeneratedDocument = {
  ...stored,
  id: 'doc-2',
  fileName: 'final.pdf',
  documentStatus: 'final',
  downloadBase64: 'UERG',
  generatedAt: '2026-03-12T12:00:00Z',
};
const conversation: RoAModule = {
  id: 'cover',
  title: 'Cover',
  description: '',
  fields: [],
  disclosures: [],
  compileOrder: [],
};
const form: RoAModule = {
  ...conversation,
  id: 'form',
  title: 'Costs',
  authoringMode: 'form',
  fields: [{ key: 'fee', label: 'Fee', type: 'currency', required: true }],
  evidence: { requirements: [{ id: 'quote', label: 'Quote', type: 'quote', required: true }] },
};
const compiled: RoADraft = {
  ...draft,
  clientId: 'profile',
  selectedModules: ['cover'],
  moduleConversationStatus: { cover: 'complete' },
  compiledOutput,
};
function review(record: RoADraft | null) {
  const update = vi.fn();
  const replace = vi.fn();
  const props = { modules: [form, conversation], onUpdate: update, onDraftReplaced: replace };
  const view = (value: RoADraft | null) => <RoAStepReview {...props} draft={value} />;
  const { rerender } = render(view(record));
  return { update, replace, show: (next: RoADraft) => rerender(view(next)) };
}
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
function confirmReview() {
  for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box);
}
function interceptDownloads() {
  const save = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    save(this.download, this.href);
  });
  return save;
}
afterEach(() => vi.restoreAllMocks());

describe('RoA review readiness', () => {
  it('checks required fields and evidence alongside incomplete conversations and unknown modules', () => {
    const { show } = review(null);
    expect(screen.getByText('No draft available')).toBeTruthy();
    show({ ...draft, clientSnapshot: undefined, selectedModules: ['obsolete', 'cover', 'form'] });
    expect(screen.getAllByText('Unknown Client')).toHaveLength(2);
    expect(screen.getByText('obsolete · unknown module')).toBeTruthy();
    expect(screen.getByText('Cover · conversation not finished')).toBeTruthy();
    expect(screen.getByText('Costs · 2 items missing')).toBeTruthy();
    expect(button('Generate PDF').disabled).toBe(true);
    const withFee: RoADraft = {
      ...draft,
      clientSnapshot: undefined,
      clientId: 'profile',
      selectedModules: ['form'],
      moduleData: { form: { fee: 300 } },
    };
    show(withFee);
    expect(screen.getByText('lee@example.test')).toBeTruthy();
    expect(screen.getAllByText('Lee Dube')).toHaveLength(2);
    expect(screen.getByText('Costs · 1 item missing')).toBeTruthy();
    const evidence = { ...quote, id: 'q', requirementId: 'quote', uploadedAt: generatedAt };
    show({ ...withFee, moduleEvidence: { form: { quote: evidence } } });
    expect(screen.getByText('Ready to Compile')).toBeTruthy();
    expect(screen.getAllByText('Ready')).toHaveLength(3);
    expect(screen.getAllByRole<HTMLButtonElement>('checkbox')[1].disabled).toBe(true);
  });

  it('shows the frozen name, compiled advice, evidence provenance and contract versions', () => {
    review(compiled);
    expect(screen.getAllByText('Elsa Venter')).toHaveLength(2);
    expect(screen.queryByText('Lee Dube')).toBeNull();
    for (const text of [
      'Compare cover',
      'Retain benefits',
      'Affordable',
      'R 600',
      'Quote: quote.pdf',
      'upload | SHA-256 1234567890ab...',
      'source not recorded',
      'Recommendation Summary',
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.queryByText('-')).toBeNull();
    const table = within(screen.getByRole('table'));
    const cells = table.getAllByRole('cell').map((cell) => cell.textContent);
    expect(cells).toEqual(['Cover review', 'cover', '4', '1.2', 'legacy', 'legacy', '2', '—']);
  });

  it('distinguishes unavailable, structured and zero values in review text', () => {
    expect(displayText([null, '', 0, false])).toBe('Not recorded, Not recorded, 0, false');
    expect(JSON.parse(displayText({ fee: 0 }))).toEqual({ fee: 0 });
  });

  it('takes a click on the words of a confirmation', () => {
    review(compiled);
    fireEvent.click(screen.getByText(/I confirm that all information/));
    fireEvent.click(screen.getByText(/I have reviewed the compiled Record/));
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(2);
    expect(button('Finalise').disabled).toBe(false);
  });

  it('requires both confirmations for each draft even after reviewing another compilation', () => {
    const { show } = review(compiled);
    const [accuracy, reviewed] = screen.getAllByRole('checkbox');
    expect(button('Finalise').disabled).toBe(true);
    fireEvent.click(accuracy);
    expect(button('Both Formats').disabled).toBe(true);
    fireEvent.click(reviewed);
    expect(button('Both Formats').disabled).toBe(false);
    show({ ...compiled, id: 'different' });
    expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(2);
    expect(button('Finalise').disabled).toBe(true);
  });
});

describe('RoA files and final versions', () => {
  it.each([
    ['Generate PDF', ['pdf'], 'Document generated'],
    ['Generate DOCX', ['docx'], 'Document generated'],
    ['Both Formats', ['pdf', 'docx'], 'Documents generated'],
  ] as const)('requests only the chosen formats for %s', async (name, formats, message) => {
    const save = interceptDownloads();
    const { update } = review(compiled);
    confirmReview();
    const documents = formats.map((format) =>
      format === 'pdf'
        ? { ...stored, downloadBase64: 'UERG' }
        : {
            ...stored,
            id: 'word',
            format,
            fileName: 'draft.docx',
            contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          },
    );
    const generated = { ...compiled, generatedDocuments: documents };
    roaApi.generateDraftDocuments.mockResolvedValueOnce({ draft: generated, documents });
    fireEvent.click(button(name));
    expect(button('Finalise').disabled).toBe(true);
    await waitFor(() => expect(update).toHaveBeenCalledWith(generated));
    expect(roaApi.generateDraftDocuments).toHaveBeenCalledWith(draft.id, formats);
    expect(toastSuccess).toHaveBeenCalledWith(message);
    expect(save).toHaveBeenCalledTimes(name === 'Generate DOCX' ? 0 : 1);
  });

  it('keeps finalisation retryable after failure and locks all export actions once finalised', async () => {
    const save = interceptDownloads();
    const { update, show } = review(compiled);
    confirmReview();
    const locked = { ...compiled, lockedAt: generatedAt };
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    roaApi.finaliseDraft.mockRejectedValueOnce(new Error('Review changed')).mockResolvedValueOnce({
      draft: locked,
      documents: [stored, downloadable],
    });
    fireEvent.click(button('Finalise'));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Review changed'));
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(button('Finalise'));
    await waitFor(() => expect(update).toHaveBeenCalledWith(locked));
    expect(roaApi.finaliseDraft).toHaveBeenCalledWith(draft.id);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('final.pdf', 'data:application/pdf;base64,UERG');
    show(locked);
    const actions = screen.getAllByRole<HTMLButtonElement>('button', {
      name: /Validate|Finalise|Generate|Both Formats/,
    });
    expect(actions).toHaveLength(5);
    for (const action of actions) {
      expect(action.disabled).toBe(true);
    }
  });

  it('replaces a locked draft only after a successful version request', async () => {
    const { replace, update } = review({ ...compiled, lockedAt: generatedAt });
    const next = { ...draft, id: 'new', version: 2 };
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    roaApi.cloneDraftFromFinal
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ draft: next });
    fireEvent.click(button('Create editable v2'));
    expect(button('Creating editable version').disabled).toBe(true);
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        expect.stringContaining('Could not create an editable version'),
      ),
    );
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(button('Create editable v2'));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(next));
    expect(roaApi.cloneDraftFromFinal).toHaveBeenCalledWith(draft.id);
    expect(update).not.toHaveBeenCalled();
  });

  it('lists newest files first and fetches only files without an inline payload', async () => {
    const save = interceptDownloads();
    const documents = [stored, downloadable];
    review({ ...compiled, generatedDocuments: documents });
    const [latest, older] = screen.getAllByRole('button', { name: 'Download' });
    fireEvent.click(latest);
    expect(save).toHaveBeenCalledWith('final.pdf', 'data:application/pdf;base64,UERG');
    expect(roaApi.downloadGeneratedDocument).not.toHaveBeenCalled();
    roaApi.downloadGeneratedDocument.mockResolvedValueOnce({ ...stored, downloadBase64: 'QQ==' });
    fireEvent.click(older);
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('draft.pdf', 'data:application/pdf;base64,QQ=='),
    );
    expect(roaApi.downloadGeneratedDocument).toHaveBeenCalledWith(stored.id);
    expect(documents[0]).toBe(stored);
  });

  it('reports missing files and fetch failures without starting a download', async () => {
    const save = interceptDownloads();
    review({ ...compiled, generatedDocuments: [stored] });
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    roaApi.downloadGeneratedDocument
      .mockResolvedValueOnce(stored)
      .mockRejectedValueOnce(new Error('Access denied'));
    fireEvent.click(button('Download'));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('This document is no longer available to download.'),
    );
    fireEvent.click(button('Download'));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Access denied'));
    expect(save).not.toHaveBeenCalled();
  });

  it('shows the latest sixteen audit entries in reverse order, with details only when present', () => {
    const auditEvents = Array.from({ length: 17 }, (_, i) => ({
      id: String(i),
      summary: 'Event ' + i,
      action: 'document_created',
      createdAt: generatedAt,
      createdBy: 'staff',
      details: i === 16 ? { file: 'final.pdf' } : undefined,
    }));
    review({ ...compiled, auditEvents });
    const events = screen.getAllByText(/^Event \d+$/);
    expect(events).toHaveLength(16);
    expect(events[0].textContent).toBe('Event 16');
    expect(events[15].textContent).toBe('Event 1');
    expect(screen.getAllByText('document created')).toHaveLength(16);
    fireEvent.click(screen.getByText('Event details'));
    expect(screen.getByText(/"file": "final.pdf"/)).toBeTruthy();
  });
});
