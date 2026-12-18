/**
 * "Needs attention" on the adviser's client Overview.
 *
 * Three tiers, so the urgent never drowns in the routine:
 *   1. what to act on (urgent and attention items), each with its accent,
 *      its reason and the one action that deals with it;
 *   2. the needs analyses not yet started, as one line of areas rather than
 *      six identical rows;
 *   3. the rest, worth raising at the next meeting, as a short list.
 * With nothing in the first tier the card says so plainly.
 */
import { useState } from 'react';
import { cn } from '../../../../../ui/utils';
import { DsButton } from '../../../../layout/page';
import type { ActionItem } from '../clientOverview/actionItems';
import type { ActionItemAction } from './ActionItems';

const MISSING_FNA = 'fna-missing-';

const AREA: Record<string, string> = {
  risk: 'Risk',
  medical: 'Medical aid',
  retirement: 'Retirement',
  investment: 'Investment',
  tax: 'Tax',
  estate: 'Estate',
};

const KIND: Record<ActionItem['category'], string> = {
  fna: 'Needs analysis',
  coverage: 'Cover',
  renewal: 'Renewal',
  profile: 'Client details',
  compliance: 'Compliance',
};

const LATER_SHOWN = 3;

/** "Life Cover — falling short" -> "life cover". */
const needOf = (title: string) => title.split(' — ')[0].trim().toLowerCase();

function listed(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/**
 * The cover shortfalls of one priority as one item: "The plan" below draws
 * each against its recommendation, so the list here names them and points
 * there instead of repeating every figure.
 */
function coverGroup(items: ActionItem[]): ActionItem[] {
  const cover = items.filter((i) => i.category === 'coverage');
  if (cover.length < 2) return items;
  const needs = listed(cover.map((i) => needOf(i.title)));
  const grouped: ActionItem = {
    ...cover[0],
    id: `cover-${cover[0].priority}`,
    title: `${needs.charAt(0).toUpperCase()}${needs.slice(1)} are short of the recommendation`,
    detail: 'The plan below has each figure against its needs analysis.',
  };
  return items.flatMap((i) => (i === cover[0] ? [grouped] : i.category === 'coverage' ? [] : [i]));
}

type ActionFor = (item: ActionItem) => ActionItemAction | undefined;

/** A text action in the violet of links, 44px high to tap. */
function ActionLink({ action, className }: { action: ActionItemAction; className?: string }) {
  return (
    <button
      type="button"
      onClick={action.run}
      className={cn(
        'inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-nw-violet hover:bg-nw-violet-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-nw-violet print:hidden',
        className,
      )}
    >
      {action.label}
      <span aria-hidden="true">→</span>
    </button>
  );
}

function ActRow({ item, action }: { item: ActionItem; action?: ActionItemAction }) {
  const urgent = item.priority === 'urgent';
  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-nw-line-soft py-3.5 pl-6 pr-3 first:border-t-0 sm:flex-nowrap">
      <span
        aria-hidden="true"
        className={cn(
          'absolute bottom-3 left-0 top-3 w-[3px] rounded-r',
          urgent ? 'bg-[#b91c1c]' : 'bg-[#d97706]',
        )}
      />
      <div className="min-w-0 grow basis-[260px]">
        <p
          className={cn(
            'text-[11px] font-semibold uppercase tracking-[0.1em]',
            urgent ? 'text-[#b91c1c]' : 'text-[#92400e]',
          )}
        >
          {urgent ? 'Act now' : 'Keep an eye on'} · {KIND[item.category]}
        </p>
        <p className="mt-0.5 text-[14px] font-semibold text-nw-ink">{item.title}</p>
        {item.detail && <p className="ds-meta mt-0.5">{item.detail}</p>}
      </div>
      {action && <ActionLink action={action} className="-ml-2 sm:ml-0" />}
    </li>
  );
}

