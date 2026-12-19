/**
 * The cards of the client's Policies page, in the parts of their Home and the
 * adviser's Overview:
 *
 *   - one card per area they hold something in (Protection, Medical aid, ...):
 *     the area's needs against their plan, drawn as Home draws them, then each
 *     policy with its cover or value, what it costs a month and when the
 *     practice last updated it;
 *   - the areas they hold nothing in through the practice, for the rail.
 *
 * A policy's status shows only when it is not simply active, and a change the
 * client asked for shows until the practice closes it. Rows stack on a phone
 * and line up as columns from `md`; each value carries its own label there.
 */
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { PlanMeasuredRow, type PlanRow } from '../../admin/modules/client-management';
import { cn } from '../../ui/utils';
import { policyUpdatedDate } from '../../portal/policyUpdated';
import { rand } from '../../portal/ui/money';
import type { ProductHolding } from '../portfolio/api';
import {
  areaTitle,
  countText,
  holdingPremiumText,
  holdingValueText,
  type PolicySection,
} from './policiesView';
import type { ServiceModule } from './serviceModules';
import { holdingStatusTone } from './serviceDerivation';

const ROW_GRID =
  'md:grid md:grid-cols-[minmax(0,1fr)_140px_170px_minmax(0,150px)_20px] md:items-center md:gap-4';

const PILL_TONE: Record<string, string> = { ok: 'ok', bad: 'bad', warn: 'warn', info: 'info' };

interface AreaActions {
  onQuote: (module: ServiceModule) => void;
  /** Absent when the area has no needs discovery. */
  onDiscovery?: (module: ServiceModule) => void;
}

/** A text action in the violet of links, 44px high to tap. */
function QuietAction({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-[44px] shrink-0 items-center rounded-md px-2 text-[13px] font-semibold text-nw-violet hover:bg-nw-violet-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-nw-violet"
    >
      {children}
    </button>
  );
}

