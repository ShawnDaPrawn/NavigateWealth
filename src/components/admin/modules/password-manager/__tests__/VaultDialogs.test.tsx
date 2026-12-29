import { useState, type ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import type { Service } from '../../../../../shared/password-manager';
import { api } from '../../../../../utils/api/client';
import { ImportDialog } from '../ImportDialog';
import { LoginDialog } from '../LoginDialog';
import { ServiceDialog } from '../ServiceDialog';

vi.mock('../../../../../utils/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  APIError: class extends Error {},
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const service: Service = {
  id: 'statements',
  name: 'Statements',
  website: 'https://statements.example.test',
  description: 'Download quarterly statements.',
  builtIn: false,
  createdAt: '2026-01-02T00:00:00Z',
};
const privateRequest = { cache: 'no-store', retryTransientFailures: false };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.get).mockResolvedValue({
    items: [{ ...service, id: 'other', name: 'Other' }, service],
  });
});

function show(dialog: ReactElement) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(<QueryClientProvider client={client}>{dialog}</QueryClientProvider>);
}

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

describe('ImportDialog', () => {
  // The Radix selector scrolls the highlighted option into view in the browser.
  const scrollIntoView = Element.prototype.scrollIntoView;
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  const csv = (contents: string | Uint8Array<ArrayBuffer>) =>
    new File([contents], 'logins.csv', { type: 'text/csv' });

  function chooseFile(file?: File) {
    fireEvent.change(screen.getByLabelText('File'), { target: { files: file ? [file] : [] } });
  }

  async function chooseService() {
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Service' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: service.name }));
  }

  const oneRow = 'url,username,password\nhttps://example.test,001,"00,fixture"';

  it('requires a service and imports every row with approval required, without showing the secrets', async () => {
    const onClose = vi.fn();
    const saved = Promise.withResolvers<{ count: number; ids: string[] }>();
    vi.mocked(api.post).mockReturnValueOnce(saved.promise);
    show(<ImportDialog onClose={onClose} />);
    chooseFile(csv(oneRow + '\nhttps://second.example.test,002,another-fixture'));
    await screen.findByText('2 logins found.');
    expect(screen.getByRole('dialog').textContent).not.toContain('fixture');
    expect(button('Import').disabled).toBe(true);
    await chooseService();
    fireEvent.click(button('Import'));
    await waitFor(() => expect(button('Import').disabled).toBe(true));
    fireEvent.click(button('Import'));
    const common = { serviceId: service.id, name: '', notes: '', aiUse: 'ask' };
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      '/password-vault',
      {
        entries: [
          { ...common, url: 'https://example.test', username: '001', password: '00,fixture' },
          {
            ...common,
            url: 'https://second.example.test',
            username: '002',
            password: 'another-fixture',
          },
        ],
      },
      privateRequest,
    );
    expect(onClose).not.toHaveBeenCalled();
    saved.resolve({ count: 2, ids: ['one', 'two'] });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(toast.success).toHaveBeenCalledWith('2 logins imported');
  });

  // Every accented letter came in as "\uFFFD", in the password too, and nothing said so.
  it('keeps the letters of a file saved in the Windows alphabet', async () => {
    vi.mocked(api.post).mockResolvedValue({ count: 1, ids: ['one'] });
    show(<ImportDialog onClose={vi.fn()} />);
    const text =
      'name;url;username;password\nAndr\u00e9;https://example.test;andr\u00e9;\u00dcbung77';
    chooseFile(csv(Uint8Array.from(text, (c) => c.charCodeAt(0))));
    await screen.findByText('1 login found.');
    await chooseService();
    fireEvent.click(button('Import'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('1 login imported'));
    expect(vi.mocked(api.post).mock.calls[0][1]).toMatchObject({
      entries: [{ name: 'Andr\u00e9', username: 'andr\u00e9', password: '\u00dcbung77' }],
    });
  });

  // A browser says nothing when the file it already holds is chosen again, so a
  // file corrected under its old name was never read.
  it('starts over when a file is chosen again', async () => {
    show(<ImportDialog onClose={vi.fn()} />);
    chooseFile(csv(oneRow));
    await screen.findByText('1 login found.');
    const field = screen.getByLabelText<HTMLInputElement>('File');
    const emptied = vi.spyOn(field, 'value', 'set');
    fireEvent.click(field);
    expect(emptied).toHaveBeenCalledWith('');
    expect(screen.queryByText('1 login found.')).toBeNull();
  });

  it('drops the previous rows when a replacement file is oversized, invalid or cleared', async () => {
    show(<ImportDialog onClose={vi.fn()} />);
    await chooseService();
    expect(button('Import').disabled).toBe(true);
    chooseFile(csv(oneRow));
    await screen.findByText('1 login found.');
    expect(button('Import').disabled).toBe(false);

    const large = csv('x'.repeat(1024 * 1024 + 1));
    const read = vi.spyOn(large, 'arrayBuffer');
    chooseFile(large);
    expect(read).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Choose a file under 1 MB.');
    expect(screen.queryByText('1 login found.')).toBeNull();
    expect(button('Import').disabled).toBe(true);

    chooseFile(csv('url,username\nhttps://example.test,001'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/unique column headers/);
    chooseFile(csv(oneRow));
    await screen.findByText('1 login found.');
    expect(screen.queryByRole('alert')).toBeNull();
    chooseFile();
    expect(button('Import').disabled).toBe(true);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('keeps the selected rows and service available for a manual retry after a failed import', async () => {
    const onClose = vi.fn();
    vi.mocked(api.post)
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce({ count: 1, ids: ['one'] });
    show(<ImportDialog onClose={onClose} />);
    chooseFile(csv(oneRow));
    await screen.findByText('1 login found.');
    await chooseService();
    fireEvent.click(button('Import'));
    expect((await screen.findByRole('alert')).textContent).toBe('Service unavailable');
    expect(onClose).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledOnce();
    fireEvent.click(button('Import'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(vi.mocked(api.post).mock.calls[1]).toEqual(vi.mocked(api.post).mock.calls[0]);
  });

  it('allows the user to dismiss a prepared import without sending the file', async () => {
    const onClose = vi.fn();
    show(<ImportDialog onClose={onClose} />);
    chooseFile(csv(oneRow));
    await screen.findByText('1 login found.');
    fireEvent.click(button('Close'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('ServiceDialog', () => {
  function change(label: string, value: string) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }

  it('rejects blank names and malformed URLs, then returns the saved service to the caller', async () => {
    const onClose = vi.fn();
    const onSaved = vi.fn();
    const saved = Promise.withResolvers<Service>();
    vi.mocked(api.post).mockReturnValueOnce(saved.promise);
    show(<ServiceDialog service={null} onClose={onClose} onSaved={onSaved} />);
    change('Name', '  ');
    expect(button('Add service').disabled).toBe(true);
    change('Name', service.name);
    change('Website', 'invalid');
    fireEvent.click(button('Add service'));
    expect(api.post).not.toHaveBeenCalled();
    change('Website', service.website);
    change('What the firm uses it for', service.description);
    fireEvent.click(button('Add service'));
    await waitFor(() => expect(button('Add service').disabled).toBe(true));
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      '/password-vault/services',
      { name: service.name, website: service.website, description: service.description },
      privateRequest,
    );
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    saved.resolve(service);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(service);
    expect(toast.success).toHaveBeenCalledWith('Statements added');
  });

  it('locks a built-in service name but allows clearing optional fields', async () => {
    const onClose = vi.fn();
    const builtIn = { ...service, builtIn: true };
    vi.mocked(api.put).mockResolvedValueOnce({ ...builtIn, website: '' });
    show(<ServiceDialog service={builtIn} onClose={onClose} />);
    expect(screen.getByLabelText<HTMLInputElement>('Name').disabled).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Website').value).toBe(service.website);
    change('Website', '');
    fireEvent.click(button('Save'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(api.put).toHaveBeenCalledExactlyOnceWith(
      '/password-vault/services/statements',
      { name: service.name, website: '', description: service.description },
      privateRequest,
    );
    expect(api.post).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Service saved');
  });

  it('retains a failed rename and lets the user correct it before closing', async () => {
    const onClose = vi.fn();
    const onSaved = vi.fn();
    const revised = { ...service, name: 'Annual statements' };
    vi.mocked(api.put)
      .mockRejectedValueOnce(new Error('Name already taken'))
      .mockResolvedValueOnce(revised);
    show(<ServiceDialog service={service} onClose={onClose} onSaved={onSaved} />);
    change('Name', 'Reports');
    fireEvent.click(button('Save'));
    expect((await screen.findByRole('alert')).textContent).toBe('Name already taken');
    expect(screen.getByDisplayValue('Reports')).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    change('Name', revised.name);
    fireEvent.click(button('Save'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(revised);
    expect(api.put).toHaveBeenLastCalledWith(
      '/password-vault/services/statements',
      expect.objectContaining({ name: revised.name }),
      privateRequest,
    );
  });

  it.each(['Cancel', 'Close'])('discards an edit via %s without saving', (action) => {
    const onClose = vi.fn();
    show(<ServiceDialog service={service} onClose={onClose} />);
    change('Name', 'Draft');
    fireEvent.click(button(action));
    expect(onClose).toHaveBeenCalledOnce();
    expect(api.put).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('LoginDialog', () => {
  const fill = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('requires a password for new logins and preserves the chosen access policy on retry', async () => {
    const onSaved = vi.fn();
    vi.mocked(api.post)
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce({ ids: ['new'] });
    show(<LoginDialog presetServiceId={service.id} onClose={vi.fn()} onSaved={onSaved} />);
    fill('Website', service.website);
    fill('Name', '  Statements  ');
    fill('Username or email', 'example@example.test');
    expect(button('Add login').disabled).toBe(true);
    fill('Password', 'test-fixture');
    expect(screen.getByLabelText('Password').getAttribute('type')).toBe('password');
    fireEvent.click(screen.getByRole('radio', { name: /Hidden from AI/ }));
    fireEvent.click(screen.getByText(/More: authenticator/));
    fill('Notes', 'Synthetic note');
    fireEvent.click(button('Add login'));
    expect((await screen.findByRole('alert')).textContent).toBe('Unavailable');
    expect(onSaved).not.toHaveBeenCalled();
    const entry = {
      serviceId: service.id,
      name: 'Statements',
      username: 'example@example.test',
      url: service.website,
      password: 'test-fixture',
      notes: 'Synthetic note',
      aiUse: 'off',
      rotateMonths: 12,
    };
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      '/password-vault',
      { entries: [entry] },
      privateRequest,
    );
    await waitFor(() => expect(button('Add login').disabled).toBe(false));
    fireEvent.click(button('Add login'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('new'));
    expect(vi.mocked(api.post).mock.calls[1]).toEqual(vi.mocked(api.post).mock.calls[0]);
  });

  const login = {
    id: 'sample',
    revision: 'rev-2',
    serviceId: service.id,
    url: service.website,
    name: 'Reports',
    username: 'test',
    collectionId: 'sample',
    aiUse: 'ask' as const,
    rotateMonths: 6,
    passwordChangedAt: null,
    hasOtp: true,
    health: { reused: false, stale: false, weak: false, exposed: false },
    seenByAi: [],
  };

  it('does not undo what a colleague changed while the login was open', async () => {
    // What the page does once the list brings the colleague's version.
    function Page() {
      const [current, setCurrent] = useState(login);
      return (
        <>
          <button onClick={() => setCurrent({ ...login, revision: 'theirs' })}>Refresh</button>
          <LoginDialog login={current} onClose={vi.fn()} onSaved={vi.fn()} />
        </>
      );
    }
    vi.mocked(api.put).mockRejectedValue(new Error('This login changed'));
    show(<Page />);
    fill('Name', 'Mine');
    fireEvent.click(screen.getByText('Refresh'));
    for (const attempt of [1, 2]) {
      await waitFor(() => expect(button('Save').disabled).toBe(false));
      fireEvent.click(button('Save'));
      await waitFor(() => expect(api.put).toHaveBeenCalledTimes(attempt));
      expect(vi.mocked(api.put).mock.lastCall![1]).toMatchObject({ revision: 'rev-2' });
    }
    expect((await screen.findByRole('alert')).textContent).toBe('This login changed');
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Mine');
  });

  it('clears notes and the authenticator only on request and leaves the password unchanged', async () => {
    const onSaved = vi.fn();
    show(<LoginDialog login={login} onClose={vi.fn()} onSaved={onSaved} />);
    expect(screen.getByLabelText<HTMLInputElement>('Password').value).toBe('');
    fireEvent.click(screen.getByText(/More: authenticator/));
    fireEvent.click(screen.getByRole('checkbox', { name: /Remove the saved authenticator key/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Clear the saved notes/ }));
    expect(screen.getByLabelText('Notes').hasAttribute('disabled')).toBe(true);
    fireEvent.click(button('Save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const unchanged = { password: '', rotateMonths: 6, aiUse: 'ask' };
    expect(api.put).toHaveBeenCalledExactlyOnceWith(
      '/password-vault/sample',
      {
        revision: 'rev-2',
        clearOtp: true,
        credential: expect.objectContaining({ ...unchanged, notes: '' }),
      },
      privateRequest,
    );
    expect(api.post).not.toHaveBeenCalled();
  });
});
