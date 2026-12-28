/**
 * ServicePageLayout — one area of the client's cover (Risk management,
 * Medical aid, Retirement, ...), laid out as their Home and Policies pages:
 *
 *   header      the area, back to Policies, and what they can do here
 *   figures     the amounts across the area's policies
 *   main        a card per group of policies, then the area's needs analysis
 *   rail        the area against their plan, and what is worth a look
 *
 * Below 1280px the rail drops under the main column; on a phone every row
 * stacks.
 *
 * Guidelines refs: §7 (presentation), §8.7 (portal parts), §8.8 (44px)
 */

import React from 'react';
import { Link } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import type { PlanRow } from '../admin/modules/client-management';
import type { PlanArea } from '../portal/home/homePlan';
import { BTN_P, BTN_S, H1, LEDE, PAGE } from '../portal/ui/nw';
import { cn } from '../ui/utils';
import {
  AreaFiguresCard,
  AreaPlanCard,
  AreaPlanStatusCard,
  AreaSectionCard,
  WorthALookCard,
} from './ServicePageCards';
import { areaFigures, sentenceCase, type AreaSection, type PolicyRecord } from './servicePageView';

export interface ServicePageAction {
  label: string;
  description?: string;
  icon: React.ElementType;
  onClick: () => void;
  primary?: boolean;
}

export interface ServicePageInsight {
  id: string;
  title: string;
  description: string;
  severity: 'low' | 'medium' | 'high';
  onClick?: () => void;
}

interface ServicePageLayoutProps {
  title: string;
  description: string;
  backPath?: string;
  sections: AreaSection[];
  onOpenPolicy: (policy: PolicyRecord) => void;
  quickActions: ServicePageAction[];
  /** Null while what the client has is not known: then nothing is said about it. */
  insights: ServicePageInsight[] | null;
  /** The area's needs analysis (the inline discovery panel), under the policies. */
  topContent?: React.ReactNode;
  /** The area's rows of the client's plan, measured by a published analysis. */
  measured: PlanRow[];
  /** The area in the client's plan; absent for an area outside its five. */
  planArea?: PlanArea;
  /** Set when the policies could not be loaded: offered in place of the sections. */
  onRetryPolicies?: () => void;
}

export function ServicePageLayout({
  title,
  description,
  backPath = '/products-services-dashboard',
  sections,
  onOpenPolicy,
  quickActions,
  insights,
  topContent,
  measured,
  planArea,
  onRetryPolicies,
}: ServicePageLayoutProps) {
  const figures = areaFigures(sections);
  const primary = quickActions.find((a) => a.primary);
  const ordered = [
    ...quickActions.filter((a) => !a.primary),
    ...quickActions.filter((a) => a.primary),
  ];
  const insightsInWords = insights?.map((i) => ({ ...i, title: sentenceCase(i.title) }));

  return (
    <div className={PAGE}>
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <Link
            to={backPath}
            className="-ml-2 inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-nw-muted hover:bg-nw-paper-3 hover:text-nw-ink"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
            Policies
          </Link>
          <h1 className={H1}>{title}</h1>
          <p className={cn(LEDE, 'mt-1 max-w-2xl')}>{description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ordered.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                type="button"
                onClick={action.onClick}
                title={action.description}
                className={cn(action.primary ? BTN_P : BTN_S, 'max-sm:flex-1')}
              >
                <Icon aria-hidden="true" className="size-4" />
                {action.label}
              </button>
            );
          })}
        </div>
      </header>

      {figures.length >= 2 && <AreaFiguresCard title={title} figures={figures} />}

      <div className="grid grid-cols-1 items-start gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 gap-4 sm:gap-5">
          {measured.length > 0 && <AreaPlanCard measured={measured} />}
          {onRetryPolicies ? (
            <section role="alert" className="ds-card flex flex-col items-start gap-3 px-5 py-6">
              <p className="font-semibold text-nw-ink">Your policies could not be loaded.</p>
              <button type="button" onClick={onRetryPolicies} className={BTN_S}>
                Try again
              </button>
            </section>
          ) : (
            sections.map((section) => (
              <AreaSectionCard key={section.id} section={section} onOpen={onOpenPolicy} />
            ))
          )}
          {topContent}
        </div>
        <aside
          aria-label={`${title}: your plan and what to look at`}
          className="grid min-w-0 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-1"
        >
          {measured.length === 0 && (
            <AreaPlanStatusCard
              area={planArea}
              onReview={topContent ? primary?.onClick : undefined}
            />
          )}
          {insightsInWords && <WorthALookCard insights={insightsInWords} />}
        </aside>
      </div>
    </div>
  );
}
