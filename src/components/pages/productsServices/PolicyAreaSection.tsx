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
import { BTN_S, CARD, H2, LBL, META, PILL, STRONG } from '../../portal/ui/nw';
import type { ProductHolding } from '../portfolio/api';
import {
  areaTitle,
  holdingPremiumText,
  holdingValueText,
  type PolicySection,
} from './policiesView';
import type { ServiceModule } from './serviceModules';
import { holdingStatusTone } from './serviceDerivation';

const QUIET_BUTTON = BTN_S;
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
    <li className={`flex flex-col gap-2 px-4 py-3.5 sm:px-4 ${ROW_GRID}`}>
      <div className="min-w-0">
        {path ? (
          <Link
            to={path}
            className={`flex min-h-[44px] flex-col justify-center ${STRONG} hover:text-[#6d28d9]`}
          >
            {name}
            {meta && <span className={`${META} font-normal`}>{meta}</span>}
          </Link>
        ) : (
          <p className={`flex flex-col ${STRONG}`}>
            {name}
            {meta && <span className={`${META} font-normal`}>{meta}</span>}
          </p>
        )}
      </div>
      <p className="text-[14px] text-[#2f3747]">
        <span className="text-[#5e6676] md:sr-only">{section.valueHeading} </span>
        <span className="font-medium tabular-nums">{holdingValueText(holding)}</span>
      </p>
      <p className="text-[14px] text-[#2f3747] md:text-right">
        <span className="text-[#5e6676] md:sr-only">{section.premiumHeading} a month </span>
        <span className="tabular-nums">{holdingPremiumText(holding)}</span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        <span className={PILL[holdingStatusTone(holding.status)]}>{holding.status}</span>
        {changeOpen && <span className={PILL.info}>Change in progress</span>}
      </div>
      {/* On a phone the policy name is the link; the column appears from md. */}
      <div className="hidden md:block md:text-right">
        {path && (
          <Link
            to={path}
            aria-label={`Open ${name}`}
            className="inline-flex min-h-[44px] items-center gap-1 text-[14px] font-semibold text-[#0d1626] hover:text-[#6d28d9]"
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
    <section aria-labelledby={headingId} className="flex flex-col gap-3 pt-2 lg:pt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className={H2}>
              {section.title}
            </h2>
            {area && (
              <span className={PILL[STATUS_TONE[area.status]]}>
                {PLAN_STATUS_LABEL[area.status]}
              </span>
            )}
          </div>
          {reviewed && (
            <p className={META}>
              {area.headline}
              {area.against && <span> {area.against}</span>}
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

      <div className={`${CARD} overflow-hidden`}>
        <div
          aria-hidden="true"
          className={`hidden border-b border-[#e2ddd3] bg-[#fbfaf7] px-4 py-2.5 ${LBL} ${ROW_GRID}`}
        >
          <span>Policy</span>
          <span>{section.valueHeading}</span>
          <span className="text-right">{section.premiumHeading}</span>
          <span>Status</span>
          <span />
        </div>
        <ul className="divide-y divide-[#ece7de]">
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
    <section aria-labelledby="policies-not-held" className="flex flex-col gap-3 pt-2 lg:pt-4">
      <h2 id="policies-not-held" className={H2}>
        Not held through us
      </h2>
      <ul className={`${CARD} divide-y divide-[#ece7de]`}>
        {modules.map((module) => (
          <li
            key={module.id}
            className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
          >
            <div className="min-w-0">
              <p className={STRONG}>{areaTitle(module)}</p>
              <p className={META}>{module.description}</p>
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
