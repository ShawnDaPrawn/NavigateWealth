/**
 * The public "Our Funds" page: which fields of a fund it shows, and what a
 * fund needs before it can be on it. Shared by the browser and the `funds`
 * Edge Function.
 *
 * The page lists every fund on offer, so a fund needs only an asset manager.
 * Its figures show once the set is complete (`figureGaps`).
 *
 * A super admin decides which funds are on the website, and every figure
 * there is one they approved: another admin cannot change the figures of a
 * fund that is on it (`changesWebsiteFigures`).
 *
 * See docs/architecture/fund-library.md, "The website".
 */
import { RETURN_PERIODS, type Fund, type FundInput } from './fund.ts';
import { isOffshoreFund, type FundCurrency } from './identity.ts';

/** A fund as anyone may read it. Nothing about policies, checks or who changed it. */
export interface PublicFund {
  id: string;
  name: string;
  manager: string;
  category: string | null;
  shareClass: string | null;
  currency: FundCurrency;
  offshore: boolean;
  /** The year the share class started. */
  since: number | null;
  /** Returns in percent; past one year, an average for each year. */
  y1: number | null;
  y3: number | null;
  si: number | null;
  /** With the returns above, null until the set is complete. */
  annualFee: number | null;
  sheetDate: string | null;
  /** The manager's latest sheet, which may be known before its figures are. */
  sheetUrl: string | null;
}

/** What GET /funds/website answers. */
export interface PublicFundList {
  funds: PublicFund[];
}

/**
 * What a fund still needs before it can go on the website, in words; empty
 * when ready.
 */
export const websiteGaps = (fund: Fund): string[] => (fund.manager ? [] : ['asset manager']);

/**
 * What a fund still needs before the website shows its figures. They show
 * together or not at all: a return is never there without its fee and the
 * month and fact sheet it comes from.
 */
export function figureGaps(fund: Fund): string[] {
  const gaps: string[] = [];
  if (fund.annualCost === null) gaps.push('annual cost');
  if (!fund.factSheetUrl) gaps.push('fact sheet link');
  if (!fund.factSheetDate) gaps.push('fact sheet date');
  if (fund.returns.y1 === null && fund.returns.si === null) gaps.push('returns');
  return gaps;
}

/** The fund as the website shows it, or null while it is not ready for it. */
export function publicFund(fund: Fund): PublicFund | null {
  if (fund.archived || !fund.onWebsite || websiteGaps(fund).length > 0) return null;
  const figures = figureGaps(fund).length === 0;
  return {
    id: fund.id,
    name: fund.name,
    manager: fund.manager!,
    category: fund.asisaCategory,
    shareClass: fund.shareClass,
    currency: fund.currency,
    offshore: isOffshoreFund(fund),
    since: fund.inceptionDate ? Number(fund.inceptionDate.slice(0, 4)) : null,
    y1: figures ? fund.returns.y1 : null,
    y3: figures ? fund.returns.y3 : null,
    si: figures ? fund.returns.si : null,
    annualFee: figures ? fund.annualCost : null,
    sheetDate: figures ? fund.factSheetDate : null,
    sheetUrl: fund.factSheetUrl,
  };
}

/** Whether saving `next` over `fund` would change a figure, the sheet it comes from, or whose it is. */
export const changesWebsiteFigures = (fund: Fund, next: FundInput): boolean =>
  fund.annualCost !== next.annualCost ||
  fund.factSheetDate !== next.factSheetDate ||
  fund.factSheetUrl !== next.factSheetUrl ||
  fund.currency !== next.currency ||
  fund.isin !== next.isin ||
  fund.shareClass !== next.shareClass ||
  fund.inceptionDate !== next.inceptionDate ||
  RETURN_PERIODS.some((period) => fund.returns[period] !== next.returns[period]);

/** What POST /funds/website answers. */
export interface WebsiteAnswer {
  added: number;
  removed: number;
  refused: Array<{ id: string; fund: string; reason: string }>;
}
