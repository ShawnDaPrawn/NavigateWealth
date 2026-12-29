import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { RoAStepModuleDetails } from '../RoAStepModuleDetails';
import { RoAStepModules } from '../RoAStepModules';
import { getModuleRuntimeStatus, renderRuntimeTemplate } from '../../../roaModuleRuntime';
import type { RoADraft, RoAEvidenceItem, RoAField, RoAModule } from '../../../types';

const uploadDraftEvidence = vi.hoisted(() => vi.fn());
vi.mock('../../../api', () => ({ roaApi: { uploadDraftEvidence } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const draft: RoADraft = {
  id: 'draft-1',
  status: 'draft',
  selectedModules: ['cover'],
  moduleData: {},
  version: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};
const cover: RoAModule = {
  id: 'cover',
  title: 'Cover',
  description: 'Replacement policy',
  category: 'Risk',
  authoringMode: 'form',
  contractVersion: 2,
  fields: [
    { key: 'provider', label: 'Provider', placeholder: 'Insurer', type: 'text', required: true },
  ],
  compileOrder: [],
  disclosures: ['Compare costs'],
};
const requirement = { id: 'quote', label: 'Quote', type: 'quote', required: true } as const;
const quote: RoAEvidenceItem = {
  id: 'item',
  requirementId: requirement.id,
  label: requirement.label,
  type: requirement.type,
  fileName: 'quote.pdf',
  uploadedAt: '2026-01-15',
  source: 'adviser-upload',
  mimeType: 'application/pdf',
  sha256: '0123456789abcdef',
};
const withEvidence: RoAModule = {
  ...cover,
  evidence: {
    requirements: [
      {
        ...requirement,
        acceptedMimeTypes: ['application/pdf'],
        guidance: 'Upload the latest quote',
      },
    ],
  },
};
const pdf = new File(['abc'], 'quote.pdf', { type: 'application/pdf' });
const scroll = HTMLElement.prototype.scrollIntoView;
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  HTMLElement.prototype.scrollIntoView = scroll;
});

function choose(name: string) {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name }), { key: 'Enter' });
}

function details(module: RoAModule, initial: Partial<RoADraft> = {}) {
  const changed = vi.fn();
  function Form() {
    const [current, setCurrent] = useState({ ...draft, ...initial });
    return (
      <RoAStepModuleDetails
        modules={[module]}
        draft={current}
        onUpdate={(patch) => {
          changed(patch);
          setCurrent({ ...current, ...patch });
        }}
      />
    );
  }
  render(<Form />);
  return changed;
}

it('filters the module library and removes only the deselected module and its evidence and outputs', () => {
  const onUpdate = vi.fn();
  const income: RoAModule = {
    ...cover,
    id: 'income',
    title: 'Income',
    category: undefined,
    metadata: { flagshipModule: 'true' },
  };
  const current = {
    ...draft,
    selectedModules: ['income', 'cover'],
    moduleData: { cover: {}, income: { provider: 'Other' } },
    moduleOutputs: { cover: { cost: 35 }, income: { cost: 80 } },
    moduleEvidence: { cover: { quote }, income: { quote } },
  };
  render(<RoAStepModules draft={current} modules={[income, withEvidence]} onUpdate={onUpdate} />);
  expect(screen.getByText('Complete')).toBeTruthy();
  expect(screen.getByText('In progress')).toBeTruthy();
  expect(screen.getByText('50% complete')).toBeTruthy();
  expect(screen.getByText('Flagship')).toBeTruthy();
  choose('Risk');
  expect(screen.queryByText('Income')).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cover' }));
  expect(onUpdate).toHaveBeenCalledWith({
    selectedModules: ['income'],
    moduleData: { income: { provider: 'Other' } },
    moduleOutputs: { income: { cost: 80 } },
    moduleEvidence: { income: { quote } },
  });
  expect(current.moduleEvidence.cover.quote).toEqual(quote);
});

it('adds an unstarted module after the current selection', () => {
  const onUpdate = vi.fn();
  const other = { ...cover, id: 'income', title: 'Income', metadata: { flagshipModule: true } };
  render(<RoAStepModules draft={draft} modules={[cover, other]} onUpdate={onUpdate} />);
  expect(screen.getByText('0% complete')).toBeTruthy();
  expect(screen.getByText(/1 module selected/)).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Income' }));
  expect(onUpdate).toHaveBeenCalledWith({
    selectedModules: ['cover', 'income'],
    moduleData: {},
    moduleOutputs: {},
    moduleEvidence: {},
  });
});