function MissingAnalyses({ items, action }: { items: ActionItem[]; action?: ActionItemAction }) {
  const areas = items.map((i) => AREA[i.id.slice(MISSING_FNA.length)] ?? i.title);
  const all = items.length === Object.keys(AREA).length;
  return (
    <div className="mx-4 my-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-[#ddd3f3] bg-nw-violet-tint px-4 py-3.5 sm:mx-5">
      <div className="min-w-0 grow basis-[260px]">
        <p className="text-[14px] font-semibold text-nw-ink">
          {all ? 'No needs analyses yet' : `No needs analysis yet for ${areas.length} areas`}
        </p>
        <p className="ds-meta mt-0.5">
          Until one is published, cover and savings cannot be measured against need.
        </p>
        <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Areas without a needs analysis">
          {areas.map((area) => (
            <li
              key={area}
              className="rounded-full border border-[#ddd3f3] bg-white px-2.5 py-0.5 text-[12px] font-medium text-nw-violet"
            >
              {area}
            </li>
          ))}
        </ul>
      </div>
      {action && <ActionLink action={action} className="-ml-2" />}
    </div>
  );
}

export function AttentionCard({
  items,
  actionFor,
}: {
  items: ActionItem[];
  actionFor?: ActionFor;
}) {
  const [showAll, setShowAll] = useState(false);
  const missing = items.filter((i) => i.id.startsWith(MISSING_FNA));
  const act = [
    ...coverGroup(items.filter((i) => i.priority === 'urgent')),
    ...coverGroup(items.filter((i) => i.priority === 'attention')),
  ];
  const later = items.filter((i) => i.priority === 'recommended' && !i.id.startsWith(MISSING_FNA));
  const laterShown = showAll ? later : later.slice(0, LATER_SHOWN);
  const summary = [
    act.length > 0 && `${act.length} to act on`,
    later.length + (missing.length > 0 ? 1 : 0) > 0 &&
      `${later.length + (missing.length > 0 ? 1 : 0)} to raise`,
  ].filter(Boolean);

  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-attention-title">
      <div className="ds-card-h">
        <h2 id="overview-attention-title" className="ds-h2 !text-[15px]">
          Needs attention
        </h2>
        <span className="ds-meta">{summary.length > 0 ? summary.join(' · ') : 'All clear'}</span>
      </div>

      {act.length > 0 ? (
        <ul>
          {act.map((item) => (
            <ActRow key={item.id} item={item} action={actionFor?.(item)} />
          ))}
        </ul>
      ) : (
        <div className="flex items-center gap-3 px-5 py-4">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-[#f0fdf4] text-[15px] text-[#15803d]"
          >
            ✓
          </span>
          <div>
            <p className="text-[14px] font-semibold text-nw-ink">Nothing urgent</p>
            <p className="ds-meta">No cover shortfalls, overdue reviews or renewals due.</p>
          </div>
        </div>
      )}

      {missing.length > 0 && <MissingAnalyses items={missing} action={actionFor?.(missing[0])} />}

      {later.length > 0 && (
        <div className="border-t border-nw-line-soft">
          <p className="px-5 pb-1 pt-3.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-nw-muted">
            Worth raising at the next meeting
          </p>
          <ul>
            {laterShown.map((item) => {
              const action = actionFor?.(item);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center gap-x-3 px-5 py-1 sm:flex-nowrap"
                >
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rounded-full bg-nw-line-strong"
                  />
                  <p className="min-w-0 grow basis-[220px] py-2 text-[13.5px]">
                    <span className="block font-medium text-nw-ink">{item.title}</span>
                    {item.detail && <span className="ds-meta block">{item.detail}</span>}
                  </p>
                  {action && <ActionLink action={action} className="ml-2 sm:ml-0" />}
                </li>
              );
            })}
          </ul>
          {later.length > LATER_SHOWN && (
            <div className="px-3 pb-2 print:hidden">
              <DsButton size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Show fewer' : `Show ${later.length - LATER_SHOWN} more`}
              </DsButton>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
