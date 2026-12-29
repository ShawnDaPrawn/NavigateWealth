import { describe, it, vi, expect, expectTypeOf } from 'vitest';
import {
  cleanup,
  fireEvent,
  renderWithQueryClient,
  screen,
  takeKeyboardFrom,
  waitFor,
} from '@/test/utils';
import { MemoryRouter } from 'react-router';
import { DataRouter } from '@/test/DataRouter';
import { AdviceEngineModule } from '../../AdviceEngineModule';
import { RoAStepModuleConversation } from '../roa-steps/RoAStepModuleConversation';
import { ModuleNarrativesEditor } from '../roa-steps/ModuleNarrativesEditor';
import { useNarrativeEdits } from '../roa-steps/useNarrativeEdits';
import { RoAStepClient } from '../roa-steps/RoAStepClient';
import { NewClientForm } from '../roa-steps/NewClientForm';
import { ClientSelector } from '../ClientSelector';
import { EMPTY_CONTRACT } from '../roaContractHelpers';
import { moduleContractToRuntimeModule } from '../../roaModuleRuntime';
import * as publicTypes from '../../types';

const service = vi.hoisted(() => ({
  roaApi: {
    getModuleContracts: vi.fn(),
    getModuleContractSchemaFormat: vi.fn().mockResolvedValue(null),
    getModuleConversation: vi.fn(),
    sendModuleMessage: vi.fn(),
    saveModuleNarrative: vi.fn(),
  },
  aiIntelligenceApi: { searchClients: vi.fn() },
  adviceEngineApi: { personnel: { getPersonnel: vi.fn().mockResolvedValue([]) } },
}));
vi.mock('../../api', () => service);
vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'super_admin' } }),
}));
const moduleId = 'income-needs';
const contract = { ...EMPTY_CONTRACT, id: moduleId, title: 'Income needs' };
const runtime = moduleContractToRuntimeModule(contract);
const draft: publicTypes.RoADraft = {
  id: 'draft1',
  status: 'draft',
  selectedModules: [moduleId],
  moduleData: {},
  version: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
};
function change(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}
async function tab(name: string) {
  fireEvent.mouseDown(await screen.findByRole('tab', { name }), { button: 0 });
}
function openContracts(mode: 'form' | 'conversation') {
  service.roaApi.getModuleContracts.mockResolvedValue([{ ...contract, authoringMode: mode }]);
  renderWithQueryClient(
    <DataRouter initialEntries={['/?tab=roa-contracts&contract=income-needs']}>
      <AdviceEngineModule />
    </DataRouter>,
  );
}

