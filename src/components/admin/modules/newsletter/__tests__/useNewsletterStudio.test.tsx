import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, makeTestQueryClient, renderHook, waitFor } from '@/test/utils';
import { afterEach, expect, it, vi } from 'vitest';
import { newsletterKeys } from '../hooks/queryKeys';
import {
  useCancelCampaign,
  useCreateCampaign,
  useDeleteCampaign,
  usePublishToWebsite,
  useResumeCampaign,
  useScheduleCampaign,
  useSendCampaignNow,
  useSendTest,
  useStudioCampaign,
  useStudioCampaigns,
  useStudioCampaignStats,
  useStudioDashboard,
  useStudioLists,
  useStudioRecipients,
  useUnpublishFromWebsite,
  useUpdateCampaign,
  useUploadCampaignPdf,
} from '../hooks/useNewsletterStudio';

// Keep both the real API adapter and the query cache. Only the HTTP transport is replaced.
const { api, toast } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('sonner', () => ({ toast }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const id = 'july';
const path = 'newsletter-studio/campaigns/july';

function studio() {
  const client = makeTestQueryClient();
  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return { client, wrapper };
}

it('only polls a selected campaign while delivery is queued or active', async () => {
  vi.useFakeTimers();
  const { wrapper, client } = studio();
  for (const status of ['queued', 'sending', 'finished']) {
    api.get.mockResolvedValueOnce({ campaign: { id, status } });
  }
  const view = renderHook((selected: string | null) => useStudioCampaign(selected), {
    wrapper,
    initialProps: null as string | null,
  });
  expect(api.get).not.toHaveBeenCalled();
  view.rerender(id);
  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  await advance(1);
  expect(api.get).toHaveBeenCalledWith(path);
  await advance(2500);
  expect(client.getQueryData(newsletterKeys.campaign(id))).toEqual({ id, status: 'sending' });
  await advance(2500);
  expect(client.getQueryData(newsletterKeys.campaign(id))).toEqual({ id, status: 'finished' });
  await advance(10_000);
  expect(api.get).toHaveBeenCalledTimes(3);
  view.unmount();
  client.clear();
});

it('defers recipient and stats requests until selected and isolates each filtered page', async () => {
  const { wrapper, client } = studio();
  const { result, rerender } = renderHook(
    ({ selected, page, stats }) => ({
      recipients: useStudioRecipients(selected, { page, status: 'sent' }),
      stats: useStudioCampaignStats(selected, stats),
    }),
    { wrapper, initialProps: { selected: null as string | null, page: 1, stats: false } },
  );
  expect(api.get).not.toHaveBeenCalled();
  api.get.mockResolvedValueOnce({ recipients: [{ name: 'Sam' }], page: 1 });
  rerender({ selected: id, page: 1, stats: false });
  await waitFor(() => expect(result.current.recipients.data?.page).toBe(1));
  expect(api.get).toHaveBeenCalledTimes(1);
  api.get
    .mockResolvedValueOnce({ recipients: [{ name: 'Lee' }], page: 2 })
    .mockResolvedValueOnce({ stats: { sentCount: 51 } });
  rerender({ selected: id, page: 2, stats: true });
  await waitFor(() => expect(result.current.stats.data?.sentCount).toBe(51));
  expect(api.get).toHaveBeenCalledWith(path + '/recipients?page=2&limit=50&status=sent');
  expect(api.get).toHaveBeenCalledWith(path + '/stats');
  expect(result.current.recipients.data?.recipients).toEqual([{ name: 'Lee' }]);
  expect(
    client.getQueryData(newsletterKeys.campaignRecipients(id, { page: 1, status: 'sent' })),
  ).toMatchObject({ recipients: [{ name: 'Sam' }] });
});

it('keeps counts, audience and search results in their own cache entries', async () => {
  const { wrapper } = studio();
  api.get
    .mockResolvedValueOnce({ data: { listCount: 1 } })
    .mockResolvedValueOnce({ lists: [{ id: 'retail' }] })
    .mockResolvedValueOnce({ campaigns: [{ id }], statusCounts: { draft: 1 } });
  const { result } = renderHook(
    () => ({
      dashboard: useStudioDashboard(),
      lists: useStudioLists(),
      search: useStudioCampaigns({ search: ' July & August ', status: 'draft' }),
    }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.search.data?.campaigns).toEqual([{ id }]));
  expect(api.get).toHaveBeenCalledWith(
    'newsletter-studio/campaigns?page=1&limit=100&status=draft&search=July+%26+August',
  );
  expect(result.current.dashboard.data?.listCount).toBe(1);
  expect(result.current.lists.data).toEqual([{ id: 'retail' }]);
  expect(result.current.search.data?.statusCounts).toMatchObject({ draft: 1, sending: 0 });
});

it('preserves cached campaign data after a failed save and refreshes only the affected views on retry', async () => {
  const { client, wrapper } = studio();
  const keys = [
    newsletterKeys.studioDashboard(),
    newsletterKeys.campaigns({ status: 'draft' }),
    newsletterKeys.campaign(id),
    newsletterKeys.campaignStats(id),
    newsletterKeys.campaignRecipients(id, { page: 1 }),
  ];
  const other = newsletterKeys.campaign('august');
  for (const key of [...keys, other]) client.setQueryData(key, { title: 'Original' });
  const { result } = renderHook(useUpdateCampaign, { wrapper });
  const patch = { title: 'July outlook' };
  api.put
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ campaign: { id, ...patch } });
  await act(async () => {
    await expect(result.current.mutateAsync({ id, patch })).rejects.toThrow('Offline');
  });
  expect(toast.error).toHaveBeenCalledWith('Offline');
  expect(toast.success).not.toHaveBeenCalled();
  expect(client.getQueryData(newsletterKeys.campaign(id))).toEqual({ title: 'Original' });
  for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  await act(async () => {
    await result.current.mutateAsync({ id, patch });
  });
  expect(api.put).toHaveBeenCalledWith(path, patch);
  expect(toast.success).toHaveBeenCalledWith('Newsletter saved');
  for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(client.getQueryState(other)?.isInvalidated).toBe(false);
});

