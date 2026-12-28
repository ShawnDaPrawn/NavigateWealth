/**
 * What an adviser has in hand on a provider's integration page: the mapping
 * they are typing, the product they chose, the spreadsheet they are reviewing.
 * The app refetches whenever its window gets the focus back, which is what
 * happens when they look a column name up in the spreadsheet, so these tests
 * run with the app's own query settings and only the API replaced.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { IntegrationConfig } from '../types';
import { getProductCategoryLabel } from '../types';

const api = vi.hoisted(() => ({
  fetchIntegrationProviders: vi.fn(),
  fetchPortalConnections: vi.fn(),
  fetchIntegrationHistory: vi.fn(),
  fetchIntegrationConfig: vi.fn(),
  saveIntegrationConfig: vi.fn(),
  fetchSchema: vi.fn(),
  fetchPortalFlow: vi.fn(),
  fetchPortalBrainMemory: vi.fn(),
  fetchPortalCredentialStatus: vi.fn(),
  fetchLatestPortalJob: vi.fn(),
  fetchPortalJobHistory: vi.fn(),
  uploadIntegrationFile: vi.fn(),
}));
vi.mock('../api', () => ({ productManagementApi: api }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), promise: vi.fn() },
}));

import { IntegrationsTab } from '../IntegrationsTab';

const provider = {
  id: 'alpha',
  name: 'Alpha Life',
  categoryIds: ['retirement_pre', 'investments_voluntary'],
  lastAttempted: '-',
  lastUpdateStatus: 'never',
  lastSuccessful: '-',
};
/** The mapping as the server answers it; with none saved, `updatedAt` is now. */
const mapping = (over: Partial<IntegrationConfig> = {}): IntegrationConfig => ({
  providerId: 'alpha',
  categoryId: 'retirement_pre',
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
  fieldMapping: {},
  fieldBindings: [],
  settings: { autoMap: true, ignoreUnmatched: false, strictMode: false, autoPublish: false },
  ...over,
});

function open(section: 'mapping' | 'review') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: true } },
  });
  const element = (
    <QueryClientProvider client={client}>
      <IntegrationsTab />
    </QueryClientProvider>
  );
  const router = createMemoryRouter([{ path: '/', element }], {
    initialEntries: [`/?tab=integrations&integration=alpha&section=${section}`],
  });
  return render(<RouterProvider router={router} />);
}

