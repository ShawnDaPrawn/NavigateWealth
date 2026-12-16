/**
 * The benefit names a provider uses in its documents, on its page (moved
 * from Document AI): which of our benefits each one means, edited and saved
 * as one record, keeping the stored product names. "Read documents again"
 * starts the bulk re-extraction preview for this provider.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  fetchProviderTerms: vi.fn(),
  saveProviderTerms: vi.fn(),
}));
const bulk = vi.hoisted(() => ({ start: vi.fn() }));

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

vi.mock('../hooks/useBulkReextract', () => ({
  useBulkReextract: () => ({
    start: bulk.start,
    findingFor: () => false,
    dialog: {
      bulkReextractProvider: null,
      setBulkReextractProvider: vi.fn(),
      bulkPreview: null,
      setBulkPreview: vi.fn(),
      bulkResults: null,
      setBulkResults: vi.fn(),
      bulkProgress: null,
      setBulkProgress: vi.fn(),
      streamingResults: [],
      setStreamingResults: vi.fn(),
      isBulkExtracting: false,
      onExecute: vi.fn(),
    },
  }),
}));

import { ProviderTermsCard } from '../components/ProviderTermsCard';
import {
  benefitName,
  termRows,
  termsToSave,
  withTerm,
  withoutTerm,
  type ProviderTerms,
} from '../providerTerms';

const stored: ProviderTerms = {
  providerId: 'disc',
  providerName: 'Discovery',
  benefitMappings: {
    'Life Plan': 'risk_life_cover',
    'Severe Illness Benefit': 'risk_severe_illness',
  },
  productMappings: { 'Classic Life': 'risk_planning' },
  updatedAt: '2026-12-03T09:00:00Z',
  updatedBy: 'admin',
};

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ProviderTermsCard providerId="disc" providerName="Discovery" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchProviderTerms.mockResolvedValue(stored);
  api.saveProviderTerms.mockResolvedValue(undefined);
});

describe('the benefit names model', () => {
  it('lists the names alphabetically with our benefit for each', () => {
    expect(termRows({ b: 'risk_disability', a: 'unknown_key' })).toEqual([
      { term: 'a', key: 'unknown_key', benefit: 'unknown_key' },
      { term: 'b', key: 'risk_disability', benefit: 'Capital Disability' },
    ]);
    expect(termRows(null)).toEqual([]);
    expect(benefitName('risk_life_cover')).toBe('Life Cover');
  });

  it('treats names that differ only in case or spacing as one, as extraction does', () => {
    const next = withTerm(stored.benefitMappings, '  life plan ', 'eb_group_life_cover');
    expect(next).toEqual({
      'Severe Illness Benefit': 'risk_severe_illness',
      'life plan': 'eb_group_life_cover',
    });
    expect(withoutTerm(next, 'life plan')).toEqual({
      'Severe Illness Benefit': 'risk_severe_illness',
    });
  });

  it('saves the edited names and keeps the stored product names', () => {
    expect(termsToSave('disc', 'Discovery', stored, { X: 'risk_life_cover' })).toEqual({
      providerId: 'disc',
      providerName: 'Discovery',
      benefitMappings: { X: 'risk_life_cover' },
      productMappings: { 'Classic Life': 'risk_planning' },
    });
    expect(termsToSave('disc', 'Discovery', null, {}).productMappings).toEqual({});
  });
});

describe('ProviderTermsCard', () => {
  it('shows each benefit name and which of our benefits it means', async () => {
    renderCard();
    expect(await screen.findByText('Life Plan')).toBeTruthy();
    expect(screen.getByText("Benefit names in Discovery's documents")).toBeTruthy();
    expect(screen.getByText('Discovery calls it')).toBeTruthy();
    expect(screen.getByText('Severe Illness / Critical Illness')).toBeTruthy();
    expect(screen.getByText('Last changed: 3 Dec 2026')).toBeTruthy();
    expect(api.fetchProviderTerms).toHaveBeenCalledWith('disc');
  });

  it('says so when the provider has no benefit names', async () => {
    api.fetchProviderTerms.mockResolvedValue(null);
    renderCard();
    expect(await screen.findByText(/No benefit names yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Read documents again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit names' })).toBeTruthy();
  });

  it('saves after a name is removed, keeping the product names', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit names' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Life Plan' }));
    expect(screen.queryByText('Life Plan')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save names' }));
    await waitFor(() => expect(api.saveProviderTerms).toHaveBeenCalledTimes(1));
    expect(api.saveProviderTerms).toHaveBeenCalledWith({
      providerId: 'disc',
      providerName: 'Discovery',
      benefitMappings: { 'Severe Illness Benefit': 'risk_severe_illness' },
      productMappings: { 'Classic Life': 'risk_planning' },
    });
    expect(await screen.findByRole('button', { name: 'Edit names' })).toBeTruthy();
  });

  it('asks for both the name and our benefit before adding one', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit names' }));
    fireEvent.change(screen.getByLabelText('New name: Discovery calls it'), {
      target: { value: 'Income Continuation' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'choose which of our benefits',
    );
    expect(screen.queryByText('Income Continuation')).toBeNull();
  });

  it('keeps the edits when the save fails', async () => {
    api.saveProviderTerms.mockRejectedValue(new Error('offline'));
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit names' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Life Plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save names' }));
    await waitFor(() => expect(api.saveProviderTerms).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Save names' })).toBeTruthy();
    expect(screen.queryByText('Life Plan')).toBeNull();
  });

  it('cancels without saving', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit names' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Life Plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Life Plan')).toBeTruthy();
    expect(api.saveProviderTerms).not.toHaveBeenCalled();
  });

  it("reads the provider's documents again", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Read documents again' }));
    expect(bulk.start).toHaveBeenCalledWith('disc', 'Discovery');
  });

  it('says when the benefit names could not be loaded', async () => {
    api.fetchProviderTerms.mockRejectedValue(new Error('offline'));
    renderCard();
    expect(
      await screen.findByText(
        'The benefit names could not be loaded. Reload the page to try again.',
      ),
    ).toBeTruthy();
  });
});
