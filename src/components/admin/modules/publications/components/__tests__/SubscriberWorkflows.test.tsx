import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { fireEvent, screen, renderWithQueryClient, waitFor, within } from '@/test/utils';
import { utils as sheets, type WorkBook } from 'xlsx';
import { toast } from 'sonner';
import type { Subscriber } from '../../types';
import { parseSubscriberFile, deriveUnsubscribeReason } from '../../utils/subscribers';
import { NewsletterSubscribers } from '../NewsletterSubscribers';

const download = vi.hoisted(() => vi.fn());
vi.mock('xlsx', async (load) => ({
  ...(await load<typeof import('xlsx')>()),
  writeFile: download,
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('@/utils/api/config', () => ({ getModuleUrl: (name: string) => '/' + name }));
vi.mock('@/utils/api/client', () => ({ api: { post: vi.fn() } }));
vi.mock('@/utils/supabase/info', () => ({ projectId: 'fixture', publicAnonKey: 'anon' }));
vi.mock('@/utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'staff' } } }) },
  }),
}));

const active: Subscriber = {
  email: 'active@example.test',
  firstName: 'Morgan',
  surname: 'Example',
  name: 'Morgan Example',
  active: true,
  confirmed: true,
  source: 'Footer Newsletter',
  subscribedAt: '2025-01-02',
  confirmedAt: '2025-01-02',
  unsubscribedAt: null,
  removedBy: null,
};
const pending = {
  ...active,
  confirmed: false,
  source: 'Conference',
  email: 'pending@example.test',
};
const former = {
  ...active,
  email: 'old@example.test',
  active: false,
  removedBy: 'admin',
  unsubscribedAt: '2025-01-03',
};
const recent = {
  ...active,
  email: 'left@example.test',
  active: false,
  firstName: '',
  surname: '',
  name: '',
  unsubscribedAt: new Date().toISOString(),
};
const load = vi.fn();
const post = vi.fn();
const fail = () => Response.json({ error: 'Try again later' }, { status: 503 });

