/**
 * Employee Benefits Dashboard Page (Client Portal)
 *
 * Single-table product. Derives insights based on whether
 * any employee benefit policies exist.
 *
 * Guidelines refs: §7 (presentation), §7.1 (derived display state)
 */

import { useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Calculator, FileText, Users } from 'lucide-react';
import type { ServicePageAction, ServicePageInsight } from '../layout/ServicePageLayout';
import { DynamicServicePageWrapper } from '../layout/DynamicServicePageWrapper';
import { usePortfolioSummary } from './portfolio/hooks';
import { ServiceRequestModal, SERVICE_REQUEST_CONFIGS } from '../modals/ServiceRequestModal';
import { PortalQuoteFlowModal } from '../portal/PortalQuoteFlowModal';
import { logger } from '../../utils/logger';

export function EmployeeBenefitsDashboardPage() {
  const { user } = useAuth();
  const { data: portfolio } = usePortfolioSummary(user?.id);
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [showQuoteModal, setShowQuoteModal] = useState(false);

  // Check if client has any employee benefit holdings
  const ebHoldings = useMemo(
    () =>
      portfolio?.productHoldings.filter(
        (h) => h.category === 'employeeBenefits' && h.status !== 'Archived',
      ),
    [portfolio?.productHoldings],
  );

  const insights = useMemo<ServicePageInsight[] | null>(() => {
    // Loading, or it could not be loaded: nothing is known yet, so nothing is advised.
    if (!ebHoldings) return null;
    const result: ServicePageInsight[] = [];

    if (ebHoldings.length === 0) {
      result.push({
        id: 'eb-none',
        title: 'No Employee Benefits on Record',
        description:
          "If you're employed, your employer may offer group life, disability, pension, or provident fund benefits. Ask your HR department for details.",
        severity: 'low',
      });
    } else {
      // Salary multiple check — group life is typically 3–5x annual salary
      result.push({
        id: 'eb-review',
        title: 'Review Group Scheme Adequacy',
        description:
          "Group life cover is typically 3–5x annual salary. Check whether your employer's scheme provides sufficient cover or if you need a top-up personal policy.",
        severity: 'low',
      });

      // Nomination reminder
      result.push({
        id: 'eb-nominations',
        title: 'Check Beneficiary Nominations',
        description:
          'Ensure your group life and retirement fund beneficiary nominations are up to date. These are separate from your personal policy nominations.',
        severity: 'medium',
      });
    }

    return result;
  }, [ebHoldings]);

  const quickActions: ServicePageAction[] = [
    {
      label: 'Needs analysis',
      description: 'Review your group benefits',
      icon: Calculator,
      onClick: () => logger.debug('Needs Analysis'),
      primary: true,
    },
    {
      label: 'Get a quote',
      description: 'Quote for business assurance',
      icon: FileText,
      onClick: () => setShowQuoteModal(true),
    },
    {
      label: 'View members',
      description: 'Manage scheme members',
      icon: Users,
      onClick: () => setShowMembersModal(true),
    },
  ];

  return (
    <div className="contents">
      <DynamicServicePageWrapper
        categoryId="employee_benefits"
        serviceId="employee-benefits"
        title="Employee benefits"
        description="The group schemes your business holds through us, and who they cover."
        themeColor="blue"
        quickActions={quickActions}
        insights={insights}
      />

      {/* Members Management Modal */}
      <ServiceRequestModal
        isOpen={showMembersModal}
        onClose={() => setShowMembersModal(false)}
        config={SERVICE_REQUEST_CONFIGS.view_members}
        requestType="view_members"
        productCategory="employee-benefits"
      />

      <PortalQuoteFlowModal
        isOpen={showQuoteModal}
        onClose={() => setShowQuoteModal(false)}
        serviceId="employee-benefits"
        user={user}
      />
    </div>
  );
}

export default EmployeeBenefitsDashboardPage;