it('navigates between custom and built-in modules and flags missing configurations', () => {
  const props = { onUpdate: vi.fn(), modules: [cover] };
  const view = render(<RoAStepModuleDetails {...props} draft={null} />);
  expect(screen.getByText(/No modules selected/)).toBeTruthy();
  const selectedModules = ['cover', 'life_insurance_comparison', 'retired'];
  view.rerender(<RoAStepModuleDetails {...props} draft={{ ...draft, selectedModules }} />);
  expect(screen.getByText('Previous Module').hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('Next Module'));
  expect(screen.getByText('Module 2 of 3')).toBeTruthy();
  expect(screen.getByText('Module Data Contract')).toBeTruthy();
  fireEvent.click(screen.getByText('Previous Module'));
  expect(screen.getByText('- Compare costs')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^3\. / }));
  expect(screen.getByText('Module configuration not found')).toBeTruthy();
});

it('persists raw field values and normalized output without overwriting other module outputs', () => {
  vi.useFakeTimers();
  const field = (key: string, type: RoAField['type']): RoAField => ({
    key,
    type,
    label: key,
    placeholder: key,
    required: true,
  });
  const fields = [
    ...cover.fields,
    field('reason', 'textarea'),
    field('cost', 'currency'),
    field('rate', 'percentage'),
    field('start', 'date'),
    field('schedule', 'file'),
    field('consent', 'checkbox'),
    { ...field('term', 'select'), options: ['Annual', 'Monthly'] },
  ];
  const changed = details({ ...cover, fields }, { moduleOutputs: { other: { value: 1 } } });
  expect(screen.getByText('Provider is required.')).toBeTruthy();
  for (const [placeholder, value] of [
    ['Insurer', 'Example'],
    ['reason', 'Budget'],
    ['cost', '1234.56'],
    ['rate', '5.1'],
  ]) {
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
  }
  fireEvent.change(document.querySelector('input[type="date"]')!, {
    target: { value: '2027-01-01' },
  });
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [pdf] } });
  fireEvent.click(screen.getByRole('checkbox'));
  choose('Monthly');
  const values = {
    provider: 'Example',
    reason: 'Budget',
    cost: '1234.56',
    rate: '5.1',
    start: '2027-01-01',
    schedule: 'quote.pdf',
    consent: true,
    term: 'Monthly',
  };
  expect(changed).toHaveBeenLastCalledWith({
    moduleData: { cover: values },
    moduleOutputs: {
      other: { value: 1 },
      cover: expect.objectContaining({ normalizedKey: 'cover', values }),
    },
  });
  expect(screen.getByText('Complete')).toBeTruthy();
  expect(screen.getByText('Saving...')).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.queryByText('Saving...')).toBeNull();
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [] } });
  expect(screen.getByText('schedule is required.')).toBeTruthy();
});

it('converts legacy comma-separated chips into unique, removable values on Enter', () => {
  vi.useFakeTimers();
  const fields: RoAField[] = [{ key: 'plans', label: 'Plans', type: 'chips', required: true }];
  const changed = details(
    { ...cover, fields },
    { moduleData: { cover: { plans: 'Basic, Plus, ' } } },
  );
  const input = screen.getByPlaceholderText(/press Enter/);
  const add = (value: string, key = 'Enter') => {
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key });
  };
  add('Plus');
  add('  ');
  add('Gold', 'Escape');
  expect(changed).not.toHaveBeenCalled();
  add(' Gold ');
  expect(changed.mock.lastCall?.[0].moduleData.cover.plans).toEqual(['Basic', 'Plus', 'Gold']);
  for (const plan of ['Plus', 'Gold', 'Basic']) fireEvent.click(screen.getByText(plan + ' x'));
  expect(screen.getByText('Plans is required.')).toBeTruthy();
});

function attach(files: File[]) {
  fireEvent.change(screen.getByLabelText('Attach'), { target: { files } });
}

