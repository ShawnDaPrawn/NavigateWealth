/** Pure helpers for adviser file reviews. */
import type { FileReview } from '../../../../../shared/compliance';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 2026" for a YYYY-MM-DD date: the default period of a new review. */
export function periodLabel(date: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(date);
  return m ? `${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`.trim() : '';
}

/** The lines of the checklist editor, trimmed, without blanks or repeats. */
export function parseChecks(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const check = line.trim().slice(0, 300);
    if (!check || seen.has(check.toLowerCase())) continue;
    seen.add(check.toLowerCase());
    out.push(check);
  }
  return out;
}

/** How many of a review's files had nothing wrong. */
export function cleanFiles(review: Pick<FileReview, 'files'>): number {
  return review.files.filter((f) => f.failed.length === 0).length;
}

/** A random sample of `count` items. `random` is injectable for tests. */
export function sample<T>(items: readonly T[], count: number, random = Math.random): T[] {
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(0, count));
}
