/**
 * New figures for a fund that wait for the owner to approve them
 * (`public.fund_drafts`): read from its fact sheet by the monthly refresh, or
 * pasted in by an admin (the next slice). Shared by the browser and the `funds` Edge Function.
 *
 * See docs/architecture/fund-library.md, "Approving new figures".
 */
import { dayLabel } from './factSheet.ts';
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
  createdAt: string;
}

/** What POST /funds/drafts/approve answers. */
export interface ApproveAnswer {
  approved: string[];
  refused: Array<{ id: string; fund: string; reason: string }>;
}

/**
 * The fund as approving a draft saves it: the draft's figures over what the
 * library says the fund is today. Its name, manager, category, currency and
 * class may have been edited while the figures waited, and that edit stands.
 *
 * Refused when the fund was archived, moved to another share class, or given
 * figures at least as new.
 */
export function approvedFund(
  fund: Fund,
  draft: FundInput,
): { input: FundInput } | { reason: string } {
  if (fund.archived) return { reason: 'The fund was archived.' };
  if (fund.isin && draft.isin && fund.isin !== draft.isin) {
    return { reason: `The figures are for ISIN ${draft.isin}; the fund is now ${fund.isin}.` };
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
    },
  };
}

/** Whether a draft's figures are newer than the library's. */
export const isNewer = (fund: Fund, draft: FundInput): boolean =>
  !!draft.factSheetDate && (!fund.factSheetDate || draft.factSheetDate > fund.factSheetDate);
