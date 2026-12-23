/**
 * Risk Management Dashboard Page (Client Portal)
 *
 * Fetches real FNA + portfolio data for actionable insights.
 * Quick actions wired to real workflows:
 * - "Needs Analysis" → scrolls to inline FNA panel
 * - "Get a Quote" → opens the native portal quote flow
 * - "Submit Claim" → ServiceRequestModal (claim type)
 *
 * Guidelines refs: §7 (presentation), §7.1 (derived display state)
 */

import { useState, useMemo } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Calculator, FileText, Upload } from 'lucide-react';
import type { ServicePageAction, ServicePageInsight } from '../layout/ServicePageLayout';
import { DynamicServicePageWrapper } from '../layout/DynamicServicePageWrapper';
import { usePublishedRisk, usePortfolioSummary } from './portfolio/hooks';
import { riskGaps } from './portfolio/riskGaps';
import { ServiceRequestModal, SERVICE_REQUEST_CONFIGS } from '../modals/ServiceRequestModal';
import { PortalQuoteFlowModal } from '../portal/PortalQuoteFlowModal';
import { useServiceFnaSection } from '../portal/useServiceFnaSection';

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

  // ── Real data for insights ──
  const { data: portfolio } = usePortfolioSummary(user?.id);
  const { data: fna, isError, refetch } = usePublishedRisk(user?.id);
  const insights = useMemo(() => {
    const newInsights: ServicePageInsight[] = [];
    if (isError)
      newInsights.push({
        id: 'risk-load-error',
        title: 'Risk assessment unavailable',
        description: 'We could not refresh your risk assessment. Select to try again.',
        severity: 'medium',
        onClick: () => {
          void refetch();
        },
      });
    if (fna) {
      const gap = riskGaps(fna.finalNeeds ?? []);
      if (gap.count) {
        newInsights.push({
          id: 'risk-total-gap',
          title: `${gap.count} Coverage ${gap.count === 1 ? 'Gap' : 'Gaps'} Identified`,
          description: gap.description,
          severity: gap.severity,
          onClick: scrollToPanel,
        });
      }

      const riskOverview = portfolio?.financialOverview?.risk;
      if (
        riskOverview &&
        riskOverview.deathCover === 0 &&
        riskOverview.disabilityCover === 0 &&
        riskOverview.criticalIllnessCover === 0
      ) {
        newInsights.push({
          id: 'risk-no-cover',
          title: 'No Active Risk Cover',
          description:
            'You currently have no life, disability, or critical illness cover on record. Speak to your adviser to get protected.',
          severity: 'high',
        });
      }
    } else if (fna === null && !isError) {
      newInsights.push({
        id: 'risk-no-fna',
        title: 'Complete Your Risk Assessment',
        description:
          'A Financial Needs Analysis helps identify coverage gaps and ensures your family is adequately protected. Book a review with your adviser.',
        severity: 'high',
        onClick: scrollToPanel,
      });
    }

    const riskPillar = portfolio?.financialOverview?.risk;
    if (riskPillar?.nextReview) {
      const reviewDate = new Date(riskPillar.nextReview);
      const daysUntil = Math.ceil((reviewDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      if (daysUntil <= 90 && daysUntil > 0) {
        newInsights.push({
          id: 'risk-review-soon',
          title: 'Annual Review Approaching',
          description: `Your risk cover review is due in ${daysUntil} days. Regular reviews ensure your cover keeps pace with life changes.`,
          severity: 'medium',
        });
      } else if (daysUntil <= 0) {
        newInsights.push({
          id: 'risk-review-overdue',
          title: 'Risk Review Overdue',
          description:
            'Your annual risk review is overdue. Contact your adviser to schedule a review and update your cover.',
          severity: 'high',
        });
      }
    }
    return newInsights;
  }, [fna, isError, refetch, portfolio, scrollToPanel]);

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
        insights={insights}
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