beforeEach(() => {
  vi.resetAllMocks();
  load.mockImplementation(() => Response.json({ subscribers: [active, pending, former, recent] }));
  post.mockImplementation(() => Response.json({ success: true, message: 'Saved' }));
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'POST') return post(url, JSON.parse(String(init.body)));
    return load(url, init.headers);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const change = (placeholder: string, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
const emailField = 'subscriber@example.com';
const rowActions = (email: string) =>
  within(screen.getByText(email).closest('tr')!).getAllByRole('button');
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const renderList = async () => {
  renderWithQueryClient(<NewsletterSubscribers />);
  await screen.findByText(active.email);
};
const more = () =>
  fireEvent.pointerDown(button('More subscriber actions'), { button: 0, pointerType: 'mouse' });
const exported = (sheet: string, index = 0) => {
  const book: WorkBook = download.mock.calls[index][0];
  return sheets.sheet_to_json(book.Sheets[sheet]);
};

it('recovers from a failed subscriber request and clears a search that matched no one', async () => {
  load.mockReturnValueOnce(fail());
  renderWithQueryClient(<NewsletterSubscribers />);
  await screen.findByText('Unable to load subscribers');
  click('Show details');
  expect(screen.getByText('Try again later')).toBeTruthy();
  click('Try again');
  await screen.findByText('Website');
  expect(load).toHaveBeenCalledWith(
    '/newsletter/admin/subscribers',
    expect.objectContaining({ Authorization: 'Bearer staff' }),
  );
  expect(screen.getByText('Conference')).toBeTruthy();
  expect(rowActions(pending.email)).toHaveLength(1);
  expect(screen.getByText('Showing 4 of 4 subscribers')).toBeTruthy();
  const tile = button(/^Pending: 1/);
  fireEvent.keyDown(tile, { key: ' ' });
  expect(screen.queryByText(active.email)).toBeNull();
  expect(screen.getByText(pending.email)).toBeTruthy();
  const search = 'Search by email or name...';
  fireEvent.focus(screen.getByPlaceholderText(search));
  change(search, 'unknown');
  click('Clear filters');
  expect(screen.getByText(active.email)).toBeTruthy();
  more();
  expect(
    screen.getByRole('menuitem', { name: /Export unsubscribed/ }).getAttribute('aria-disabled'),
  ).toBe('true');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh' }));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
});

it('keeps somebody who opted out under Unsubscribed until they confirm a new sign-up', async () => {
  const again = { ...pending, email: 'again@example.test', active: false };
  load.mockImplementation(() =>
    Response.json({ subscribers: [active, { ...again, unsubscribedAt: '2025-01-03' }] }),
  );
  await renderList();
  expect(button(/^Pending: 0/)).toBeTruthy();
  click(/^Unsubscribed: 1/);
  // Edit, and bring back.
  expect(rowActions(again.email)).toHaveLength(2);
});

it('adds an offline opt-in once, rejects invalid keyboard submissions and resets the form', async () => {
  await renderList();
  click('Add subscriber');
  expect(screen.getByText(/bypasses double opt-in and immediately activates/)).toBeTruthy();
  change(emailField, 'wrong');
  expect(button('Add Subscriber').hasAttribute('disabled')).toBe(true);
  fireEvent.keyDown(screen.getByPlaceholderText(emailField), { key: 'Enter' });
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('valid email'));
  expect(post).not.toHaveBeenCalled();
  const email = 'reader@example.test';
  change(emailField, email);
  change('John', '  Lee ');
  change('Smith', ' Example ');
  for (const name of [emailField, 'John', 'Smith'])
    fireEvent.keyDown(screen.getByPlaceholderText(name), { key: 'Tab' });
  expect(post).not.toHaveBeenCalled();
  const save = Promise.withResolvers<Response>();
  post.mockReturnValueOnce(save.promise);
  fireEvent.keyDown(screen.getByPlaceholderText('Smith'), { key: 'Enter' });
  await waitFor(() => expect(button('Add Subscriber').hasAttribute('disabled')).toBe(true));
  fireEvent.keyDown(screen.getByPlaceholderText('John'), { key: 'Enter' });
  save.resolve(Response.json({ message: 'Already on list', alreadySubscribed: true }));
  await closed();
  expect(post).toHaveBeenCalledExactlyOnceWith('/newsletter/admin/add', {
    email,
    firstName: 'Lee',
    surname: 'Example',
  });
  expect(toast.info).toHaveBeenCalledWith('Already on list');
  expect(load).toHaveBeenCalledTimes(2);
  click('Add subscriber');
  for (const name of [emailField, 'John', 'Smith'])
    expect((screen.getByPlaceholderText(name) as HTMLInputElement).value).toBe('');
  click('Cancel');
});

it('retains edits after rejection and sends the original address when correcting a subscriber', async () => {
  await renderList();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  post.mockReturnValueOnce(fail());
  fireEvent.click(rowActions(active.email)[0]);
  change(emailField, 'bad');
  expect(button('Save Changes').hasAttribute('disabled')).toBe(true);
  const email = 'changed@example.test';
  change(emailField, email);
  change('John', '  Terry');
  change('Smith', ' New ');
  click('Save Changes');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Try again later'));
  expect(log).toHaveBeenCalledWith('Failed to update subscriber:', expect.any(Error));
  expect(screen.getByDisplayValue(email)).toBeTruthy();
  expect(load).toHaveBeenCalledOnce();
  const save = Promise.withResolvers<Response>();
  post.mockReturnValueOnce(save.promise);
  await waitFor(() => expect(button('Save Changes').hasAttribute('disabled')).toBe(false));
  click('Save Changes');
  await waitFor(() => expect(button('Save Changes').hasAttribute('disabled')).toBe(true));
  save.resolve(Response.json({ message: 'Updated' }));
  await closed();
  expect(post).toHaveBeenLastCalledWith('/newsletter/admin/update', {
    currentEmail: active.email,
    email,
    firstName: 'Terry',
    surname: 'New',
  });
  fireEvent.click(rowActions(recent.email)[0]);
  expect(screen.getByDisplayValue(recent.email)).toBeTruthy();
  click('Cancel');
});

it.each([
  [active.email, 'Remove', 'remove'],
  [former.email, 'Re-subscribe', 'resubscribe'],
])('requires confirmation before changing delivery to %s', async (email, confirm, route) => {
  await renderList();
  const open = () => fireEvent.click(rowActions(email)[1]);
  open();
  expect(within(screen.getByRole('dialog')).getByText(email)).toBeTruthy();
  click('Cancel');
  open();
  click('Close');
  expect(post).not.toHaveBeenCalled();
  const save = Promise.withResolvers<Response>();
  post.mockReturnValueOnce(save.promise);
  open();
  click(confirm);
  await waitFor(() => expect(button(confirm).hasAttribute('disabled')).toBe(true));
  save.resolve(Response.json({ success: true }));
  await closed();
  expect(post).toHaveBeenCalledExactlyOnceWith('/newsletter/admin/' + route, { email });
  expect(load).toHaveBeenCalledTimes(2);
});

it('exports only visible opt-outs with the right reason and date range', async () => {
  await renderList();
  fireEvent.keyDown(button(/^Unsubscribed: 2/), { key: 'Enter' });
  expect(screen.getByText('Admin Removed')).toBeTruthy();
  expect(screen.getByText('Self-Unsubscribed')).toBeTruthy();
  click('Last 7 Days');
  expect(screen.getByText(/1 older record is hidden/)).toBeTruthy();
  expect(screen.queryByText(former.email)).toBeNull();
  const exportList = () => {
    more();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export unsubscribed' }));
  };
  exportList();
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  expect(download.mock.calls[0][1]).toMatch(/^unsubscribed-subscribers-7d-.*\.xlsx$/);
  const self = { 'First Name': '', Surname: '', Email: recent.email, Reason: 'Self-Unsubscribed' };
  expect(exported('Unsubscribed')).toMatchObject([self]);
  expect(toast.success).toHaveBeenCalledWith('Exported 1 unsubscribed subscriber');
  click('Show all time');
  exportList();
  await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
  expect(download.mock.calls[1][1]).toContain('-all-time-');
  expect(exported('Unsubscribed', 1)).toMatchObject([
    self,
    {
      Email: former.email,
      Reason: 'Admin Removed',
      'First Name': former.firstName,
      Surname: former.surname,
    },
  ]);
  expect([former, recent, active].map(deriveUnsubscribeReason)).toEqual([
    'Removed by Admin',
    'Self-Unsubscribed',
    'Unsubscribed',
  ]);
});

const upload = (...files: File[]) =>
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files } });
const csv = (content: string) => new File([content], 'sample.csv', { type: 'text/csv' });
it('downloads a usable template, validates dropped rows and clears the preview without importing', async () => {
  await renderList();
  click('Bulk import');
  click('Template');
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  expect(download.mock.calls[0][1]).toMatch(/subscribers-template.xlsx$/);
  expect(Object.keys(exported('Subscribers')[0] as object)).toEqual([
    'Email',
    'First Name/s',
    'Surname',
  ]);
  const area = screen.getByText(/Drop an Excel file/);
  fireEvent.dragOver(area);
  fireEvent.dragLeave(area);
  const drop = (content: string) =>
    fireEvent.drop(area, { dataTransfer: { files: [csv(content)] } });
  drop('Email,Name\nbad,Lee');
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('No valid email')),
  );
  expect(button('Import 0 Subscribers').hasAttribute('disabled')).toBe(true);
  drop('Email Address,Name,Last Name\n TEST@EXAMPLE.TEST , Lee , Example ');
  await screen.findByText('test@example.test');
  expect(button('Import 1 Subscriber').hasAttribute('disabled')).toBe(false);
  click('Clear');
  expect(screen.queryByText('test@example.test')).toBeNull();
  click('Cancel');
  expect(post).not.toHaveBeenCalled();
});

