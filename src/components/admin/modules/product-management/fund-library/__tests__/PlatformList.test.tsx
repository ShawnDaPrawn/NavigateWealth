/** Adding a platform's list from a real Excel file: what it asks, and what it saves. */
import { MemoryRouter } from 'react-router';
import * as XLSX from 'xlsx';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';

const api = vi.hoisted(() => ({
  list: vi.fn(),
  usage: vi.fn(),
  platforms: vi.fn(),
  importPlatform: vi.fn(),
}));
let superAdmin = true;

vi.mock('@/utils/funds/fundsApi', () => ({
  fundsApi: new Proxy({}, { get: (_t, key: string) => (arg: unknown) => api[key as 'list'](arg) }),
}));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: superAdmin }),
}));
vi.mock('../../hooks/useProviders', () => ({
  useProviders: () => ({ providers: [{ name: 'Allan Gray' }, { name: 'Hollard ' }] }),
}));

import { PlatformList } from '../PlatformList';

const FUND = {
  id: 'f1',
  name: 'Allan Gray Balanced Fund',
  manager: 'Allan Gray',
  isin: 'ZAE000001012',
  shareClass: 'A',
  currency: 'ZAR',
  annualCost: 1.4,
  archived: false,
  onWebsite: true,
};

function excel(rows: string[][], links: Record<string, string> = {}): File {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  for (const [cell, Target] of Object.entries(links)) sheet[cell].l = { Target };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Read me']]), 'Notes');
  XLSX.utils.book_append_sheet(book, sheet, 'Funds');
  const data = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const file = new File([data], 'funds.xlsx');
  // jsdom's File has no arrayBuffer.
  file.arrayBuffer = async () => data;
  return file;
}
const LIST = excel(
  [
    ['Fund name', 'Manager', 'ISIN', 'TIC', 'Fact sheet'],
    ['Allan Gray Balanced Fund (A)', 'Allan Gray', 'ZAE000001012', '1.40%', ''],
    ['Allan Gray Balanced Fund (C)', 'Allan Gray', 'ZAE000001020', '1.10%', ''],
    ['Coronation Top 20 Fund (P)', 'Coronation', 'ZAE000001038', '0.90%', ''],
    ['Coronation Top 20 Fund (A)', 'Coronation', 'ZAE000001046', '1.30%', 'View'],
    ['Satrix 40 Index Fund (A)', 'Satrix', 'ZAE000001053', '0.40%', ''],
  ],
  { E5: 'https://example.com/top20.pdf' },
);

