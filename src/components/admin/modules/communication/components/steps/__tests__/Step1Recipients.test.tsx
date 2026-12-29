import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Client, ClientGroup, CommunicationDraft } from '../../../types';

const groups: ClientGroup[] = [
  {
    id: 'sys_all',
    name: 'All Clients',
    description: 'Every client',
    type: 'system',
    clientIds: [],
    clientCount: 3,
  },
  {
    id: 'g1',
    name: 'Shawn Test Group',
    description: '',
    type: 'custom',
    clientIds: ['c1', 'c2'],
    clientCount: 2,
  },
  {
    id: 'g2',
    name: 'Allan Gray Clients',
    description: '',
    type: 'system',
    clientIds: ['c2', 'c3'],
    clientCount: 2,
  },
];

vi.mock('../../../api', () => ({
  communicationApi: {
    getClients: vi.fn(async () => [
      { id: 'c1', firstName: 'Ann', email: 'a@x.com' },
      { id: 'c2', firstName: 'Ben', email: 'b@x.com' },
      { id: 'c3', firstName: 'Cara', email: 'c@x.com' },
    ]),
    getGroups: vi.fn(async () => groups),
  },
}));
vi.mock('../../CustomGroupManager', () => ({ CustomGroupManager: () => null }));

import { Step1Recipients } from '../Step1Recipients';
import { communicationApi } from '../../../api';

afterEach(cleanup);

const EMPTY: CommunicationDraft = {
  step: 1,
  channel: 'email',
  recipientType: 'group',
  selectedRecipients: [],
  subject: '',
  bodyHtml: '',
  attachments: [],
  scheduling: { type: 'immediate' },
};

let latest: CommunicationDraft = EMPTY;
function Harness({ onNext = vi.fn() }: { onNext?: () => void }) {
  const [draft, setDraft] = useState<CommunicationDraft>(EMPTY);
  latest = draft;
  return (
    <Step1Recipients
      draft={draft}
      updateDraft={(u) => setDraft((d) => ({ ...d, ...u }))}
      onNext={onNext}
    />
  );
}

describe('Step1Recipients — switching tabs', () => {
  const switchTo = (name: string) =>
    fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });

  // "Single client" kept them all, and only the first one was emailed.
  it('starts over when several clients were picked and one is wanted', async () => {
    render(<Harness />);
    switchTo('Multiple clients');
    fireEvent.click(await screen.findByText('a@x.com', { selector: 'div.hidden' }));
    fireEvent.click(screen.getByText('b@x.com', { selector: 'div.hidden' }));
    expect(screen.getByTestId('recipient-summary').textContent).toBe('2 recipients');

    switchTo('Single client');
    expect(latest.selectedRecipients).toEqual([]);
    const next = screen.getByRole('button', { name: /Continue to message/ }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
  });

  it('says who is chosen: one of them, or any number', async () => {
    render(<Harness />);
    switchTo('Single client');
    const ann = await screen.findByRole('radio', { name: /Ann/ });
    fireEvent.keyDown(ann, { key: 'Enter' });
    expect(ann.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radiogroup', { name: 'Clients' }).contains(ann)).toBe(true);
    switchTo('Multiple clients');
    const rows = screen.getAllByRole('checkbox', { name: /@x\.com/ });
    fireEvent.click(rows[1]);
    expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual(['true', 'true', 'false']);
  });

  // The server gives neither: every row said "Active" beside an empty category.
  it('lists a name and an address, and no standing that nobody looked up', async () => {
    render(<Harness />);
    switchTo('Multiple clients');
    const [row] = await screen.findAllByRole('checkbox', { name: /a@x\.com/ });
    expect(row.textContent).toMatch(/^Ann.*a@x\.com$/);
    expect(screen.queryByText(/^(active|status|category)$/i)).toBeNull();
  });

  it("does not carry a group's members over as picked clients", async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Shawn Test Group' }));
    switchTo('Multiple clients');
    expect(latest.selectedRecipients).toEqual([]);
    switchTo('Client groups');
    expect(screen.getByTestId('recipient-summary').textContent).toContain('2 recipients');
  });
});

describe('Step1Recipients — before the lists are there', () => {
  const lists = vi.mocked(communicationApi);

  it('does not say that nobody was found while the clients are on their way', async () => {
    let answer: (clients: Client[]) => void = () => {};
    lists.getClients.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    render(<Harness />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Single client' }), { button: 0 });
    expect(screen.getByRole('status', { name: 'Loading clients' })).toBeTruthy();
    expect(screen.queryByText(/clients found/i)).toBeNull();
    answer([{ id: 'c1', firstName: 'Ann', email: 'a@x.com' } as Client]);
    expect(await screen.findByText('1 client found')).toBeTruthy();
  });

  it('says that they could not be loaded, and reads them again', async () => {
    lists.getClients.mockRejectedValueOnce(new Error('The server is busy'));
    render(<Harness />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Unable to load clients and groups');
    expect(screen.queryByText(/found/)).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('checkbox', { name: 'Shawn Test Group' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps a chosen group from going on while its members are not known', async () => {
    lists.getClients.mockRejectedValueOnce(new Error('The server is busy'));
    const chosen = { ...EMPTY, selectedGroups: [groups[1]], selectedGroup: groups[1] };
    render(<Step1Recipients draft={chosen} updateDraft={vi.fn()} onNext={vi.fn()} />);
    await screen.findByRole('alert');
    const next = screen.getByRole('button', { name: 'Continue to message' });
    expect((next as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Step1Recipients — client groups', () => {
  it('shows which groups are selected, lets several be picked, and removes them', async () => {
    render(<Harness />);
    const summary = screen.getByTestId('selected-groups');
    expect(within(summary).getByText('No groups selected')).toBeDefined();
    expect(screen.getByTestId('recipient-summary').textContent).toBe('No group selected');

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Shawn Test Group' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Allan Gray Clients' }));

    expect(
      screen.getByRole('checkbox', { name: 'Shawn Test Group' }).getAttribute('aria-checked'),
    ).toBe('true');
    // c2 is in both groups: three people, not four.
    expect(within(summary).getByText('2 groups selected · 3 recipients')).toBeDefined();
    expect(screen.getByTestId('recipient-summary').textContent).toBe(
      'To Shawn Test Group, Allan Gray Clients · 3 recipients',
    );
    expect(latest.selectedGroups?.map((g) => g.id)).toEqual(['g1', 'g2']);
    expect(latest.selectedRecipients.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Shawn Test Group' }));
    expect(screen.getByTestId('recipient-summary').textContent).toBe(
      'To Allan Gray Clients · 2 recipients',
    );
    expect(
      screen.getByRole('checkbox', { name: 'Shawn Test Group' }).getAttribute('aria-checked'),
    ).toBe('false');
  });

  it('deselects a group when its card is clicked again, and needs one to continue', async () => {
    const onNext = vi.fn();
    render(<Harness onNext={onNext} />);
    const card = await screen.findByRole('checkbox', { name: 'Shawn Test Group' });
    const next = screen.getByRole('button', { name: /Continue to message/ }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);

    fireEvent.click(card);
    expect(next.disabled).toBe(false);
    fireEvent.click(card);
    expect(next.disabled).toBe(true);

    fireEvent.keyDown(card, { key: ' ' });
    fireEvent.click(next);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(latest.recipientType).toBe('group');
    expect(latest.selectedGroup?.id).toBe('g1');
  });
});