describe('record of advice contract editor', () => {
  it('keeps drafts and conversations available through a type-only public entry point', () => {
    expectTypeOf<publicTypes.RoADraft['moduleNarratives']>().toEqualTypeOf<
      Record<string, publicTypes.RoAModuleNarrative> | undefined
    >();
    expectTypeOf<
      ReturnType<typeof moduleContractToRuntimeModule>
    >().toEqualTypeOf<publicTypes.RoAModule>();
    expect(Object.keys(publicTypes)).toEqual([]);
  });
  it('previews a newly added field and keeps evidence details across tab changes', async () => {
    openContracts('form');
    await tab('Fields');
    fireEvent.click(screen.getByRole('button', { name: 'Field' }));
    change(screen.getByDisplayValue('New Field'), 'Target salary');
    await tab('Evidence');
    fireEvent.click(screen.getByRole('button', { name: 'Evidence' }));
    change(screen.getByDisplayValue('New Evidence'), 'Payslip');
    await tab('Preview');
    expect(screen.getByText('Target salary')).toBeTruthy();
    expect(screen.getByText('Rationale')).toBeTruthy();
    await tab('Evidence');
    expect(screen.getByDisplayValue('Payslip')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Conversation' })).toBeNull();
  });
  it('preserves the interview prompt, renders a client token, and normalises disclosure lines', async () => {
    openContracts('conversation');
    await tab('Conversation');
    change(screen.getByLabelText('Opening Message'), 'How much income do you need?');
    await tab('Document');
    const template = screen.getByPlaceholderText(/Use safe tokens/) as HTMLTextAreaElement;
    change(template, 'Prepared for NAME');
    template.setSelectionRange(13, 17);
    fireEvent.click(screen.getByRole('button', { name: 'Client name' }));
    expect(template.value).toBe('Prepared for {{client.displayName}}');
    expect(screen.getByText('Prepared for Jane Client')).toBeTruthy();
    await tab('Disclosures');
    const disclosure = screen
      .getAllByRole('textbox')
      .find((element) => element.tagName === 'TEXTAREA' && !(element as HTMLTextAreaElement).value);
    expect(disclosure).toBeDefined();
    change(disclosure!, ' Costs  \n\n Risks ');
    expect((disclosure as HTMLTextAreaElement).value).toBe('Costs\nRisks');
    await tab('Conversation');
    expect(screen.getByDisplayValue('How much income do you need?')).toBeTruthy();
  });
});

describe('client and module capture', () => {
  it('switches from client search to new client entry without retaining an existing id', async () => {
    const client = {
      user_id: 'c4',
      first_name: 'Chris',
      last_name: 'Example',
      email: 'chris@example.test',
    };
    service.aiIntelligenceApi.searchClients.mockResolvedValue({ clients: [client], totalCount: 1 });
    const onUpdate = vi.fn();
    const view = renderWithQueryClient(
      <MemoryRouter>
        <RoAStepClient draft={draft} onUpdate={onUpdate} />
      </MemoryRouter>,
    );
    change(screen.getByPlaceholderText(/Start typing/), 'Chris');
    fireEvent.click(await screen.findByText(client.email));
    expect(onUpdate).toHaveBeenCalledWith({ clientId: 'c4', clientData: undefined });
    await tab('Create new client');
    const email = screen.getByPlaceholderText('john.smith@email.com');
    change(email, 'broken');
    fireEvent.blur(email);
    expect(screen.getByText('Enter an email address like name@example.com')).toBeTruthy();
    change(email, 'new@example.test');
    expect(onUpdate).toHaveBeenLastCalledWith({
      clientId: undefined,
      clientData: expect.objectContaining({ email: 'new@example.test' }),
    });
    view.unmount();
  });
  it('says that a search failed, never that no client matches, and searches again', async () => {
    service.aiIntelligenceApi.searchClients
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValue({ clients: [], totalCount: 0 });
    renderWithQueryClient(
      <MemoryRouter>
        <RoAStepClient draft={draft} onUpdate={vi.fn()} />
      </MemoryRouter>,
    );
    change(screen.getByPlaceholderText(/Start typing/), 'Chris');
    expect((await screen.findByRole('alert')).textContent).toContain('could not be searched');
    expect(screen.queryByText(/No clients found/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(/No clients found/);
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('says that the advisers did not load beside the field that needs one', async () => {
    service.adviceEngineApi.personnel.getPersonnel.mockRejectedValueOnce(new Error('Offline'));
    renderWithQueryClient(<NewClientForm onDataChange={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('advisers could not be');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
  it('says so in the client picker of the chat as well', () => {
    const retry = vi.fn();
    renderWithQueryClient(
      <ClientSelector
        searchTerm="Chris"
        onSearchChange={vi.fn()}
        results={[]}
        searchFailed
        onRetrySearch={retry}
        selectedClient={null}
        onSelectClient={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('combobox'));
    expect(screen.getByRole('alert').textContent).toContain("Couldn't search the clients");
    expect(screen.queryByText('No clients found')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it('stores raw values and normalized output together for a form-based contract', () => {
    const onUpdate = vi.fn();
    renderWithQueryClient(
      <RoAStepModuleConversation
        draft={draft}
        onUpdate={onUpdate}
        modules={[{ ...runtime, authoringMode: 'form' }]}
      />,
    );
    change(screen.getByRole('textbox'), 'Preserve emergency savings');
    const data = { rationale: 'Preserve emergency savings' };
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        moduleData: { [moduleId]: data },
        moduleOutputs: { [moduleId]: expect.objectContaining({ sourceData: data }) },
      }),
    );
  });
  it('rolls back rejected messages, retains the text for retry, then accepts server completion', async () => {
    const { getModuleConversation, sendModuleMessage } = service.roaApi;
    getModuleConversation.mockResolvedValue({ conversation: { status: 'pending', messages: [] } });
    sendModuleMessage.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({
      conversation: {
        status: 'complete',
        messages: [{ id: 'reply', role: 'assistant', content: 'Needs captured' }],
      },
    });
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    try {
      const onUpdate = vi.fn();
      renderWithQueryClient(
        <RoAStepModuleConversation
          draft={draft}
          modules={[{ ...runtime, authoringMode: 'conversation' }]}
          onUpdate={onUpdate}
        />,
      );
      const composer = screen.getByPlaceholderText(/Type your message/) as HTMLTextAreaElement;
      await waitFor(() => expect(composer.disabled).toBe(false));
      change(composer, 'Cover mortgage');
      const send = screen.getByRole('button', { name: 'Send' });
      fireEvent.click(send);
      await waitFor(() => expect(composer.value).toBe('Cover mortgage'));
      expect(sendModuleMessage).toHaveBeenCalledWith('draft1', moduleId, 'Cover mortgage');
      expect(screen.queryByText('Cover mortgage', { selector: 'div' })).toBeNull();
      await waitFor(() => expect(send.hasAttribute('disabled')).toBe(false));
      composer.focus();
      fireEvent.click(send);
      const { focus, restore } = takeKeyboardFrom(composer);
      expect(await screen.findByText('Needs captured')).toBeTruthy();
      await waitFor(() => expect(focus).toHaveBeenCalledOnce());
      restore();
      await waitFor(() =>
        expect(onUpdate.mock.lastCall?.[0](draft)).toEqual({
          moduleConversationStatus: { [moduleId]: 'complete' },
        }),
      );
      expect(composer.value).toBe('');
    } finally {
      cleanup();
      HTMLElement.prototype.scrollIntoView = original;
    }
  });
  it('only saves changed narrative text and honours the draft lock', async () => {
    const narrative = {
      moduleId,
      generatedAt: '2026-02-02',
      sections: [{ id: 's1', title: 'Need', markdown: 'Initial advice' }],
    };
    const next = {
      ...narrative,
      sections: [{ ...narrative.sections[0], markdown: 'Revised advice' }],
    };
    service.roaApi.saveModuleNarrative.mockResolvedValue({ narrative: next });
    const record = { ...draft, moduleNarratives: { [moduleId]: narrative } };
    const onUpdate = vi.fn();
    function Editor({ locked = false }) {
      const edits = useNarrativeEdits(record, onUpdate);
      return (
        <ModuleNarrativesEditor
          draft={record}
          edits={edits}
          disabled={locked}
          modules={[runtime]}
        />
      );
    }
    const view = renderWithQueryClient(<Editor />);
    const text = screen.getByDisplayValue('Initial advice') as HTMLTextAreaElement;
    fireEvent.blur(text);
    expect(service.roaApi.saveModuleNarrative).not.toHaveBeenCalled();
    change(text, 'Revised advice');
    fireEvent.blur(text);
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    const [[update]] = onUpdate.mock.calls;
    expect(update(record)).toEqual({ moduleNarratives: { [moduleId]: next } });
    expect(update({ ...record, id: 'another draft' })).toEqual({});
    expect(service.roaApi.saveModuleNarrative).toHaveBeenCalledWith('draft1', moduleId, [
      { id: 's1', markdown: 'Revised advice' },
    ]);
    view.rerender(<Editor locked />);
    expect(text.disabled).toBe(true);
  });
});
