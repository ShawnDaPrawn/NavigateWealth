/**
 * The browser's half of the `advice-records` Edge Function
 * (src/supabase/functions/advice-records/app.ts): Records of Advice.
 *
 * The function is not the main one, so `api` (bound to `make-server-91ed8379`)
 * cannot call it; this borrows `api`'s session token and calls the function
 * directly. Everything here needs the Advice Engine module.
 */
import type { AdviceContract, ContractEntry } from '../../shared/advice-records/contract';
import type {
  AdviceRecord,
  AdviceRecordContent,
  AdviceRecordStatus,
  AdviceRecordSummary,
} from '../../shared/advice-records/record';
import type { SignaturePlace, Signing } from '../../shared/advice-records/signing';
import { api } from '../api/client';
import { supabaseUrl } from '../supabase/info';

export const ADVICE_RECORDS_BASE_URL = `${supabaseUrl}/functions/v1/advice-records`;

export class AdviceRecordsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'AdviceRecordsApiError';
  }
}

export interface RecordVersion {
  id: string;
  version: number;
  status: AdviceRecordStatus;
  finalisedAt: string | null;
}

/** A file the record is made from. */
export interface RecordFile {
  id: string;
  name: string;
  bytes: number;
  createdAt: string;
  /** Whether it had text the assistant can read. */
  read: boolean;
  /** One that belongs to an earlier version stays with that version. */
  removable: boolean;
}

/** A record as its page needs it. */
export interface ShownRecord {
  record: AdviceRecord;
  /** Whether a finished record is with the clients' documents. */
  filed: boolean;
  /** Where each person signs on a finished record. */
  places: SignaturePlace[];
  /** How far the signatures are; null for a record that was never sent. */
  signing: Signing | null;
  versions: RecordVersion[];
  files: RecordFile[];
}

export interface RecordPage {
  items: AdviceRecordSummary[];
  more: boolean;
}

/** A contract as the form sends it. The server gives a new question its id. */
export interface SentContract {
  version: number;
  hidden: boolean;
  contract: Omit<AdviceContract, 'id' | 'questions'> & {
    questions: Array<{ id?: string; label: string; ask: string }>;
  };
}

export interface ContractsChanged {
  /** The one that was saved. */
  id: string;
  contracts: ContractEntry[];
}

export interface NewRecord {
  clientId: string;
  secondClientId?: string;
  topics: string[];
  notes?: string;
}

async function send(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<Response> {
  const token = await api.getAccessToken();
  if (!token) throw new AdviceRecordsApiError('Sign in again to go on', 401, 'AUTH_REQUIRED');
  const form = body instanceof FormData;
  const response = await fetch(`${ADVICE_RECORDS_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined || form ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  }).catch(() => {
    throw new AdviceRecordsApiError(
      'There is no connection right now. Try again in a moment.',
      0,
      'NO_CONNECTION',
    );
  });
  if (!response.ok) {
    const json = (await response.json().catch(() => null)) as {
      error?: string;
      code?: string;
    } | null;
    throw new AdviceRecordsApiError(
      json?.error ?? `That did not work (${response.status}). Try again.`,
      response.status,
      json?.code ?? 'REQUEST_FAILED',
    );
  }
  return response;
}

const call = async <T>(...request: Parameters<typeof send>): Promise<T> =>
  (await (await send(...request)).json()) as T;

const at = (id: string) => `/${encodeURIComponent(id)}`;

/** What `write` takes for the summary and the next steps: they follow from the topics. */
export const SUMMARY_PART = 'summary';

export const adviceRecordsApi = {
  contracts: async () =>
    (await call<{ contracts: AdviceContract[] }>('GET', '/contracts')).contracts,

  /** Those below are for a super admin. */
  contractEntries: async () =>
    (await call<{ contracts: ContractEntry[] }>('GET', '/contracts/all')).contracts,

  addContract: (sent: SentContract) => call<ContractsChanged>('POST', '/contracts/new', sent),

  saveContract: (id: string, sent: SentContract) =>
    call<ContractsChanged>('PUT', `/contracts${at(id)}`, sent),

  /** Back to the wording it came with; one that was added here goes. */
  resetContract: (id: string, version: number) =>
    call<ContractsChanged>('DELETE', `/contracts${at(id)}?version=${version}`),

  list: ({ q = '', offset = 0 }: { q?: string; offset?: number } = {}) =>
    call<RecordPage>('GET', `?q=${encodeURIComponent(q)}&offset=${offset}`),

  get: (id: string) => call<ShownRecord>('GET', at(id)),

  create: (record: NewRecord) => call<ShownRecord>('POST', '', record),

  save: (id: string, revision: number, content: AdviceRecordContent) =>
    call<{ revision: number; updatedAt: string }>('PUT', at(id), { revision, content }),

  remove: (id: string) => call<{ deleted: true }>('DELETE', at(id)),

  /** The document: a draft as it stands now, a finished record as it was issued. */
  pdf: async (id: string) => (await send('GET', `${at(id)}/pdf`)).blob(),

  finish: (id: string, revision: number) =>
    call<ShownRecord>('POST', `${at(id)}/finish`, { revision }),

  /** Which e-signature envelope the record goes out in. */
  sentIn: (id: string, envelopeId: string) =>
    call<ShownRecord>('POST', `${at(id)}/envelope`, { envelopeId }),

  newVersion: (id: string) => call<ShownRecord>('POST', `${at(id)}/version`, {}),

  /** `text` is what was read in the file here; empty for a scan or a photo. */
  addFile: (id: string, file: File, text: string) => {
    const form = new FormData();
    form.set('file', file);
    form.set('text', text);
    return call<ShownRecord>('POST', `${at(id)}/files`, form);
  },

  file: async (id: string, fileId: string) =>
    (await send('GET', `${at(id)}/files${at(fileId)}`)).blob(),

  removeFile: (id: string, fileId: string) =>
    call<ShownRecord>('DELETE', `${at(id)}/files${at(fileId)}`),

  /**
   * Has the assistant write. It fills in what is empty; `again` replaces the
   * text of the named parts. Usually under a minute, two at the very most.
   * `failed` names the parts that did not come back.
   */
  write: (id: string, parts?: string[], again = false) =>
    call<ShownRecord & { failed: string[] }>('POST', `${at(id)}/write`, { parts, again }),
};