it('creates a website-only draft and uploads a named PDF without triggering a send', async () => {
  const { wrapper } = studio();
  const { result } = renderHook(
    () => ({ create: useCreateCampaign(), upload: useUploadCampaignPdf() }),
    { wrapper },
  );
  const draft = { title: 'July review', description: 'Rates', listIds: [] };
  api.post.mockResolvedValue({ campaign: { id } });
  const file = new File(['%PDF-test'], 'July.pdf', { type: 'application/pdf' });
  await act(async () => {
    const created = await result.current.create.mutateAsync(draft);
    await result.current.upload.mutateAsync({ id: created.id, file });
  });
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(api.post).toHaveBeenCalledWith('newsletter-studio/campaigns', draft);
  expect(api.post).toHaveBeenCalledWith(path + '/pdf', expect.any(FormData));
  const body: FormData = api.post.mock.calls[1][1];
  expect(body.get('file')).toMatchObject({ name: file.name, size: file.size, type: file.type });
  expect(toast.success).toHaveBeenCalledWith('PDF uploaded');
});

it('opens the published issue safely and removes only the website copy on unpublish', async () => {
  const { wrapper } = studio();
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const { result } = renderHook(
    () => ({ publish: usePublishToWebsite(), unpublish: useUnpublishFromWebsite() }),
    { wrapper },
  );
  api.post.mockResolvedValueOnce({ campaign: { id, website: { slug: 'july-outlook' } } });
  api.delete.mockResolvedValueOnce({ campaign: { id, website: null } });
  await act(async () => {
    await result.current.publish.mutateAsync({ id, issueMonth: '2026-07' });
  });
  expect(api.post).toHaveBeenCalledWith(path + '/publish', { issueMonth: '2026-07' });
  expect(open).not.toHaveBeenCalled();
  const [, options] = toast.success.mock.calls[0];
  expect(options.action.label).toBe('View page');
  options.action.onClick();
  expect(open).toHaveBeenCalledWith(
    '/resources/newsletter/july-outlook',
    '_blank',
    'noopener,noreferrer',
  );
  await act(async () => {
    await result.current.unpublish.mutateAsync(id);
  });
  expect(api.delete).toHaveBeenCalledExactlyOnceWith(path + '/publish');
  expect(toast.success).toHaveBeenCalledWith('Removed from the website');
});

