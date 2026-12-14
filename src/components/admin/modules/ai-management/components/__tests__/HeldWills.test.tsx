/**
 * The Wills tab: the wills the rules held for an adviser, one opened as a
 * page, and issuing it to the client.
 *
 * Run: npx vitest run src/components/admin/modules/ai-management/components/__tests__/HeldWills.test.tsx
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HeldWill, WillView } from '../../../../../../utils/wills/willsApi';

const server = vi.hoisted(() => ({
  held: vi.fn(),
  get: vi.fn(),
  issue: vi.fn(),
  previewPdf: vi.fn(),
}));
const saved = vi.hoisted(() => vi.fn());

vi.mock('../../../../../../utils/wills/willsApi', async (original) => ({
  ...(await original<typeof import('../../../../../../utils/wills/willsApi')>()),
  willsApi: server,
}));
vi.mock('../../../../../../utils/platform/saveFile', () => ({ saveFile: saved }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { HeldWills } from '../HeldWills';

const ID = '00000000-0000-4000-8000-000000000001';

const REASON = {
  code: 'BUSINESS_INTEREST',
  severity: 'review',
  section: 'bequests',
  title: 'You are leaving an interest in a business',
  detail: 'Shares and members’ interests often come with conditions.',
  law: 'Companies Act 71 of 2008',
} as const;

const HELD: HeldWill = {
  id: ID,
  userId: '11111111-1111-4111-8111-111111111111',
  name: 'Anna Held',
  complexity: 'complex',
  reasons: [REASON],
  createdAt: '2026-12-12T08:00:00.000Z',
  draftedAt: '2026-12-12T08:02:00.000Z',
};

const VIEW: WillView = {
  id: ID,
  status: 'held_for_review',
  assessment: { complexity: 'complex', canIssue: true, heldForReview: true, issues: [REASON] },
  will: {
    title: 'Last Will and Testament',
    opening: 'I, ANNA HELD, declare this to be my last will.',
    clauses: [{ number: 1, heading: 'Revocation', paragraphs: ['I revoke all earlier wills.'] }],
    attestation: [],
  } as unknown as NonNullable<WillView['will']>,
  createdAt: HELD.createdAt,
  draftedAt: HELD.draftedAt,
};

/** The tab as the module shows it, with the open will kept the way the address keeps it. */
function Tab({ startOpen = null }: { startOpen?: string | null }) {
  const [open, setOpen] = useState<string | null>(startOpen);
  return <HeldWills openId={open} onOpen={setOpen} />;
}

function show(startOpen: string | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Tab startOpen={startOpen} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  server.held.mockResolvedValue({ wills: [HELD] });
  server.get.mockResolvedValue(VIEW);
});
afterEach(() => {
  cleanup();
  for (const call of Object.values(server)) call.mockReset();
  saved.mockReset();
});

describe('the list', () => {
  it('lists each held will with whose it is and why it waits', async () => {
    show();

    const list = await screen.findByRole('list', { name: 'Wills waiting for an adviser' });
    expect(within(list).getByText('Anna Held')).toBeTruthy();
    expect(within(list).getByText('You are leaving an interest in a business')).toBeTruthy();
    expect(within(list).getByText(/Drafted 12 December 2026/)).toBeTruthy();
  });

  it('says so when no will is waiting', async () => {
    server.held.mockResolvedValue({ wills: [] });
    show();

    expect(await screen.findByText('No will is waiting for an adviser.')).toBeTruthy();
  });

  it('offers to try again when the list cannot be read', async () => {
    server.held.mockRejectedValueOnce(new Error('offline'));
    show();

    fireEvent.click(await screen.findByRole('button', { name: /Try again|Retry/ }));

    expect(await screen.findByText('Anna Held')).toBeTruthy();
  });

  it('opens a will as its own page', async () => {
    show();

    fireEvent.click(await screen.findByRole('button', { name: /Anna Held/ }));

    expect(await screen.findByRole('heading', { name: 'Anna Held' })).toBeTruthy();
    expect(server.get).toHaveBeenCalledWith(ID);
  });
});

describe('one held will', () => {
  it('shows why it waits, with the law, and the will’s text', async () => {
    show(ID);

    expect(
      await screen.findByRole('heading', { name: 'Why it waits for an adviser' }),
    ).toBeTruthy();
    expect(screen.getByText(REASON.detail)).toBeTruthy();
    expect(screen.getByText(REASON.law)).toBeTruthy();
    const text = screen.getByRole('article', { name: 'The text of the will' });
    expect(within(text).getByText('I revoke all earlier wills.')).toBeTruthy();
  });

  it('issues it to the client only after the adviser confirms', async () => {
    server.issue.mockResolvedValue({
      ...VIEW,
      status: 'issued',
      issue: {
        code: 'NW-7K3M-Q9TD-X2HP',
        issuedAt: '2026-12-14T09:00:00.000Z',
        sha256: 'a'.repeat(64),
        pages: 4,
        bytes: 1000,
      },
    });
    show(ID);

    fireEvent.click(await screen.findByRole('button', { name: 'Issue to the client' }));
    expect(server.issue).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Issue the will' }));

    await waitFor(() => expect(server.issue).toHaveBeenCalledWith(ID));
    expect(await screen.findByText(/Issued on 14 December 2026, code/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Issue to the client' })).toBeNull();
    // The name stays though the will has left the list.
    expect(screen.getByRole('heading', { name: 'Anna Held' })).toBeTruthy();
    // It no longer waits, so the page says why it was held, not why it waits.
    expect(screen.queryByRole('heading', { name: 'Why it waits for an adviser' })).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Why the rules held it for an adviser' }),
    ).toBeTruthy();
    // The code is read off the paper, so it never breaks across a line.
    expect(screen.getByText('NW-7K3M-Q9TD-X2HP').className).toContain('whitespace-nowrap');
  });

  it('issues nothing when the adviser cancels', async () => {
    show(ID);

    fireEvent.click(await screen.findByRole('button', { name: 'Issue to the client' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Issue the will' })).toBeNull(),
    );
    expect(server.issue).not.toHaveBeenCalled();
  });

  it('downloads the draft as it will print', async () => {
    const pdf = new Blob(['%PDF'], { type: 'application/pdf' });
    server.previewPdf.mockResolvedValue(pdf);
    show(ID);

    fireEvent.click(await screen.findByRole('button', { name: 'Download the draft' }));

    await waitFor(() => expect(saved).toHaveBeenCalledWith(pdf, 'will-draft.pdf'));
  });

  it('says a will that has left the list is no longer waiting, and offers nothing to do', async () => {
    server.get.mockResolvedValue({ ...VIEW, status: 'ready' });
    show(ID);

    expect(await screen.findByText('This will is no longer waiting for an adviser.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Issue to the client' })).toBeNull();
  });

  it('goes back to the list', async () => {
    show(ID);

    fireEvent.click(await screen.findByRole('button', { name: 'All held wills' }));

    expect(await screen.findByRole('list', { name: 'Wills waiting for an adviser' })).toBeTruthy();
  });
});
