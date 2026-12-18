/**
 * The portal's parts in the Navigator design (`nw.css` on the design canvas,
 * the `--nw-*` tokens in `globals.css`), as class lists, so every portal page
 * draws a card, a label, a pill or a button the same way.
 *
 * Sizes are pixels, not rem: the root font is 14px (§8.8). Every button and
 * link here is at least 44px tall.
 *
 * Guidelines refs: §8.7 (built once, in the shared layer), §8.8 (44px)
 */

/** A page's column: 1264px, 32px padding on a desktop, 16px on a phone. */
export const PAGE =
  'mx-auto flex w-full max-w-[1264px] flex-col gap-4 px-4 pt-5 pb-8 sm:gap-5 sm:px-8 sm:pt-8 sm:pb-12';

export const H1 =
  'font-[family-name:var(--nw-font-serif)] text-[26px] leading-8 font-medium tracking-[-0.012em] text-[#0d1626] sm:text-[30px] sm:leading-9';
export const H2 =
  'font-[family-name:var(--nw-font-serif)] text-[20px] leading-[26px] font-medium tracking-[-0.012em] text-[#0d1626]';
export const H3 = 'text-[15px] leading-[22px] font-semibold text-[#0d1626]';
/** Small capitals over a figure ("YOUR NET WORTH"). */
export const LBL = 'text-[11px] leading-4 font-semibold tracking-[0.12em] uppercase text-[#5e6676]';
export const META = 'text-[13px] leading-[18px] text-[#5e6676]';
export const STRONG = 'font-semibold text-[#0d1626]';
export const LEDE = 'text-[15px] leading-[22px] text-[#3d4556]';

export const CARD = 'min-w-0 rounded-lg border border-[#e2ddd3] bg-white';
export const CARD_H =
  'flex flex-wrap items-center justify-between gap-3 border-b border-[#ece7de] px-4 py-3.5 sm:px-5';
export const CARD_B = 'p-4 sm:p-5';
/** Rows inside a card, each separated by a soft rule. */
export const ROWS = 'divide-y divide-[#ece7de]';
export const ROW = 'flex items-center gap-4 px-4 py-3.5 sm:px-5';
export const ROW_LINK = `${ROW} min-h-[44px] hover:bg-[#fbfaf7]`;

const BTN =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded px-4 text-[14px] leading-5 font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60';
export const BTN_P = `${BTN} border border-transparent bg-[#6d28d9] text-white hover:bg-[#5b21b6]`;
export const BTN_S = `${BTN} border border-[#b9b2a4] bg-white text-[#0d1626] hover:bg-[#f6f4ef]`;
export const BTN_G = `${BTN} border border-transparent bg-transparent px-2 text-[#0d1626] hover:bg-[#f6f4ef]`;
export const LINK =
  'inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-semibold text-[#0d1626] hover:text-[#6d28d9]';

/** The design's side rail (Profile, Sign-in and security): plain rows on the
 *  page, the open one white with a violet edge. */
export const RAIL_ROW =
  'flex min-h-[44px] w-full items-center gap-3 rounded px-3 text-left text-[14px] transition-colors';
export const RAIL_IDLE = 'text-[#3d4556] hover:bg-[#efebe3] hover:text-[#0d1626]';
export const RAIL_OPEN = 'bg-white font-semibold text-[#0d1626] shadow-[inset_2px_0_0_#6d28d9]';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'brand' | 'plain';

const PILL_BASE =
  'inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[12px] leading-[18px] font-semibold whitespace-nowrap';
export const PILL: Record<Tone, string> = {
  ok: `${PILL_BASE} border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]`,
  warn: `${PILL_BASE} border-[#fde68a] bg-[#fffbeb] text-[#92400e]`,
  bad: `${PILL_BASE} border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]`,
  info: `${PILL_BASE} border-[#bfdbfe] bg-[#eff6ff] text-[#1e3a8a]`,
  brand: `${PILL_BASE} border-[#ddd3f5] bg-[#f4f1fb] text-[#5b21b6]`,
  plain: `${PILL_BASE} border-[#e2ddd3] bg-white text-[#2f3747]`,
};

/** A small count beside a heading ("Waiting for you 2"). */
export const COUNT =
  'inline-flex h-5 min-w-5 items-center justify-center rounded border border-[#fde68a] bg-[#fffbeb] px-1.5 text-[12px] font-semibold text-[#92400e]';

export const METER_FILL: Record<'ok' | 'warn' | 'bad' | 'ink' | 'stone', string> = {
  ok: 'bg-[#15803d]',
  warn: 'bg-[#b45309]',
  bad: 'bg-[#b91c1c]',
  ink: 'bg-[#0d1626]',
  stone: 'bg-[#b9b2a4]',
};
