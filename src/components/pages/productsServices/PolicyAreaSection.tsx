/**
 * One area of the client's Policies page (Protection, Medical aid, ...): the
 * adviser's verdict when a needs analysis is published, and each policy with
 * its cover or value, what it costs a month, its status and when the practice
 * last updated it.
 *
 * Rows stack on a phone and line up as columns from `md`. Each value carries
 * its own label, shown on a phone and read out everywhere.
 */
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { policyUpdatedDate } from '../../portal/policyUpdated';
import { PLAN_STATUS_LABEL, type PlanArea } from '../../portal/home/homePlan';
import { STATUS_TONE } from '../../portal/home/homeStyles';
import { PILL } from '../../portal/ui/nw';
import type { ProductHolding } from '../portfolio/api';
import {
  areaTitle,
  holdingPremiumText,
  holdingValueText,
  type PolicySection,
} from './policiesView';
import type { ServiceModule } from './serviceModules';
import { holdingStatusClass } from './serviceDerivation';

const CHIP = 'inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium';
const QUIET_BUTTON =
  'inline-flex min-h-[44px] items-center rounded border border-gray-200 bg-white px-3 text-sm font-medium text-gray-800 hover:bg-gray-50';
const ROW_GRID =
  'md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_120px_150px_64px] md:items-center md:gap-4';

interface AreaActions {
  onQuote: (module: ServiceModule) => void;
  /** Absent when the area has no needs discovery. */
  onDiscovery?: (module: ServiceModule) => void;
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

  return (
    <li className={`flex flex-col gap-2 px-5 py-4 ${ROW_GRID}`}>
      <div className="min-w-0">
        {path ? (
          <Link
            to={path}
            className="flex min-h-[44px] flex-col justify-center font-medium text-gray-900 hover:text-[#6d28d9]"
          >
            {name}
            {meta && <span className="text-xs font-normal text-gray-500">{meta}</span>}
          </Link>
        ) : (
          <p className="flex flex-col font-medium text-gray-900">
            {name}
            {meta && <span className="text-xs font-normal text-gray-500">{meta}</span>}
          </p>
        )}
      </div>
      <p className="text-sm text-gray-900">
        <span className="text-gray-500 md:sr-only">{section.valueHeading} </span>
        <span className="font-medium tabular-nums">{holdingValueText(holding)}</span>
      </p>
      <p className="text-sm text-gray-900 md:text-right">
        <span className="text-gray-500 md:sr-only">{section.premiumHeading} a month </span>
        <span className="tabular-nums">{holdingPremiumText(holding)}</span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        <span className={`${CHIP} ${holdingStatusClass(holding.status)}`}>{holding.status}</span>
        {changeOpen && (
          <span className={`${CHIP} border-blue-200 bg-blue-50 text-blue-800`}>
            Change in progress
          </span>
        )}
      </div>
      {/* On a phone the policy name is the link; the column appears from md. */}
      <div className="hidden md:block md:text-right">
        {path && (
          <Link
            to={path}
            aria-label={`Open ${name}`}
            className="inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-[#6d28d9] hover:text-[#5b21b6]"
          >
            Open
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    </li>
  );
}

export function PolicyAreaSection({
  section,
  area,
  openRequests,
  onQuote,
  onDiscovery,
}: AreaActions & {
  section: PolicySection;
  /** The plan area's verdict; absent for areas the plan does not measure. */
  area?: PlanArea;
  /** Holdings with a change request the practice has not closed. */
  openRequests: ReadonlySet<string>;
}) {
  const module = section.module;
  const reviewed = area && area.status !== 'not-reviewed';
  const headingId = `policies-${module?.id ?? 'other'}`;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-lg font-semibold text-gray-900">
              {section.title}
            </h2>
            {area && (
              <span className={PILL[STATUS_TONE[area.status]]}>
                {PLAN_STATUS_LABEL[area.status]}
              </span>
            )}
          </div>
          {reviewed && (
            <p className="text-sm text-gray-600">
              {area.headline}
              {area.against && <span className="text-gray-500"> {area.against}</span>}
            </p>
          )}
        </div>
        {module && (
          <div className="flex flex-wrap gap-2">
            {onDiscovery && (
              <button type="button" className={QUIET_BUTTON} onClick={() => onDiscovery(module)}>
                Needs discovery
              </button>
            )}
            <button type="button" className={QUIET_BUTTON} onClick={() => onQuote(module)}>
              Get a quote
            </button>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-gray-200 bg-white">
        <div
          aria-hidden="true"
          className={`hidden border-b border-gray-100 px-5 py-2.5 text-xs font-medium text-gray-500 ${ROW_GRID}`}
        >
          <span>Policy</span>
          <span>{section.valueHeading}</span>
          <span className="text-right">{section.premiumHeading}</span>
          <span>Status</span>
          <span />
        </div>
        <ul className="divide-y divide-gray-100">
          {section.holdings.map((holding) => (
            <PolicyRow
              key={holding.id}
              holding={holding}
              section={section}
              changeOpen={openRequests.has(holding.id)}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

/** The areas the client holds nothing in through the practice. */
export function NotHeldCard({
  modules,
  onQuote,
  onDiscovery,
  hasDiscovery,
}: AreaActions & {
  modules: readonly ServiceModule[];
  hasDiscovery: (module: ServiceModule) => boolean;
}) {
  if (modules.length === 0) return null;
  return (
    <section aria-labelledby="policies-not-held" className="flex flex-col gap-3">
      <h2 id="policies-not-held" className="text-lg font-semibold text-gray-900">
        Not held through us
      </h2>
      <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
        {modules.map((module) => (
          <li
            key={module.id}
            className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="font-medium text-gray-900">{areaTitle(module)}</p>
              <p className="text-sm text-gray-500">{module.description}</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {onDiscovery && hasDiscovery(module) && (
                <button type="button" className={QUIET_BUTTON} onClick={() => onDiscovery(module)}>
                  Needs discovery
                </button>
              )}
              <button type="button" className={QUIET_BUTTON} onClick={() => onQuote(module)}>
                Get a quote
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
