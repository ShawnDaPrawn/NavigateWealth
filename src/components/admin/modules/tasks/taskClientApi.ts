import { api } from '../../../../utils/api/client';
import { ENDPOINTS } from './constants';
import type { Task } from './types';

export type ClientOption = { id: string; name: string; reference?: string };

/** A client in a few words: their name and client number. */
export const clientLabel = (client: ClientOption) =>
  client.reference ? client.name + ' · ' + client.reference : client.name;

type TaskClient = { client: ClientOption | null; unavailable: boolean; revision: string | null };
type Change = {
  clientId: string | null;
  expectedRevision: string | null;
  expectedCreatedAt: string;
};
type Matches = { clients: ClientOption[]; more: boolean };
type LinkedTasks = { tasks: Pick<Task, 'id' | 'title' | 'status'>[]; more: boolean };
type BoardClients = { links: { taskId: string; client: ClientOption }[]; more: boolean };

const root = ENDPOINTS.TASKS;
const link = (id: string) => root + '/' + encodeURIComponent(id) + '/client';
const noStore = { cache: 'no-store', retryTransientFailures: false } as const;

export const taskClientApi = {
  read: (id: string, signal: AbortSignal) => api.get<TaskClient>(link(id), { ...noStore, signal }),
  board: (signal: AbortSignal) =>
    api.get<BoardClients>(root + '/board-clients', { ...noStore, signal }),
  related: (id: string, signal: AbortSignal) =>
    api.get<LinkedTasks>(root + '/for-client/' + encodeURIComponent(id), { ...noStore, signal }),
  search: (q: string, signal: AbortSignal) =>
    api.post<Matches>(root + '/client-options', { q }, { ...noStore, signal }),
  async change(id: string, input: Change) {
    const result = await api.post<{ success: boolean }>(link(id), input, noStore);
    if (!result?.success) throw new Error('Could not confirm client link');
  },
};
