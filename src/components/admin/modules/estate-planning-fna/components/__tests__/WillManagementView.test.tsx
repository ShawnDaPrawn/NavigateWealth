import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import {
  createDefaultLivingWillData,
  createDefaultWillData,
  type LivingWillData,
} from '../WillDraftingTypes';
import { WillManagementView } from '../WillManagementView';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const pdf = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api', () => ({ api }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../utils/will-pdf-generator', () => ({ downloadWillPdf: pdf }));
vi.mock('../EstateDocumentsSection', () => ({ EstateDocumentsSection: () => null }));
vi.mock('../WillChatInterface', () => ({ WillChatInterface: () => null }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const base = '/estate-planning-fna/wills/';
const dates = { createdAt: '2025-04-01', updatedAt: '2025-04-02' };
const draft = { ...dates, id: 'd1', type: 'living_will', status: 'draft', version: '1' };
const final = {
  ...draft,
  id: 'f1',
  type: 'last_will',
  status: 'finalized',
  updatedAt: '2025-05-02',
};
const signed = {
  ...final,
  status: 'signed',
  signedAt: '2025-05-04',
  signedDocumentPath: 'signed/f1',
  signedDocumentFileName: 'scan.pdf',
  signedDocumentFileSize: 4096,
};
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const row = () => within(screen.getByRole('row', { name: /Last Will & Testament/ }));
const action = (name: string) => fireEvent.click(row().getByRole('button', { name }));
function show() {
  const onViewWill = vi.fn();
  render(
    <WillManagementView
      clientId="c4"
      clientName="Lee"
      onClose={vi.fn()}
      onViewWill={onViewWill}
      onDraftLivingWill={vi.fn()}
      onDraftLastWill={vi.fn()}
      onResumeDraft={vi.fn()}
    />,
  );
  return onViewWill;
}

it('names who drafted a will, never by their sign-in code', async () => {
  api.get.mockResolvedValueOnce({
    success: true,
    data: [
      { ...final, createdBy: 'code-1', createdByName: 'Lerato Dube' },
      { ...draft, createdBy: 'code-2' },
    ],
  });
  show();
  expect((await screen.findByRole('row', { name: /Finalised/ })).textContent).toContain(
    'Lerato Dube',
  );
  expect(screen.queryByText(/code-/)).toBeNull();
});

it('sorts newest first, filters by type and refreshes only after discarding the selected draft', async () => {
  api.get
    .mockResolvedValueOnce({ success: true, data: [draft, final] })
    .mockResolvedValueOnce({ success: true, data: [final] });
  api.delete
    .mockResolvedValueOnce({ success: false, error: 'Locked' })
    .mockResolvedValueOnce({ success: true });
  show();
  await screen.findByRole('row', { name: /Finalised/ });
  expect(screen.getAllByRole('row')[1].textContent).toContain('Finalised');
  expect(within(screen.getByRole('row', { name: /Living Will/ })).queryByText('Attach')).toBeNull();
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  try {
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Living Will (1)' }), {
      key: 'Enter',
    });
  } finally {
    Element.prototype.scrollIntoView = original;
  }
  expect(screen.queryByRole('row', { name: /Finalised/ })).toBeNull();
  click('Discard');
  click('Cancel');
  expect(api.delete).not.toHaveBeenCalled();
  click('Discard');
  click('Discard Draft');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to discard draft: Locked'));
  expect(api.get).toHaveBeenCalledOnce();
  click('Discard');
  click('Discard Draft');
  fireEvent.click(await screen.findByText('Show All Will Types'));
  expect(api.delete).toHaveBeenLastCalledWith(base + 'd1');
  expect(api.get).toHaveBeenLastCalledWith(base + 'client/c4');
  expect(row().getByText('Finalised')).toBeTruthy();
  expect(screen.queryByText('Draft')).toBeNull();
});

