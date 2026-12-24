import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { IntegrationSyncRow, IntegrationSyncRun, PortalJobPolicyItem } from '../../types';
import { UploadTab } from '../UploadTab';

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const file = { name: 'policies.xlsx', size: '1 KB', uploadedAt: '09:20' };
const props = {
  provider: { id: 'p', name: 'Example', categoryIds: ['risk_planning'] },
  selectedCategoryId: 'risk_planning',
  stats: { lastAttempted: '-', lastUpdateStatus: null, lastSuccessful: '-' },
  uploadedFile: null,
  isProcessing: false,
  showPreview: false,
  isPublishingRun: false,
  matchedColumnsCount: 1,
  isColumnMapped: (col: string) => col === 'Policy',
  onDrop: vi.fn(),
  onManualUpload: vi.fn(),
  onProcess: vi.fn(),
  onClear: vi.fn(),
  onConfirm: vi.fn(),
  onPublishRun: vi.fn(),
};
beforeEach(() => {
  vi.clearAllMocks();
});

it('accepts a drop or file selection and prevents duplicate processing', () => {
  const { rerender } = render(<UploadTab {...props} />);
  expect(screen.getByText('No Data')).toBeTruthy();
  const target = screen.getByText('Drag and drop your file here');
  expect(fireEvent.dragOver(target)).toBe(false);
  const dataTransfer = { files: [new File([''], file.name)] };
  fireEvent.drop(target, { dataTransfer });
  expect(props.onDrop).toHaveBeenCalledWith(expect.objectContaining({ dataTransfer }));
  fireEvent.click(button('Browse Files'));
  expect(props.onManualUpload).toHaveBeenCalledOnce();
  rerender(<UploadTab {...props} uploadedFile={file} />);
  fireEvent.click(button('Process & Preview'));
  rerender(<UploadTab {...props} uploadedFile={file} isProcessing />);
  expect(button('Processing').disabled).toBe(true);
  expect(props.onProcess).toHaveBeenCalledOnce();
  fireEvent.click(button('Clear uploaded file'));
  expect(props.onClear).toHaveBeenCalledOnce();
});

it('shows rejected fields and lets the reviewer cancel or stage a corrected file', () => {
  const previewData = {
    headers: ['Policy', 'Notes'],
    rows: [{ Policy: 'P1', Notes: { name: 'Test' } }, { Policy: 'P2' }],
  };
  const preview = (validationErrors: string[]) => (
    <UploadTab
      {...props}
      uploadedFile={file}
      showPreview
      previewData={{ ...previewData, validationErrors }}
    />
  );
  const { rerender } = render(preview(['Missing premium']));
  expect(screen.getByText('Missing premium')).toBeTruthy();
  expect(screen.getByText(/matched 1 configured columns for Risk Planning/)).toBeTruthy();
  expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    'P1',
    '{"name":"Test"}',
    'P2',
    '',
  ]);
  fireEvent.click(button('Cancel'));
  expect(props.onConfirm).not.toHaveBeenCalled();
  expect(props.onClear).toHaveBeenCalledOnce();
  rerender(preview([]));
  expect(screen.queryByText('Validation Errors Detected')).toBeNull();
  fireEvent.click(button('Stage for Review'));
  expect(props.onConfirm).toHaveBeenCalledOnce();
});

const premium = { fieldId: 'p', fieldName: 'Premium', oldValue: 100, newValue: 120 };
function row(n: number, overrides: Partial<IntegrationSyncRow> = {}): IntegrationSyncRow {
  return {
    id: String(n),
    rowNumber: n,
    policyNumber: 'P' + n,
    normalizedPolicyNumber: 'P' + n,
    rawData: { Premium: 120 },
    mappedData: {},
    warnings: [],
    validationErrors: [],
    matchStatus: 'matched',
    matchMethod: 'policy_number',
    publishStatus: 'pending',
    autoPublishEligible: false,
    diffs: [premium],
    ...overrides,
  };
}
const createdAt = '2026-04-06T10:00:00Z';
function portalRun(rows: IntegrationSyncRow[] = []) {
  const summary = { totalRows: rows.length, matchedRows: rows.length };
  return { source: 'portal', createdAt, summary, rows } as IntegrationSyncRun;
}

