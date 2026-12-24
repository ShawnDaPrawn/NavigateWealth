import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BulkReextractDialog } from '../BulkReextractDialog';

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const props = {
  bulkReextractProvider: { id: 'p', name: 'Example' },
  bulkPreview: null,
  bulkProgress: null,
  bulkResults: null,
  streamingResults: [],
  isBulkExtracting: false,
  setBulkReextractProvider: vi.fn(),
  setBulkPreview: vi.fn(),
  setBulkResults: vi.fn(),
  setBulkProgress: vi.fn(),
  setStreamingResults: vi.fn(),
  onExecute: vi.fn(),
};

const first = { policyId: '1', fileName: 'one.pdf' };
const second = { policyId: '2', fileName: 'two.pdf' };
const streamingResults = [
  { ...first, status: 'completed', confidence: 0.958 },
  { ...second, status: 'failed', error: 'Invalid PDF' },
];

it('requires documents and confirmation, then shows each outcome until closed', () => {
  const candidates = [
    { ...first, hasExistingExtraction: true },
    { ...second, hasExistingExtraction: false },
  ];
  const bulkPreview = { candidateCount: 2, candidates };
  const empty = { candidateCount: 0, candidates: [] };
  const { rerender } = render(<BulkReextractDialog {...props} bulkPreview={empty} />);
  expect(screen.queryByRole('button', { name: /Re-extract/ })).toBeNull();
  rerender(<BulkReextractDialog {...props} bulkPreview={bulkPreview} />);
  expect(screen.getByText('Will re-extract')).toBeTruthy();
  expect(screen.getByText('New extraction')).toBeTruthy();
  fireEvent.click(button('Re-extract 2 documents'));
  expect(props.onExecute).toHaveBeenCalledOnce();
  expect(props.setBulkPreview).not.toHaveBeenCalled();
  rerender(<BulkReextractDialog {...props} bulkPreview={bulkPreview} isBulkExtracting />);
  expect(button('Processing').disabled).toBe(true);
  const bulkResults = {
    totalProcessed: 2,
    successCount: 1,
    failCount: 1,
    results: streamingResults,
  };
  const done = { ...props, bulkResults, streamingResults };
  rerender(<BulkReextractDialog {...done} />);
  expect(screen.getByText('96%')).toBeTruthy();
  expect(screen.getByText('OK')).toBeTruthy();
  expect(screen.getByText('Invalid PDF')).toBeTruthy();
  fireEvent.click(button('Close'));
  expect(props.setBulkReextractProvider).toHaveBeenCalledWith(null);
  expect(props.setStreamingResults).toHaveBeenCalledWith([]);
});

it.each([
  [[1000], '~3s remaining'],
  [[21000], '~1m 3s remaining'],
  [[2000, 5000], '~6s remaining'],
  [[1000, 32000, 64000], '~32s remaining'],
  [[1000, 32000], '~1m 2s remaining'],
] as const)('estimates remaining time from completion times %j', (timestamps, eta) => {
  const startedAt = Date.now() - 70000;
  const bulkProgress = {
    startedAt,
    total: 4,
    current: timestamps.length,
    completedTimestamps: timestamps.map((t) => startedAt + t),
    currentFileName: 'three.pdf',
    currentStatus: 'running',
  };
  const feed = streamingResults.slice(0, timestamps.length);
  const active = { ...props, bulkProgress, streamingResults: feed, isBulkExtracting: true };
  render(<BulkReextractDialog {...active} />);
  expect(screen.getByText(eta)).toBeTruthy();
  expect(screen.getByText(timestamps.length * 25 + '%')).toBeTruthy();
  const files = screen.getAllByText(/^(one|two)\.pdf$/).map((x) => x.textContent);
  expect(files).toEqual(timestamps.length === 1 ? ['one.pdf'] : ['two.pdf', 'one.pdf']);
  expect(screen.queryByText('Cancel')).toBeNull();
});
