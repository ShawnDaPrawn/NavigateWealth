/**
 * Products (design PM-Products): every product structure in one list, with
 * its fields, the providers that offer it, when it was last saved and what it
 * still needs. A row opens the structure on a page of its own.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  fetchProviders: vi.fn(),
  fetchSchema: vi.fn(),
  fetchAllSchemas: vi.fn(),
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
vi.mock('../components/SchemaEditor', () => ({
  SchemaEditor: ({ selectedCategoryId }: { selectedCategoryId: string }) => (
    <p>editor for {selectedCategoryId}</p>
  ),
}));
vi.mock('../components/StructurePreviewDialog', () => ({
  StructurePreviewDialog: ({ open, name }: { open: boolean; name: string }) =>
    open ? <p>preview of {name}</p> : null,
}));

import { ProductManagementTab } from '../ProductManagementTab';
import { savedLabel, structureToAdd } from '../productStructures';

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}

function renderAt(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A data router, as in the app: the structure page's unsaved-changes guard needs one.
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <QueryClientProvider client={client}>
            <ProductManagementTab />
            <Where />
          </QueryClientProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  return render(<RouterProvider router={router} />);
}

const provider = (id: string, categoryIds: string[]) => ({
  id,
  name: id,
  categoryIds,
  active: true,
  brokerConsultants: [],
  supportedProducts: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchProviders.mockResolvedValue([
    provider('Discovery', ['risk_planning', 'retirement_pre']),
    provider('Allan Gray', ['retirement_pre', 'investments_voluntary']),
  ]);
  api.fetchAllSchemas.mockResolvedValue({
    risk_planning: {
      fields: [
        { id: 'a', type: 'text' },
        { id: 'b', type: 'currency' },
      ],
      updatedAt: '2026-09-28T10:00:00Z',
    },
    retirement_pre: {
      fields: [{ id: 'f', type: 'fund_table' }],
      updatedAt: '2026-01-28T10:00:00Z',
    },
    investments_voluntary: { fields: [{ id: 'f', type: 'fund_table' }] },
  });
  api.fetchSchema.mockResolvedValue({ categoryId: 'retirement_pre', fields: [{ id: 'f' }] });
});

describe('structureToAdd and savedLabel', () => {
  it('names the fund and beneficiary fields a structure still lacks', () => {
    expect(structureToAdd('retirement_pre', [])).toBe('Funds and Beneficiaries to add');
    expect(structureToAdd('retirement_pre', [{ type: 'fund_table' }])).toBe('Beneficiaries to add');
    expect(structureToAdd('investments_voluntary', [{ type: 'fund_table' }])).toBe('');
    expect(structureToAdd('risk_planning', [])).toBe('');
  });

  it('says when a structure was saved, and nothing for one never saved', () => {
    expect(savedLabel('2026-09-28T10:00:00Z')).toBe('Saved 28 Sep 2026');
    expect(savedLabel(undefined)).toBe('');
    expect(savedLabel('not a date')).toBe('');
  });
});

describe('Products list', () => {
  it('lists every structure with its fields, providers, last save and what it needs', async () => {
    renderAt('/?tab=products');
    const risk = (await screen.findByRole('button', { name: 'Risk planning' })).closest('tr')!;
    expect(within(risk).getByText('2')).toBeTruthy();
    expect(within(risk).getByText('1')).toBeTruthy();
    expect(within(risk).getAllByText(/Saved 28 Sep 2026/).length).toBeGreaterThan(0);

    const pre = screen.getByRole('button', { name: 'Pre-retirement' }).closest('tr')!;
    expect(within(pre).getByText('Beneficiaries to add')).toBeTruthy();

    // Never saved: the built-in structure, and the stored one without a date.
    const fixed = screen.getByRole('button', { name: 'Post-retirement (fixed annuity)' });
    expect(within(fixed.closest('tr')!).getAllByText(/Built-in, never saved/).length).toBe(2);
    // The general employee benefits structure is retired: risk and retirement only.
    expect(screen.queryByRole('button', { name: 'Employee benefits (general)' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /./ }).length).toBe(11);
  });

  it('opens a structure on its own page, and goes back to the list', async () => {
    renderAt('/?tab=products');
    fireEvent.click(await screen.findByRole('button', { name: 'Pre-retirement' }));
    expect(screen.getByTestId('where').textContent).toBe('?tab=products&structure=retirement_pre');
    expect(await screen.findByRole('heading', { level: 1, name: 'Pre-retirement' })).toBeTruthy();
    expect(await screen.findByText('1 field, offered by 2 providers')).toBeTruthy();
    expect(screen.getByText('editor for retirement_pre')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Products' }));
    expect(screen.getByTestId('where').textContent).toBe('?tab=products');
    expect(await screen.findByRole('button', { name: 'Risk planning' })).toBeTruthy();
  });

  it('adds a field, previews and saves from the page header', async () => {
    renderAt('/?tab=products&structure=retirement_pre');
    expect(await screen.findByText('1 field, offered by 2 providers')).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save structure' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    expect(await screen.findByText('2 fields, offered by 2 providers')).toBeTruthy();
    expect(save.disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Preview on a policy' }));
    expect(screen.getByText('preview of Pre-retirement')).toBeTruthy();
  });

  it('shows the list for an unknown structure in the address', async () => {
    renderAt('/?tab=products&structure=life_cover');
    expect(await screen.findByRole('button', { name: 'Risk planning' })).toBeTruthy();
  });

  it('says the list cannot load when the providers fail, not that none offer it, and retries both', async () => {
    api.fetchProviders.mockRejectedValue(new Error('Request failed (500)'));
    renderAt('/?tab=products');
    expect(await screen.findByText('Unable to load the product structures')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Risk planning' })).toBeNull();

    api.fetchProviders.mockResolvedValue([provider('Discovery', ['risk_planning'])]);
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    const risk = (await screen.findByRole('button', { name: 'Risk planning' })).closest('tr')!;
    expect(within(risk).getByText('1')).toBeTruthy();
  });

  it('leaves the provider count off a structure page when the providers fail', async () => {
    api.fetchProviders.mockRejectedValue(new Error('Request failed (500)'));
    renderAt('/?tab=products&structure=retirement_pre');
    expect(await screen.findByText('1 field')).toBeTruthy();
    expect(screen.queryByText(/no providers yet/)).toBeNull();
  });

  it('says so when the structures cannot load', async () => {
    api.fetchAllSchemas.mockRejectedValue(new Error('Request failed (500)'));
    renderAt('/?tab=products');
    expect(await screen.findByText('Unable to load the product structures')).toBeTruthy();
  });
});
