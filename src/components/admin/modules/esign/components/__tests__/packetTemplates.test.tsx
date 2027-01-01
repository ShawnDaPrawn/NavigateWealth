import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PacketsDialog } from '../PacketsDialog';
import { TemplateLibrary } from '../TemplateLibrary';

const esignApi = vi.hoisted(() => ({
  listTemplates: vi.fn(),
  listPackets: vi.fn(),
  listPacketRuns: vi.fn(),
  createPacket: vi.fn(),
  deletePacket: vi.fn(),
  startPacketRun: vi.fn(),
  cancelPacketRun: vi.fn(),
  uploadStandaloneDocument: vi.fn(),
  useTemplate: vi.fn(),
  createTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('../../api', () => ({ esignApi }));

const recipient = { name: 'Lee', email: 'lee@example.test', role: 'Client', order: 1 };
const mandate = {
  id: 'mandate',
  name: 'Mandate',
  version: 5,
  category: 'Investment',
  description: 'Client permission',
  signingMode: 'sequential',
  createdAt: '2026-04-15',
  usageCount: 3,
  documents: [{ id: 'doc', name: 'mandate.pdf' }],
  recipients: [recipient],
  fields: [{ id: 'field', type: 'signature', page: 1, signerIndex: 0 }],
};
const consent = {
  id: 'consent',
  name: 'Consent',
  signingMode: 'parallel',
  category: 'Legacy',
  createdAt: '2026-05-20',
  recipients: [],
  fields: [],
};
const packet = {
  id: 'pack-1',
  name: 'Welcome series',
  description: 'First contact',
  steps: [
    { templateId: 'mandate', templateVersion: 5 },
    { templateId: 'consent', templateVersion: 1 },
  ],
};
function run(status: string, stepStatuses: string[], packetId = packet.id) {
  return {
    id: 'run-' + status,
    packet_id: packetId,
    status,
    created_at: '2026-04-30',
    recipients: [recipient],
    steps: stepStatuses.map((value, step_index) => ({ step_index, status: value })),
  };
}

beforeAll(() => {
  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  return () => {
    Element.prototype.scrollIntoView = scroll;
  };
});
beforeEach(() => {
  vi.resetAllMocks();
  esignApi.listTemplates.mockResolvedValue({ templates: [mandate, consent] });
  esignApi.listPackets.mockResolvedValue({ packets: [packet] });
  esignApi.listPacketRuns.mockResolvedValue({ runs: [] });
});

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
function change(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}
async function select(name: RegExp) {
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}
async function menu(trigger: HTMLElement, name: RegExp) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('menuitem', { name }));
}
async function library() {
  const onCompleted = vi.fn();
  const view = render(
    <PacketsDialog open inline onOpenChange={vi.fn()} onCompleted={onCompleted} />,
  );
  await screen.findByText(packet.name);
  return { onCompleted, ...view };
}

describe('packet authoring and delivery', () => {
  it('requires a name and steps, then saves their revised order with pinned template versions', async () => {
    await library();
    tab('Author');
    click('Save packet');
    expect(toast.error).toHaveBeenCalledWith('Give the packet a name.');
    change(screen.getByPlaceholderText('Onboarding chain'), '  Welcome  ');
    change(screen.getByPlaceholderText(/Engagement/), '  Annual check  ');
    click('Save packet');
    expect(toast.error).toHaveBeenCalledWith('Add at least one template step.');
    expect(esignApi.createPacket).not.toHaveBeenCalled();

    await select(/Mandate/);
    await select(/Consent/);
    await select(/Mandate/);
    const controls = (step: number) =>
      within(screen.getByText('Step ' + step).parentElement!).getAllByRole('button');
    const [up, down] = controls(1);
    expect(up.hasAttribute('disabled')).toBe(true);
    fireEvent.click(down);
    expect(screen.getByText('Step 1').parentElement?.textContent).toContain('Consent');
    fireEvent.click(controls(3)[2]);
    expect(screen.queryByText('Step 3')).toBeNull();

    esignApi.createPacket.mockRejectedValueOnce(new Error('Name taken')).mockResolvedValueOnce({});
    click('Save packet');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Name taken'));
    expect(screen.getByPlaceholderText<HTMLInputElement>('Onboarding chain').value).toBe(
      '  Welcome  ',
    );
    change(screen.getByPlaceholderText('Onboarding chain'), '  Renewal  ');
    click('Save packet');
    await screen.findByText(packet.name);
    expect(esignApi.createPacket).toHaveBeenLastCalledWith({
      name: 'Renewal',
      description: 'Annual check',
      steps: [
        { templateId: 'consent', templateVersion: 1, label: 'Consent' },
        { templateId: 'mandate', templateVersion: 5, label: 'Mandate' },
      ],
    });
    tab('Author');
    expect(screen.queryByText('Step 1')).toBeNull();
    expect(screen.getByPlaceholderText<HTMLInputElement>('Onboarding chain').value).toBe('');
  });

  it('requires confirmation to delete a packet and refreshes the library', async () => {
    await library();
    click(`Delete ${packet.name}`);
    expect(screen.getByText('Active runs will keep going.')).toBeTruthy();
    click('Cancel');
    expect(esignApi.deletePacket).not.toHaveBeenCalled();
    esignApi.listPackets.mockResolvedValueOnce({ packets: [] });
    click(`Delete ${packet.name}`);
    click('Delete packet');
    expect(await screen.findByText(/No packets yet/)).toBeTruthy();
    expect(esignApi.deletePacket).toHaveBeenCalledWith(packet.id);
  });

  it('preserves step order and numbers only recipients with emails after editing', async () => {
    const { onCompleted, container } = await library();
    click('Start');
    const inputs = container.querySelectorAll('input[type=file]');
    const files = packet.steps.map(
      (s) => new File(['%PDF'], s.templateId + '.pdf', { type: 'application/pdf' }),
    );
    fireEvent.change(inputs[1], { target: { files: [files[1]] } });
    click('Start chain');
    expect(toast.error).toHaveBeenCalledWith('Upload a PDF for every step.');
    fireEvent.change(inputs[0], { target: { files: [files[0]] } });
    click('Start chain');
    expect(toast.error).toHaveBeenCalledWith('Add at least one recipient.');
    expect(esignApi.uploadStandaloneDocument).not.toHaveBeenCalled();

    change(screen.getByPlaceholderText('Name'), ' Lee ');
    change(screen.getByPlaceholderText('email@example.com'), ' lee@example.test ');
    change(screen.getByPlaceholderText('Role'), ' Client ');
    change(screen.getByDisplayValue('30'), '14');
    change(screen.getByPlaceholderText(/Sent with/), ' Review these ');
    click('Add recipient');
    click('Add recipient');
    const emails = screen.getAllByPlaceholderText('email@example.com');
    change(emails[2], 'witness@example.test');
    fireEvent.click(within(emails[1].parentElement!).getByRole('button'));
    click('Add recipient');
    esignApi.uploadStandaloneDocument
      .mockResolvedValueOnce({ documentId: 'doc-1' })
      .mockResolvedValueOnce({ documentId: 'doc-2' });
    esignApi.startPacketRun.mockResolvedValue({ firstEnvelopeId: 'envelope-001' });
    esignApi.listPacketRuns.mockResolvedValue({ runs: [run('running', ['sent', 'pending'])] });
    click('Start chain');
    expect(button('Starting').disabled).toBe(true);
    expect(await screen.findByText('Step 1: sent')).toBeTruthy();
    expect(esignApi.uploadStandaloneDocument.mock.calls).toEqual([[files[0]], [files[1]]]);
    expect(esignApi.startPacketRun).toHaveBeenCalledWith({
      packetId: packet.id,
      expiryDays: 14,
      message: 'Review these',
      documentIdsByStep: ['doc-1', 'doc-2'],
      recipients: [
        recipient,
        { name: '', role: 'Signer', email: 'witness@example.test', order: 2 },
      ],
    });
    expect(onCompleted).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('envelope…'));
  });

  it('keeps a failed upload retryable and surfaces a first-step warning after retry', async () => {
    esignApi.listPackets.mockResolvedValue({
      packets: [{ ...packet, steps: [{ templateId: 'missing', templateVersion: 3 }] }],
    });
    const { onCompleted, container } = await library();
    click('Start');
    expect(screen.getByText('missing')).toBeTruthy();
    const file = new File(['%PDF'], 'proof.pdf', { type: 'application/pdf' });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
    change(screen.getByPlaceholderText('email@example.com'), recipient.email);
    esignApi.uploadStandaloneDocument
      .mockRejectedValueOnce(new Error('Quota exceeded'))
      .mockResolvedValueOnce({ documentId: 'doc' });
    click('Start chain');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Quota exceeded'));
    expect(onCompleted).not.toHaveBeenCalled();
    expect(esignApi.startPacketRun).not.toHaveBeenCalled();
    esignApi.startPacketRun.mockResolvedValueOnce({ warning: 'Template removed' });
    click('Start chain');
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith('Run started but step 1 failed: Template removed'),
    );
    expect(esignApi.startPacketRun).toHaveBeenCalledWith(
      expect.objectContaining({ documentIdsByStep: ['doc'], expiryDays: 30, message: undefined }),
    );
    expect(onCompleted).toHaveBeenCalledOnce();
  });

  it('only offers cancellation for active runs and keeps the run on a declined confirmation', async () => {
    const history = [
      run('failed', ['failed', 'skipped'], 'archived-packet'),
      run('completed', ['completed', 'completed']),
      run('cancelled', ['sent', 'skipped']),
    ];
    esignApi.listPacketRuns
      .mockResolvedValueOnce({ runs: [...history, run('running', ['completed', 'sent'])] })
      .mockResolvedValue({ runs: history });
    await library();
    tab('Runs');
    expect(screen.getByText('archived')).toBeTruthy();
    expect(screen.getByText('Step 1: failed')).toBeTruthy();
    expect(screen.getByText('Step 2: sent')).toBeTruthy();
    click('Cancel run');
    click('Keep running');
    expect(esignApi.cancelPacketRun).not.toHaveBeenCalled();
    click('Cancel run');
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel run' }),
    );
    await waitFor(() => expect(screen.queryByText('running')).toBeNull());
    expect(esignApi.cancelPacketRun).toHaveBeenCalledWith('run-running');
    expect(screen.queryByText('Cancel run')).toBeNull();
  });
});

