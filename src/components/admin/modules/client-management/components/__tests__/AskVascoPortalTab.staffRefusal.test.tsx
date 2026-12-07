/**
 * Ask Vasco on a staff member's profile.
 *
 * The server refuses to open Ask Vasco for a staff account (403). The tab
 * skips the request when the client row says the person is staff, but the row
 * does not always carry the role. When the refusal comes back anyway it is the
 * same situation and gets the same explanation, not "Couldn't load Ask Vasco
 * chats" with a Retry button that can only fail again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderWithQueryClient, screen } from '@/test/utils';
import type { Client } from '../../types';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('../../../../../../utils/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../../utils/api')>()),
  api: { get: apiGet, post: vi.fn(), delete: vi.fn() },
}));

vi.mock('../../../../../../utils/supabase/client', () => ({
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}));

import { APIError } from '../../../../../../utils/api';
import { AskVascoPortalTab } from '../AskVascoPortalTab';

const STAFF_MESSAGE = /Ask Vasco is not available for staff accounts/;
const person = { id: 'u-1', firstName: 'Lerato', lastName: 'Nkosi' } as Client;

function answerSessionsWith(result: () => Promise<unknown>) {
  apiGet.mockImplementation((path: string) =>
    path.startsWith('/ai-advisor/status') ? Promise.resolve({ configured: true }) : result(),
  );
}

describe('Ask Vasco tab: a staff account', () => {
  beforeEach(() => {
    apiGet.mockReset();
    // jsdom has no scrollTo; the message list scrolls to its end on render.
    Element.prototype.scrollTo = vi.fn();
  });
  afterEach(() => cleanup());

  it('explains a refusal the server sends for a row that did not say staff', async () => {
    answerSessionsWith(() =>
      Promise.reject(new APIError('Cannot open Ask Vasco for staff accounts', 403)),
    );
    renderWithQueryClient(<AskVascoPortalTab selectedClient={person} />);

    expect(await screen.findByText(STAFF_MESSAGE)).toBeTruthy();
    expect(screen.queryByText("Couldn't load Ask Vasco chats")).toBeNull();
  });

  it('still shows any other failure as a load failure that can be retried', async () => {
    answerSessionsWith(() => Promise.reject(new APIError('Forbidden', 403)));
    renderWithQueryClient(<AskVascoPortalTab selectedClient={person} />);

    expect(await screen.findByText("Couldn't load Ask Vasco chats")).toBeTruthy();
    expect(screen.queryByText(STAFF_MESSAGE)).toBeNull();
  });

  it('does not ask the server at all when the row says staff', async () => {
    answerSessionsWith(() => Promise.resolve({ sessions: [] }));
    const staff = { ...person, profile: { role: 'admin' } } as Client;
    renderWithQueryClient(<AskVascoPortalTab selectedClient={staff} />);

    expect(await screen.findByText(STAFF_MESSAGE)).toBeTruthy();
    expect(apiGet.mock.calls.some(([path]) => String(path).includes('/admin/sessions'))).toBe(
      false,
    );
  });
});
