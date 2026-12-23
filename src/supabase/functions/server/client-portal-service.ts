/**
 * Client Portal Service
 * Aggregates KV data into a portfolio summary for the client-facing dashboard.
 *
 * Reads from:
 *   - user_profile:{userId}:personal_info     (profile)
 *   - user_profile:{userId}:client_keys        (financial key values)
 *   - needs analyses, through needs-analysis-repository.ts (published only:
 *     an adviser's draft is not shown to the client)
 *   - doc:{userId}:*                           (documents)
 *   - calendar_event:*                         (calendar events — filtered by clientId)
 *   - policies:client:{userId}                 (per-product policy details)
 *   - application:{applicationId}              (to resolve adviserId)
 *   - personnel:profile:{adviserId}            (adviser's name, email, phone, FSP)
 *
 * Guidelines refs: §3.2 (three-tier), §4.2 (service layer), §5.4 (KV conventions)
 */

import * as kv from './kv_store.tsx';
import { policyRegisterList } from './policy-register.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { readNeedsAnalyses } from './repositories/needs-analysis-repository.ts';
import {
  extractProductHoldings,
  num,
  type PolicyRecord,
  type ProductHolding,
} from './client-portal-holdings.ts';
import {
  derivePolicyBudgetExpenses,
  type KnownBudgetExpense,
} from '../../../shared/budget/knownBudgetExpenses.ts';

const log = createModuleLogger('client-portal');

// ═══════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════

export type { ProductHolding } from './client-portal-holdings.ts';

export interface PortfolioClientData {
  firstName: string;
  lastName: string;
  memberNumber: string;
  totalWealthValue: number;
  lastUpdated: string;
  riskTolerance: string;
  financialScore: number;
}

export interface FinancialPillar {
  status: string;
  statusText: string;
  nextReview: string;
  [key: string]: unknown;
}

export interface PortfolioFinancialOverview {
  retirement: FinancialPillar & {
    currentValue: number;
    projectedValue: number | null;
    monthlyContribution: number;
    progressToGoal: number | null;
    deductionRoom?: number;
  };
  risk: FinancialPillar & {
    deathCover: number;
    disabilityCover: number;
    criticalIllnessCover: number;
  };
  investment: FinancialPillar & {
    totalValue: number;
    monthlyContribution: number;
    goalsLinked: number;
    performance: string;
  };
  estate: FinancialPillar & {
    willStatus: string;
    willDate?: string;
    estimatedEstateDuty?: number;
    trustStatus: string;
    nominationStatus: string;
    lastUpdated: string;
  };
  medicalAid: FinancialPillar & {
    scheme: string;
    plan: string;
    monthlyPremium: number;
    dependants: number;
  };
  tax: FinancialPillar & {
    returnStatus: string;
    estimatedRefund: number | null;
    taxYear: number;
    filingDate: string;
  };
}

export interface PortfolioRecommendation {
  id: string;
  type: string;
  priority: 'urgent' | 'high' | 'medium' | 'low';
  iconSlug: string;
  title: string;
  description: string;
  action: string;
  dueDate: string;
}

export interface PortfolioDocument {
  id: string;
  documentType: string;
  category: string;
  uploaded: boolean;
  uploadDate: string | null;
  downloadUrl: string | null;
}

export interface PortfolioEvent {
  id: string;
  type: string;
  title: string;
  description: string;
  date: string;
  time: string | null;
  status: string;
}

/** Adviser details resolved from personnel profile */
export interface AdviserDetails {
  name: string;
  email: string;
  phone: string;
  fspReference: string;
}

export interface PortfolioSummary {
  clientData: PortfolioClientData;
  financialOverview: PortfolioFinancialOverview;
  recommendations: PortfolioRecommendation[];
  recentDocuments: PortfolioDocument[];
  upcomingEvents: PortfolioEvent[];
  productHoldings: ProductHolding[];
  /**
   * Premiums and contributions the client pays each month, for their budget.
   * Derived here with the rules the admin budget uses, because the client's
   * own profile page does not hold the policy register. `productHoldings`
   * cannot stand in: its `premium` is matched loosely and can be a living
   * annuity's income, and its bucket hides which products are excluded.
   */
  policyBudgetExpenses: KnownBudgetExpense[];
  adviserDetails: AdviserDetails;
}

