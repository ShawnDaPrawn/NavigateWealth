/** Attaching, opening and removing the documents kept against a requirement. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { EvidenceDocument, SubjectRecord } from '../../../../../../shared/compliance';
import { complianceApi } from '../../api';
import type { ComplianceAccess } from '../../hooks';
import { RequirementsSection } from '../subject/RequirementsSection';
import { checklistRows } from '../subject/requirements';
import { liveConfig, record } from './b2Fixtures';
import { renderScreen } from './b2Harness';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      attachEvidence: vi.fn(),
      evidenceUrl: vi.fn(),
      removeEvidence: vi.fn(),
      updateSubject: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);
const framework = liveConfig().frameworks.individual;

const stored = (over: Partial<EvidenceDocument> = {}): EvidenceDocument => ({
  id: 'd1',
  name: 'Municipal account.pdf',
  contentType: 'application/pdf',
  size: 2 * 1024 * 1024,
  path: 'c1/addr/d1-Municipal_account.pdf',
  uploadedBy: 'Tebogo Sithole',
  uploadedAt: '2026-11-20T09:00:00Z',
  ...over,
});

const withDocument = (): SubjectRecord =>
  record({
    requirements: {
      addr: {
        status: 'done',
        evidence: 'Document on file: Municipal account.pdf',
        recordedBy: 'Tebogo Sithole',
        recordedAt: '2026-11-20',
        documents: [stored()],
      },
    },
  });

const access = (over: Partial<ComplianceAccess> = {}): ComplianceAccess => ({
  canCreate: true,
  canEdit: true,
  canDelete: true,
  canApprove: false,
  ...over,
});

function show(subjectRecord: SubjectRecord, who: ComplianceAccess = access()) {
  return renderScreen(
    <RequirementsSection
      subject={{ kind: 'individual', id: 'c1' }}
      staff={false}
      band="high"
      version="3.2"
      rows={checklistRows(framework, 'high', subjectRecord, null)}
      latest={null}
      ended={false}
      access={who}
      onOpenReport={vi.fn()}
      onOpenRelationship={vi.fn()}
    />,
  );
}

const pdf = (name = 'Bank letter.pdf', size = 1000, type = 'application/pdf') => {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};
const picker = (requirement: RegExp) => screen.getByLabelText(requirement) as HTMLInputElement;
const ADDRESS = /Attach a document: Proof of address/;

let clicked: Array<{ href: string; target: string; rel: string }> = [];

beforeEach(() => {
  vi.clearAllMocks();
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push({ href: this.href, target: this.target, rel: this.rel });
  });
});
afterEach(() => vi.restoreAllMocks());

describe('evidence documents on the checklist', () => {
  it('attaches a file to a requirement and says when that completed it', async () => {
    api.attachEvidence.mockResolvedValue({ record: withDocument(), document: stored() });
    show(record());

    const input = picker(ADDRESS);
    expect(input.accept).toContain('.pdf');
    expect(input.accept).toContain('image/png');
    expect(screen.getAllByText('PDF, JPG or PNG, up to 6 MB.').length).toBeGreaterThan(0);

    const file = pdf();
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByRole('status').textContent).toContain('Uploading Bank letter.pdf');
    await waitFor(() =>
      expect(api.attachEvidence).toHaveBeenCalledWith('c1', 'individual', 'addr', file),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Document attached and the requirement marked done',
      ),
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('opens the picker from the button', () => {
    show(record());
    const open = vi.spyOn(picker(ADDRESS), 'click');
    const row = picker(ADDRESS).closest('li') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Attach a document' }));
    expect(open).toHaveBeenCalled();
  });

  it('refuses the wrong type, a file over 6 MB and an empty file before sending anything', () => {
    show(record());
    fireEvent.change(picker(ADDRESS), {
      target: { files: [pdf('notes.docx', 1000, 'application/msword')] },
    });
    expect(screen.getByRole('alert').textContent).toBe('Choose a PDF, JPG or PNG file.');
    fireEvent.change(picker(ADDRESS), { target: { files: [pdf('big.pdf', 7 * 1024 * 1024)] } });
    expect(screen.getByRole('alert').textContent).toBe('That file is 7.0 MB. The limit is 6 MB.');
    fireEvent.change(picker(ADDRESS), { target: { files: [pdf('empty.pdf', 0)] } });
    expect(screen.getByRole('alert').textContent).toBe('That file is empty.');
    fireEvent.change(picker(ADDRESS), { target: { files: [] } });
    expect(api.attachEvidence).not.toHaveBeenCalled();
  });

  it('shows why an upload failed and lets the person try again', async () => {
    api.attachEvidence.mockRejectedValueOnce(new Error('The file could not be stored. Try again.'));
    api.attachEvidence.mockResolvedValueOnce({ record: record(), document: stored() });
    show(record());
    fireEvent.change(picker(ADDRESS), { target: { files: [pdf()] } });
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The file could not be stored. Try again.',
    );
    fireEvent.change(picker(ADDRESS), { target: { files: [pdf()] } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Document attached'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lists what is attached and opens one in a new tab that cannot reach back', async () => {
    api.evidenceUrl.mockResolvedValue('https://signed.example/c1/addr/d1?token=abc');
    show(withDocument());

    const list = screen.getByRole('list', { name: /Documents for Proof of address/ });
    expect(within(list).getByText('Municipal account.pdf')).toBeDefined();
    expect(
      within(list).getByText(/2\.0 MB · uploaded 20 Nov 2026 by Tebogo Sithole/),
    ).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'View Municipal account.pdf' }));
    await waitFor(() => expect(api.evidenceUrl).toHaveBeenCalledWith('c1', 'addr', 'd1'));
    await waitFor(() =>
      expect(clicked).toEqual([
        {
          href: 'https://signed.example/c1/addr/d1?token=abc',
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      ]),
    );
    // Kept on screen in case the browser blocked the new tab.
    const fallback = await screen.findByRole('link', { name: /Open Municipal account\.pdf/ });
    expect(fallback.getAttribute('href')).toBe('https://signed.example/c1/addr/d1?token=abc');
    expect(fallback.getAttribute('target')).toBe('_blank');
    expect(fallback.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('says when a document could not be opened', async () => {
    api.evidenceUrl.mockRejectedValue(new Error('Document not found'));
    show(withDocument());
    fireEvent.click(screen.getByRole('button', { name: 'View Municipal account.pdf' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Document not found');
    expect(clicked).toEqual([]);
  });

  it('removes a document only after confirming', async () => {
    api.removeEvidence.mockResolvedValue(record());
    show(withDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Remove Municipal account.pdf' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByText(/deleted from storage and from this requirement/),
    ).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.removeEvidence).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Municipal account.pdf' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Remove document',
      }),
    );
    await waitFor(() => expect(api.removeEvidence).toHaveBeenCalledWith('c1', 'addr', 'd1'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Document removed'));
  });

  it('says when a document could not be removed', async () => {
    api.removeEvidence.mockRejectedValue(new Error('The file could not be removed.'));
    show(withDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Remove Municipal account.pdf' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Remove document',
      }),
    );
    expect((await screen.findByRole('alert')).textContent).toBe('The file could not be removed.');
  });

  it('lets someone who can only view open a document, not attach or remove one', () => {
    show(withDocument(), access({ canEdit: false, canCreate: false, canDelete: false }));
    expect(screen.getByRole('button', { name: 'View Municipal account.pdf' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Remove Municipal account.pdf' })).toBeNull();
    expect(screen.queryByLabelText(ADDRESS)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Attach a document' })).toBeNull();
  });

  it('keeps approval evidence for an approver', () => {
    const { unmount } = show(record());
    expect(screen.queryByLabelText(/Attach a document: Senior management approval/)).toBeNull();
    expect(screen.getByLabelText(/Attach a document: Identity verified/)).toBeDefined();
    unmount();
    show(record(), access({ canApprove: true }));
    expect(screen.getByLabelText(/Attach a document: Senior management approval/)).toBeDefined();
  });
});
