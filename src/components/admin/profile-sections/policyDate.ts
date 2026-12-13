const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "1 Mar 2014", the way the firm writes a date. Written out rather than left
 * to `toLocaleDateString`, whose day padding and month names ("Sept") change
 * with the browser's locale and ICU version.
 */
export function formatPolicyDate(date: Date): string {
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}
