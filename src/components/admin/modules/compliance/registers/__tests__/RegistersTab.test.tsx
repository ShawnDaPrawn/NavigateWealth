import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { REGISTERS } from '../../../../../../shared/compliance';
import { APIError } from '../../../../../../utils/api/client';
import { complianceApi } from '../../api';
import { PageTitleContext } from '../../pageTitle';
import { buildRegisterSheet, saveWorkbook, writeRegistersWorkbook } from '../excel';
import { RegistersTab } from '../RegistersTab';
import { access, entryFixture, fakePages, overviewFixture, renderScreen } from './harness';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  complianceApi: {
    overview: vi.fn(),
    register: vi.fn(),
    addEntry: vi.fn(),
    updateEntry: vi.fn(),
    deleteEntry: vi.fn(),
    raiseConcern: vi.fn(),
  },
}));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    canDo: (_module: string, capability: string) => access.caps.has(capability),
    isSuperAdmin: false,
  }),
}));
vi.mock('../../subjects', () => ({
  usePeople: () => ({
    people: [
      { id: 's1', kind: 'staff', name: 'Tebogo Sithole', roleLabel: 'Adviser', adviserId: '' },
      { id: 'c1', kind: 'individual', name: 'Elsa van Wyk', roleLabel: 'Client', adviserId: 's1' },
    ],
    isLoading: false,
  }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../excel', async (original) => ({
  ...(await original<typeof import('../excel')>()),
  writeRegistersWorkbook: vi.fn(),
  saveWorkbook: vi.fn(),
}));

const api = vi.mocked(complianceApi);
const write = vi.mocked(writeRegistersWorkbook);
const save = vi.mocked(saveWorkbook);

const complaints = [
  entryFixture('complaints', 'e1', {
    reference: 'C-001',
    received: '2026-10-02',
    client: 'Elsa van Wyk',
    about: 'Fee was not explained',
    category: 'Fees and costs',
    status: 'Open',
  }),
  entryFixture('complaints', 'e2', {
    reference: 'C-002',
    received: '2025-03-10',
    client: 'Sipho Dlamini',
    status: 'Resolved',
  }),
];

beforeEach(() => {
  vi.clearAllMocks();
  access.all();
  api.overview.mockResolvedValue(
    overviewFixture({
      registerAttention: [{ registerId: 'complaints', name: 'Complaints', count: 2 }],
    }),
  );
  api.register.mockResolvedValue([]);
  api.addEntry.mockImplementation(async (registerId, values) =>
    entryFixture(registerId, 'new', values),
  );
  api.updateEntry.mockImplementation(async (registerId, id, values) =>
    entryFixture(registerId, id, values),
  );
  api.deleteEntry.mockResolvedValue({ ok: true });
  api.raiseConcern.mockResolvedValue({ ok: true });
  write.mockResolvedValue(new ArrayBuffer(8));
});

describe('Registers: landing', () => {
  it('lists all twenty-one registers by group with their basis, guidance and attention counts', async () => {
    const pages = fakePages();
    renderScreen(<RegistersTab pages={pages} />);
    expect(REGISTERS).toHaveLength(21);
    expect(screen.getByText('21 registers')).toBeDefined();
    const conduct = within(screen.getByRole('region', { name: 'Conduct' }));
    expect(conduct.getByText('Complaints')).toBeDefined();
    expect(conduct.getByText('FAIS General Code s16–20')).toBeDefined();
    expect(conduct.getByText(/Acknowledge within 3 business days/)).toBeDefined();
    expect(await conduct.findByText('2')).toBeDefined();
    expect(screen.getByRole('region', { name: 'Money laundering control' })).toBeDefined();
    expect(screen.getByLabelText('Compliance officer only')).toBeDefined();
    expect(screen.getAllByText('Built from risk reports').length).toBeGreaterThan(0);

    fireEvent.click(conduct.getByText('Complaints'));
    expect(pages.openRegister).toHaveBeenCalledWith('complaints');
  });

  it('says when it could not read what needs attention, and shows the counts once it can', async () => {
    api.overview.mockRejectedValueOnce(new Error('down'));
    renderScreen(<RegistersTab pages={fakePages()} />);
    const said = await screen.findByRole('alert');
    expect(said.textContent).toContain("Couldn't read what needs attention");
    fireEvent.click(within(said).getByRole('button', { name: 'Try again' }));
    const conduct = within(screen.getByRole('region', { name: 'Conduct' }));
    expect(await conduct.findByText('2')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('searches by name, law and guidance', () => {
    renderScreen(<RegistersTab pages={fakePages()} />);
    fireEvent.change(screen.getByLabelText('Search registers'), { target: { value: 'gift' } });
    expect(screen.getByText('1 of 21 registers')).toBeDefined();
    expect(screen.getByText('Gifts and financial interests')).toBeDefined();
    expect(screen.queryByText('Complaints')).toBeNull();
    fireEvent.change(screen.getByLabelText('Search registers'), { target: { value: 'zzzz' } });
    expect(screen.getByText('No register matches')).toBeDefined();
  });

  it('downloads every register in one workbook, leaving the restricted one out for most people', async () => {
    access.only('view');
    renderScreen(<RegistersTab pages={fakePages()} />);
    fireEvent.click(screen.getByRole('button', { name: /Download all registers/ }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(api.register).toHaveBeenCalledTimes(20);
    expect(api.register).not.toHaveBeenCalledWith('fic-reports');
    expect(write.mock.calls[0][0]).toHaveLength(20);
    expect(save.mock.calls[0][1]).toMatch(
      /^Navigate Wealth compliance registers \d{4}-\d{2}-\d{2}\.xlsx$/,
    );
    expect(vi.mocked(toast.success).mock.calls[0][0]).toMatch(
      /20 registers downloaded. The Reports/,
    );
  });

  it('includes the restricted register for the compliance officer, and reports a failure', async () => {
    renderScreen(<RegistersTab pages={fakePages()} />);
    fireEvent.click(screen.getByRole('button', { name: /Download all registers/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('21 registers downloaded'));
    const names = write.mock.calls[0][0].map((s) => s.sheetName.toLowerCase());
    expect(new Set(names).size).toBe(21);

    api.register.mockRejectedValue(new Error('Server is down'));
    fireEvent.click(screen.getByRole('button', { name: /Download all registers/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Server is down'));
  });

  it('lets anyone raise a concern', async () => {
    access.only('view');
    renderScreen(<RegistersTab pages={fakePages()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Raise a concern' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Who is it about?'), { target: { value: 'A Client' } });
    fireEvent.change(dialog.getByLabelText('What did you see?'), {
      target: { value: 'Unexplained funds' },
    });
    fireEvent.change(dialog.getByLabelText('When did you notice it?'), {
      target: { value: '2026-11-27' },
    });
    api.raiseConcern.mockRejectedValueOnce(new Error('Could not send'));
    fireEvent.click(dialog.getByRole('button', { name: 'Send to the compliance officer' }));
    expect((await dialog.findByRole('alert')).textContent).toContain('Could not send');
    fireEvent.click(dialog.getByRole('button', { name: 'Send to the compliance officer' }));
    await waitFor(() => expect(api.raiseConcern).toHaveBeenCalledTimes(2));
    expect(api.raiseConcern.mock.calls[1][0]).toEqual({
      subject: 'A Client',
      type: 'Suspicious transaction',
      what: 'Unexplained funds',
      found: '2026-11-27',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('Registers: one register', () => {
  const open = (id: string) => fakePages({ registerId: id });

  it('names itself, shows its entries with status pills, and filters them', async () => {
    api.register.mockResolvedValue(complaints);
    const setTitle = vi.fn();
    const pages = open('complaints');
    renderScreen(
      <PageTitleContext.Provider value={setTitle}>
        <RegistersTab pages={pages} />
      </PageTitleContext.Provider>,
    );
    expect(screen.getByRole('heading', { name: 'Complaints' })).toBeDefined();
    expect(setTitle).toHaveBeenCalledWith('Complaints');
    expect(screen.getByText('FAIS General Code s16–20')).toBeDefined();
    expect((await screen.findAllByText('C-001')).length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Received' })).toBeDefined();
    expect(screen.getAllByText('2 Oct 2026').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Open')[0].className).toContain('ds-pill');
    expect(screen.getByText('2 entries')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Search this register'), { target: { value: 'sipho' } });
    expect(screen.queryByText('C-001')).toBeNull();
    expect(screen.getByText('1 of 2 entries')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Search this register'), {
      target: { value: 'nobody' },
    });
    expect(screen.getByText('No entries match')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Search this register'), { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: '2025' }));
    expect(screen.queryByText('C-001')).toBeNull();
    expect(screen.getAllByText('C-002').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'All years' }));

    fireEvent.keyDown(screen.getByRole('button', { name: '+ Status' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Resolved/ }));
    await waitFor(() => expect(screen.queryByText('C-001')).toBeNull());
    expect(screen.getByRole('button', { name: 'Status: Resolved' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Back to registers' }));
    expect(pages.close).toHaveBeenCalled();
  });

  it('adds an entry, showing what is missing first', async () => {
    renderScreen(<RegistersTab pages={open('complaints')} />);
    expect(await screen.findByText('No complaints yet')).toBeDefined();
    fireEvent.click(screen.getAllByRole('button', { name: 'Add entry' })[0]);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Add to complaints')).toBeDefined();
    fireEvent.click(dialog.getByRole('button', { name: 'Add entry' }));
    expect(dialog.getByText('Enter received.')).toBeDefined();
    expect(dialog.getByText('Enter client.')).toBeDefined();
    expect(api.addEntry).not.toHaveBeenCalled();

    fireEvent.change(dialog.getByLabelText(/^Received/), { target: { value: '2026-11-20' } });
    fireEvent.change(dialog.getByLabelText(/^Client/), { target: { value: 'Elsa van Wyk' } });
    fireEvent.change(dialog.getByLabelText('About'), { target: { value: 'Late statement' } });
    fireEvent.change(dialog.getByLabelText('Category'), { target: { value: 'Service' } });
    api.addEntry.mockRejectedValueOnce(new Error('Not saved'));
    fireEvent.click(dialog.getByRole('button', { name: 'Add entry' }));
    expect((await dialog.findByRole('alert')).textContent).toBe('Not saved');
    fireEvent.click(dialog.getByRole('button', { name: 'Add entry' }));
    await waitFor(() => expect(api.addEntry).toHaveBeenCalledTimes(2));
    expect(api.addEntry.mock.calls[1][0]).toBe('complaints');
    expect(api.addEntry.mock.calls[1][1]).toMatchObject({
      received: '2026-11-20',
      client: 'Elsa van Wyk',
      about: 'Late statement',
      category: 'Service',
      status: 'Open',
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Entry added'));
  });

  it('edits an entry and deletes one after confirming', async () => {
    api.register.mockResolvedValue(complaints);
    renderScreen(<RegistersTab pages={open('complaints')} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Edit C-001' }))[0]);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Edit entry')).toBeDefined();
    expect(dialog.getByText(/Added by Shawn Francisco/)).toBeDefined();
    fireEvent.change(dialog.getByLabelText('Status'), { target: { value: 'Resolved' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.updateEntry).toHaveBeenCalled());
    expect(api.updateEntry.mock.calls[0].slice(0, 2)).toEqual(['complaints', 'e1']);
    expect(api.updateEntry.mock.calls[0][2]).toMatchObject({ status: 'Resolved' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete C-002' })[0]);
    let confirm = within(await screen.findByRole('alertdialog'));
    expect(confirm.getByText(/Registers are legal records/)).toBeDefined();
    fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.deleteEntry).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete C-002' })[0]);
    confirm = within(await screen.findByRole('alertdialog'));
    fireEvent.click(confirm.getByRole('button', { name: 'Delete entry' }));
    await waitFor(() => expect(api.deleteEntry).toHaveBeenCalledWith('complaints', 'e2'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Entry deleted'));
  });

  it('hides add, edit and delete from someone who may only view', async () => {
    access.only('view');
    api.register.mockResolvedValue(complaints);
    renderScreen(<RegistersTab pages={open('complaints')} />);
    expect((await screen.findAllByText('C-001')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Add entry' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull();
  });

  it('downloads the register for the chosen year', async () => {
    api.register.mockResolvedValue(complaints);
    renderScreen(<RegistersTab pages={open('complaints')} />);
    await screen.findAllByText('C-001');
    fireEvent.click(screen.getByRole('button', { name: '2026' }));
    fireEvent.click(screen.getByRole('button', { name: /Download as Excel/ }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    const [sheet] = write.mock.calls[0][0];
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.meta).toContain('1 entry for 2026');
    expect(save.mock.calls[0][1]).toMatch(/^Navigate Wealth Complaints register 2026 /);
    expect(toast.success).toHaveBeenCalledWith('Excel file downloaded');

    write.mockRejectedValueOnce(new Error('Out of memory'));
    fireEvent.click(screen.getByRole('button', { name: /Download as Excel/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Out of memory'));
  });

  it('keeps registers built from risk reports read-only and opens the report behind a row', async () => {
    api.register.mockResolvedValue([
      entryFixture('due-diligence', 'r7', {
        client: 'Thandi Mokoena',
        score: '12',
        rating: 'High',
        nextReview: '2027-11-01',
      }),
    ]);
    const pages = open('due-diligence');
    renderScreen(<RegistersTab pages={pages} />);
    expect(screen.getByText('This register fills itself.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Add entry' })).toBeNull();
    fireEvent.click(
      (await screen.findAllByRole('button', { name: 'Open the report for Thandi Mokoena' }))[0],
    );
    expect(pages.openReport).toHaveBeenCalledWith('r7');
    expect(screen.getAllByText('High')[0].className).toContain('ds-pill');
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
  });

  it('builds the beneficial ownership register from the entity records and opens the entity', async () => {
    api.register.mockResolvedValue([
      entryFixture('beneficial-ownership', 'e1~p1', {
        entity: 'Acme Trading (Pty) Ltd',
        kind: 'Company',
        registration: '2015/123456/07',
        owner: 'Ayanda Zulu',
        basis: 'Holds 60% directly',
        percentage: '60%',
        identity: 'Verified: Smart ID card, 20 Nov 2026',
        identified: '2026-11-10',
        relationship: 'Active',
      }),
      entryFixture('beneficial-ownership', 't1', {
        entity: 'The Zulu Family Trust',
        kind: 'Trust',
        owner: 'None identified',
      }),
    ]);
    const pages = open('beneficial-ownership');
    renderScreen(<RegistersTab pages={pages} />);
    expect(screen.getByText('Built from company and trust records')).toBeDefined();
    expect(screen.getByText(/shows who the beneficial owners are today/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Add entry' })).toBeNull();
    expect((await screen.findAllByText('Holds 60% directly')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Open the report for/ })).toBeNull();

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Open the record of Acme Trading (Pty) Ltd' })[0],
    );
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'company', id: 'e1' });
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Open the record of The Zulu Family Trust' })[0],
    );
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'trust', id: 't1' });
  });

  it('says so when a reports register is empty', async () => {
    renderScreen(<RegistersTab pages={open('pep')} />);
    expect(
      await screen.findByText('Entries appear here when risk reports are finalised.'),
    ).toBeDefined();
  });

  it('shows gift running totals and flags a pair over the yearly limit', async () => {
    api.register.mockResolvedValue([
      entryFixture('gifts', 'g1', {
        date: '2026-02-01',
        person: 'Tebogo Sithole',
        thirdParty: 'Acme Life',
        value: '800',
      }),
      entryFixture('gifts', 'g2', {
        date: '2026-06-01',
        person: 'Tebogo Sithole',
        thirdParty: 'Acme Life',
        value: '700',
      }),
      entryFixture('gifts', 'g3', {
        date: '2026-06-02',
        person: 'Megan Jacobs',
        thirdParty: 'Beta Fund',
        value: '100',
      }),
    ]);
    renderScreen(<RegistersTab pages={open('gifts')} />);
    expect(
      await screen.findByText('Over the R 1 000 yearly limit for one third party.'),
    ).toBeDefined();
    expect(screen.getByText('Tebogo Sithole and Acme Life (2026).')).toBeDefined();
    expect(screen.getByRole('columnheader', { name: 'Total this year' })).toBeDefined();
    expect(screen.getAllByText(/R 1 500 of R 1 000/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/R 100 of R 1 000/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Add entry' })[0]);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/Over R 1 000 is flagged/)).toBeDefined();
    expect(dialog.getByText('In rand.')).toBeDefined();
  });

  it('opens the FIC register for the compliance officer with deadlines up front', async () => {
    api.register.mockResolvedValue([
      entryFixture('fic-reports', 'f1', {
        type: 'Cash over R49 999.99',
        subject: 'A Client',
        found: '2020-01-06',
        deadline: '2020-01-09',
        status: 'Being assessed',
      }),
      entryFixture('fic-reports', 'f2', {
        type: 'Suspicious transaction',
        subject: 'B Client',
        found: '2026-01-05',
        deadline: '2026-01-26',
        filed: '2026-01-20',
        status: 'Filed in time',
      }),
      entryFixture('fic-reports', 'f3', {
        subject: 'C Client',
        found: '2026-02-01',
        status: 'No report needed',
      }),
    ]);
    renderScreen(<RegistersTab pages={open('fic-reports')} />);
    expect(screen.getByText('Deadlines run in business days from the date found.')).toBeDefined();
    expect(screen.getByText(/Never tell the person a report was made/)).toBeDefined();
    expect((await screen.findAllByText('File by 9 Jan 2020')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/overdue/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText('26 Jan 2026').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Add entry' })[0]);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/Leave empty to work it out: 15 business days/)).toBeDefined();
    fireEvent.change(dialog.getByLabelText('Type'), { target: { value: 'Cash over R49 999.99' } });
    fireEvent.change(dialog.getByLabelText(/^Found/), { target: { value: '2026-11-27' } });
    expect(dialog.getByText(/3 business days from the date found: 2 Dec 2026/)).toBeDefined();
    fireEvent.click(dialog.getByRole('button', { name: 'Add entry' }));
    await waitFor(() => expect(api.addEntry).toHaveBeenCalled());
    expect(api.addEntry.mock.calls[0][1]).toMatchObject({ deadline: '2026-12-02' });
  });

  it('keeps the FIC register closed to everyone else, and offers to raise a concern', async () => {
    access.only('view', 'create', 'edit');
    renderScreen(<RegistersTab pages={open('fic-reports')} />);
    expect(screen.getByText('Only the compliance officer can open this register')).toBeDefined();
    expect(screen.getByText(/criminal offence \(FICA section/)).toBeDefined();
    expect(api.register).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Download as Excel/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Raise a concern' })[0]);
    expect(await screen.findByRole('dialog')).toBeDefined();
  });

  it('shows the same explanation when the server refuses', async () => {
    api.register.mockRejectedValue(new APIError('Forbidden', 403));
    renderScreen(<RegistersTab pages={open('fic-reports')} />);
    expect(
      await screen.findByText('Only the compliance officer can open this register'),
    ).toBeDefined();
  });

  it('offers to try again when a register does not load, and handles an unknown register', async () => {
    api.register.mockRejectedValue(new Error('down'));
    const { unmount } = renderScreen(<RegistersTab pages={open('complaints')} />);
    expect(await screen.findByText(/This register could not be loaded/)).toBeDefined();
    unmount();

    const pages = open('nope');
    renderScreen(<RegistersTab pages={pages} />);
    expect(screen.getByText('Register not found')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Back to registers' }));
    expect(pages.close).toHaveBeenCalled();
  });
});

describe('the mocked excel module', () => {
  it('still builds real sheets', () => {
    const definition = REGISTERS[0];
    expect(buildRegisterSheet(definition, [], { exportedOn: '2026-11-29' }).rows).toEqual([]);
  });
});