describe('when the lists cannot be read', () => {
  const offline = new Error('Offline');

  it('says that the packets did not load, not that there are none, and loads them on request', async () => {
    esignApi.listPackets.mockRejectedValueOnce(offline);
    render(<PacketsDialog open inline onOpenChange={vi.fn()} onCompleted={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded');
    expect(screen.queryByText(/No packets yet/)).toBeNull();
    click('Try again');
    await screen.findByText(packet.name);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says that the templates did not load, not that there are none', async () => {
    esignApi.listTemplates.mockRejectedValueOnce(offline);
    render(<TemplateLibrary onUseTemplate={vi.fn()} />);
    await screen.findByText('Unable to load templates');
    expect(screen.queryByText('No templates yet')).toBeNull();
    click('Try again');
    await screen.findByText('Mandate');
  });

  it('keeps the templates on the screen when only a refresh of them fails', async () => {
    render(<TemplateLibrary onUseTemplate={vi.fn()} />);
    await screen.findByText('Mandate');
    esignApi.listTemplates.mockRejectedValueOnce(offline);
    click('Refresh templates');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Offline'));
    expect(await screen.findByText('Mandate')).toBeTruthy();
    expect(screen.queryByText('Unable to load templates')).toBeNull();
  });
});

describe('template library', () => {
  it('combines legacy categories and search, resets empty results and counts only successful uses', async () => {
    const onUseTemplate = vi.fn();
    render(<TemplateLibrary onUseTemplate={onUseTemplate} />);
    await screen.findByText('Mandate');
    expect(screen.getByText(/1 document · 1 signer · used 3× · 1 field/)).toBeTruthy();
    await menu(button('Category'), /Legacy/);
    expect(screen.queryByText('Mandate')).toBeNull();
    const search = screen.getByLabelText('Search templates');
    change(search, 'PERMISSION');
    expect(screen.getByText('No templates match your filters')).toBeTruthy();
    click('Clear filters');
    click('Show as a list');
    expect(screen.getByText('1 recipient')).toBeTruthy();
    expect(screen.getByText('0 fields')).toBeTruthy();
    change(search, 'INVESTMENT');
    esignApi.useTemplate
      .mockRejectedValueOnce(new Error('Counter offline'))
      .mockResolvedValueOnce({});
    click('Use');
    await waitFor(() => expect(onUseTemplate).toHaveBeenCalledWith(mandate));
    expect(screen.getByText('3 uses')).toBeTruthy();
    click('Use');
    await screen.findByText('4 uses');
    click('Show as cards');
    expect(screen.getByText(/used 4×/)).toBeTruthy();
  });

  it('opens a template without waiting for its use to be counted', async () => {
    esignApi.useTemplate.mockReturnValueOnce(new Promise(() => {}));
    const onUseTemplate = vi.fn();
    render(<TemplateLibrary onUseTemplate={onUseTemplate} />);
    await screen.findByText('Mandate');
    change(screen.getByLabelText('Search templates'), 'INVESTMENT');
    click('Use');
    expect(onUseTemplate).toHaveBeenCalledWith(mandate);
  });

  it('passes a trimmed seed to the template builder and clears the form only after success', async () => {
    const start = vi.fn().mockImplementationOnce(() => {
      throw new Error('Builder unavailable');
    });
    render(<TemplateLibrary onUseTemplate={vi.fn()} onStartTemplateBuilder={start} />);
    await screen.findByText('Mandate');
    click('Create template');
    const input = screen.getByLabelText(/Template Name/);
    change(input, '  ');
    expect(button('Create template').disabled).toBe(true);
    change(input, '  Policy  ');
    change(screen.getByLabelText('Description'), '  Annual policy  ');
    await select(/^Compliance$/);
    click('Create template');
    expect(toast.error).toHaveBeenCalledWith('Builder unavailable');
    expect(screen.getByLabelText<HTMLInputElement>(/Template Name/).value).toBe('  Policy  ');
    click('Create template');
    expect(start).toHaveBeenLastCalledWith({
      name: 'Policy',
      description: 'Annual policy',
      category: 'Compliance',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    click('Create template');
    expect(screen.getByLabelText<HTMLInputElement>(/Template Name/).value).toBe('');
    expect(button('Create template').disabled).toBe(true);
  });

  it('keeps the original template available after a failed deletion', async () => {
    esignApi.deleteTemplate.mockRejectedValueOnce(new Error('Template in use'));
    render(<TemplateLibrary onUseTemplate={vi.fn()} />);
    await screen.findByText('Mandate');
    await menu(button('More actions for Mandate'), /^Delete$/);
    click('Delete Template');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Template in use'));
    expect(esignApi.deleteTemplate).toHaveBeenCalledWith(mandate.id);
    expect(screen.getByText(mandate.name)).toBeTruthy();
  });

  it.each(['cards', 'list'])(
    'duplicates and deletes just the chosen template in %s view',
    async (mode) => {
      esignApi.listTemplates.mockResolvedValueOnce({ templates: [mandate] });
      const copy = { ...mandate, id: 'copy', name: 'Mandate (Copy)' };
      esignApi.createTemplate.mockResolvedValueOnce({ template: copy });
      const configure = vi.fn();
      render(<TemplateLibrary onUseTemplate={vi.fn()} onConfigureTemplate={configure} />);
      await screen.findByText('Mandate');
      if (mode === 'list') click('Show as a list');
      const actions = (name: string) => button(`More actions for ${name}`);
      await menu(actions('Mandate'), /^Configure form$/);
      expect(configure).toHaveBeenCalledWith(mandate);
      await menu(actions('Mandate'), /^Duplicate$/);
      await screen.findByText(copy.name);
      expect(esignApi.createTemplate).toHaveBeenCalledWith(
        expect.objectContaining({
          name: copy.name,
          signingMode: mandate.signingMode,
          recipients: mandate.recipients,
          fields: mandate.fields,
          documents: mandate.documents,
        }),
      );
      change(screen.getByLabelText('Search templates'), copy.name);
      await menu(actions(copy.name), /^Delete$/);
      click('Cancel');
      expect(esignApi.deleteTemplate).not.toHaveBeenCalled();
      await menu(actions(copy.name), /^Delete$/);
      click('Delete Template');
      await screen.findByText('No templates match your filters');
      click('Clear filters');
      expect(screen.queryByText(copy.name)).toBeNull();
      expect(esignApi.deleteTemplate).toHaveBeenCalledWith(copy.id);
      expect(screen.getByText(mandate.name)).toBeTruthy();
    },
  );
});
