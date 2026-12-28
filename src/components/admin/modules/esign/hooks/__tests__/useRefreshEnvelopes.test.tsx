/**
 * The dashboard is off screen while a document is prepared. It came back with
 * the list it had kept, so a document that had just been sent, or saved as a
 * draft, was missing from it for up to two minutes.
 */
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen } from '@/test/utils';

const api = vi.hoisted(() => ({ getAllEnvelopes: vi.fn(), getClientEnvelopes: vi.fn() }));
vi.mock('../../api', () => ({ esignApi: api }));

import { useEnvelopes, useRefreshEnvelopes } from '../useEnvelopes';

function List({ clientId }: { clientId?: string }) {
  const { envelopes } = useEnvelopes({ clientId });
  return <p>{envelopes.map((envelope) => envelope.title).join(', ') || 'none'}</p>;
}

/** Like the module: the list goes away, something is sent, the list returns. */
function Module({ clientId, refreshes = true }: { clientId?: string; refreshes?: boolean }) {
  const [preparing, setPreparing] = useState(false);
  const refresh = useRefreshEnvelopes();
  const finish = () => {
    setPreparing(false);
    if (refreshes) refresh();
  };
  return preparing ? (
    <button onClick={finish}>Send</button>
  ) : (
    <>
      <button onClick={() => setPreparing(true)}>New</button>
      <List clientId={clientId} />
    </>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  const answers = [{ envelopes: [] }, { envelopes: [{ id: 'e1', title: 'Mandate' }] }];
  let asked = 0;
  for (const call of Object.values(api)) call.mockImplementation(async () => answers[asked++]);
});

describe('useRefreshEnvelopes', () => {
  it.each([undefined, 'client-1'])('shows what was just sent (client: %s)', async (clientId) => {
    renderWithQueryClient(<Module clientId={clientId} />);
    await screen.findByText('none');
    fireEvent.click(screen.getByText('New'));
    fireEvent.click(screen.getByText('Send'));
    expect(await screen.findByText('Mandate')).toBeTruthy();
  });

  it('asks the server only when something changed', async () => {
    renderWithQueryClient(<Module refreshes={false} />);
    await screen.findByText('none');
    fireEvent.click(screen.getByText('New'));
    fireEvent.click(screen.getByText('Send'));
    await screen.findByText('none');
    expect(api.getAllEnvelopes).toHaveBeenCalledTimes(1);
  });
});
