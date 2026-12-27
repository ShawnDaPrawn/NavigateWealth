/**
 * Reading all of a provider's documents again. The server answers with one
 * line per step while it works; reading a document takes 10 to 30 seconds, so
 * a long run can be cut off before its last line.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { toast } from 'sonner';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('../../../../../utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'session-token' } } }) },
  }),
}));

import { BulkReextractDialog } from '../components/BulkReextractDialog';
import { useBulkReextract } from '../hooks/useBulkReextract';

function Page() {
  const bulk = useBulkReextract();
  return (
    <>
      <button onClick={() => void bulk.start('alpha', 'Alpha Life')}>Read documents again</button>
      <BulkReextractDialog {...bulk.dialog} />
    </>
  );
}

const fetchMock = vi.fn();
const files = ['one.pdf', 'two.pdf', 'three.pdf'];
const preview = () =>
  new Response(
    JSON.stringify({
      candidateCount: 3,
      candidates: files.map((fileName, i) => ({
        policyId: `p${i}`,
        fileName,
        hasExistingExtraction: i === 0,
      })),
    }),
  );
/** A run the test feeds line by line, as the server sends it. */
function run() {
  let feed!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (controller) => void (feed = controller) });
  const text = (chunk: string) => act(async () => feed.enqueue(new TextEncoder().encode(chunk)));
  return {
    response: new Response(body),
    text,
    send: (event: object) => text(JSON.stringify(event) + '\n'),
    end: () => act(async () => feed.close()),
    drop: () => act(async () => feed.error(new TypeError('network error'))),
  };
}
const result = (current: number, status: string, extra: object = {}) => ({
  type: 'result',
  current,
  total: 3,
  policyId: `p${current - 1}`,
  fileName: files[current - 1],
  status,
  ...extra,
});

/** Opens the preview and confirms it, with `response` as the run's answer. */
async function confirm(response: Response | Promise<Response>) {
  fetchMock.mockResolvedValueOnce(preview()).mockReturnValueOnce(Promise.resolve(response));
  render(<Page />);
  fireEvent.click(screen.getByRole('button', { name: 'Read documents again' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Re-extract 3 documents' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
}
const asked = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('says which documents will be read, and reads none until that is confirmed', async () => {
  fetchMock.mockResolvedValueOnce(preview());
  render(<Page />);
  fireEvent.click(screen.getByRole('button', { name: 'Read documents again' }));
  const dialog = await screen.findByRole('alertdialog');
  for (const name of files) expect(within(dialog).getByText(name)).toBeTruthy();
  expect(within(dialog).getAllByText('New extraction')).toHaveLength(2);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(asked()).toEqual([{ providerId: 'alpha', dryRun: true }]);
});

it('shows each document as it is read and ends with the totals', async () => {
  const server = run();
  await confirm(server.response);
  expect(asked()[1]).toEqual({ providerId: 'alpha', dryRun: false });
  await server.send({ type: 'progress', current: 1, total: 3, fileName: 'one.pdf' });
  expect(await screen.findByText('Processing 1 of 3')).toBeTruthy();
  await server.send(result(1, 'completed', { confidence: 0.9 }));
  // One line can arrive in two pieces.
  const line = JSON.stringify(result(2, 'failed', { error: 'No text in this file' })) + '\n';
  await server.text(line.slice(0, 25));
  await server.text(line.slice(25));
  await server.send(result(3, 'completed'));
  await server.send({ type: 'complete', totalProcessed: 3, successCount: 2, failCount: 1 });
  await server.end();
  expect(await screen.findByText('No text in this file')).toBeTruthy();
  expect(toast.warning).toHaveBeenCalledWith('2 succeeded, 1 failed');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});

it.each(['end', 'drop'] as const)(
  'says what was and was not read when the run is cut off (%s), and can be closed',
  async (cut) => {
    const server = run();
    await confirm(server.response);
    await server.send({ type: 'progress', current: 1, total: 3, fileName: 'one.pdf' });
    await server.send(result(1, 'completed'));
    await server.send({ type: 'progress', current: 2, total: 3, fileName: 'two.pdf' });
    await server[cut]();
    const dialog = await screen.findByRole('alertdialog');
    expect(await within(dialog).findByText(/2 of 3 documents were not read/)).toBeTruthy();
    expect(within(dialog).getByText('one.pdf')).toBeTruthy();
    expect(within(dialog).queryByText(/^Processing/)).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  },
);

it('passes on why the server refused the run', async () => {
  const refusal = { error: 'You have used today’s AI allowance.' };
  await confirm(new Response(JSON.stringify(refusal), { status: 429 }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(refusal.error));
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('says in plain words that the documents could not be counted', async () => {
  fetchMock.mockResolvedValueOnce(new Response('<html>Bad gateway</html>', { status: 502 }));
  render(<Page />);
  fireEvent.click(screen.getByRole('button', { name: 'Read documents again' }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  expect(vi.mocked(toast.error).mock.calls[0]![0]).not.toMatch(/JSON|token/i);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
