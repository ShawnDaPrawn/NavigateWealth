/**
 * Risk Management Dashboard Page (Client Portal)
 *
 * Its hints are read off the client's overview, like the plan beside them.
 * Quick actions wired to real workflows:
 * - "Needs Analysis" → scrolls to inline FNA panel
 * - "Get a Quote" → opens the native portal quote flow
 * - "Submit Claim" → ServiceRequestModal (claim type)
 *
 * Guidelines refs: §7 (presentation), §7.1 (derived display state)
 */

import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Calculator, FileText, Upload } from 'lucide-react';
import type { ServicePageAction, ServicePageInsight } from '../layout/ServicePageLayout';
import { DynamicServicePageWrapper } from '../layout/DynamicServicePageWrapper';
import { extractRiskFinalNeeds, type ClientOverviewData } from '../admin/modules/client-management';
import { formatCurrency } from '../../utils/currencyFormatter';
import { ServiceRequestModal, SERVICE_REQUEST_CONFIGS } from '../modals/ServiceRequestModal';
import { PortalQuoteFlowModal } from '../portal/PortalQuoteFlowModal';
import { useServiceFnaSection } from '../portal/useServiceFnaSection';

/** Life, disability and severe illness cover: in the analysis, and on a policy (own or group). */
const LUMP_SUM_NEEDS = ['life', 'disability', 'severeIllness'];
const LUMP_SUM_COVER = [
  'risk_life_cover',
  'risk_disability',
  'risk_severe_illness',
  'eb_group_life_cover',
  'eb_group_disability',
];

/**
 * What the client's own figures say: the gaps their published analysis leaves,
 * no cover at all, and a review that is due. Read off the overview, as the plan
 * and the policies on the same page are, so that the page cannot contradict
 * itself. Null until the analysis is read, and when it cannot be: nothing is
 * known then.
 */
function riskInsights(
  overview: ClientOverviewData,
  openAnalysis: () => void,
): ServicePageInsight[] | null {
  const analysis = overview.fnaStatuses.find((s) => s.key === 'risk');
  if (!analysis || analysis.loading || analysis.status === 'error') return null;

  const found: ServicePageInsight[] = [];
  const needs = extractRiskFinalNeeds(overview.fnaResultsMap.risk);

  if (needs.length > 0) {
    const gaps = needs.filter((need) => need.finalRecommendedCover > 0);
    if (gaps.length > 0) {
      // Income protection pays every month, so it is never added to a lump sum.
      const income = gaps.filter((n) => n.riskType.startsWith('incomeProtection'));
      const lumpSums = gaps.filter((n) => !income.includes(n));
      const totalGap = lumpSums.reduce((sum, n) => sum + n.finalRecommendedCover, 0);
      const shortfalls = [
        ...(lumpSums.length > 0
          ? [`${formatCurrency(totalGap)} across ${lumpSums.map((n) => n.label).join(', ')}`]
          : []),
        ...income.map((n) => `${formatCurrency(n.finalRecommendedCover)} a month for ${n.label}`),
      ];
      found.push({
        id: 'risk-total-gap',
        title: `${gaps.length} Coverage ${gaps.length === 1 ? 'Gap' : 'Gaps'} Identified`,
        description: `Measured against your needs analysis you are short of ${shortfalls.join(', and ')}. Consider reviewing with your adviser.`,
        severity:
          totalGap > 1_000_000
            ? 'high'
            : totalGap > 500_000 || income.length > 0
              ? 'medium'
              : 'low',
        onClick: openAnalysis,
      });
    }
    // An adviser often types a client's cover into the analysis before its policy is
    // recorded, so what the analysis counts is cover as much as what stands on a policy.
    const { risk: own = [], employee: group = [] } = overview.policiesByCategory;
    const covered =
      needs.some((n) => LUMP_SUM_NEEDS.includes(n.riskType) && n.existingCoverTotal > 0) ||
      [...own, ...group].some((p) => LUMP_SUM_COVER.some((key) => Number(p.data[key]) > 0));
    if (!overview.loadError && !covered) {
      found.push({
        id: 'risk-no-cover',
        title: 'No Active Risk Cover',
        description:
          'You currently have no life, disability, or critical illness cover on record. Speak to your adviser to get protected.',
        severity: 'high',
      });
    }
  } else {
    found.push({
      id: 'risk-no-fna',
      title: 'Complete Your Risk Assessment',
      description:
        'A Financial Needs Analysis helps identify coverage gaps and ensures your family is adequately protected. Book a review with your adviser.',
      severity: 'high',
      onClick: openAnalysis,
    });
  }

  if (analysis.status === 'published' && analysis.nextReviewDue) {
    const daysUntil = Math.ceil(
      (new Date(analysis.nextReviewDue).getTime() - Date.now()) / (1000 * 60 * 60 * 24),
    );
    if (daysUntil <= 90 && daysUntil > 0) {
      found.push({
        id: 'risk-review-soon',
        title: 'Annual Review Approaching',
        description: `Your risk cover review is due in ${daysUntil} days. Regular reviews ensure your cover keeps pace with life changes.`,
        severity: 'medium',
      });
    } else if (daysUntil <= 0) {
      found.push({
        id: 'risk-review-overdue',
        title: 'Risk Review Overdue',
        description:
          'Your annual risk review is overdue. Contact your adviser to schedule a review and update your cover.',
        severity: 'high',
      });
    }
  }
  return found;
}

export function RiskManagementDashboardPage() {
  const { user } = useAuth();

  const [showClaimModal, setShowClaimModal] = useState(false);
  const [showQuoteModal, setShowQuoteModal] = useState(false);

  const { topContent, scrollToPanel } = useServiceFnaSection({
    clientId: user?.id,
    fnaType: 'risk',
    title: 'Risk needs analysis',
    description: 'Start your discovery or view your published risk analysis',
  });

  const quickActions: ServicePageAction[] = [
    {
      label: 'Needs analysis',
      description: 'Calculate your coverage gap',
      icon: Calculator,
      onClick: scrollToPanel,
      primary: true,
    },
    {
      label: 'Get a quote',
      description: 'Compare insurer quotes',
      icon: FileText,
      onClick: () => setShowQuoteModal(true),
    },
    {
      label: 'Submit a claim',
      description: 'File a new claim',
      icon: Upload,
      onClick: () => setShowClaimModal(true),
    },
  ];

  return (
    <div className="contents">
      <DynamicServicePageWrapper
        categoryId="risk_planning"
        serviceId="risk-management"
        title="Risk management"
        description="Your life, disability, severe illness and income cover, and how it measures up to what your family would need."
        themeColor="purple"
        quickActions={quickActions}
        insights={(overview) => riskInsights(overview, scrollToPanel)}
        topContent={topContent}
      />

      <ServiceRequestModal
        isOpen={showClaimModal}
        onClose={() => setShowClaimModal(false)}
        config={SERVICE_REQUEST_CONFIGS.claim}
        requestType="claim"
        productCategory="risk-management"
      />

      <PortalQuoteFlowModal
        isOpen={showQuoteModal}
        onClose={() => setShowQuoteModal(false)}
        serviceId="risk-management"
        user={user}
      />
    </div>
  );
}

export default RiskManagementDashboardPage;