it('excludes unchanged, published, failed, skipped and ambiguous rows from publication', () => {
  const rows = [
    row(1, {
      matchMethod: 'template_metadata',
      rawData: { ' _NW Key': 'hidden', Note: ' ', Plan: null, Premium: 120, Tax: { rate: 0 } },
    }),
    row(2, { publishStatus: 'published' }),
    row(3, { publishStatus: 'failed', warnings: ['Could not save'] }),
    row(4, { publishStatus: 'skipped' }),
    row(5, { matchStatus: 'duplicate', publishStatus: 'held' }),
    row(6, { matchStatus: 'unmatched', publishStatus: 'held' }),
    row(7, {
      matchMethod: 'template_metadata',
      matchStatus: 'invalid',
      validationErrors: ['Bad ID'],
      warnings: ['Check template'],
    }),
    row(8, { matchMethod: 'none', matchStatus: 'invalid', policyNumber: '', rawData: {} }),
    row(9, { diffs: [] }),
  ];
  const summary = {
    totalRows: 9,
    matchedRows: 5,
    heldRows: 2,
    invalidRows: 2,
    duplicateRows: 1,
    unmatchedRows: 1,
    publishedRows: 1,
  };
  const stagedRun = {
    source: 'spreadsheet',
    createdAt,
    fileName: file.name,
    summary,
    rows,
  } as IntegrationSyncRun;
  const { rerender } = render(<UploadTab {...props} stagedRun={stagedRun} />);
  expect(screen.getByText('Issues').nextElementSibling?.textContent).toBe('4');
  expect(screen.getByText('Last Successful').nextElementSibling?.textContent).toBe(
    new Date(createdAt).toLocaleDateString(),
  );
  expect(screen.queryByText('Portal Documents')).toBeNull();
  expect(screen.getByText(/multiple existing policies/)).toBeTruthy();
  expect(screen.getByText(/No existing policy/)).toBeTruthy();
  expect(screen.getByText(/did not validate/)).toBeTruthy();
  fireEvent.click(screen.getByText('2 warnings'));
  expect(screen.getByText('Bad ID')).toBeTruthy();
  expect(screen.getByText('Check template')).toBeTruthy();
  const first = within(screen.getByRole('row', { name: /P1 / }));
  fireEvent.click(first.getByText('2 values'));
  expect(first.getByText('{"rate":0}')).toBeTruthy();
  expect(first.queryByText('hidden')).toBeNull();
  fireEvent.click(first.getByText('1 changed cell'));
  expect(first.getByText(/100 -> 120/)).toBeTruthy();
  fireEvent.click(button('Publish 1 Update'));
  expect(props.onPublishRun).toHaveBeenCalledOnce();
  rerender(<UploadTab {...props} stagedRun={stagedRun} isPublishingRun />);
  expect(button('Publish 1 Update').disabled).toBe(true);
  fireEvent.click(button('Clear staged run'));
  expect(props.onClear).toHaveBeenCalledOnce();
});

it('shows portal attachment names alongside errors and retains successful update history', () => {
  const rows = [
    row(1, { publishStatus: 'auto_eligible' }),
    row(2, {
      diffs: [
        { ...premium, oldValue: null },
        { ...premium, fieldId: 't', fieldName: 'Tax', newValue: null },
      ],
    }),
  ];
  const stats = {
    lastAttempted: 'Today',
    lastSuccessful: 'Yesterday',
    lastUpdateStatus: 'failed',
  } as const;
  const portalJobItems = [
    {
      id: 'a',
      clientName: 'Alex',
      policyNumber: 'P1',
      artifactStatuses: [
        { id: 'one', status: 'attached', label: 'Schedule', fileName: 'schedule.pdf' },
        { id: 'two', status: 'failed', label: 'Certificate', error: 'Expired session' },
      ],
    },
    { id: 'b', documentAttached: true, documentFileName: 'prior.pdf' },
  ] as PortalJobPolicyItem[];
  const stagedRun = portalRun(rows);
  const review = { ...props, stats, stagedRun, portalJobItems };
  render(<UploadTab {...review} />);
  expect(screen.getByText('Failed')).toBeTruthy();
  expect(screen.getByText('Yesterday')).toBeTruthy();
  expect(screen.getByText('Example portal extraction')).toBeTruthy();
  expect(screen.getAllByText('2 PDFs attached')).toHaveLength(2);
  expect(screen.getByTitle('schedule.pdf')).toBeTruthy();
  expect(screen.getByTitle('prior.pdf')).toBeTruthy();
  expect(screen.getByText('Alex / P1: Expired session')).toBeTruthy();
  fireEvent.click(screen.getByText('2 changed cells'));
  expect(screen.getByText(/- -> 120/)).toBeTruthy();
  expect(screen.getByText(/100 -> -/)).toBeTruthy();
  expect(button('Publish 2 Updates').disabled).toBe(false);
});

it.each([
  [[], 'PDF not requested', 'No PDF download or attachment activity'],
  [['skipped', 'not_requested'], 'No PDFs attached', 'PDF 1 skipped'],
  [['failed'], '1 PDF issue', 'No failure reason supplied'],
  [['failed', 'failed'], '2 PDF issues', 'PDF 2 failed'],
  [['attached'], '1 PDF attached', 'Policy document'],
] as const)(
  'summarizes portal document outcomes for %j without enabling an empty publish',
  (statuses, label, message) => {
    const artifactStatuses = statuses.map((status, i) => ({
      id: String(i),
      label: 'PDF ' + (i + 1),
      status,
      updatedAt: createdAt,
    }));
    const items = [{ id: 'job', artifactStatuses }] as PortalJobPolicyItem[];
    render(<UploadTab {...props} stagedRun={portalRun()} portalJobItems={items} />);
    expect(screen.getAllByText(label)).toHaveLength(2);
    expect(screen.getByText(message, { exact: false })).toBeTruthy();
    expect(button('No Updates To Publish').disabled).toBe(true);
  },
);