/** The adviser works in another window for a minute and comes back. */
async function returnAfterAMinute() {
  vi.setSystemTime(Date.now() + 60_000);
  await act(async () => {
    window.dispatchEvent(new Event('visibilitychange'));
  });
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const column = async () =>
  (await screen.findByPlaceholderText('Column name for Fund value')) as HTMLInputElement;

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn();
});
beforeEach(() => {
  vi.resetAllMocks();
  api.fetchIntegrationProviders.mockResolvedValue([provider]);
  api.fetchPortalConnections.mockResolvedValue([]);
  api.fetchIntegrationHistory.mockResolvedValue({
    lastAttempted: '-',
    lastUpdateStatus: null,
    lastSuccessful: '-',
  });
  api.fetchIntegrationConfig.mockImplementation(async () => mapping());
  api.fetchSchema.mockResolvedValue({
    fields: [{ id: 'value', name: 'Fund value', type: 'currency', required: true }],
  });
  api.fetchPortalFlow.mockResolvedValue(null);
  api.fetchPortalBrainMemory.mockResolvedValue(null);
  api.fetchLatestPortalJob.mockResolvedValue(null);
  api.fetchPortalJobHistory.mockResolvedValue([]);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the mapping being typed', () => {
  it('is still there after the adviser looked a column up in another window', async () => {
    open('mapping');
    fireEvent.change(await column(), { target: { value: 'Market value' } });
    await returnAfterAMinute();
    await waitFor(() => expect(api.fetchIntegrationConfig).toHaveBeenCalledTimes(2));
    await settle();
    expect((await column()).value).toBe('Market value');
  });

  it('keeps what is typed while a save is on its way, then follows the server again', async () => {
    let stored = mapping();
    let arrive = () => {};
    api.fetchIntegrationConfig.mockImplementation(async () => stored);
    api.saveIntegrationConfig.mockImplementation(
      (_provider, _category, config) =>
        new Promise<void>((resolve) => {
          arrive = () => {
            stored = mapping(config);
            resolve();
          };
        }),
    );
    open('mapping');
    fireEvent.change(await column(), { target: { value: 'Market value' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Configuration' }));
    await waitFor(() => expect(api.saveIntegrationConfig).toHaveBeenCalledTimes(1));
    fireEvent.change(await column(), { target: { value: 'Closing value' } });
    await act(async () => arrive());
    await waitFor(() => expect(api.fetchIntegrationConfig).toHaveBeenCalledTimes(2));
    await settle();
    expect((await column()).value).toBe('Closing value');

    fireEvent.click(screen.getByRole('button', { name: 'Save Configuration' }));
    await waitFor(() => expect(api.saveIntegrationConfig).toHaveBeenCalledTimes(2));
    expect(api.saveIntegrationConfig.mock.calls[1]![2].fieldBindings).toEqual([
      expect.objectContaining({ targetFieldId: 'value', columnName: 'Closing value' }),
    ]);
    await act(async () => arrive());
    stored = mapping({ fieldBindings: [{ targetFieldId: 'value', columnName: 'Colleague' }] });
    await returnAfterAMinute();
    await waitFor(async () => expect((await column()).value).toBe('Colleague'));
  });

  it('is kept when saving it failed', async () => {
    api.saveIntegrationConfig.mockRejectedValue(new Error('Gateway timeout'));
    open('mapping');
    fireEvent.change(await column(), { target: { value: 'Market value' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Configuration' }));
    await waitFor(() => expect(api.saveIntegrationConfig).toHaveBeenCalledTimes(1));
    await settle();
    await returnAfterAMinute();
    await waitFor(() => expect(api.fetchIntegrationConfig).toHaveBeenCalledTimes(2));
    await settle();
    expect((await column()).value).toBe('Market value');
  });

  it('is never an empty one in place of a mapping that could not be loaded', async () => {
    api.fetchIntegrationConfig.mockRejectedValueOnce(new Error('Gateway timeout'));
    open('mapping');
    const alert = await screen.findByRole('alert');
    // Saving here would replace the stored mapping with the defaults.
    expect(screen.queryByRole('button', { name: 'Save Configuration' })).toBeNull();
    api.fetchIntegrationConfig.mockResolvedValue(
      mapping({ fieldBindings: [{ targetFieldId: 'value', columnName: 'Market value' }] }),
    );
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect((await column()).value).toBe('Market value');
  });
});

describe('the product and the spreadsheet', () => {
  const product = () => screen.findByRole('combobox', { name: 'Product category' });

  /** A file input as a browser has it: choosing the file it holds fires nothing. */
  function picker(container: HTMLElement) {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    let held = '';
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: () => held,
      set: (value: string) => (held = value),
    });
    return (file: File) => {
      if (held === file.name) return;
      held = file.name;
      fireEvent.change(input, { target: { files: [file] } });
    };
  }

  it('stay as they are when the list of providers changes', async () => {
    const { container } = open('review');
    fireEvent.keyDown(await product(), { key: 'Enter' });
    const other = getProductCategoryLabel('investments_voluntary');
    fireEvent.keyDown(await screen.findByRole('option', { name: other }), { key: 'Enter' });
    picker(container)(new File(['x'], 'book.xlsx'));
    await screen.findByText('book.xlsx');
    // A colleague's upload changes the provider's own "last attempted".
    api.fetchIntegrationProviders.mockResolvedValue([{ ...provider, lastAttempted: '27 Dec' }]);
    await returnAfterAMinute();
    await waitFor(() => expect(api.fetchIntegrationProviders).toHaveBeenCalledTimes(2));
    await settle();
    expect((await product()).textContent).toBe(other);
    expect(screen.getByText('book.xlsx')).toBeTruthy();
  });

  it('can be the same spreadsheet again, corrected under the same name', async () => {
    api.uploadIntegrationFile.mockResolvedValue({
      success: true,
      preview: {
        totalRows: 1,
        mappedColumns: ['Fund value'],
        unmappedColumns: [],
        validationErrors: ['Row 2: no policy number'],
        sampleData: [],
      },
    });
    const { container } = open('review');
    await product();
    const pick = picker(container);
    pick(new File(['wrong'], 'book.xlsx'));
    fireEvent.click(await screen.findByRole('button', { name: 'Process & Preview' }));
    await screen.findByText('Row 2: no policy number');
    fireEvent.click(screen.getByRole('button', { name: 'Clear uploaded file' }));
    const corrected = new File(['corrected'], 'book.xlsx');
    pick(corrected);
    fireEvent.click(await screen.findByRole('button', { name: 'Process & Preview' }));
    await waitFor(() => expect(api.uploadIntegrationFile).toHaveBeenCalledTimes(2));
    expect(api.uploadIntegrationFile.mock.calls[1]![0]).toBe(corrected);
  });

  it('say when the product was last brought up to date', async () => {
    api.fetchIntegrationHistory.mockResolvedValue({
      lastAttempted: '26 Dec 2026',
      lastUpdateStatus: 'success',
      lastSuccessful: '26 Dec 2026',
    });
    open('review');
    expect(await screen.findByText('Successful - Last sync: 26 Dec 2026')).toBeTruthy();
  });
});
