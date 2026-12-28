/**
 * Fact sheet links that name their month, as some managers publish them:
 *
 *   .../Allan Gray Balanced Fund/Files/AGBF - 2026-11.pdf
 *   .../factsheets/202611/Nedgroup Investments Balanced Fund A2.pdf
 *   .../files/2026-12/Foord Balanced Fund Class A at 2026-11-30.pdf
 *
 * Each month's sheet is a new file there, and the old link keeps serving the
 * old sheet, so the refresh looks for the newer months' files as well.
 */

/** A month in a link, 2026-11, 2026_11 or 202611, with its day if it has one: not the 27 of `2026-10-27four`. */
export const DATE_IN_LINK =
  /(?:(?<=%[0-9a-f]{2})|(?<!\d))(20\d{2})([-_]?)(0[1-9]|1[0-2])(?:\2([0-2]\d|3[01])(?!(?<=[-_]\d\d)[a-z]))?(?!\d)/gi;
/** How many months to look for, newest first. */
export const NEWER_MONTHS = 4;

/** Months since year 0, so that months can be added across a year end. */
const monthNumber = (year: number, month: number) => year * 12 + month - 1;

/** The last day of the newest month a link names, or null if it names none. */
export function monthInLink(url: string): Date | null {
  const named = [...url.matchAll(DATE_IN_LINK)].map((m) => monthNumber(Number(m[1]), Number(m[3])));
  if (named.length === 0) return null;
  const newest = Math.max(...named);
  return new Date(Date.UTC(Math.floor(newest / 12), (newest % 12) + 1, 0));
}

/** The same link for each later month up to `now`, newest first; none if it names no month. */
export function newerMonthLinks(url: string, now: Date): string[] {
  const named = [...url.matchAll(DATE_IN_LINK)].map((m) => monthNumber(Number(m[1]), Number(m[3])));
  if (named.length === 0) return [];
  const behind = monthNumber(now.getUTCFullYear(), now.getUTCMonth() + 1) - Math.max(...named);

  // Every date in the link moves together; one with a day moves to its month's end.
  const later = (by: number) =>
    url.replace(DATE_IN_LINK, (_, year: string, sep: string, month: string, day?: string) => {
      const m = monthNumber(Number(year), Number(month)) + by;
      const parts = [String(Math.floor(m / 12)), String((m % 12) + 1).padStart(2, '0')];
      if (day) {
        parts.push(String(new Date(Date.UTC(Math.floor(m / 12), (m % 12) + 1, 0)).getUTCDate()));
      }
      return parts.join(sep);
    });
  const links: string[] = [];
  for (let by = behind; by > 0 && links.length < NEWER_MONTHS; by -= 1) links.push(later(by));
  return links;
}
