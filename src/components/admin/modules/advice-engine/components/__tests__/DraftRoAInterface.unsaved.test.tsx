/**
 * What an adviser typed in the Record of Advice wizard and has not stored yet. A
 * step is stored at "Continue": until then nothing else may take it away.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { act, fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const roaApi = vi.hoisted(() => ({
  getModuleContracts: vi.fn(),
  listDrafts: vi.fn(),
  saveDraft: vi.fn(),
  startConversation: vi.fn(),
  uploadDraftEvidence: vi.fn(),
  validateDraft: vi.fn(),
}));
vi.mock('../../hooks/useClient', () => ({ useClient: () => ({ data: undefined }) }));
vi.mock('../../hooks/useRoAClientContext', () => ({
  useRoAClientContext: () => ({ data: undefined }),
}));
vi.mock('../../api', async (original) => ({ ...(await original<object>()), roaApi }));

import { DraftRoAInterface } from '../DraftRoAInterface';
import { FALLBACK_ROA_MODULE_CONTRACTS } from '../../roaModuleContractFallbacks';
import type { RoADraft, RoAModuleContract } from '../../types';

const [builtIn] = FALLBACK_ROA_MODULE_CONTRACTS;
const cover: RoAModuleContract = {
  ...builtIn,
  id: 'cover',
  title: 'Cover',
  authoringMode: 'form',
  validation: { ...builtIn.validation, requiredFields: ['insurer'], rules: [] },
  formSchema: {
    sections: [
      {
        id: 'policy',
        title: 'Policy',
        fields: [
          { key: 'insurer', label: 'Insurer', type: 'text', required: true, source: 'manual' },
        ],
      },
    ],
  },
  evidence: {
    requirements: [
      {
        id: 'quote',
        label: 'Quote',
        type: 'quote',
        required: false,
        acceptedMimeTypes: ['application/pdf'],
      },
    ],
  },
};

const draftOf = (id: string, name: string): RoADraft => ({
  id,
  status: 'draft',
  version: 1,
  clientId: `client-of-${id}`,
  clientSnapshot: { clientId: `client-of-${id}`, displayName: name } as RoADraft['clientSnapshot'],
  selectedModules: ['cover'],
  moduleData: {},
  createdAt: new Date(0),
  updatedAt: new Date(0),
});
const anna = draftOf('draft-1', 'Anna Made-Up');
const bongani = draftOf('draft-2', 'Bongani Made-Up');

const insurer = () => screen.findByLabelText(/Insurer/) as Promise<HTMLInputElement>;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const question = async () => within(await screen.findByRole('alertdialog'));

async function wizard() {
  const router = createMemoryRouter([
    { path: '/', element: <DraftRoAInterface /> },
    { path: '/clients', element: <p>The client list</p> },
  ]);
  renderWithQueryClient(<RouterProvider router={router} />);
  await screen.findByText('Anna Made-Up');
  return () => act(() => router.navigate('/clients'));
}
const resume = (name: string) => fireEvent.click(screen.getByText(name));

beforeEach(() => {
  vi.clearAllMocks();
  roaApi.getModuleContracts.mockResolvedValue([cover]);
  roaApi.listDrafts.mockResolvedValue([anna, bongani]);
  roaApi.startConversation.mockResolvedValue({ progress: { modules: [], allComplete: false } });
  roaApi.saveDraft.mockImplementation(async (_id: string, draft: RoADraft) => ({
    ...structuredClone(draft),
    version: 2,
  }));
});

describe('answers of a Record of Advice that are not stored yet', () => {
  it('stay when a supporting file is attached', async () => {
    roaApi.uploadDraftEvidence.mockResolvedValue({
      draft: {
        ...structuredClone(anna),
        moduleEvidence: {
          cover: {
            quote: {
              id: 'file-1',
              requirementId: 'quote',
              label: 'Quote',
              type: 'quote',
              fileName: 'offer.pdf',
              uploadedAt: '2026-02-02',
              source: 'adviser-upload',
              mimeType: 'application/pdf',
              sha256: '0123456789abcdef',
            },
          },
        },
      },
    });
    await wizard();
    resume('Anna Made-Up');
    fireEvent.change(await insurer(), { target: { value: 'Made-up Life' } });
    fireEvent.change(screen.getByLabelText('Attach'), {
      target: { files: [new File(['abc'], 'offer.pdf', { type: 'application/pdf' })] },
    });
    expect(await screen.findByText(/offer\.pdf/)).toBeTruthy();
    expect((await insurer()).value).toBe('Made-up Life');
    press('Continue to review');
    await waitFor(() => expect(roaApi.saveDraft).toHaveBeenCalledTimes(1));
    expect(roaApi.saveDraft.mock.calls[0][1].moduleData).toEqual({
      cover: { insurer: 'Made-up Life' },
    });
  });

  it('are stored before the Record of Advice is compiled', async () => {
    let answer = () => {};
    roaApi.saveDraft.mockImplementation(
      (_id: string, draft: RoADraft) =>
        new Promise((resolve) => (answer = () => resolve(structuredClone(draft)))),
    );
    roaApi.validateDraft.mockRejectedValue(new Error('Not now'));
    await wizard();
    resume('Anna Made-Up');
    fireEvent.change(await insurer(), { target: { value: 'Made-up Life' } });
    press('Continue to review');
    fireEvent.click(await screen.findByRole('button', { name: /Validate & Compile/ }));
    await act(async () => {});
    expect(roaApi.saveDraft).toHaveBeenCalledTimes(1);
    expect(roaApi.validateDraft).not.toHaveBeenCalled();
    await act(async () => answer());
    await waitFor(() => expect(roaApi.validateDraft).toHaveBeenCalledWith('draft-1'));
  });

  it('are asked about before the wizard is left, and can be stored then', async () => {
    const leave = await wizard();
    resume('Anna Made-Up');
    fireEvent.change(await insurer(), { target: { value: 'Made-up Life' } });
    await leave();
    fireEvent.click((await question()).getByRole('button', { name: 'Save & Leave' }));
    expect(await screen.findByText('The client list')).toBeTruthy();
    expect(roaApi.saveDraft).toHaveBeenCalledWith(
      'draft-1',
      expect.objectContaining({ moduleData: { cover: { insurer: 'Made-up Life' } } }),
    );
  });

  it('raise no question once they are stored, or when there are none', async () => {
    const leave = await wizard();
    resume('Anna Made-Up');
    await insurer();
    await leave();
    expect(await screen.findByText('The client list')).toBeTruthy();
  });

  it('are still there when the draft is chosen again from the list, and guard another', async () => {
    await wizard();
    resume('Anna Made-Up');
    fireEvent.change(await insurer(), { target: { value: 'Made-up Life' } });
    for (let step = 0; step < 3; step++) press('Back');
    await screen.findByText('Bongani Made-Up');
    resume('Bongani Made-Up');
    fireEvent.click((await question()).getByRole('button', { name: 'Stay on Page' }));
    resume('Anna Made-Up');
    expect((await insurer()).value).toBe('Made-up Life');
  });
});
