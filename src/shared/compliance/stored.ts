/**
 * Shapes the compliance API returns that are stored as they are: screening
 * lists, the alerts raised when a list changes, RMCP version summaries and the
 * Overview figures.
 *
 * Imported by the SPA and by the Deno edge function: types only.
 */
import type { RmcpConfig } from './rmcp.ts';
import type { Obligation } from './registers.ts';
import type { ListType } from './screening.ts';

export interface ListVersion {
  versionDate: string;
  entries: number;
  added: number;
  removed: number;
  fileName: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface StoredList {
  id: string;
  name: string;
  publisher: string;
  type: ListType;
  /** Required by FICA: it can be replaced but not removed. */
  required: boolean;
  /** The firm's own list, edited entry by entry rather than uploaded. */
  editable: boolean;
  versionDate: string;
  entries: number;
  /** How many chunks hold the current version's entries. */
  chunks: number;
  /** Changes with every upload so stale chunks are never read. */
  versionKey: string;
  history: ListVersion[];
  createdAt: string;
  updatedAt: string;
}

export interface ScreeningAlert {
  id: string;
  subjectId: string;
  subjectName: string;
  listId: string;
  listName: string;
  listType: ListType;
  entryName: string;
  /** Name, reference and date of birth of the list entry: what makes it one entry. */
  entryKey?: string;
  score: number;
  details: string;
  status: 'open' | 'cleared' | 'confirmed';
  reason: string;
  decidedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface RmcpVersionSummary {
  version: string;
  status: RmcpConfig['status'];
  approvedAt: string;
  approvedBy: string;
  changeSummary: string;
}

export interface ComplianceOverview {
  rmcp: { liveVersion: string; approvedAt: string; hasDraft: boolean };
  reports: {
    total: number;
    drafts: number;
    awaitingApproval: number;
    stopped: number;
    overdue: number;
    dueSoon: number;
    /** Subjects whose relationship has ended: their last report is not due for review. */
    ended?: string[];
  };
  /**
   * `low`, `medium` and `high` count every client that holds a rating: people,
   * companies and trusts. `entities` says how many of those are companies or
   * trusts. Staff are counted apart.
   */
  ratings: { low: number; medium: number; high: number; staff: number; entities?: number };
  openAlerts: number;
  lists: Array<{ id: string; name: string; versionDate: string; entries: number; stale: boolean }>;
  registerAttention: Array<{ registerId: string; name: string; count: number }>;
  /** Concerns waiting to be assessed. Always 0 for anyone but the compliance officer. */
  concernsOpen?: number;
  obligations: { overdue: number; undated?: number; upcoming: Obligation[] };
}

/**
 * One pass of everyone against one version of one screening list: started by
 * the nightly job or by a staff member from the Screening lists page.
 */
export interface RescreenRun {
  id: string;
  listId: string;
  listName: string;
  /** The list version that was screened against. */
  versionDate: string;
  versionKey: string;
  startedAt: string;
  /** Empty while the run is still going. */
  finishedAt: string;
  /** `stopped`: a person stopped it, or it never reported that it finished. */
  status: 'running' | 'completed' | 'stopped';
  /** People screened so far, out of `total`. */
  screened: number;
  total: number;
  /** Possible matches this run raised. */
  alerts: number;
  trigger: 'scheduled' | 'manual';
  /** The staff member who started it, or "Scheduled". */
  startedBy: string;
  /** Scheduled runs: the id of the last person screened, so the next call carries on. */
  cursor?: string;
}

/** What one run of the nightly job did. Counts and report numbers only. */
export interface NightlySummary {
  reviewDrafts: { created: number; numbers: string[]; note: string };
  rescreen: {
    screened: number;
    alerts: number;
    /** Lists whose current version was fully screened by the end of this run. */
    completed: string[];
    /** Lists still part-way: the next call carries on from where this stopped. */
    remaining: Array<{ listName: string; screened: number; total: number }>;
    /** Why nothing was screened, when the step did not run. Otherwise empty. */
    note: string;
  };
  /** Required lists that are empty or older than the RMCP allows. */
  staleLists: Array<{ name: string; state: 'empty' | 'stale'; days: number }>;
  digest: { sent: boolean; recipients: number; note: string };
}

export interface NightlyHeartbeat {
  startedAt: string;
  finishedAt: string;
  /** "Scheduled", or the staff member who pressed "Run now". */
  trigger: string;
  summary: NightlySummary;
  /** One plain line per step that failed. Empty when everything ran. */
  errors: string[];
}

export interface ScreeningHistory {
  runs: RescreenRun[];
  /** Null until the nightly job has run for the first time. */
  nightly: NightlyHeartbeat | null;
}