// ═══════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════

/** Loose shape for objects coming from the KV store */
interface KvRecord {
  [key: string]: unknown;
}
interface FnaRecord extends KvRecord {
  status?: string;
  updatedAt?: string;
  createdAt?: string;
  value?: unknown;
  results?: Record<string, unknown>;
  inputs?: Record<string, unknown>;
  finalResults?: Record<string, unknown>;
  inputData?: Record<string, unknown>;
  calculations?: Record<string, unknown>;
}
type RiskCoverArea = 'life' | 'disability' | 'severeIllness';

/**
 * Existing cover from a risk planning record, as risk-planning-fna-routes.ts
 * writes it: `calculations.<area>.existingCover.total`, else the cover
 * entered in `inputData.existingCover.<area>`. Zero when neither is there.
 */
function riskExistingCover(fna: FnaRecord | null, area: RiskCoverArea): number {
  const obj = (v: unknown) =>
    v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined;
  const calculated = obj(obj(obj(fna?.calculations)?.[area])?.existingCover);
  if (calculated && calculated.total !== undefined) return num(calculated.total);
  const entered = obj(obj(obj(fna?.inputData)?.existingCover)?.[area]);
  return entered ? num(entered.personal) + num(entered.group) : 0;
}

/** Determine review status based on FNA availability */
function pillarStatus(fna: FnaRecord | null): { status: string; statusText: string } {
  if (!fna) return { status: 'not-assessed', statusText: 'Not Yet Assessed' };
  if (fna.status === 'completed' || fna.status === 'published') {
    return { status: 'on-track', statusText: 'Assessment Complete' };
  }
  if (fna.status === 'in_progress' || fna.status === 'draft') {
    return { status: 'review-needed', statusText: 'Assessment In Progress' };
  }
  return { status: 'on-track', statusText: 'Assessment Complete' };
}

/** Next review date — 12 months from last FNA update or 'Not scheduled' */
function nextReviewDate(fna: FnaRecord | null): string {
  const recorded = fna?.updatedAt || fna?.createdAt;
  if (!recorded) return '';
  const lastDate = new Date(recorded);
  if (!Number.isFinite(lastDate.getTime())) return '';
  const review = new Date(lastDate);
  review.setFullYear(review.getFullYear() + 1);
  return review.toISOString().split('T')[0];
}

/** Resolve adviser details from the client's application and personnel KV data */
async function resolveAdviserDetails(
  profile: KvRecord | null,
  clientId: string,
): Promise<AdviserDetails> {
  const PLATFORM_DEFAULTS: AdviserDetails = {
    name: 'Navigate Wealth',
    email: 'info@navigatewealth.co',
    phone: '+27 12 667 2505',
    fspReference: 'FSP 54606',
  };

  try {
    // 1. Find the client's applicationId from their profile
    const applicationId = profile?.applicationId || profile?.application_id;
    if (!applicationId) {
      log.info('No applicationId on profile — using platform defaults for adviser', { clientId });
      return PLATFORM_DEFAULTS;
    }

    // 2. Fetch the application to find adviserId or approvedBy
    const application = await kv.get(`application:${applicationId}`);
    if (!application) {
      log.info('Application not found — using platform defaults for adviser', {
        clientId,
        applicationId,
      });
      return PLATFORM_DEFAULTS;
    }

    const adviserId = application.adviserId || application.reviewed_by || application.approvedBy;
    if (!adviserId) {
      log.info('No adviserId on application — using platform defaults for adviser', {
        clientId,
        applicationId,
      });
      return PLATFORM_DEFAULTS;
    }

    // 3. Look up the adviser's personnel profile
    const personnelProfile = await kv.get(`personnel:profile:${adviserId}`);
    if (!personnelProfile) {
      log.info('Personnel profile not found for adviser — using platform defaults', {
        clientId,
        adviserId,
      });
      return PLATFORM_DEFAULTS;
    }

    return {
      name:
        `${personnelProfile.firstName || ''} ${personnelProfile.lastName || ''}`.trim() ||
        PLATFORM_DEFAULTS.name,
      email: personnelProfile.email || PLATFORM_DEFAULTS.email,
      phone: personnelProfile.phone || personnelProfile.cellphone || PLATFORM_DEFAULTS.phone,
      fspReference: personnelProfile.fspReference || PLATFORM_DEFAULTS.fspReference,
    };
  } catch (err: unknown) {
    log.error(
      'Error resolving adviser details — falling back to platform defaults',
      err instanceof Error ? err.message : err,
    );
    return PLATFORM_DEFAULTS;
  }
}

