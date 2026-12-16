/**
 * A provider's wording for our fields (design PM-Provider): what its portal
 * calls each field and the spreadsheet column it is read from, kept in the
 * provider's mapping for the product. Saving changes only the words and
 * columns; everything else in the mapping is kept.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  fetchSchema: vi.fn(),
  fetchIntegrationConfig: vi.fn(),
  saveIntegrationConfig: vi.fn(),
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    productManagementApi: new Proxy(actual.productManagementApi, {
      get: (target, key: string) =>
        key in api ? api[key as keyof typeof api] : target[key as keyof typeof target],
    }),
  };
});

import { ProviderWordingCard } from '../components/ProviderWordingCard';
import { duplicateColumns, withWording, wordingRows } from '../providerWording';
import type { IntegrationConfig, ProductField } from '../types';

const fields: ProductField[] = [
  { id: 'pn', name: 'Policy Number', type: 'text', required: true },
  { id: 'cv', name: 'Current Value', type: 'currency', required: false },
  { id: 'prem', name: 'Premium', type: 'currency', required: false },
];

const saved: IntegrationConfig = {
  updatedAt: '2026-12-03T09:00:00Z',
  updatedBy: 'user',
  fieldMapping: {},
  fieldBindings: [
    {
      targetFieldId: 'pn',
      columnName: 'Account No',
      portalLabels: ['Account number', 'Investor number'],
      blankBehavior: 'error',
      portalSelector: '#acc',
    },
    { targetFieldId: 'cv', columnName: 'Current Value', blankBehavior: 'clear' },
    // A field the structure no longer has.
    { targetFieldId: 'old', columnName: 'Old', portalLabels: ['Legacy'] },
  ],
  settings: { autoMap: true, ignoreUnmatched: true, strictMode: false, autoPublish: true },
};

const now = new Date('2026-12-16T08:00:00Z');

function renderAndGet() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ProviderWordingCard
        providerId="ag"
        providerName="Allan Gray"
        products={[{ categoryId: 'retirement_pre', label: 'Pre-retirement' }]}
        onOpenMapping={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

function renderCard(products = [{ categoryId: 'retirement_pre', label: 'Pre-retirement' }]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onOpenMapping = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <ProviderWordingCard
        providerId="ag"
        providerName="Allan Gray"
        products={products}
        onOpenMapping={onOpenMapping}
      />
    </QueryClientProvider>,
  );
  return onOpenMapping;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchSchema.mockResolvedValue({ categoryId: 'retirement_pre', fields });
  api.fetchIntegrationConfig.mockResolvedValue(saved);
  api.saveIntegrationConfig.mockResolvedValue(undefined);
});

describe('the wording model', () => {
  it('has one row per field, saying where its wording came from', () => {
    const rows = wordingRows(fields, saved, now);
    expect(rows.map((row) => row.field)).toEqual(['Policy Number', 'Current Value', 'Premium']);
    expect(rows[0]).toMatchObject({
      labels: ['Account number', 'Investor number'],
      column: 'Account No',
      learnedFrom: 'Set by hand, 3 Dec 2026',
    });
    expect(rows[1]).toMatchObject({ labels: [], column: 'Current Value', custom: false });
    expect(rows[1]?.learnedFrom).toBe('Uses our field name');
    expect(rows[2]?.column).toBe('Premium');
  });

  it('does not date a mapping nobody saved', () => {
    const unsaved: IntegrationConfig = {
      updatedAt: now.toISOString(),
      updatedBy: 'system',
      fieldMapping: { 'Acc No': 'pn' },
      fieldBindings: [],
      settings: saved.settings,
    };
    const [row] = wordingRows(fields, unsaved, now);
    expect(row).toMatchObject({ column: 'Acc No', learnedFrom: 'Set by hand' });
  });

  it('changes only the words and column, keeping the rest of the mapping', () => {
    const next = withWording(fields, saved, {
      cv: { labels: 'Investment value, Market value', column: 'Market Value' },
      prem: { labels: '', column: '  ' },
    });
    const byId = Object.fromEntries((next.fieldBindings ?? []).map((b) => [b.targetFieldId, b]));
    expect(byId.pn).toMatchObject({
      columnName: 'Account No',
      blankBehavior: 'error',
      portalSelector: '#acc',
    });
    expect(byId.cv).toMatchObject({
      columnName: 'Market Value',
      portalLabels: ['Investment value', 'Market value'],
      blankBehavior: 'clear',
    });
    // A blank column falls back to the field's own name.
    expect(byId.prem?.columnName).toBe('Premium');
    expect(byId.old?.portalLabels).toEqual(['Legacy']);
    expect(next.settings).toEqual(saved.settings);
    expect(next.fieldMapping).toMatchObject({ 'Account No': 'pn', 'Market Value': 'cv' });
  });

  it('finds columns more than one field is read from', () => {
    const next = withWording(fields, saved, { prem: { labels: '', column: 'account no' } });
    expect(duplicateColumns(next)).toEqual(['Account No']);
    expect(duplicateColumns(saved)).toEqual([]);
  });
});

describe('ProviderWordingCard', () => {
  it('shows what the provider calls each field and the column it is read from', async () => {
    renderCard();
    expect(await screen.findByText('Account number · Investor number')).toBeTruthy();
    expect(screen.getByText("Allan Gray's wording")).toBeTruthy();
    expect(screen.getByText('Allan Gray calls it')).toBeTruthy();
    expect(screen.getAllByText('Account No').length).toBeGreaterThan(0);
    expect(screen.getByText('Set by hand, 3 Dec 2026')).toBeTruthy();
    expect(screen.getAllByText('Not set').length).toBe(2);
    expect(api.fetchIntegrationConfig).toHaveBeenCalledWith('ag', 'retirement_pre');
  });

  it('saves edited wording into the mapping', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit wording' }));
    fireEvent.change(screen.getByLabelText('Allan Gray calls it: Current Value'), {
      target: { value: 'Market value, Fund value' },
    });
    fireEvent.change(screen.getByLabelText('Spreadsheet column: Current Value'), {
      target: { value: 'Market Value' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save wording' }));
    await waitFor(() => expect(api.saveIntegrationConfig).toHaveBeenCalledTimes(1));
    const [providerId, categoryId, config] = api.saveIntegrationConfig.mock.calls[0] as [
      string,
      string,
      IntegrationConfig,
    ];
    expect([providerId, categoryId]).toEqual(['ag', 'retirement_pre']);
    expect(config.fieldBindings?.find((b) => b.targetFieldId === 'cv')).toMatchObject({
      columnName: 'Market Value',
      portalLabels: ['Market value', 'Fund value'],
      blankBehavior: 'clear',
    });
    expect(await screen.findByRole('button', { name: 'Edit wording' })).toBeTruthy();
  });

  it('edits as one block per field, not a squeezed table, with every field shown', async () => {
    const { container } = renderAndGet();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit wording' }));
    expect(container.querySelector('table')).toBeNull();
    expect(screen.getAllByLabelText(/^Allan Gray calls it: /)).toHaveLength(fields.length);
    expect(screen.getAllByLabelText(/^Spreadsheet column: /)).toHaveLength(fields.length);
  });

  it('will not save two fields read from one column', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit wording' }));
    fireEvent.change(screen.getByLabelText('Spreadsheet column: Premium'), {
      target: { value: 'Account No' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save wording' }));
    expect((await screen.findByRole('alert')).textContent).toContain('"Account No"');
    expect(api.saveIntegrationConfig).not.toHaveBeenCalled();
  });

  it('keeps the edits when the save fails', async () => {
    api.saveIntegrationConfig.mockRejectedValue(new Error('offline'));
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit wording' }));
    fireEvent.change(screen.getByLabelText('Allan Gray calls it: Premium'), {
      target: { value: 'Contribution' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save wording' }));
    await waitFor(() => expect(api.saveIntegrationConfig).toHaveBeenCalled());
    expect((screen.getByLabelText('Allan Gray calls it: Premium') as HTMLInputElement).value).toBe(
      'Contribution',
    );
  });

  it('opens blank handling and selectors on the integration page, on this product', async () => {
    const onOpenMapping = renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Blank handling and selectors' }));
    expect(onOpenMapping).toHaveBeenCalledWith('retirement_pre');
  });

  it('says when the wording could not be loaded', async () => {
    api.fetchIntegrationConfig.mockRejectedValue(new Error('offline'));
    renderCard();
    expect(
      await screen.findByText('The wording could not be loaded. Reload the page to try again.'),
    ).toBeTruthy();
  });
});
