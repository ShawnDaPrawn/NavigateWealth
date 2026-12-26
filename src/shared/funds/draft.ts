/**
 * New figures for a fund that wait for the owner to approve them
 * (`public.fund_drafts`): read from its fact sheet by the monthly refresh, or
 * pasted in by an admin. Shared by the browser and the `funds` Edge Function.
 *
 * See docs/architecture/fund-library.md, "Approving new figures".
 */
import { classCode, dayLabel } from './factSheet.ts';
import type { Fund, FundInput } from './fund.ts';

export const DRAFT_SOURCES = ['sheet', 'paste'] as const;
export type DraftSource = (typeof DRAFT_SOURCES)[number];

export interface FundDraft {
  id: string;
  /** The fund as the library has it now. */
  fund: Fund;
  /** The fund as it would be saved. */
  input: FundInput;
  /** What looks wrong; empty means ready to approve. */
  problems: string[];
  source: DraftSource;
  /** The fund's fact sheet link when the figures were put up. */
  linkWas: string | null;
  createdAt: string;
}

/** Drafts approved in one request; the browser sends more in batches. */
export const APPROVE_LIMIT = 200;

/** What POST /funds/drafts/approve answers. */
export interface ApproveAnswer {
  approved: string[];
  refused: Array<{ id: string; fund: string; reason: string }>;
}

/** What POST /funds/drafts/paste answers. */
export interface PasteAnswer {
  /** Funds with new figures now waiting. */
  added: number;
  refused: Array<{ line: number; fund: string; reason: string }>;
}

/**
 * The fund as approving a draft saves it: the draft's figures over what the
 * library says the fund is today. Its name, manager, category, currency and
 * class may have been edited while the figures waited, and that edit stands.
 * So does a corrected fact sheet link: the draft's link is used only while the
 * fund still has the one the figures were read for (`linkWas`).
 *
 * Refused when the fund was archived, moved to another share class, or given
 * figures at least as new.
 */
export function approvedFund(
  fund: Fund,
  draft: FundInput,
  linkWas: string | null,
): { input: FundInput } | { reason: string } {
  if (fund.archived) return { reason: 'The fund was archived.' };
  if (fund.isin && draft.isin && fund.isin !== draft.isin) {
    return { reason: `The figures are for ISIN ${draft.isin}; the fund is now ${fund.isin}.` };
  }
  // With an ISIN missing on either side, the class is all that tells the two apart.
  const [now, read] = [classCode(fund.shareClass), classCode(draft.shareClass)];
  if (!(fund.isin && draft.isin) && now && read && now !== read) {
    return { reason: `The figures are for class ${read}; the fund is now class ${now}.` };
  }
  if (fund.currency !== draft.currency) {
    return { reason: 'The fund’s currency changed after these figures were read.' };
  }
  if (!isNewer(fund, draft)) {
    return {
      reason: `The library already has the figures dated ${dayLabel(fund.factSheetDate ?? '')}.`,
    };
  }
  return {
    input: {
      ...draft,
      name: fund.name,
      manager: fund.manager,
      asisaCategory: fund.asisaCategory,
      isin: fund.isin ?? draft.isin,
      shareClass: fund.shareClass ?? draft.shareClass,
      inceptionDate: fund.inceptionDate ?? draft.inceptionDate,
      factSheetUrl: fund.factSheetUrl === linkWas ? draft.factSheetUrl : fund.factSheetUrl,
    },
  };
}

/** Whether a draft's figures are newer than the library's. */
export const isNewer = (fund: Fund, draft: FundInput): boolean =>
  !!draft.factSheetDate && (!fund.factSheetDate || draft.factSheetDate > fund.factSheetDate);
