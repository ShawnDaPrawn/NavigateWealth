import { describe, it, expect, vi, beforeEach } from 'vitest';

const { post, get } = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock('@/utils/api', () => ({ api: { post, get } }));

import {
  changeRequestStatusLabel,
  listChangeRequests,
  sendChangeRequest,
} from '../changeRequestApi';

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

describe('listChangeRequests', () => {
  it('reads the signed-in portal route', async () => {
    get.mockResolvedValue({ success: true, data: [{ id: 'sub_1', status: 'new' }] });
    await expect(listChangeRequests()).resolves.toEqual([{ id: 'sub_1', status: 'new' }]);
    expect(get).toHaveBeenCalledWith('/client-portal/change-requests');
  });

  it('gives an empty list when the answer carries none', async () => {
    get.mockResolvedValue({ success: true });
    await expect(listChangeRequests()).resolves.toEqual([]);
  });
});

describe('changeRequestStatusLabel', () => {
  it.each([
    ['new', 'Received'],
    ['pending', 'In progress'],
    ['completed', 'Done'],
    ['archived', 'Closed'],
    ['something-else', 'Received'],
  ])('shows %s as %s', (status, label) => {
    expect(changeRequestStatusLabel(status)).toBe(label);
  });
});
