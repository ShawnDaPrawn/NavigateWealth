/**
 * Today's date in South Africa, as YYYY-MM-DD.
 *
 * A will's rules turn on ages (a testator of 16, a witness of 14, an heir
 * under 18), and an age is counted to the day in the country the will is
 * signed in. The Edge Function runs on UTC, where a South African morning
 * before 02:00 is still yesterday. South Africa keeps UTC+2 all year, so the
 * offset is a constant.
 */
const SOUTH_AFRICA_OFFSET_MS = 2 * 60 * 60 * 1000;

export function southAfricanDate(now: Date = new Date()): string {
  return new Date(now.getTime() + SOUTH_AFRICA_OFFSET_MS).toISOString().slice(0, 10);
}
