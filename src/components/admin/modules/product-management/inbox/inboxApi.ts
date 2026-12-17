/**
 * The Inbox's two calls of its own. Accepting uses the sync-run publish call
 * in `productManagementApi`, and the review reads the run with
 * `fetchIntegrationSyncRun`.
 */
import { api } from '../../../../../utils/api/client';
import type { InboxItem, InboxList, InboxView } from './inboxModel';

export const inboxApi = {
  list: async (view: InboxView): Promise<InboxList> => {
    const data = await api.get<{
      items?: InboxItem[];
      truncated?: boolean;
      waitingCount?: number;
      waitingByProvider?: Record<string, number>;
    }>(`integrations/inbox?view=${view}`);
    return {
      items: data.items ?? [],
      truncated: data.truncated === true,
      waitingCount: data.waitingCount ?? 0,
      waitingByProvider: data.waitingByProvider ?? {},
    };
  },

  reject: async (runId: string): Promise<InboxItem> => {
    const data = await api.post<{ item: InboxItem }>(
      `integrations/inbox/${encodeURIComponent(runId)}/reject`,
    );
    return data.item;
  },
};