// ═══════════════════════════════════════════════════════
// Main Service
// ═══════════════════════════════════════════════════════

export async function getPortfolioSummary(clientId: string): Promise<PortfolioSummary> {
  log.info('Fetching portfolio summary for client', { clientId });

  // ── Batch-fetch all data in parallel (Guidelines §13: batch KV reads) ──
  const [profile, clientKeys, analyses, documents, calendarEvents, policies] = await Promise.all([
    kv.get(`user_profile:${clientId}:personal_info`),
    kv.get(`user_profile:${clientId}:client_keys`),
    readNeedsAnalyses(clientId),
    kv.getByPrefix(`doc:${clientId}:`),
    kv.getByPrefix(`calendar_event:`),
    kv.get(`policies:client:${clientId}`),
  ]);

  // ── Client Data ──────────────────────────────────────
  const pi = (profile?.personalInformation || profile || {}) as Record<string, unknown>;
  const ckRaw = (clientKeys || {}) as Record<string, unknown>;

  const firstName = String(pi.firstName || ckRaw.profile_first_name || 'Client');
  const lastName = String(pi.lastName || ckRaw.profile_last_name || '');
  const memberNumber = String(
    pi.memberNumber || ckRaw.member_number || `NW-${clientId.substring(0, 6).toUpperCase()}`,
  );

  // ── The published analysis per area ──────────────────
  // These were read from namespaces risk planning never used and retirement
  // left, so a client with a published risk analysis read "Not Yet Assessed".
  const latestRisk = analyses.risk.published as FnaRecord | null;
  const latestMedical = analyses.medical.published as FnaRecord | null;
  const latestRetirement = analyses.retirement.published as FnaRecord | null;
  const latestInvestment = analyses.investment.published as FnaRecord | null;
  const latestTax = analyses.tax.published as FnaRecord | null;
  const latestEstate = analyses.estate.published as FnaRecord | null;

  // ── Compute total wealth from client_keys or FNA data ──
  const retirementValue = num(
    ckRaw.retirement_total ||
      latestRetirement?.results?.currentValue ||
      latestRetirement?.inputs?.currentRetirementSavings,
  );
  const investmentValue = num(
    ckRaw.investment_total ??
      latestInvestment?.inputs?.totalDiscretionaryCapitalCurrent ??
      latestInvestment?.results?.totalValue ??
      latestInvestment?.inputs?.currentInvestmentValue,
  );
  const riskDeathCover = num(
    ckRaw.risk_death_cover ||
      latestRisk?.results?.deathCover ||
      latestRisk?.inputs?.existingDeathCover ||
      riskExistingCover(latestRisk, 'life'),
  );
  const riskDisabilityCover = num(
    ckRaw.risk_disability_cover ||
      latestRisk?.results?.disabilityCover ||
      latestRisk?.inputs?.existingDisabilityCover ||
      riskExistingCover(latestRisk, 'disability'),
  );
  const riskCriticalIllness = num(
    ckRaw.risk_critical_illness ||
      latestRisk?.results?.criticalIllnessCover ||
      latestRisk?.inputs?.existingCriticalIllnessCover ||
      riskExistingCover(latestRisk, 'severeIllness'),
  );
  const totalWealthValue = retirementValue + investmentValue;

  // Financial health score: rough heuristic based on how many pillars have assessments
  const assessedPillars = [
    latestRisk,
    latestMedical,
    latestRetirement,
    latestInvestment,
    latestTax,
    latestEstate,
  ].filter(Boolean).length;
  const financialScore = Math.min(100, Math.round((assessedPillars / 6) * 100));

  // Most recent FNA update date
  const allFnas = [
    latestRisk,
    latestMedical,
    latestRetirement,
    latestInvestment,
    latestTax,
    latestEstate,
  ].filter(Boolean);
  const lastUpdated: string =
    allFnas.length > 0
      ? (allFnas as FnaRecord[]).reduce((latest: string, fna: FnaRecord) => {
          const d = fna.updatedAt || fna.createdAt || '';
          return d > latest ? d : latest;
        }, '')
      : new Date().toISOString();

  const clientData: PortfolioClientData = {
    firstName,
    lastName,
    memberNumber,
    totalWealthValue,
    lastUpdated,
    riskTolerance: String(
      pi.riskTolerance ||
        ckRaw.risk_tolerance ||
        latestRisk?.inputs?.riskTolerance ||
        'Not assessed',
    ),
    financialScore,
  };

  // ── Financial Overview ───────────────────────────────
  const retirementStatus = pillarStatus(latestRetirement);
  const riskStatus = pillarStatus(latestRisk);
  const investmentStatus = pillarStatus(latestInvestment);
  const estateStatus = pillarStatus(latestEstate);
  const medicalStatus = pillarStatus(latestMedical);
  const taxStatus = pillarStatus(latestTax);

  const target = num(
    latestRetirement?.results?.requiredCapital ?? latestRetirement?.results?.targetValue,
  );
  const forecast =
    latestRetirement?.results?.projectedCapital ?? latestRetirement?.results?.projectedValue;
  const projected = typeof forecast === 'number' && Number.isFinite(forecast) ? forecast : null;
  const goals = latestInvestment?.inputs?.goals;
  const linked = Array.isArray(goals)
    ? goals.filter(
        (goal) => Array.isArray(goal?.linkedInvestmentIds) && goal.linkedInvestmentIds.length > 0,
      ).length
    : num(latestInvestment?.inputs?.goalsLinked);
  const riskReview = latestRisk?.nextReviewDate ?? latestRisk?.nextReview;
  const taxResult = latestTax?.finalResults ?? latestTax?.results;
  const deductionRoom =
    taxResult?.retirementDeductionBase != null &&
    taxResult?.totalRetirementContributions != null &&
    typeof taxResult.raGap === 'number' &&
    taxResult.raGap >= 0
      ? taxResult.raGap
      : undefined;
  const willInfo = latestEstate?.inputs?.willInfo as
    { hasValidWill?: string; dateOfLastWill?: string } | undefined;
  const will = willInfo?.hasValidWill;
  const deathBalanceSheet = latestEstate?.results?.deathBalanceSheet as
    { estateDuty?: { estimatedEstateDuty?: number } } | undefined;
  const duty = deathBalanceSheet?.estateDuty?.estimatedEstateDuty;
  const trust = latestEstate?.inputs?.hasTrusts;
  const financialOverview: PortfolioFinancialOverview = {
    retirement: {
      currentValue: retirementValue,
      projectedValue: projected,
      deductionRoom,
      monthlyContribution: num(
        ckRaw.retirement_monthly_contribution ??
          latestRetirement?.inputs?.currentMonthlyContribution ??
          latestRetirement?.inputs?.monthlyContribution,
      ),
      progressToGoal:
        target > 0 && projected != null
          ? Math.max(0, Math.min(100, Math.floor((projected * 100) / target)))
          : null,
      ...retirementStatus,
      nextReview: nextReviewDate(latestRetirement),
    },
    risk: {
      deathCover: riskDeathCover,
      disabilityCover: riskDisabilityCover,
      criticalIllnessCover: riskCriticalIllness,
      ...riskStatus,
      nextReview:
        typeof riskReview === 'string' && Number.isFinite(Date.parse(riskReview))
          ? riskReview.slice(0, 10)
          : '',
    },
    investment: {
      totalValue: investmentValue,
      monthlyContribution: num(
        ckRaw.investment_monthly_contribution ??
          latestInvestment?.inputs?.totalDiscretionaryMonthlyContributions ??
          latestInvestment?.inputs?.monthlyContribution,
      ),
      goalsLinked: linked,
      performance: String(latestInvestment?.results?.performanceYtd || 'N/A'),
      ...investmentStatus,
      nextReview: nextReviewDate(latestInvestment),
    },
    estate: {
      willDate: willInfo?.dateOfLastWill,
      estimatedEstateDuty: typeof duty === 'number' && Number.isFinite(duty) ? duty : undefined,
      willStatus: String(
        will === 'yes'
          ? 'drafted'
          : will === 'no'
            ? 'not-drafted'
            : will === 'unknown'
              ? 'unknown'
              : latestEstate?.results?.willStatus || latestEstate?.inputs?.willStatus || 'unknown',
      ),
      trustStatus: String(
        typeof trust === 'boolean'
          ? trust
            ? 'established'
            : 'not-established'
          : latestEstate?.results?.trustStatus || latestEstate?.inputs?.trustStatus || 'unknown',
      ),
      nominationStatus: String(
        latestEstate?.results?.nominationStatus ||
          latestEstate?.inputs?.nominationStatus ||
          'unknown',
      ),
      lastUpdated: latestEstate?.updatedAt || latestEstate?.createdAt || '',
      ...estateStatus,
      nextReview: nextReviewDate(latestEstate),
    },
    medicalAid: {
      scheme: String(latestMedical?.inputs?.schemeName || ckRaw.medical_scheme || 'Not specified'),
      plan: String(
        latestMedical?.inputs?.planName ||
          ckRaw.medical_plan ||
          latestMedical?.inputs?.existingPlanType ||
          'Not specified',
      ),
      monthlyPremium: num(
        ckRaw.medical_monthly_premium ??
          latestMedical?.inputs?.existingTotalPremium ??
          latestMedical?.inputs?.monthlyPremium,
      ),
      dependants: num(
        ckRaw.medical_dependants ??
          latestMedical?.inputs?.existingDependents ??
          latestMedical?.inputs?.numberOfDependants,
      ),
      ...medicalStatus,
      nextReview: nextReviewDate(latestMedical),
    },
    tax: {
      returnStatus: String(taxResult?.returnStatus || latestTax?.inputs?.returnStatus || 'unknown'),
      estimatedRefund: taxResult?.estimatedRefund == null ? null : num(taxResult.estimatedRefund),
      taxYear: num(latestTax?.inputs?.taxYear),
      filingDate: String(taxResult?.filingDate || latestTax?.inputs?.filingDate || ''),
      ...taxStatus,
      nextReview: nextReviewDate(latestTax),
    },
  };

  // ── Recommendations (derived from pillar status) ─────
  const recommendations: PortfolioRecommendation[] = [];

  if (!latestRisk) {
    recommendations.push({
      id: 'rec-risk-assessment',
      type: 'risk',
      priority: 'high',
      iconSlug: 'shield',
      title: 'Complete Risk Assessment',
      description:
        'Your risk cover has not been assessed. Book a risk review to ensure you and your family are adequately protected.',
      action: 'Book Risk Review',
      dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    });
  }

  if (!latestRetirement) {
    recommendations.push({
      id: 'rec-retirement-planning',
      type: 'retirement',
      priority: 'high',
      iconSlug: 'target',
      title: 'Start Retirement Planning',
      description:
        'No retirement assessment on file. Understanding your retirement readiness is crucial for long-term financial security.',
      action: 'Schedule Consultation',
      dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    });
  }

  if (financialOverview.estate.willStatus === 'not-drafted') {
    recommendations.push({
      id: 'rec-estate-will',
      type: 'estate',
      priority: 'urgent',
      iconSlug: 'users',
      title: 'Estate Planning Update',
      description:
        'Your Will has not been drafted. This is essential for protecting your family and ensuring your wishes are honoured.',
      action: 'Schedule Estate Consultation',
      dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    });
  }

  if (!latestTax) {
    recommendations.push({
      id: 'rec-tax-review',
      type: 'tax',
      priority: 'medium',
      iconSlug: 'calculator',
      title: 'Tax Planning Review',
      description:
        'No tax assessment on file. A review could identify opportunities to optimise your tax position.',
      action: 'Review Tax Situation',
      dueDate: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    });
  }

  // ── Recent Documents ─────────────────────────────────
  const recentDocuments: PortfolioDocument[] = (
    (documents || [])
      .map((entry: unknown) => {
        const doc = (
          typeof entry === 'object' && entry !== null ? ((entry as KvRecord).value ?? entry) : entry
        ) as KvRecord | null;
        if (!doc || typeof doc !== 'object') return null;
        return {
          id: String(doc.id || ''),
          documentType: String(doc.title || doc.documentType || 'Document'),
          category: String(doc.productCategory || doc.category || 'General'),
          uploaded: true,
          uploadDate: (doc.uploadDate || doc.createdAt || null) as string | null,
          downloadUrl: null,
        };
      })
      .filter((d) => d !== null) as PortfolioDocument[]
  )
    .sort((a, b) => new Date(b.uploadDate || 0).getTime() - new Date(a.uploadDate || 0).getTime())
    .slice(0, 5);

  // ── Upcoming Events ──────────────────────────────────
  const now = new Date();
  const upcomingEvents: PortfolioEvent[] = (calendarEvents || [])
    .map((entry: unknown) => {
      const evt = (
        typeof entry === 'object' && entry !== null ? ((entry as KvRecord).value ?? entry) : entry
      ) as KvRecord | null;
      if (!evt || typeof evt !== 'object') return null;
      /**
       * Filter to this client's events — POSITIVELY.
       *
       * This used to read `if (evt.clientId && evt.clientId !== clientId)`,
       * which only excluded an event that named a DIFFERENT client. An event
       * with no `clientId`, an empty one, or a null one passed straight through
       * and would appear on every client's portal.
       *
       * Latent rather than live today, because nothing writes a bare
       * `calendar_event:` key: the only calendar in the store is the
       * content-marketing one at `auto_content:calendar_event:` (see
       * `CALENDAR_PREFIX` in auto-content-pipeline-helpers.ts), which this
       * prefix does not match. So the list below is always empty.
       *
       * That makes the old filter a trap sitting next to dead code. The obvious
       * "fix" for an empty events list is to point this read at
       * `auto_content:calendar_event:` — and those events carry no `clientId`
       * at all, so under the old condition every client would have been shown
       * the firm's internal content calendar. Requiring a match closes that
       * before anyone walks into it.
       */
      if (evt.clientId !== clientId) return null;
      return {
        id: String(evt.id || ''),
        type: String(evt.type || 'meeting'),
        title: String(evt.title || 'Event'),
        description: String(evt.description || ''),
        date: String(evt.date || evt.startDate || ''),
        time: (evt.time || evt.startTime || null) as string | null,
        status: String(evt.status || 'pending'),
      };
    })
    .filter((e): e is PortfolioEvent => e !== null)
    .filter((evt: PortfolioEvent) => new Date(evt.date) >= now)
    .sort(
      (a: PortfolioEvent, b: PortfolioEvent) =>
        new Date(a.date).getTime() - new Date(b.date).getTime(),
    )
    .slice(0, 5);

  // ── Product Holdings ────────────────────────────────
  const policiesArray = policyRegisterList<PolicyRecord>(policies);

  const productHoldings: ProductHolding[] = extractProductHoldings(policiesArray);
  const policyBudgetExpenses = derivePolicyBudgetExpenses(policiesArray);

  // ── Adviser Details ────────────────────────────────
  const adviserDetails: AdviserDetails = await resolveAdviserDetails(profile, clientId);

  log.info('Portfolio summary assembled', {
    clientId,
    pillarsAssessed: assessedPillars,
    documentCount: recentDocuments.length,
    eventCount: upcomingEvents.length,
    recommendationCount: recommendations.length,
    productHoldingCount: productHoldings.length,
    adviserResolved: adviserDetails.name !== 'Your Navigate Wealth Adviser',
  });

  return {
    clientData,
    financialOverview,
    recommendations,
    recentDocuments,
    upcomingEvents,
    productHoldings,
    policyBudgetExpenses,
    adviserDetails,
  };
}
