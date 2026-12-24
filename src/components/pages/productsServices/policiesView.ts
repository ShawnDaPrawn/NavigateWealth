/**
 * What the client's Policies page shows: their holdings grouped by area, the
 * areas they hold nothing in, and the totals across them.
 *
 * Pure, so the page stays layout and the grouping is tested on its own.
 */
import { rand } from '@/components/portal/ui/money';
import type { PlanAreaId } from '@/components/portal/home/homePlan';
import type { ProductHolding } from '../portfolio/api';
import type { QuoteServiceId } from '../quote/types';
import type { ClientChangeRequest } from './changeRequestApi';
import { SERVICE_MODULES, type ServiceModule } from './serviceModules';

/** The plan area each service is measured in on Home, where there is one. */
export const PLAN_AREA_FOR_SERVICE: Partial<Record<QuoteServiceId, PlanAreaId>> = {
  'risk-management': 'risk',
  'medical-aid': 'medical',
  'retirement-planning': 'retirement',
  'investment-management': 'investment',
  'estate-planning': 'estate',
};

/** What each area is called to the client, as Home calls it, in Home's order. */
const AREA_TITLE: Record<QuoteServiceId, string> = {
  'risk-management': 'Protection',
  'medical-aid': 'Medical aid',
  'retirement-planning': 'Retirement',
  'investment-management': 'Investments',
  'employee-benefits': 'Employee benefits',
  'tax-planning': 'Tax',
  'estate-planning': 'Estate',
};

/**
 * The needs of the client's plan each service area is measured against, by
 * the names the plan rows carry (`planRowsFor`).
 */
export const PLAN_NEEDS_FOR_SERVICE: Partial<Record<QuoteServiceId, readonly string[]>> = {
  'risk-management': ['Life cover', 'Severe illness', 'Disability', 'Income protection'],
  'medical-aid': ['Medical aid'],
  'retirement-planning': ['Retirement'],
  'investment-management': ['Investments'],
  'tax-planning': ['Tax'],
  'estate-planning': ['Estate'],
};

export function areaTitle(module: ServiceModule): string {
  return AREA_TITLE[module.id] ?? module.title;
}

export interface PolicySection {
  /** Null for holdings no service area covers (short-term, other). */
  module: ServiceModule | null;
  title: string;
  holdings: ProductHolding[];
  /** "Value" for savings, "Cover" for everything else. */
  valueHeading: 'Cover' | 'Value';
  /** "Contribution" for savings, "Premium" for everything else. */
  premiumHeading: 'Contribution' | 'Premium';
}

export interface PoliciesView {
  sections: PolicySection[];
  /** Service areas the client holds nothing in, in catalogue order. */
  notHeld: ServiceModule[];
  totals: {
    count: number;
    premiums: number;
    life: { value: number; count: number };
    retirement: { value: number; count: number };
    investments: { value: number; count: number };
  };
}

const SAVINGS = new Set(['retirement', 'investment']);

function sum(holdings: ProductHolding[], pick: (h: ProductHolding) => number): number {
  return holdings.reduce((total, h) => total + (Number.isFinite(pick(h)) ? pick(h) : 0), 0);
}

function sectionFor(module: ServiceModule | null, holdings: ProductHolding[]): PolicySection {
  const savings = module ? SAVINGS.has(module.holdingCategory) : false;
  return {
    module,
    title: module ? areaTitle(module) : 'Other policies',
    holdings,
    valueHeading: savings ? 'Value' : 'Cover',
    premiumHeading: savings ? 'Contribution' : 'Premium',
  };
}

export function buildPoliciesView(holdings: readonly ProductHolding[]): PoliciesView {
  const live = holdings.filter((h) => h.status !== 'Archived');
  const known = new Set(SERVICE_MODULES.map((m) => m.holdingCategory));

  const sections: PolicySection[] = [];
  const notHeld: ServiceModule[] = [];
  const order = Object.keys(AREA_TITLE);
  const modules = [...SERVICE_MODULES].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  for (const module of modules) {
    const inArea = live.filter((h) => h.category === module.holdingCategory);
    if (inArea.length > 0) sections.push(sectionFor(module, inArea));
    else notHeld.push(module);
  }
  const other = live.filter((h) => !known.has(h.category));
  if (other.length > 0) sections.push(sectionFor(null, other));

  const inCategory = (category: string) => live.filter((h) => h.category === category);
  const life = inCategory('life');
  const retirement = inCategory('retirement');
  const investments = inCategory('investment');

  return {
    sections,
    notHeld,
    totals: {
      count: live.length,
      premiums: sum(live, (h) => h.premium),
      life: { value: sum(life, (h) => h.value), count: life.length },
      retirement: { value: sum(retirement, (h) => h.value), count: retirement.length },
      investments: {
        value: sum(investments, (h) => h.value || h.guaranteedCapital || 0),
        count: investments.length,
      },
    },
  };
}

/** The cover or value of one holding, or "On file" when none is recorded. */
export function holdingValueText(holding: ProductHolding): string {
  if (holding.value > 0) return rand(holding.value);
  if (holding.monthlyIncomeCover) return `${rand(holding.monthlyIncomeCover)} pm`;
  if (holding.guaranteedCapital) return `${rand(holding.guaranteedCapital)} guaranteed`;
  return 'On file';
}

/** The monthly premium or contribution, or "None" when nothing is paid. */
export function holdingPremiumText(holding: ProductHolding): string {
  return holding.premium > 0 ? rand(holding.premium) : 'None';
}

/** "Across 2 funds", "1 policy" and the like, for the totals strip. */
export function countText(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

const OPEN_STATUSES = new Set(['new', 'pending']);

/** The holdings that have a change request the practice has not closed. */
export function holdingsWithOpenRequests(
  requests: readonly ClientChangeRequest[] | undefined,
): Set<string> {
  return new Set(
    (requests ?? []).filter((r) => OPEN_STATUSES.has(r.status)).map((r) => r.holdingId),
  );
}

/** The service area a holding belongs to, if any. */
export function moduleForHolding(holding: ProductHolding): ServiceModule | null {
  return SERVICE_MODULES.find((m) => m.holdingCategory === holding.category) ?? null;
}
