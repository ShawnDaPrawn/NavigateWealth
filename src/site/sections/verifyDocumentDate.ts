/** The live page's date format ("10 Nov 2026, 08:12"); a missing date reads as the board draws it. */
export function formatVerifyDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-ZA', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
