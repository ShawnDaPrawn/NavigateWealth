// Birth dates are civil dates. At midnight in South Africa it is still the
// previous day in UTC, and elapsed years depend on the number of leap days.
export function ageOnDate(birth: string | undefined, today: string): number | undefined {
  if (!birth) return undefined;
  // Preserve the given local day when a profile also stores a time/offset.
  const civil = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(birth)?.[1];
  const parsed = new Date(civil ?? birth);
  if (Number.isNaN(parsed.getTime())) return undefined;
  const date = parsed.toISOString().slice(0, 10);
  if ((civil && civil !== date) || date > today) return undefined;
  const years = Number(today.slice(0, 4)) - Number(date.slice(0, 4));
  return today.slice(5) < date.slice(5) ? years - 1 : years;
}
