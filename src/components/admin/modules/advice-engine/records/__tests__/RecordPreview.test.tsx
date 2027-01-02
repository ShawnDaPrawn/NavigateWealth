import { expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { adviceRecordsApi } from '@/utils/advice-records/adviceRecordsApi';
import { RecordPreview } from '../RecordPreview';

vi.mock('@/components/shared/pdf/PdfPreview', () => ({
  PdfPreview: ({
    bytes,
    onStateChange,
  }: {
    bytes: Uint8Array;
    onStateChange: (state: string) => void;
  }) => (
    <button onClick={() => onStateChange('drawn')}>Pages {new TextDecoder().decode(bytes)}</button>
  ),
}));
const pdf = vi.spyOn(adviceRecordsApi, 'pdf');
const file = (words: string) =>
  ({ arrayBuffer: async () => new TextEncoder().encode(words).buffer }) as unknown as Blob;

it('keeps the pages that are shown until the newer ones are drawn', async () => {
  pdf.mockResolvedValueOnce(file('one')).mockResolvedValueOnce(file('two'));
  const { rerender } = renderWithQueryClient(<RecordPreview id="r1" revision={1} title="Record" />);
  fireEvent.click(await screen.findByText('Pages one'));
  rerender(<RecordPreview id="r1" revision={2} title="Record" />);
  const next = await screen.findByText('Pages two');
  expect(next.parentElement?.className).toBe('hidden');
  expect(screen.getByText('Pages one').parentElement?.className).not.toContain('hidden');
  fireEvent.click(next);
  await waitFor(() => expect(screen.queryByText('Pages one')).toBeNull());
  expect(next.parentElement?.className).not.toContain('hidden');
});

it('offers to try again when the document did not load', async () => {
  pdf.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(file('three'));
  renderWithQueryClient(<RecordPreview id="r2" revision={1} title="Record" />);
  fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
  expect(await screen.findByText('Pages three')).toBeTruthy();
});
