import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { toast } from 'sonner';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import type { PrefillResolveResponse } from '@/shared/form-prefill/types';
import { FormTemplatesModule } from '../FormTemplatesModule';
import { PrefillReviewModal } from '../PrefillReviewModal';

const forms = vi.hoisted(() => ({
  listFormTemplates: vi.fn(),
  uploadFormTemplate: vi.fn(),
  updateTemplateMappings: vi.fn(),
  previewTemplatePrefill: vi.fn(),
  fillFormTemplate: vi.fn(),
}));
const directory = vi.hoisted(() => vi.fn());
vi.mock('@/services/form-prefill-api', () => forms);
vi.mock('@/utils/api', () => ({ api: { get: directory } }));
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: ({ onSelect }: { onSelect: (client: { id: string }) => void }) => (
    <button onClick={() => onSelect({ id: 'c2' })}>Select client</button>
  ),
}));
const saveFile = vi.hoisted(() => vi.fn<(file: Blob, name: string) => void>());
vi.mock('@/utils/platform/saveFile', () => ({ saveFile }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));

const template = {
  id: 't1',
  name: 'Intake',
  status: 'ready',
  fields: [
    {
      id: 'first',
      label: 'First',
      name: 'first',
      type: 'text',
      canonicalKey: 'profile_first_name',
    },
  ],
};
const clientId = 'c/1';
const profile = { personalInformation: { firstName: 'Sam', lastName: 'West' } };
const preview: PrefillResolveResponse = {
  clientId,
  formId: 'retirement-fna-step1',
  resolverVersion: '2',
  unmatchedFormFields: ['start date'],
  proposedValues: { retired: false, age: 65 },
  matches: [
    {
      label: 'Retired',
      formField: 'retired',
      source: 'profile',
      canonicalKey: 'retired',
      confidence: 'exact',
      conflict: false,
      proposedValue: false,
    },
    {
      label: 'Age',
      formField: 'age',
      source: 'derived',
      canonicalKey: 'age',
      confidence: 'derived',
      conflict: true,
      currentFormValue: 64,
      proposedValue: 65,
    },
  ],
};
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const open = (id?: string) =>
  renderWithQueryClient(
    <MemoryRouter>
      <FormTemplatesModule selectedClientId={id} selectedTemplateId="t1" />
    </MemoryRouter>,
  );
beforeEach(() => {
  vi.resetAllMocks();
  forms.listFormTemplates.mockResolvedValue([template]);
  directory.mockResolvedValue({ users: [{ id: 'unrelated' }, { id: clientId, profile }] });
});
afterEach(() => {
  vi.restoreAllMocks();
});

it('requires a name and PDF, preserves the upload on failure, then opens the new template', async () => {
  forms.listFormTemplates.mockResolvedValue([]);
  open();
  await screen.findByText('No templates uploaded yet.');
  const name = screen.getByLabelText<HTMLInputElement>('Template name');
  fireEvent.change(name, { target: { value: '  Intake  ' } });
  click('Upload template');
  expect(forms.uploadFormTemplate).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledWith('Provide a template name and PDF file');
  const file = new File(['%PDF'], 'provider.pdf');
  const field = screen.getByLabelText('PDF file');
  fireEvent.change(field, { target: { files: [file] } });
  forms.uploadFormTemplate.mockRejectedValueOnce(new Error('Bad PDF')).mockResolvedValue(template);
  click('Upload template');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Bad PDF'));
  expect(name.value).toBe('  Intake  ');
  forms.listFormTemplates.mockResolvedValue([template]);
  click('Upload template');
  await screen.findByText('1/1 mapped');
  expect(forms.uploadFormTemplate).toHaveBeenLastCalledWith(file, 'Intake');
  expect(name.value).toBe('');
  // A new field: the old one would go on naming the file that was sent.
  expect(screen.getByLabelText('PDF file')).not.toBe(field);
  expect(toast.success).toHaveBeenCalledWith('Template uploaded, 1 of 1 fields auto-assigned');
  click('Auto-assign unmapped');
  expect(toast.message).toHaveBeenCalledWith('No additional field matches found');
  expect(forms.updateTemplateMappings).not.toHaveBeenCalled();
});

