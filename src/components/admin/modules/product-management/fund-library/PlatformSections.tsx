/** The three lists a platform's file comes down to: lookalikes, funds gone, and new funds. */
import type { ReactNode } from 'react';

import {
  libraryName,
  type ListedFund,
  type ListedGroup,
  type PlatformComparison,
} from '@/shared/funds/platforms';
import { FUND_CURRENCY_LABEL } from '@/shared/funds/identity';
import { Checkbox } from '../../../../ui/checkbox';
import { DsButton } from '../../../layout/page';
import { costPct } from './fundFormat';
import { useShowMore } from './ShowMore';

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="ds-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-nw-line-soft px-4 py-3 md:px-5">
        <h2 className="text-base font-semibold text-nw-ink">{title}</h2>
        {action}
      </div>
      <ul className="divide-y divide-nw-line-soft">{children}</ul>
    </section>
  );
}

const classLine = (c: {
  isin: string | null;
  shareClass: string | null;
  annualCost: number | null;
}) =>
  [
    c.isin,
    c.shareClass && `class ${c.shareClass}`,
    c.annualCost !== null && `${costPct(c.annualCost)} a year`,
  ]
    .filter(Boolean)
    .join(', ');

export type AlikeChoice = 'same' | 'separate';

export function AlikeFunds({
  alike,
  choices,
  onChoose,
}: {
  alike: PlatformComparison['alike'];
  choices: ReadonlyMap<string, AlikeChoice>;
  onChoose: (key: string, choice: AlikeChoice) => void;
}) {
  if (alike.length === 0) return null;
  return (
    <Section
      title="Another share class of a fund you have?"
      action={
        alike.length > 1 && (
          <DsButton size="sm" onClick={() => alike.forEach((a) => onChoose(a.key, 'same'))}>
            Same fund for all
          </DsButton>
        )
      }
    >
      {alike.map(({ key, classes, fund }) => (
        <li
          key={key}
          className="flex flex-col gap-3 px-4 py-3 text-sm md:flex-row md:items-center md:gap-6 md:px-5"
        >
          <div className="min-w-0 flex-1">
            <div className="font-medium text-nw-ink">{classes[0].name}</div>
            {classes.map((c) => (
              <div key={c.isin} className="ds-meta tabular-nums">
                {classLine(c)}
              </div>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-nw-ink">In the library: {fund.name}</div>
            <div className="ds-meta tabular-nums">{classLine(fund) || 'No ISIN'}</div>
          </div>
          <div className="flex shrink-0 gap-2" role="group" aria-label={classes[0].name}>
            {(['same', 'separate'] as const).map((choice) => (
              <DsButton
                key={choice}
                variant={choices.get(key) === choice ? 'primary' : undefined}
                className="max-md:h-11 max-md:flex-1"
                aria-pressed={choices.get(key) === choice}
                onClick={() => onChoose(key, choice)}
              >
                {choice === 'same' ? 'Same fund' : 'Separate fund'}
              </DsButton>
            ))}
          </div>
        </li>
      ))}
    </Section>
  );
}

function goneText({ elsewhere, fund, link }: PlatformComparison['gone'][number]): string {
  if (elsewhere.includes(link.platform)) return 'Another class of it is still listed';
  if (elsewhere.length > 0) return `Still on ${elsewhere.join(', ')}`;
  return fund.onWebsite ? 'On no other platform, comes off the website' : 'On no other platform';
}

export function GoneFunds({
  gone,
  platform,
}: {
  gone: PlatformComparison['gone'];
  platform: string;
}) {
  if (gone.length === 0) return null;
  return (
    <Section title={`No longer on ${platform}`}>
      {gone.map((item) => (
        <li
          key={item.link.isin}
          className="flex flex-col gap-1 px-4 py-3 text-sm md:flex-row md:items-center md:justify-between md:gap-6 md:px-5"
        >
          <div className="min-w-0">
            <div className="font-medium text-nw-ink">{item.fund.name}</div>
            <div className="ds-meta tabular-nums">{classLine(item.link)}</div>
          </div>
          <span className={item.elsewhere.length > 0 ? 'text-nw-text-2' : 'text-amber-800'}>
            {goneText(item)}
          </span>
        </li>
      ))}
    </Section>
  );
}

export function NewFunds({
  fresh,
  total,
  chosen,
  search,
  onSearch,
  onChoose,
  onChooseAll,
}: {
  /** The new funds that match the search. */
  fresh: ListedGroup[];
  total: number;
  /** The class chosen for each fund to add, by the fund's key. */
  chosen: ReadonlyMap<string, ListedFund>;
  search: string;
  onSearch: (text: string) => void;
  onChoose: (key: string, listed: ListedFund | null) => void;
  /** Chooses every fund that matches the search. */
  onChooseAll: () => void;
}) {
  const { visible, more } = useShowMore(fresh, search);
  if (total === 0) return null;
  const left = fresh.filter(({ key }) => !chosen.has(key)).length;
  return (
    <Section
      title="Not in the library"
      action={
        <div className="flex w-full flex-wrap items-center gap-3 md:w-auto">
          <input
            className="ds-input w-full md:w-72"
            placeholder="Search by name, manager or ISIN"
            aria-label="Search new funds"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
          />
          {left > 0 && (
            <DsButton className="max-md:h-11" onClick={onChooseAll}>
              Select {left}
            </DsButton>
          )}
        </div>
      }
    >
      {fresh.length === 0 && (
        <li className="px-5 py-8 text-center text-sm text-nw-text-3">
          No funds match your search.
        </li>
      )}
      {visible.map(({ key, classes }) => {
        const picked = chosen.get(key);
        const shown = picked ?? classes[0];
        const name = libraryName(shown);
        const boxId = `add-${classes[0].isin}`;
        return (
          <li
            key={key}
            className="flex items-start gap-3 px-4 py-3 text-sm md:items-center md:px-5"
          >
            <label
              htmlFor={boxId}
              className="-m-2.5 flex h-11 w-11 shrink-0 items-center justify-center"
            >
              <Checkbox
                id={boxId}
                checked={picked !== undefined}
                onCheckedChange={() => onChoose(key, picked ? null : classes[0])}
                aria-label={`Add ${name}`}
              />
            </label>
            <div className="flex min-w-0 flex-1 flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-6">
              <div className="min-w-0">
                <div className="font-medium text-nw-ink">{name}</div>
                <div className="ds-meta">
                  {[shown.manager, shown.category, FUND_CURRENCY_LABEL[shown.currency]]
                    .filter(Boolean)
                    .join(', ')}
                </div>
              </div>
              {classes.length === 1 ? (
                <span className="ds-meta tabular-nums md:text-right">{classLine(shown)}</span>
              ) : (
                <select
                  className="h-11 w-full rounded-[4px] border border-nw-line bg-white px-3 text-sm tabular-nums text-nw-ink md:h-10 md:w-80"
                  aria-label={`Share class of ${name}`}
                  value={shown.isin}
                  onChange={(e) =>
                    onChoose(key, classes.find((c) => c.isin === e.target.value) ?? null)
                  }
                >
                  {classes.map((c) => (
                    <option key={c.isin} value={c.isin}>
                      {classLine(c)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </li>
        );
      })}
      {more && <li>{more}</li>}
    </Section>
  );
}
