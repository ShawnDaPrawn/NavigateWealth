/** The public Our Funds page: what it lists, how it filters, and what it says when it cannot. */
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, within } from '@/test/utils';
import type { PublicFund } from '../../shared/funds/website';

const fetchPublicFunds = vi.hoisted(() => vi.fn());
vi.mock('../../utils/funds/fundsApi', () => ({ fetchPublicFunds }));

// The bundled logos are stubbed to nothing under Vitest, so one manager is given one here.
vi.mock('../../components/shared/assets/provider-logos', async (original) => ({
  ...(await original<typeof import('../../components/shared/assets/provider-logos')>()),
  providerLogoForName: (name: string) => (name === 'Allan Gray' ? '/logos/ag.png' : undefined),
}));

import { NavigatorFundsPage } from '../pages/NavigatorFundsPage';
import { PHONE_FIRST } from '../sections/FundsTable';

const fund = (id: string, change: Partial<PublicFund> = {}): PublicFund => ({
  id,
  name: `Balanced Fund ${id}`,
  manager: 'Allan Gray',
  category: 'SA Multi-Asset High Equity',
  shareClass: 'A',
  currency: 'ZAR',
  offshore: false,
  since: 1999,
  y1: 14.2,
  y3: null,
  si: 14.1,
  annualFee: 1.52,
  sheetDate: '2026-11-30',
  sheetUrl: 'https://example.com/nov.pdf',
  ...change,
});
const WORLD = fund('2', {
  name: 'World Fund',
  manager: 'Merchant West',
  offshore: true,
  currency: 'USD',
  y1: 20,
});

const BARE = { y1: null, y3: null, si: null, annualFee: null, sheetDate: null };

const renderPage = () =>
  renderWithQueryClient(
    <MemoryRouter>
      <NavigatorFundsPage />
    </MemoryRouter>,
  );
const names = () =>
  within(screen.getByRole('table'))
    .getAllByRole('rowheader')
    .map((cell) => cell.firstChild?.textContent);

beforeEach(() => {
  fetchPublicFunds.mockReset().mockResolvedValue({ funds: [fund('1'), WORLD] });
});

describe('NavigatorFundsPage', () => {
  it('lists each fund with its figures and a link to its fact sheet', async () => {
    renderPage();
    const link = await screen.findByRole('link', {
      name: 'Fact sheet for Balanced Fund 1, Nov 2026 (opens in a new tab)',
    });
    expect(link.getAttribute('href')).toBe('https://example.com/nov.pdf');
    expect(link.getAttribute('rel')).toContain('noopener');
    const row = within(link.closest('tr')!);
    for (const text of ['14.2%', '–', '14.1%', 'from 1999', '1.52%']) {
      expect(row.getByText(text)).toBeTruthy();
    }
    expect(screen.getByText('asset managers').parentElement?.textContent).toContain('2');
  });

  it('shows no figure columns while no fund has figures', async () => {
    fetchPublicFunds.mockResolvedValue({
      funds: [
        { ...fund('1'), ...BARE },
        { ...WORLD, ...BARE, sheetUrl: null },
      ],
    });
    renderPage();
    const link = await screen.findByRole('link', { name: /^Fact sheet for Balanced Fund 1/ });
    expect(link.textContent).toContain('Fact sheet');
    expect(screen.queryByRole('button', { name: /^1 year/ })).toBeNull();
    expect(screen.queryByText('–')).toBeNull();
    expect(screen.queryByRole('link', { name: /World Fund/ })).toBeNull();
    expect(names()).toEqual(['Balanced Fund 1', 'World Fund']);
    expect(screen.queryByText(/past performance/i)).toBeNull();
  });

  it('lists the funds with figures first', async () => {
    fetchPublicFunds.mockResolvedValue({ funds: [{ ...fund('1'), ...BARE }, WORLD] });
    renderPage();
    await screen.findByRole('table');
    expect(names()).toEqual(['World Fund', 'Balanced Fund 1']);
    expect(screen.getByText(/past performance/i)).toBeTruthy();
  });

  it('filters by region, manager and search, and clears them together', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Offshore 1' }));
    expect(names()).toEqual(['World Fund']);
    expect(screen.getByText('1 of 2 funds')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search funds'), { target: { value: 'balanced' } });
    expect(screen.getByText('No funds match those filters')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(names()).toHaveLength(2);

    // A logo tile, pressed twice, turns off; a manager with no logo is under "More".
    const tile = screen.getByRole('button', { name: 'Allan Gray' });
    fireEvent.click(tile);
    expect(names()).toEqual(['Balanced Fund 1']);
    fireEvent.click(tile);
    fireEvent.change(screen.getByLabelText('More asset managers'), {
      target: { value: 'Merchant West' },
    });
    expect(names()).toEqual(['World Fund']);
  });

  it('sorts from a heading, highest return first, and from the phone list', async () => {
    renderPage();
    const oneYear = await screen.findByRole('button', { name: /^1 year/ });
    fireEvent.click(oneYear);
    expect(names()[0]).toBe('World Fund');
    expect(oneYear.closest('th')?.getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(oneYear);
    expect(names()[0]).toBe('Balanced Fund 1');
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'name' } });
    expect(oneYear.closest('th')?.getAttribute('aria-sort')).toBe('none');
  });

  it('holds back funds past the first few on a phone until asked', async () => {
    const many = Array.from({ length: PHONE_FIRST + 3 }, (_, i) => fund(`${i + 10}`));
    fetchPublicFunds.mockResolvedValue({ funds: many });
    const { container } = renderPage();
    const showAll = await screen.findByRole('button', { name: 'Show more funds' });
    expect(container.querySelectorAll('tr[data-late]')).toHaveLength(3);
    fireEvent.click(showAll);
    expect(container.querySelectorAll('tr[data-late]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Show more funds' })).toBeNull();
  });

  it('draws a long list fifty at a time, and starts over on a new order', async () => {
    const many = Array.from({ length: 130 }, (_, i) => fund(`${i + 100}`));
    fetchPublicFunds.mockResolvedValue({ funds: many });
    const { container } = renderPage();
    const rows = () => container.querySelectorAll('tbody tr').length;
    const more = await screen.findByRole('button', { name: 'Show more funds' });
    expect(rows()).toBe(50);
    fireEvent.click(more);
    expect(rows()).toBe(100);
    fireEvent.click(more);
    expect(rows()).toBe(130);
    fireEvent.click(screen.getByRole('button', { name: /^1 year/ }));
    expect(rows()).toBe(50);
  });

  it('keeps an empty list out of search engines', async () => {
    fetchPublicFunds.mockResolvedValue({ funds: [] });
    renderPage();
    expect(await screen.findByText('Our fund list will be here soon')).toBeTruthy();
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex, follow',
    );
  });

  it('offers another try when the list does not load', async () => {
    fetchPublicFunds.mockRejectedValueOnce(new Error('down'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('World Fund')).toBeTruthy();
  });
});
