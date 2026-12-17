/**
 * The Inbox's calls of its own: the list, reject, and statements read by AI. Accepting uses the sync-run publish call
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

  /** Upload one statement PDF; AI reads it and it waits in the Inbox. Returns the run's id. */
  uploadStatement: async (file: File, providerId: string, categoryId: string): Promise<string> => {
    const form = new FormData();
    form.append('file', file);
    form.append('providerId', providerId);
    form.append('categoryId', categoryId);
    const data = await api.post<{ runId: string }>('integrations/statements', form);
    return data.runId;
  },

  /** A short-lived link to the statement a run was read from. */
  statementLink: async (runId: string): Promise<string> => {
    const data = await api.get<{ url: string }>(
      `integrations/statements/${encodeURIComponent(runId)}/file`,
    );
    return data.url;
  },

  reject: async (runId: string): Promise<InboxItem> => {
    const data = await api.post<{ item: InboxItem }>(
      `integrations/inbox/${encodeURIComponent(runId)}/reject`,
    );
    return data.item;
  },
};
