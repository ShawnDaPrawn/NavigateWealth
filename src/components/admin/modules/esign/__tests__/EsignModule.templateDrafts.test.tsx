/**
 * EsignModule — the draft that is made from a template.
 *
 * The server can refuse to store the template's fields or the recipients. The
 * wizard went on as if it had: "Save as draft" announced a draft that opened
 * without a field. "Edit template" lost them without any refusal, because it
 * read the wizard's data of the render before.
 */
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { toast } from 'sonner';
import type { EsignTemplateRecord } from '../types';

const template = vi.hoisted(
  () =>
    ({
      id: 'tpl-1',
      name: 'Mandate',
      signingMode: 'sequential',
      defaultMessage: 'Please sign.',
      defaultExpiryDays: 14,
      recipients: [
        { name: 'Client', email: '', order: 1, otpRequired: false },
        { name: 'Adviser', email: '', order: 2, otpRequired: true },
      ],
      documents: [{ documentId: 'tpl-doc', order: 0, displayName: 'Mandate.pdf' }],
      fields: [
        {
          key: 'f1',
          type: 'signature',
          page: 1,
          x: 10,
          y: 20,
          width: 30,
          height: 40,
          required: true,
          recipientIndex: 1,
          documentId: 'tpl-doc',
        },
      ],
      version: 3,
      usageCount: 0,
      createdBy: 'staff',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    }) as unknown as EsignTemplateRecord,
);

const io = vi.hoisted(() => ({
  saveFields: vi.fn(),
  deleteEnvelope: vi.fn(),
  saveDraftSigners: vi.fn(),
  updateDraftSettings: vi.fn(),
  materialiseTemplateDraft: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('../hooks/useEnvelopeActions', () => ({ useEnvelopeActions: () => io }));
vi.mock('../api', () => ({ esignApi: io }));
vi.mock('../../personnel/hooks/usePermissions', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => true, can: () => true, isLoading: false }),
}));
vi.mock('../components/EsignDashboard', () => ({
  EsignDashboard: (
    props: Record<'onUseTemplate' | 'onConfigureTemplate', (t: unknown) => void>,
  ) => (
    <div data-testid="dashboard">
      <button onClick={() => props.onUseTemplate(template)}>Use template</button>
      <button onClick={() => props.onConfigureTemplate(template)}>Edit template</button>
    </div>
  ),
}));
vi.mock('../components/RecipientsManager', () => ({
  RecipientsManager: () => <div data-testid="recipients" />,
}));
vi.mock('../components/PrepareFormStudio', () => ({
  PrepareFormStudio: (props: { signers: unknown[]; envelope: { fields?: unknown[] } }) => (
    <output data-testid="studio">
      {JSON.stringify({ signers: props.signers, fields: props.envelope.fields })}
    </output>
  ),
}));

import { EsignModule } from '../EsignModule';
import { esignKeys } from '../hooks/useEnvelopesQuery';

const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));

async function start(button: 'Use template' | 'Edit template') {
  const { queryClient } = renderWithQueryClient(
    <MemoryRouter>
      <EsignModule />
    </MemoryRouter>,
  );
  // The list as the dashboard kept it, and whether it is read again.
  const list = esignKeys.allEnvelopes();
  queryClient.setQueryData(list, []);
  await press(button);
  return { listIsOld: () => queryClient.getQueryState(list)?.isInvalidated };
}

const studio = async () =>
  JSON.parse((await screen.findByTestId('studio')).textContent ?? '') as {
    signers: Array<{ recipientKey: string }>;
    fields: Array<{ signer_id: string }>;
  };

const NOT_STORED = "The template's fields could not be saved. Please try again.";

beforeEach(() => {
  vi.clearAllMocks();
  for (const call of Object.values(io)) call.mockResolvedValue(true);
  io.materialiseTemplateDraft.mockResolvedValue({
    envelope: { id: 'env-1', status: 'draft', title: 'Mandate', document: { id: 'doc-1' } },
    documentMap: { 'tpl-doc': 'doc-1' },
  });
});

describe('a draft made from a template', () => {
  it('is saved with its fields, or not called saved', async () => {
    io.saveFields.mockResolvedValueOnce(false);
    const { listIsOld } = await start('Use template');
    await screen.findByTestId('recipients');
    await press(/exit/i);
    await press(/save as draft/i);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(NOT_STORED));
    expect(toast.success).not.toHaveBeenCalled();

    // The next try stores what was refused, on the draft that is there.
    await press(/save as draft/i);
    await screen.findByTestId('dashboard');
    expect(listIsOld()).toBe(true);
    expect(io.materialiseTemplateDraft).toHaveBeenCalledTimes(1);
    const [refused, stored] = io.saveFields.mock.calls;
    expect(refused[1]).toHaveLength(1);
    expect(stored).toEqual(refused);
  });

  it('keeps its fields when only the recipients are refused', async () => {
    io.saveDraftSigners.mockRejectedValueOnce(new Error('network died'));
    await start('Use template');
    await press(/exit/i);
    await press(/save as draft/i);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('network died'));
    expect(io.saveFields).toHaveBeenCalledTimes(1);

    await press(/save as draft/i);
    await screen.findByTestId('dashboard');
    expect(io.saveDraftSigners).toHaveBeenCalledTimes(2);
  });

  it('opens in the studio once its fields and the changes are stored', async () => {
    io.saveFields.mockResolvedValueOnce(false);
    await start('Use template');
    await screen.findByTestId('recipients');
    await press(/next: prepare/i);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(NOT_STORED));

    io.updateDraftSettings.mockRejectedValueOnce(new Error('network died'));
    await press(/next: prepare/i);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('studio')).toBeNull();

    await press(/next: prepare/i);
    const shown = await studio();
    expect(shown.fields).toEqual([
      expect.objectContaining({ signer_id: shown.signers[1].recipientKey, document_id: 'doc-1' }),
    ]);
    expect(io.saveFields).toHaveBeenCalledTimes(2);
  });
});

describe('a saved template opened for editing', () => {
  it('has its recipients, fields, message and expiry', async () => {
    await start('Edit template');
    const { signers, fields } = await studio();
    expect(io.materialiseTemplateDraft).toHaveBeenCalledWith({
      templateId: 'tpl-1',
      title: 'Mandate',
      message: 'Please sign.',
      expiryDays: 14,
    });
    expect(fields).toEqual([expect.objectContaining({ signer_id: signers[1].recipientKey })]);
    expect(io.saveFields).toHaveBeenCalledWith('env-1', fields);
    expect(io.saveDraftSigners).toHaveBeenCalledWith('env-1', [
      expect.objectContaining({ recipientKey: signers[0].recipientKey }),
      expect.objectContaining({ recipientKey: signers[1].recipientKey }),
    ]);
  });

  it('does not open half, and leaves no draft behind', async () => {
    // Saving it without the recipients would take them out of the template.
    io.saveDraftSigners.mockRejectedValueOnce(new Error('network died'));
    await start('Edit template');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('network died'));
    expect(io.deleteEnvelope).toHaveBeenCalledWith('env-1');
    expect(screen.queryByTestId('studio')).toBeNull();
    expect(screen.getByTestId('dashboard')).toBeTruthy();
  });
});