function PolicyRow({
  holding,
  section,
  changeOpen,
}: {
  holding: ProductHolding;
  section: PolicySection;
  changeOpen: boolean;
}) {
  const updated = policyUpdatedDate(holding.updatedAt);
  const meta = [
    holding.policyNumber ? `Policy ${holding.policyNumber}` : '',
    updated && `Updated ${updated}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const name = `${holding.provider} ${holding.product}`.trim();
  const path = section.module?.path;
  const active = holding.status.toLowerCase() === 'active';
  const label = (
    <>
      <span className="text-[14px] font-semibold text-nw-ink">{name}</span>
      {meta && <span className="ds-meta">{meta}</span>}
    </>
  );

  return (
    <li
      className={cn(
        'relative flex flex-col gap-1.5 border-t border-nw-line-soft px-5 py-3.5 first:border-t-0',
        path && 'hover:bg-nw-paper-3',
        ROW_GRID,
      )}
    >
      {path ? (
        // The whole row opens the area's page; the name is the link.
        <Link
          to={path}
          aria-label={`Open ${name}`}
          className="flex min-h-[44px] min-w-0 flex-col justify-center after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-nw-violet"
        >
          {label}
        </Link>
      ) : (
        <p className="flex min-w-0 flex-col">{label}</p>
      )}
      <p className="text-[14px] tabular-nums text-nw-ink">
        <span className="text-nw-muted md:sr-only">{section.valueHeading} </span>
        {holdingValueText(holding)}
      </p>
      <p className="text-[14px] tabular-nums text-nw-ink md:text-right">
        <span className="text-nw-muted md:sr-only">{section.premiumHeading} a month </span>
        {holdingPremiumText(holding)}
      </p>
      <div className="flex flex-wrap gap-1.5 md:justify-end">
        {!active && (
          <span className={cn('ds-pill', PILL_TONE[holdingStatusTone(holding.status)])}>
            {holding.status.charAt(0).toUpperCase() + holding.status.slice(1)}
          </span>
        )}
        {changeOpen && <span className="ds-pill info">Change in progress</span>}
      </div>
      <span aria-hidden="true" className="hidden text-nw-muted md:block">
        {path && <ChevronRight className="size-4" />}
      </span>
    </li>
  );
}

export function PolicyAreaSection({
  section,
  measured,
  reviewable,
  openRequests,
  onQuote,
  onDiscovery,
}: AreaActions & {
  section: PolicySection;
  /** The area's needs a published analysis has measured, in the plan's rows. */
  measured: PlanRow[];
  /** Whether a needs analysis measures this area at all. */
  reviewable: boolean;
  /** Holdings with a change request the practice has not closed. */
  openRequests: ReadonlySet<string>;
}) {
  const module = section.module;
  const headingId = `policies-${module?.id ?? 'other'}`;
  const monthly = section.holdings.reduce((total, h) => total + (h.premium > 0 ? h.premium : 0), 0);
  const meta = [
    countText(section.holdings.length, 'policy', 'policies'),
    monthly > 0 && `${rand(monthly)} a month`,
    reviewable && measured.length === 0 && 'Not reviewed yet',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section aria-labelledby={headingId} className="ds-card min-w-0 overflow-hidden">
      <div className="ds-card-h flex-wrap gap-y-1">
        <div className="min-w-0">
          <h2 id={headingId} className="ds-h2">
            {section.title}
          </h2>
          <p className="ds-meta">{meta}</p>
        </div>
        {module && (
          <div className="-mr-2 flex flex-wrap">
            {onDiscovery && (
              <QuietAction onClick={() => onDiscovery(module)}>Needs discovery</QuietAction>
            )}
            <QuietAction onClick={() => onQuote(module)}>Get a quote</QuietAction>
          </div>
        )}
      </div>
      {measured.length > 0 && (
        <div className="border-b border-nw-line-soft bg-nw-paper-3/60">
          <p className="px-5 pt-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-nw-muted">
            Against your plan
          </p>
          <ul aria-label={`${section.title} against your plan`}>
            {measured.map((row) => (
              <PlanMeasuredRow key={row.need} row={row} />
            ))}
          </ul>
        </div>
      )}
      <div
        aria-hidden="true"
        className={cn(
          'hidden border-b border-nw-line-soft px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-nw-muted',
          ROW_GRID,
        )}
      >
        <span>Policy</span>
        <span>{section.valueHeading}</span>
        <span className="text-right">{section.premiumHeading} a month</span>
        <span />
        <span />
      </div>
      <ul aria-label={`${section.title} policies`}>
        {section.holdings.map((holding) => (
          <PolicyRow
            key={holding.id}
            holding={holding}
            section={section}
            changeOpen={openRequests.has(holding.id)}
          />
        ))}
      </ul>
    </section>
  );
}

/** The areas the client holds nothing in through the practice, for the rail. */
export function NotHeldCard({
  modules,
  onQuote,
  onDiscovery,
  hasDiscovery,
  wide = false,
}: AreaActions & {
  modules: readonly ServiceModule[];
  hasDiscovery: (module: ServiceModule) => boolean;
  /** Across the page as tiles, when the client holds nothing yet. */
  wide?: boolean;
}) {
  if (modules.length === 0) return null;
  return (
    <section aria-labelledby="policies-not-held" className="ds-card min-w-0 overflow-hidden">
      <div className="ds-card-h">
        <div className="min-w-0">
          <h2 id="policies-not-held" className="ds-h2">
            Not held through us
          </h2>
          <p className="ds-meta">Areas we can look at with you</p>
        </div>
      </div>
      <ul className={cn(wide && 'grid gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3')}>
        {modules.map((module) => (
          <li
            key={module.id}
            className={cn(
              wide
                ? 'flex flex-col rounded-lg border border-nw-line-soft px-4 pt-3 pb-1'
                : 'border-t border-nw-line-soft px-5 py-3 first:border-t-0',
            )}
          >
            <p className="text-[14px] font-semibold text-nw-ink">{areaTitle(module)}</p>
            <p className="ds-meta">{module.description}</p>
            <div className={cn('-ml-2 mt-0.5 flex flex-wrap', wide && 'mt-auto pt-1')}>
              {onDiscovery && hasDiscovery(module) && (
                <QuietAction onClick={() => onDiscovery(module)}>Needs discovery</QuietAction>
              )}
              <QuietAction onClick={() => onQuote(module)}>Get a quote</QuietAction>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