it('invalidates all drill-down views on deletion but leaves subscriber lists alone', async () => {
  const { wrapper, client } = studio();
  const detail = newsletterKeys.campaign('other');
  const lists = newsletterKeys.lists();
  client.setQueryData(detail, { id: 'other' });
  client.setQueryData(lists, []);
  const { result } = renderHook(useDeleteCampaign, { wrapper });
  await act(async () => {
    await result.current.mutateAsync(id);
  });
  expect(api.delete).toHaveBeenCalledWith(path);
  expect(client.getQueryState(detail)?.isInvalidated).toBe(true);
  expect(client.getQueryState(lists)?.isInvalidated).toBe(false);
});

it('reports only failed test addresses and confirms the retry', async () => {
  const { wrapper } = studio();
  const { result } = renderHook(useSendTest, { wrapper });
  const emails = ['good@example.test', 'retry@example.test'];
  api.post
    .mockResolvedValueOnce({
      results: [
        { email: emails[0], ok: true },
        { email: emails[1], ok: false },
      ],
    })
    .mockResolvedValueOnce({ results: [{ email: emails[1], ok: true }] });
  await act(async () => {
    await result.current.mutateAsync({ id, emails });
  });
  expect(api.post).toHaveBeenCalledWith(path + '/test', { emails });
  expect(toast.error).toHaveBeenCalledWith('Test failed for retry@example.test');
  expect(toast.success).not.toHaveBeenCalled();
  await act(async () => {
    await result.current.mutateAsync({ id, emails: emails.slice(1) });
  });
  expect(toast.success).toHaveBeenCalledWith('Test sent to 1 address(es)');
});

it('passes the scheduled instant unchanged and cancels without deleting the issue', async () => {
  const { wrapper } = studio();
  const { result } = renderHook(
    () => ({ schedule: useScheduleCampaign(), cancel: useCancelCampaign() }),
    { wrapper },
  );
  const scheduledAt = '2027-07-01T07:30:00.000Z';
  api.post.mockResolvedValue({ campaign: { id } });
  await act(async () => {
    await result.current.schedule.mutateAsync({ id, scheduledAt });
    await result.current.cancel.mutateAsync(id);
  });
  expect(api.post).toHaveBeenNthCalledWith(1, path + '/schedule', { scheduledAt });
  expect(api.post).toHaveBeenNthCalledWith(2, path + '/cancel');
  expect(api.delete).not.toHaveBeenCalled();
  expect(toast.success).toHaveBeenLastCalledWith('Newsletter cancelled');
});

it.each([
  [0, 'Nothing to send — no eligible recipients'],
  [9, 'Delivery started to 9 recipient(s)'],
] as const)(
  'reports the actual audience when sending to %i recipients',
  async (recipientCount, message) => {
    const { wrapper } = studio();
    const { result } = renderHook(useSendCampaignNow, { wrapper });
    api.post.mockResolvedValueOnce({ campaign: { id, recipientCount } });
    await act(async () => {
      await result.current.mutateAsync(id);
    });
    expect(api.post).toHaveBeenCalledExactlyOnceWith(path + '/send-now');
    expect(toast.success).toHaveBeenCalledWith(message);
  },
);

it('retries paused delivery through resume even after a provider error with no message', async () => {
  const { wrapper } = studio();
  const { result } = renderHook(useResumeCampaign, { wrapper });
  api.post.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ campaign: { id } });
  await act(async () => {
    await expect(result.current.mutateAsync(id)).rejects.toThrow();
  });
  expect(toast.error).toHaveBeenCalledWith('Failed to retry delivery');
  await act(async () => {
    await result.current.mutateAsync(id);
  });
  expect(api.post.mock.calls).toEqual([[path + '/resume'], [path + '/resume']]);
  expect(toast.success).toHaveBeenCalledWith('Delivery retried');
});
