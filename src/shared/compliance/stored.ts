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
  };
  ratings: { low: number; medium: number; high: number; staff: number };
  openAlerts: number;
  lists: Array<{ id: string; name: string; versionDate: string; entries: number; stale: boolean }>;
  registerAttention: Array<{ registerId: string; name: string; count: number }>;
  /** Concerns waiting to be assessed. Always 0 for anyone but the compliance officer. */
  concernsOpen?: number;
  obligations: { overdue: number; undated?: number; upcoming: Obligation[] };
}