it('saves fields mapped right after each other one by one, and each brings the ones before', async () => {
  const fields = ['First', 'Last'].map((label) => ({
    id: label,
    label,
    name: label,
    type: 'text',
  }));
  forms.listFormTemplates.mockResolvedValue([{ ...template, fields }]);
  const saves: Array<{ done: () => void; fail: () => void }> = [];
  forms.updateTemplateMappings.mockImplementation(
    (_id: string, mapped: unknown) =>
      new Promise((done, fail) => {
        saves.push({
          done: () => done({ ...template, fields: mapped }),
          fail: () => fail(new Error('Offline')),
        });
      }),
  );
  open();
  const field = (label: string) =>
    screen.findByRole('combobox', { name: `Client data for ${label}` });
  const shown = async () => [(await field('First')).textContent, (await field('Last')).textContent];
  const map = async (label: string, to: string) => {
    fireEvent.keyDown(await field(label), { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: to }));
  };

  // The first one is lost on the way. The second brings it along, so nothing is put back.
  await map('First', 'First name');
  await map('Last', 'Last name');
  expect(saves).toHaveLength(1);
  saves[0].fail();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to save mapping'));
  expect(forms.updateTemplateMappings).toHaveBeenLastCalledWith('t1', [
    { ...fields[0], canonicalKey: 'profile_first_name' },
    { ...fields[1], canonicalKey: 'profile_last_name' },
  ]);
  expect(await shown()).toEqual(['First name', 'Last name']);
  saves[1].done();
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Field mapping saved'));
  expect(await shown()).toEqual(['First name', 'Last name']);
  expect(forms.listFormTemplates).toHaveBeenCalledOnce();

  // Nothing comes after this one, so the screen shows what is stored.
  await map('Last', 'Not mapped');
  await waitFor(() => expect(saves).toHaveLength(3));
  saves[2].fail();
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  expect(forms.listFormTemplates).toHaveBeenCalledTimes(2);
  expect(await shown()).toEqual(['Not mapped', 'Not mapped']);
});

it('retries a linked client preview without filling, downloading or applying changes', async () => {
  forms.previewTemplatePrefill
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValue(preview);
  open(clientId);
  await screen.findByText('Sam West');
  expect(screen.getByRole('link', { name: 'Open client record' }).getAttribute('href')).toContain(
    'clientId=c%2F1',
  );
  click('Preview client fill');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Offline'));
  expect(screen.queryByRole('dialog')).toBeNull();
  click('Preview client fill');
  await screen.findByText('Needs your decision');
  expect(forms.previewTemplatePrefill).toHaveBeenLastCalledWith('t1', clientId);
  for (const text of ['No', '64', '65', 'Calculated', '1 field couldn’t be matched'])
    expect(screen.getByText(text)).toBeTruthy();
  // It shows what will be filled in; there is nothing to choose.
  expect(screen.getByText('2 fields found.')).toBeTruthy();
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryAllByRole('checkbox')).toEqual([]);
  expect(dialog.queryByText(/Apply selected|Clear all|Select all/)).toBeNull();
  fireEvent.click(screen.getByText('Close', { selector: 'button' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(forms.fillFormTemplate).not.toHaveBeenCalled();
});

it('downloads only for the selected client and respects the attachment choice on retry', async () => {
  const pdf = { fileName: 'Intake.pdf', filledBase64: 'JVBERg==', filledFields: ['first'] };
  forms.fillFormTemplate
    .mockResolvedValueOnce({ ...pdf, attachedDocument: { id: 'd' } })
    .mockRejectedValueOnce(new Error('Fill unavailable'))
    .mockResolvedValue(pdf);
  open();
  await screen.findByText('1/1 mapped');
  const download = 'Download filled PDF';
  expect(screen.queryByText(download)).toBeNull();
  click('Select client');
  click(download);
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      'Filled 1 of 1 fields, attached to the client’s documents',
    ),
  );
  expect(forms.fillFormTemplate).toHaveBeenCalledWith('t1', 'c2', { attachToDocuments: true });
  const [copy, copyName] = saveFile.mock.calls[0];
  expect(copyName).toBe('Intake.pdf');
  expect(copy.type).toBe('application/pdf');
  expect(await copy.text()).toBe('%PDF');
  fireEvent.click(screen.getByRole('checkbox'));
  click(download);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Fill unavailable'));
  expect(saveFile).toHaveBeenCalledTimes(1);
  click(download);
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Filled 1 of 1 fields'));
  expect(forms.fillFormTemplate).toHaveBeenLastCalledWith('t1', 'c2', { attachToDocuments: false });
  expect(saveFile).toHaveBeenCalledTimes(2);
});

it.each([false, true])(
  'overwrites a conflicting value only when selected (overwrite %s)',
  (overwrite) => {
    const onApply = vi.fn(),
      onOpenChange = vi.fn(),
      onRefresh = vi.fn();
    renderWithQueryClient(
      <MemoryRouter>
        <PrefillReviewModal
          open
          result={preview}
          onOpenChange={onOpenChange}
          onApply={onApply}
          onRefresh={onRefresh}
        />
      </MemoryRouter>,
    );
    click('Refresh matches');
    expect(onRefresh).toHaveBeenCalledOnce();
    click('Clear all');
    expect(button('Apply selected (0)').disabled).toBe(true);
    click('Select all');
    const conflict = screen.getByRole('checkbox', { name: /Age/ });
    expect(conflict.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(conflict);
    if (!overwrite) fireEvent.click(conflict);
    click(overwrite ? 'Apply selected (2)' : 'Apply selected (1)');
    expect(onApply).toHaveBeenCalledWith(overwrite ? ['retired', 'age'] : ['retired'], overwrite);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  },
);