it('retains a failed attachment for retry and prevents an accidental replacement', async () => {
  api.get.mockResolvedValueOnce({ success: true, data: [draft, final] });
  api.post
    .mockResolvedValueOnce({ success: false, error: 'Storage full' })
    .mockResolvedValueOnce({ success: true, data: signed });
  show();
  fireEvent.click(await screen.findByText('Attach'));
  expect(button('Attach Signed Copy').disabled).toBe(true);
  const file = new File([new Uint8Array(4096)], 'scan.pdf', { type: 'application/pdf' });
  const attach = () =>
    fireEvent.change(screen.getByRole('dialog').querySelector('input[type=file]')!, {
      target: { files: [file] },
    });
  attach();
  expect(screen.getByText('4.0 KB')).toBeTruthy();
  click('Remove');
  expect(button('Attach Signed Copy').disabled).toBe(true);
  attach();
  click('Attach Signed Copy');
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('Failed to attach signed document: Storage full'),
  );
  expect(screen.getByText('scan.pdf')).toBeTruthy();
  click('Attach Signed Copy');
  await screen.findByText('Attached');
  expect(api.post).toHaveBeenLastCalledWith(base + 'f1/attach-signed', expect.any(FormData));
  expect(api.post.mock.calls[1][1].get('file')).toBe(file);
  action('Replace');
  expect(screen.getByText(/replace the currently attached file/).textContent).toContain('scan.pdf');
  click('Cancel');
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Draft')).toBeTruthy();
});

it('keeps the signed scan separate from the generated PDF and reverts only that will on removal', async () => {
  const url = 'https://example.test/scan';
  const tab = { close: vi.fn(), location: { replace: vi.fn() } };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  api.get
    .mockResolvedValueOnce({ success: true, data: [draft, signed] })
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ success: true, url })
    .mockResolvedValueOnce({ success: false })
    .mockResolvedValueOnce({ success: true, data: signed });
  api.delete.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({
    success: true,
    data: { status: 'finalized', signedDocumentPath: null },
  });
  const view = show();
  await screen.findByText('Attached');
  action('View');
  expect(view).toHaveBeenCalledWith('f1');
  action('Signed');
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('Failed to download signed document'),
  );
  expect(tab.close).toHaveBeenCalledOnce();
  action('Signed');
  await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(url));
  expect(api.get).toHaveBeenLastCalledWith(base + 'f1/signed-document');
  action('PDF');
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('Failed to download PDF: Will not found'),
  );
  expect(pdf).not.toHaveBeenCalled();
  action('PDF');
  await waitFor(() => expect(pdf).toHaveBeenCalledWith(signed));
  expect(api.get).toHaveBeenLastCalledWith(base + 'f1');
  action('Remove signed copy');
  click('Remove Signed Copy');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to remove signed document'));
  expect(screen.getByText('Attached')).toBeTruthy();
  action('Remove signed copy');
  click('Remove Signed Copy');
  await screen.findByRole('row', { name: /Finalised/ });
  expect(api.delete).toHaveBeenLastCalledWith(base + 'f1/signed-document');
  expect(screen.queryByText('Attached')).toBeNull();
  expect(screen.getByText('Draft')).toBeTruthy();
});

it('never says that a client has no will when the list could not be loaded', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  api.get
    .mockResolvedValueOnce({ success: false, error: 'Access denied' })
    .mockRejectedValueOnce(new Error('Failed to fetch'))
    .mockResolvedValueOnce({ success: true, data: [final] });
  show();
  await screen.findByText('The wills could not be loaded');
  click('Show details');
  screen.getByText('Access denied');
  for (let attempt = 0; attempt < 2; attempt++) {
    await screen.findByText('The wills could not be loaded');
    expect(screen.queryByText('No Wills Drafted')).toBeNull();
    click('Try again');
  }
  await screen.findByRole('row', { name: /Finalised/ });
});

const inWindow = (name: string) =>
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name }));

