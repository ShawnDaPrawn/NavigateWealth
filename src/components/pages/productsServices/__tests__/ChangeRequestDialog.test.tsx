import { describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import type { ProductHolding } from '../../portfolio/api';

const send = vi.hoisted(() => vi.fn());
vi.mock('../changeRequestApi', async (original) => ({
  ...(await original<object>()),
  sendChangeRequest: send,
}));

import { ChangeRequestDialog } from '../ChangeRequestDialog';

const holding = (id: string, product: string): ProductHolding => ({
  id,
  category: 'life',
  provider: 'Made-up Life',
  product,
  policyNumber: `${id}-1`,
  value: 0,
  premium: 500,
  status: 'Active',
});

const dialog = (holdings: ProductHolding[], open = true) => (
  <ChangeRequestDialog
    open={open}
    onClose={() => {}}
    holdings={holdings}
    clientName="Anna Made-Up"
    holdingId="second"
  />
);

describe('an instruction to change a policy', () => {
  it('keeps what the client typed when the policies are read again', async () => {
    const policies = [holding('first', 'Life Cover'), holding('second', 'Income Protection')];
    const view = renderWithQueryClient(dialog(policies));
    const notes = () => screen.getByLabelText(/Anything else/) as HTMLTextAreaElement;
    fireEvent.change(notes(), { target: { value: 'Please call me first' } });
    view.rerender(dialog([{ ...policies[0], premium: 550 }, policies[1]]));
    expect(notes().value).toBe('Please call me first');
    fireEvent.click(screen.getByRole('button', { name: 'Send instruction' }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          holdingId: 'second',
          additionalNotes: 'Please call me first',
        }),
      ),
    );
  });

  it('starts empty each time it is opened', () => {
    const policies = [holding('first', 'Life Cover'), holding('second', 'Income Protection')];
    const view = renderWithQueryClient(dialog(policies));
    fireEvent.change(screen.getByLabelText(/Anything else/), { target: { value: 'Old words' } });
    view.rerender(dialog(policies, false));
    view.rerender(dialog(policies));
    expect((screen.getByLabelText(/Anything else/) as HTMLTextAreaElement).value).toBe('');
  });
});