it('previews ten rows but imports the full normalized list and reports individual failures', async () => {
  await renderList();
  click('Bulk import');
  upload();
  const field = document.querySelector<HTMLInputElement>('input[type=file]')!;
  const emptied = vi.spyOn(field, 'value', 'set');
  upload(csv('Email,First Name\n'));
  // The corrected file of the same name can be chosen after it.
  expect(emptied).toHaveBeenCalledWith('');
  emptied.mockRestore();
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('No valid email')),
  );
  const addresses = Array.from({ length: 10 }, (_, i) => 'person' + i + '@example.test');
  const file = csv(
    [
      'Email,First Name/s,Surname',
      ' A@EXAMPLE.TEST , Alex , Reader ',
      'Bad,Not,Valid',
      ...addresses,
    ].join('\n'),
  );
  upload(file);
  await screen.findByText('Preview (11 subscribers found)');
  expect(screen.getByText('...and 1 more')).toBeTruthy();
  expect(screen.queryByText(addresses[9])).toBeNull();
  post.mockReturnValueOnce(
    Response.json({ message: 'Processed', added: 8, skipped: 2, errors: ['One address rejected'] }),
  );
  click('Import 11 Subscribers');
  await screen.findByText('One address rejected');
  expect(post).toHaveBeenCalledExactlyOnceWith('/newsletter/admin/bulk', {
    subscribers: [
      { email: 'a@example.test', firstName: 'Alex', surname: 'Reader' },
      ...addresses.map((email) => ({ email, firstName: '', surname: '' })),
    ],
  });
  expect(screen.queryByText(/Preview \(/)).toBeNull();
  expect(screen.getByText('Added').parentElement?.textContent).toContain('8');
  expect(screen.getByText('Skipped').parentElement?.textContent).toContain('2');
  click('Done');
  click('Bulk import');
  expect(screen.getByText(/Drop an Excel file/)).toBeTruthy();
  expect(screen.queryByText('Import Results')).toBeNull();
  click('Close');
  await closed();
});

it('accepts exactly 500 data rows and rejects oversized inputs without partial imports', async () => {
  const parse = (file: File) =>
    new Promise<unknown[]>((resolve) => parseSubscriberFile(file, resolve));
  const lines = Array.from({ length: 500 }, (_, i) => 'test' + i + '@example.test,Lee');
  const data = ['Email,First Name', ...lines].join('\n');
  const rows = await parse(csv(data));
  expect(rows).toHaveLength(500);
  expect(rows[499]).toEqual({ email: 'test499@example.test', firstName: 'Lee', surname: '' });
  expect(await parse(csv(data + '\nmore@example.test,Lee'))).toEqual([]);
  expect(await parse(new File([new Uint8Array(1024 * 1024 + 1)], 'large.xlsx'))).toEqual([]);
  // Google Sheets saves a CSV without the mark that says how its letters are written.
  expect(await parse(csv('Email,First Name,Surname\na@example.test,André,Éloff'))).toEqual([
    { email: 'a@example.test', firstName: 'André', surname: 'Éloff' },
  ]);
});