it('makes a complete draft final after a question, so that a signed copy can be attached', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const empty = createDefaultLivingWillData();
  const answers: LivingWillData = {
    ...empty,
    personalDetails: {
      ...empty.personalDetails,
      fullName: 'Lee',
      idNumber: 'P-1',
      dateOfBirth: '1970-02-01',
      physicalAddress: '1 Main Road',
    },
    lifeSustainingTreatment: {
      ventilator: 'refuse',
      cpr: 'refuse',
      artificialNutrition: 'limited',
      dialysis: 'refuse',
      antibiotics: 'accept',
      additionalInstructions: '',
    },
    healthcareAgents: [
      {
        id: 'a1',
        name: 'Ana',
        idNumber: 'P-2',
        relationship: 'Sister',
        contactDetails: '',
        isPrimary: true,
      },
    ],
  };
  const stored = (data: LivingWillData) => ({ success: true, data: { ...draft, data } });
  api.get
    .mockResolvedValueOnce({ success: true, data: [draft] })
    .mockResolvedValueOnce(
      stored({
        ...answers,
        // "Save & exit" keeps a draft with only a name and a number in it.
        personalDetails: { ...answers.personalDetails, dateOfBirth: '', physicalAddress: ' ' },
        healthcareAgents: [],
        lifeSustainingTreatment: { ...answers.lifeSustainingTreatment, dialysis: '' },
      }),
    )
    .mockResolvedValueOnce(stored(answers))
    .mockResolvedValueOnce(stored(answers))
    .mockResolvedValueOnce(stored(answers))
    .mockResolvedValueOnce({ success: true, data: [{ ...draft, status: 'finalized' }] });
  api.put
    .mockRejectedValueOnce(new Error('No connection'))
    .mockResolvedValueOnce({ success: true });
  show();
  await screen.findByText('Draft');
  // The server refuses a signed copy for a draft.
  expect(screen.queryByText('Attach')).toBeNull();

  click('Finalise');
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('This will is not complete yet', {
      description:
        'Date of birth is required. Physical address is required. ' +
        'At least one healthcare agent is required. Choose what the client wants for: Dialysis',
    }),
  );
  expect(screen.queryByRole('alertdialog')).toBeNull();

  click('Finalise');
  await screen.findByText('Finalise this will?');
  inWindow('Cancel');
  await waitFor(() => expect(button('Finalise').disabled).toBe(false));
  expect(api.put).not.toHaveBeenCalled();

  click('Finalise');
  await screen.findByText('Finalise this will?');
  inWindow('Finalise');
  await waitFor(() =>
    expect(toast.error).toHaveBeenLastCalledWith('The will could not be finalised', {
      description: 'No connection',
    }),
  );
  expect(screen.getByText('Draft')).toBeTruthy();

  click('Finalise');
  await screen.findByText('Finalise this will?');
  inWindow('Finalise');
  await screen.findByText('Attach');
  expect(api.put).toHaveBeenLastCalledWith(base + 'd1/finalize', {});
  expect(screen.queryByRole('button', { name: 'Finalise' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
});

it('names what the form only advises before a will becomes final, and leaves it to the adviser', async () => {
  const will = { ...draft, type: 'last_will' };
  const personalDetails = {
    ...createDefaultWillData().personalDetails,
    fullName: 'Lee',
    idNumber: 'P-1',
    dateOfBirth: '1970-02-01',
    physicalAddress: '1 Main Road',
  };
  const heir = { id: 'h1', name: 'Ana', idNumber: '', relationship: 'Child', percentage: 60 };
  api.get
    .mockResolvedValueOnce({ success: true, data: [will] })
    // A draft of an older form, without a list of executors.
    .mockResolvedValueOnce({
      success: true,
      data: { ...will, data: { personalDetails, beneficiaries: [heir] } },
    })
    .mockResolvedValueOnce({ success: true, data: [{ ...will, status: 'finalized' }] });
  api.put.mockResolvedValueOnce({ success: true });
  show();
  await screen.findByText('Draft');
  click('Finalise');
  await screen.findByText('Finalise this will?');
  expect(screen.getByRole('alertdialog').textContent).toContain(
    'Please check first: At least one executor is recommended. ' +
      'Beneficiary percentages total 60% — should equal 100%.',
  );
  expect(toast.error).not.toHaveBeenCalled();
  inWindow('Finalise');
  await screen.findByText('Attach');
  expect(api.put).toHaveBeenCalledWith(base + 'd1/finalize', {});
});

it('does not offer the form for a will the AI builder wrote, and can still make it final', async () => {
  const written = {
    ...draft,
    type: 'last_will',
    data: { aiGenerated: true, willText: '1. REVOCATION' },
  };
  api.get
    .mockResolvedValueOnce({ success: true, data: [written] })
    .mockResolvedValueOnce({ success: true, data: written })
    .mockResolvedValueOnce({ success: true, data: [{ ...written, status: 'finalized' }] });
  api.put.mockResolvedValueOnce({ success: true });
  show();
  await screen.findByText('Draft');
  expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
  click('Finalise');
  await screen.findByText('Finalise this will?');
  inWindow('Finalise');
  await screen.findByText('Attach');
  expect(api.put).toHaveBeenCalledWith(base + 'd1/finalize', {});
});
