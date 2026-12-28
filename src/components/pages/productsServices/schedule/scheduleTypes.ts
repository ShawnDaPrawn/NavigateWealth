/**
 * The portfolio schedule's shape: what `scheduleModel.ts` builds and
 * `schedulePdf.ts` draws.
 */
import type { OverviewPolicy as Policy } from '../../../admin/modules/client-management';
import type { HomePlan } from '@/components/portal/home/homePlan';
import type { ProductHolding } from '../../portfolio/api';

export type { Cell, Column, Table, Tone } from '@/utils/pdf/brandPdf';
import type { Cell, Table } from '@/utils/pdf/brandPdf';

export interface Section {
  /** Running title on the page and in the footer. */
  title: string;
  tables: Table[];
  notes: string[];
}

export interface Card {
  title: string;
  /** Which section the card's policies are in, so the summary can say the page. */
  section: number;
  facts: Array<[string, string]>;
  /** The verdict word ("Shortfall", "Not reviewed") and what it rests on. */
  verdict: Cell;
}

export interface Schedule {
  clientName: string;
  /** "16 Dec 2026, 09:14". */
  asAt: string;
  band: Array<[string, string]>;
  cards: Card[];
  notes: string[];
  sections: Section[];
  /** The totals behind the band, for the client report. */
  totals: ScheduleTotals;
  fileName: string;
}

/** What the client holds and pays, counted as the overview counts it. */
export interface ScheduleTotals {
  life: number;
  disability: number;
  severe: number;
  /** Income protection a month, while recovering and for good: never both at once. */
  incomeTemporary: number;
  incomePermanent: number;
  /** Everything the client pays a month, business cover included. */
  premiums: number;
  /** Retirement savings, by the overview's rules. */
  retirement: number;
  /** Retirement savings and investments. */
  invested: number;
}

/** The part of `useClientOverviewData`'s result the schedule reads. */
export interface OverviewForSchedule {
  policiesByCategory: Record<string, Policy[] | undefined>;
  fnaResultsMap: Record<string, Record<string, unknown> | null>;
  fnaStatuses: ReadonlyArray<{
    key: string;
    status?: string;
    publishedAt?: string;
    /** True until the needs analyses have loaded. */
    loading?: boolean;
  }>;
  /** The needs analyses could not be loaded. */
  fnaFailed?: boolean;
  /** The profile, the policies or their fields could not be read. */
  loadError?: unknown;
}

export interface ScheduleInput {
  clientName: string;
  now: Date;
  overview: OverviewForSchedule;
  /** The portal's holdings, for each policy's product name and number. */
  holdings: ProductHolding[];
  plan: HomePlan;
}
