/**
 * The portfolio schedule's shape: what `scheduleModel.ts` builds and
 * `schedulePdf.ts` draws.
 */
import type { OverviewPolicy as Policy } from '../../../admin/modules/client-management';
import type { HomePlan } from '@/components/portal/home/homePlan';
import type { ProductHolding } from '../../portfolio/api';

export type Tone = 'muted' | 'short' | 'covered' | 'warn';

export interface Cell {
  text: string;
  /** A second, smaller line. */
  sub?: string;
  tone?: Tone;
}

export interface Column {
  label: string;
  /** Share of the table's width. The columns of a table add up to 1. */
  width: number;
  align?: 'right';
}

export interface Table {
  title: string;
  /** e.g. "3 policies · R2,150 a month". */
  caption: string;
  columns: Column[];
  rows: Cell[][];
  /** "You hold", and "Your plan needs" where an analysis is published. */
  foot: Cell[][];
}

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
  fileName: string;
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
}

export interface ScheduleInput {
  clientName: string;
  now: Date;
  overview: OverviewForSchedule;
  /** The portal's holdings, for each policy's product name and number. */
  holdings: ProductHolding[];
  plan: HomePlan;
}
