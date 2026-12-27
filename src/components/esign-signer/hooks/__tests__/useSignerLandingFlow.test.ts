/**
 * A verification code counts for 30 minutes. A signer who read for longer was
 * stuck: Finish answered "Required verification incomplete", Decline answered
 * nothing at all, and the link was no longer in the address bar to open again.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useSignerLandingFlow } from '../useSignerLandingFlow';

const service = vi.hoisted(() => ({
  validateAccessToken: vi.fn(),
  submitSignature: vi.fn(),
  rejectDocument: vi.fn(),
}));
vi.mock('../../services/esignSignerService', () => ({ esignSignerService: service }));
vi.mock('react-router', () => ({ useSearchParams: () => [new URLSearchParams('token=abc')] }));

const open = { signer_status: 'viewed', is_turn: true };
const lapsed = { ...open, challenge_required: true, missing_factors: ['otp'] };
const refused = { success: false, error: 'Required verification incomplete: otp' };

beforeEach(() => vi.resetAllMocks());

async function openDocument() {
  service.validateAccessToken.mockResolvedValueOnce({ success: true, data: open });
  const { result } = renderHook(() => useSignerLandingFlow());
  await waitFor(() => expect(result.current.currentStep).toBe('signing'));
  return result;
}

it.each(['finish', 'decline'])(
  'asks for a new code when the old one lapsed before the signer could %s',
  async (action) => {
    const flow = await openDocument();
    service.submitSignature.mockResolvedValueOnce(refused);
    service.rejectDocument.mockResolvedValueOnce(refused);
    service.validateAccessToken.mockResolvedValueOnce({ success: true, data: lapsed });
    await act(async () => {
      if (action === 'finish') await flow.current.submitSignature('abc', []);
      else await flow.current.handleReject('The amount is wrong');
    });
    expect(flow.current.currentStep).toBe('otp');
  },
);

it('stays on the document and says why when it could not be declined', async () => {
  const flow = await openDocument();
  service.rejectDocument.mockResolvedValueOnce({ success: false, error: 'Document has expired' });
  let answer: unknown;
  await act(async () => {
    answer = await flow.current.handleReject('The amount is wrong');
  });
  expect(answer).toBe('Document has expired');
  expect(flow.current.currentStep).toBe('signing');
});
