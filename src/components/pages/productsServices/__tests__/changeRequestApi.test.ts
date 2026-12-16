import { describe, it, expect, vi, beforeEach } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('@/utils/api', () => ({ api: { post } }));

import { sendChangeRequest } from '../changeRequestApi';

describe('sendChangeRequest', () => {
  beforeEach(() => {
    post.mockReset();
  });

  it('sends the request to the signed-in portal route, not the public submissions form', async () => {
    post.mockResolvedValue({
      success: true,
      data: { id: 'sub_1', submittedAt: '2026-12-16T09:00:00Z' },
    });
    const result = await sendChangeRequest({
      holdingId: 'p1',
      service: 'risk-management',
      serviceLabel: 'Risk Management',
      changeType: 'beneficiary_change',
      changeTypeLabel: 'Beneficiary change',
    });
    expect(post).toHaveBeenCalledWith(
      '/client-portal/change-requests',
      expect.objectContaining({ holdingId: 'p1', changeType: 'beneficiary_change' }),
    );
    expect(post.mock.calls[0][1]).not.toHaveProperty('clientId');
    expect(result).toEqual({ id: 'sub_1', submittedAt: '2026-12-16T09:00:00Z' });
  });

  it('passes the server refusal on to the page', async () => {
    post.mockImplementation(async () => {
      throw new Error('We could not find that policy on your record.');
    });
    const outcome = await sendChangeRequest({
      holdingId: 'x',
      service: 'risk-management',
      serviceLabel: 'Risk Management',
      changeType: 'cover_review',
      changeTypeLabel: 'Cover review',
    }).then(
      () => 'sent',
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    expect(outcome).toBe('We could not find that policy on your record.');
  });
});