async function openFile(file: File, platform = 'allan gray') {
  renderWithQueryClient(
    <MemoryRouter>
      <PlatformList onBack={vi.fn()} />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText('Platform'), { target: { value: platform } });
  await waitFor(() =>
    expect(
      (screen.getByRole('button', { name: 'Choose Excel or CSV file' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.change(screen.getByLabelText('Fund list file'), { target: { files: [file] } });
}

beforeEach(() => {
  superAdmin = true;
  for (const mock of Object.values(api)) mock.mockReset();
  api.list.mockResolvedValue({ funds: [FUND], truncated: false });
  api.usage.mockResolvedValue({ counts: {} });
  api.platforms.mockResolvedValue({
    links: [
      {
        platform: 'Allan Gray',
        isin: 'ZAE000001061',
        fundId: 'f1',
        shareClass: 'B',
        annualCost: null,
        seenOn: '2026-11-01',
      },
    ],
  });
  api.importPlatform.mockResolvedValue({
    added: 1,
    linked: 2,
    removed: 1,
    offWebsite: [],
    refused: [],
  });
});

describe('PlatformList', () => {
  it('stops at a file no fund could be read from, which would empty the platform', async () => {
    await openFile(
      excel([
        ['Fund name', 'ISIN'],
        ['Allan Gray Balanced Fund (A)', 'ZAE0000010'],
      ]),
    );
    expect(await screen.findByText(/No fund in the file could be read/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  });

  it('keeps a fund on the platform when only its currency is missing', async () => {
    api.platforms.mockResolvedValue({
      links: [
        {
          platform: 'Allan Gray',
          isin: 'IE0000001101',
          fundId: 'f1',
          shareClass: null,
          annualCost: null,
          seenOn: '2026-11-01',
        },
      ],
    });
    await openFile(
      excel([
        ['Fund name', 'Manager', 'ISIN'],
        ['Allan Gray Balanced Fund (A)', 'Allan Gray', 'ZAE000001012'],
        ['World Fund', 'Orbis', 'IE0000001101'],
      ]),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.importPlatform).toHaveBeenCalled());
    expect(api.importPlatform.mock.calls[0][0]).toMatchObject({ remove: [] });
  });

  it('takes no changes while a save runs, so none is lost with it', async () => {
    let finish = (_: unknown) => {};
    api.importPlatform.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await openFile(LIST);
    const box = await screen.findByRole('checkbox', { name: 'Add Coronation Top 20 Fund' });
    const locked = () =>
      box.matches(':disabled') && screen.getByLabelText('Platform').matches(':disabled');
    fireEvent.click(box);
    expect(locked()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save and add 1' }));
    await waitFor(() => expect(locked()).toBe(true));
    finish({ added: 1, linked: 0, removed: 0, offWebsite: [], refused: [] });
    expect(await screen.findByText(/1 fund added\./)).toBeTruthy();
    expect(screen.getByLabelText('Platform').matches(':disabled')).toBe(false);
  });

  it('saves what was matched, settled and chosen', async () => {
    await openFile(LIST);
    expect(
      await screen.findByText('1 fund still to decide. Saving now leaves it out.'),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'No longer on Allan Gray' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Same fund' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Coronation Top 20 Fund' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and add 1' }));

    expect(
      await screen.findByText(/1 fund added\. 2 funds matched on Allan Gray\. 1 fund no longer/),
    ).toBeTruthy();
    expect(api.importPlatform).toHaveBeenCalledWith({
      platform: 'Allan Gray',
      links: [
        { isin: 'ZAE000001012', shareClass: 'A', annualCost: 1.4, fundId: 'f1' },
        { isin: 'ZAE000001020', shareClass: 'C', annualCost: 1.1, fundId: 'f1' },
      ],
      add: [
        expect.objectContaining({
          name: 'Coronation Top 20 Fund',
          isin: 'ZAE000001046',
          sheetUrl: 'https://example.com/top20.pdf',
          others: [{ isin: 'ZAE000001038', shareClass: 'P', annualCost: 0.9 }],
        }),
      ],
      remove: ['ZAE000001061'],
    });
  });

  it('adds another class when it is chosen, and a separate fund under its own name', async () => {
    await openFile(LIST);
    fireEvent.click(await screen.findByRole('button', { name: 'Separate fund' }));
    fireEvent.change(screen.getByLabelText('Share class of Coronation Top 20 Fund'), {
      target: { value: 'ZAE000001038' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save and add 2' }));
    await waitFor(() => expect(api.importPlatform).toHaveBeenCalled());
    const { add, links } = api.importPlatform.mock.calls[0][0];
    expect(add.map((f: { name: string; isin: string }) => [f.name, f.isin])).toEqual([
      ['Coronation Top 20 Fund', 'ZAE000001038'],
      ['Allan Gray Balanced Fund (C)', 'ZAE000001020'],
    ]);
    expect(links).toHaveLength(1);
  });

  it('searches the new funds, and keeps a choice made before', async () => {
    await openFile(LIST);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Add Satrix 40 Index Fund' }));
    fireEvent.change(screen.getByLabelText('Search new funds'), {
      target: { value: 'coronation' },
    });
    const list = screen.getByRole('heading', { name: 'Not in the library' }).closest('section')!;
    expect(within(list).queryByText('Satrix 40 Index Fund')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save and add 1' })).toBeTruthy();
  });

  it('selects every new fund the search finds', async () => {
    await openFile(LIST);
    fireEvent.change(await screen.findByLabelText('Search new funds'), {
      target: { value: 'coronation' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select 1' }));
    expect(screen.getByRole('button', { name: 'Save and add 1' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search new funds'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Select 1' }));
    expect(screen.getByRole('button', { name: 'Save and add 2' })).toBeTruthy();
  });

  it('keeps the choices when saving fails', async () => {
    api.importPlatform.mockRejectedValue(new Error('Request failed (500)'));
    await openFile(LIST);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Add Satrix 40 Index Fund' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and add 1' }));
    expect(await screen.findByText('Request failed (500)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save and add 1' })).toBeTruthy();
  });

  it('says so when a file holds no fund list', async () => {
    await openFile(excel([['Name', 'Price']]));
    expect(
      await screen.findByText('The file has no list with a fund name column and an ISIN column.'),
    ).toBeTruthy();
  });

  it('is for a super admin', async () => {
    superAdmin = false;
    renderWithQueryClient(
      <MemoryRouter>
        <PlatformList onBack={vi.fn()} />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Only a super admin can add a platform list.')).toBeTruthy();
    expect(screen.queryByLabelText('Platform')).toBeNull();
  });
});
