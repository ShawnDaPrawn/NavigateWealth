/** How current a screening list is, and small formatting shared by the list screens. */
import type { DsTone } from '../../../../layout/page';
import type { ScreeningAlert, StoredList } from '../../../../../../shared/compliance';
import { screeningListDays } from '../../../../../../shared/compliance/calendar';
import { today } from '../../format';
import { useRmcp } from '../../hooks';

export const DEFAULT_STALE_DAYS = 90;

export interface ListAge {
  /** `empty`: never loaded. `stale`: older than the RMCP allows. */
  state: 'current' | 'stale' | 'empty';
  /** Whole days since the list's own date. */
  days: number;
  label: string;
  tone: DsTone;
  /** A list FICA requires that has never been loaded: screening is incomplete. */
  urgent: boolean;
}

export function listAge(list: StoredList, staleDays: number, from = today()): ListAge {
  if (list.editable) {
    return {
      state: 'current',
      days: 0,
      label: list.entries ? 'Kept by hand' : 'Nobody on it yet',
      tone: 'neutral',
      urgent: false,
    };
  }
  if (!list.versionDate || list.entries === 0) {
    return {
      state: 'empty',
      days: 0,
      label: 'Never uploaded',
      tone: list.required ? 'bad' : 'warn',
      urgent: list.required,
    };
  }
  const days = screeningListDays(list.versionDate, from);
  if (days > staleDays) {
    return { state: 'stale', days, label: `${days} days old`, tone: 'warn', urgent: false };
  }
  return { state: 'current', days, label: 'Current', tone: 'ok', urgent: false };
}

/** 12345 → "12 345". */
export function count(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** The screening settings of the RMCP in force (the draft before the first approval). */
export function useScreeningSettings() {
  const rmcp = useRmcp();
  const settings = (rmcp.data?.live ?? rmcp.data?.draft)?.settings;
  return {
    staleDays: settings?.listStaleDays ?? DEFAULT_STALE_DAYS,
    matchThreshold: settings?.matchThreshold,
    useDateOfBirth: settings?.useDateOfBirth,
  };
}

/** What the law expects once a match is confirmed, by the kind of list. */
export function nextSteps(alert: Pick<ScreeningAlert, 'listType'>): string[] {
  if (alert.listType === 'sanctions') {
    return [
      'Freeze any money or property you hold for this person.',
      'Do not deal with them: no new business, no payments, no instructions.',
      'Report to the Financial Intelligence Centre within 5 business days (terrorist property report, FICA s28A) and record it in the FIC reports register.',
      'Do not tell the person, or anyone outside Compliance, that a match was found or reported.',
    ];
  }
  if (alert.listType === 'pep') {
    return [
      'Start a new risk report for this person so the rating reflects it.',
      'Senior management must approve the relationship, and source of wealth and source of funds must be established (FICA s21F to s21H).',
    ];
  }
  return [
    'Start a new risk report for this person so the rating reflects it.',
    'Tell the compliance officer why the person is on this list.',
  ];
}
