/**
 * "View" on any FNA in a client's list. A draft made from a client intake has
 * no calculated results yet; the results views are not built for that (Tax's
 * threw), so the report says so instead of rendering one. The report is a
 * full page with a back link, Export PDF and Publish or Unpublish in its header, and
 * Delete under ⋯ behind a confirmation.
 */
import { describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { ViewPublishedFNADialog } from '../ViewPublishedFNADialog';
import type { FNAConfig, FNAWizardProps } from '../types';
import { resumeIntakeDraft } from '../wizard/intakeHandoff';

vi.mock('sonner', () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));
const exportPdf = vi.hoisted(() => vi.fn());
vi.mock('../../../../shared/pdf/exportComponentToPdf', () => ({ exportComponentToPdf: exportPdf }));

function ResultsView({ fna }: { fna?: { id?: string } }) {
  return <div>Results for {fna?.id}</div>;
}

function open(record: Record<string, unknown>) {
  return render(
    <ViewPublishedFNADialog
      open
      onOpenChange={vi.fn()}
      fnaType="tax"
      fnaTypeName="Tax Planning FNA"
      fnaId={String(record.id)}
      loadFn={async () => record}
      ResultsView={ResultsView as never}
    />,
  );
}

describe('ViewPublishedFNADialog', () => {
  it.each([
    ['results', { results: { total: 1 } }],
    ['calculations', { calculations: { lifeCover: 1 } }],
    ['finalResults', { finalResults: { taxSaving: 1 } }],
  ])('shows the results view when the FNA has %s', async (_field, extra) => {
    open({ id: 'fna-1', status: 'published', ...extra });
    expect(await screen.findByText('Results for fna-1')).toBeTruthy();
  });

  it('says a draft with no results is not calculated yet, instead of rendering results', async () => {
    open({ id: 'intake-1', status: 'draft', results: null, intakeSource: 'client' });
    expect(await screen.findByText('Not calculated yet')).toBeTruthy();
    expect(screen.queryByText(/Results for/)).toBeNull();
  });

  it('is a page: back link, no pop-up, and the report header', async () => {
    const onOpenChange = vi.fn();
    render(
      <ViewPublishedFNADialog
        open
        onOpenChange={onOpenChange}
        fnaType="risk"
        fnaTypeName="Risk Planning FNA"
        fnaId="fna-9"
        backLabel="Risk planning FNAs"
        loadFn={async () => ({
          id: 'fna-9',
          status: 'published',
          version: 3,
          clientName: 'Elsa van Wyk',
          calculations: { life: 1 },
        })}
        unpublishFn={vi.fn()}
        ResultsView={ResultsView as never}
      />,
    );
    expect(await screen.findByText('Results for fna-9')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Risk Planning FNA' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Export PDF/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Unpublish/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Risk planning FNAs/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  describe('giving the FNA to the client, and taking it back', () => {
    const publishFn = vi.fn();
    const unpublishFn = vi.fn();
    const onVisibilityChanged = vi.fn();

    function show(record: Record<string, unknown>) {
      vi.clearAllMocks();
      publishFn.mockResolvedValue({});
      unpublishFn.mockResolvedValue({});
      return render(
        <ViewPublishedFNADialog
          open
          onOpenChange={vi.fn()}
          fnaType="risk"
          fnaTypeName="Risk Planning FNA"
          fnaId="fna-9"
          loadFn={async () => ({ id: 'fna-9', ...record })}
          publishFn={publishFn}
          unpublishFn={unpublishFn}
          onVisibilityChanged={onVisibilityChanged}
          ResultsView={ResultsView as never}
        />,
      );
    }
    const press = async (name: string) =>
      fireEvent.click(await screen.findByRole('button', { name }));
    const answer = async (question: string, name: string) => {
      const asked = await screen.findByRole('alertdialog', { name: question });
      fireEvent.click(within(asked).getByRole('button', { name }));
    };

    it('asks before unpublishing, and can publish the same FNA again', async () => {
      // "…until you publish it again" was the promise, and there was no button for it.
      show({ status: 'published', publishedAt: '2026-11-02T08:00:00.000Z', calculations: {} });

      await press('Unpublish');
      expect(unpublishFn).not.toHaveBeenCalled();
      await answer('Unpublish Risk Planning FNA?', 'Unpublish');
      await waitFor(() => expect(onVisibilityChanged).toHaveBeenCalledTimes(1));
      expect(unpublishFn).toHaveBeenCalledWith('fna-9');

      await press('Publish');
      expect(publishFn).not.toHaveBeenCalled();
      await answer('Publish Risk Planning FNA?', 'Publish');
      await waitFor(() => expect(onVisibilityChanged).toHaveBeenCalledTimes(2));
      expect(publishFn).toHaveBeenCalledWith('fna-9');
      expect(await screen.findByRole('button', { name: 'Unpublish' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    });

    it('leaves it as it was when the answer is no, or the server refuses', async () => {
      show({ status: 'draft', calculations: {} });
      await press('Publish');
      await answer('Publish Risk Planning FNA?', 'Cancel');
      expect(publishFn).not.toHaveBeenCalled();

      publishFn.mockRejectedValueOnce(new Error('offline'));
      await press('Publish');
      await answer('Publish Risk Planning FNA?', 'Publish');
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('Could not publish the Risk Planning FNA'),
      );
      expect(onVisibilityChanged).not.toHaveBeenCalled();
      expect(await screen.findByRole('button', { name: 'Publish' })).toBeTruthy();
    });

    it.each([
      ['a draft that nobody has calculated', { status: 'draft', calculations: null }],
      ['an archived one', { status: 'archived', calculations: {} }],
    ])('does not offer to publish %s', async (_which, record) => {
      show(record);
      await screen.findByRole('button', { name: 'More actions' }).catch(() => undefined);
      await screen.findByText(record.calculations ? 'Results for fna-9' : 'Not calculated yet');
      expect(screen.queryByRole('button', { name: /ublish/ })).toBeNull();
    });
  });

  it('names the exported file after the client whose file is open', async () => {
    // Only a risk analysis stores the name: the others were all saved as "Client".
    render(
      <ViewPublishedFNADialog
        open
        onOpenChange={vi.fn()}
        fnaType="medical"
        fnaTypeName="Medical Needs Analysis"
        fnaId="fna-9"
        loadFn={async () => ({
          id: 'fna-9',
          status: 'published',
          publishedAt: '2026-11-02T08:00:00.000Z',
          version: 3,
          results: {},
        })}
        ResultsView={ResultsView as never}
        resume={{
          config: {} as FNAConfig,
          clientId: 'c1',
          clientName: 'Alex Field',
          onPublished: vi.fn(),
        }}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Export PDF/ }));
    await waitFor(() => expect(exportPdf).toHaveBeenCalled());
    expect(exportPdf.mock.calls[0][1].printTitle).toMatch(
      /^Medical Needs Analysis - Alex Field \(/,
    );
    // The pages say it too: a printed sheet has no file name.
    const paper = render(exportPdf.mock.calls[0][0]).container.textContent;
    expect(paper).toMatch(
      /^Medical Needs AnalysisAlex Field · Published · 02 Nov 2026 · version 3/,
    );
  });

  it('renders nothing while closed', () => {
    const { container } = render(
      <ViewPublishedFNADialog
        open={false}
        onOpenChange={vi.fn()}
        fnaType="risk"
        fnaTypeName="Risk Planning FNA"
      />,
    );
    expect(container.textContent).toBe('');
  });
});

const draft = {
  id: 'draft-1',
  status: 'draft',
  clientId: 'client-1',
  intakeSource: 'client',
  intakeSessionId: 'intake-1',
  updatedAt: '2026-12-01T12:00:00',
  inputs: { annualTaxableIncome: '720000' },
};

function Wizard({ onFNAComplete, onClose, intakePrefill, startAtStep }: FNAWizardProps) {
  return (
    <>
      <div>
        Step {startAtStep}, income {String(intakePrefill?.employmentIncome)}
      </div>
      <button onClick={onClose}>Leave</button>
      <button
        onClick={() => {
          onFNAComplete?.('new-1');
          onClose();
        }}
      >
        Publish
      </button>
    </>
  );
}

function openDraft(deleteFNA = vi.fn()) {
  const onOpenChange = vi.fn();
  const onPublished = vi.fn();
  const config = { type: 'tax', Wizard, deleteFNA } as unknown as FNAConfig;
  const view = render(
    <ViewPublishedFNADialog
      open
      onOpenChange={onOpenChange}
      fnaType="tax"
      fnaTypeName="Tax Planning FNA"
      fnaId={draft.id}
      loadFn={async () => draft}
      resume={{ config, clientId: draft.clientId, clientName: 'Alex Field', onPublished }}
    />,
  );
  return { ...view, deleteFNA, onOpenChange, onPublished };
}

describe('Resume an accepted intake', () => {
  it('reviews the original answers from Step 1 and leaves them intact on cancel', async () => {
    const { deleteFNA, onOpenChange, onPublished } = openDraft();
    expect(await screen.findByText(/Alex Field · Draft · 01 Dec 2026/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Resume draft' }));
    expect(screen.getByText('Step 1, income 720000')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onPublished).not.toHaveBeenCalled();
    expect(deleteFNA).not.toHaveBeenCalled();
  });

  it('warns if a published FNA might still have a resumable draft', async () => {
    const { onOpenChange, onPublished } = openDraft(
      vi.fn().mockRejectedValue(new Error('offline')),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Resume draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onPublished).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/published.*draft/i));
  });

  it('waits for cleanup before the wizard closes and the list reloads', async () => {
    let finish!: () => void;
    const cleanup = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { deleteFNA, onOpenChange, onPublished } = openDraft(vi.fn(() => cleanup));
    fireEvent.click(await screen.findByRole('button', { name: 'Resume draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(deleteFNA).toHaveBeenCalledWith(draft.id, draft.clientId);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onPublished).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onPublished.mock.calls[0][0]).toBe('new-1');
  });

  it.each(['risk', 'medical', 'retirement', 'investment', 'estate', 'tax'] as const)(
    'restores %s from the intake factory record',
    (domain) => {
      const answers = domain === 'investment' ? { goals: [] } : { currentAge: 42 };
      const record =
        domain === 'risk'
          ? { ...draft, inputs: undefined, inputData: answers }
          : { ...draft, inputs: answers };
      expect(resumeIntakeDraft(record, domain, draft.id, draft.clientId)?.inputs).toEqual(answers);
    },
  );

  it.each([
    { clientId: 'other' },
    { id: 'other' },
    { status: 'published' },
    { status: 'archived' },
    { intakeSource: 'adviser' },
    { intakeSessionId: undefined },
    { inputs: [] },
    { inputs: {} },
    { results: {} },
    { calculations: {} },
    { finalResults: {} },
  ])('refuses mismatched or ineligible records %j', (change) => {
    expect(resumeIntakeDraft({ ...draft, ...change }, 'tax', draft.id, draft.clientId)).toBeNull();
  });
});