it('rejects invalid evidence before upload and ignores a cancelled selection', () => {
  const changed = details(withEvidence);
  expect(screen.getByText('Quote evidence is required.')).toBeTruthy();
  attach([]);
  expect(toast.error).not.toHaveBeenCalled();
  attach([new File(['bad'], 'x.txt', { type: 'text/plain' })]);
  expect(toast.error).toHaveBeenCalledWith('Quote must use one of the accepted file types.');
  attach([new File([], 'empty.pdf', { type: pdf.type })]);
  expect(toast.error).toHaveBeenCalledWith('Evidence file is empty.');
  attach([
    Object.defineProperty(new File(['a'], 'big.pdf', { type: pdf.type }), 'size', {
      value: 15 * 1024 * 1024 + 1,
    }),
  ]);
  expect(toast.error).toHaveBeenCalledWith('Evidence files must be 15.0 MB or smaller.');
  expect(uploadDraftEvidence).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});

it('re-enables upload after a failure and applies only the draft returned on retry', async () => {
  const saved = {
    ...draft,
    moduleEvidence: { cover: { quote } },
    moduleData: { cover: { provider: 'Example' } },
  };
  uploadDraftEvidence
    .mockRejectedValueOnce(new Error('Upload unavailable'))
    .mockResolvedValueOnce({ draft: saved });
  const changed = details(withEvidence);
  attach([pdf]);
  expect(screen.getByLabelText('Uploading').hasAttribute('disabled')).toBe(true);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Upload unavailable'));
  expect(changed).not.toHaveBeenCalled();
  attach([pdf]);
  await waitFor(() => expect(changed).toHaveBeenCalledWith(saved));
  expect(uploadDraftEvidence).toHaveBeenLastCalledWith(draft.id, {
    moduleId: 'cover',
    requirementId: 'quote',
    type: 'quote',
    label: 'Quote',
    source: 'adviser-upload',
    mimeType: 'application/pdf',
    fileName: 'quote.pdf',
    size: 3,
    bytesBase64: 'data:application/pdf;base64,YWJj',
  });
  expect(screen.getByText('SHA-256: 0123456789ab...')).toBeTruthy();
  expect(screen.getByText('Source: adviser-upload')).toBeTruthy();
  expect(screen.getByText('100% complete (1/1 fields, 1/1 evidence)')).toBeTruthy();
  expect(toast.success).toHaveBeenCalledWith('Quote attached');
});

it('distinguishes invalid evidence from warnings about missing provenance', () => {
  const evidence = {
    ...quote,
    requirementId: 'wrong',
    fileName: ' ',
    mimeType: undefined,
    size: 0,
    source: undefined,
    sha256: undefined,
    uploadedAt: '',
  };
  const status = getModuleRuntimeStatus(withEvidence, { provider: 'Example' }, { quote: evidence });
  expect(status.complete).toBe(false);
  expect(status.blocking.map((issue) => issue.message)).toEqual([
    'Quote evidence must include a file name.',
    'Quote evidence is attached to the wrong requirement slot.',
    'Quote evidence must include a file type.',
    'Quote evidence file is empty.',
  ]);
  expect(status.warnings.map((issue) => issue.message)).toEqual([
    'Quote evidence source is not recorded.',
    'Quote evidence upload timestamp is not recorded.',
    'Quote evidence hash is not recorded.',
  ]);
});

it.each([
  ['{{plans}}', 'Flex, Basic'],
  ['{{cost | percentage}}', '7.5%'],
  ['{{plans | percentage}}', 'Flex, Basic'],
  ['{{missing | currency}}', 'Not recorded'],
  ['{{empty.key.value}}', 'Not recorded'],
  ['{{invalid | date}}', 'not a date'],
  ['{{plans | date}}', 'Flex, Basic'],
  ['{{start | date}}', new Date('2026-01-15').toLocaleDateString('en-ZA')],
  ['{{empty | unknown}}', 'Not recorded'],
])('renders %s safely in advice previews', (template, expected) => {
  expect(
    renderRuntimeTemplate(template, {
      plans: ['Flex', 'Basic'],
      cost: '7.50',
      empty: {},
      invalid: 'not a date',
      start: '2026-01-15',
    }),
  ).toBe(expected);
});
