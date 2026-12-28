/**
 * Medical Aid Dashboard Page (Client Portal)
 *
 * Derives insights from portfolio data (scheme, premium, dependants).
 * Quick actions retained for future per-product customisation.
 *
 * Guidelines refs: §7 (presentation), §7.1 (derived display state)
 */

import { useState, useMemo } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Calculator, FileText, Users } from 'lucide-react';
import type { ServicePageAction, ServicePageInsight } from '../layout/ServicePageLayout';
import { DynamicServicePageWrapper } from '../layout/DynamicServicePageWrapper';
import { usePortfolioSummary } from './portfolio/hooks';
import { formatCurrency } from '../../utils/currencyFormatter';
import { ServiceRequestModal, SERVICE_REQUEST_CONFIGS } from '../modals/ServiceRequestModal';
import { PortalQuoteFlowModal } from '../portal/PortalQuoteFlowModal';
import { useServiceFnaSection } from '../portal/useServiceFnaSection';

export function MedicalAidDashboardPage() {
  const { user } = useAuth();
  const [showDependantModal, setShowDependantModal] = useState(false);
  const [showQuoteModal, setShowQuoteModal] = useState(false);

  const { topContent, scrollToPanel } = useServiceFnaSection({
    clientId: user?.id,
    fnaType: 'medical',
    title: 'Medical needs analysis',
    description: 'Start your discovery or view your published medical aid analysis',
  });

  // ── Real data for insights ──
  const { data: portfolio } = usePortfolioSummary(user?.id);
  const medicalAid = portfolio?.financialOverview?.medicalAid;

  const insights = useMemo<ServicePageInsight[] | null>(() => {
    // Loading, or it could not be loaded: nothing is known yet, so nothing is advised.
    if (!medicalAid) return null;
    const result: ServicePageInsight[] = [];

    if (medicalAid.status === 'not-assessed') {
      result.push({
        id: 'med-no-fna',
        title: 'Complete Your Medical Aid Assessment',
        description:
          "A healthcare needs analysis will help identify the best scheme and plan for your family's medical needs and budget.",
        severity: 'high',
        onClick: scrollToPanel,
      });
      return result;
    }

    const currentMonth = new Date().getMonth();
    if (currentMonth >= 8 && currentMonth <= 11) {
      result.push({
        id: 'med-annual-review',
        title: 'Medical Aid Review Season',
        description:
          'Medical scheme benefits and contributions change annually from 1 January. Now is the time to review your plan and compare alternatives.',
        severity: 'medium',
      });
    }

    if (medicalAid.monthlyPremium > 0) {
      const annualPremium = medicalAid.monthlyPremium * 12;
      result.push({
        id: 'med-premium',
        title: 'Annual Medical Expenditure',
        description: `Your annual medical aid cost is ${formatCurrency(annualPremium)}. Remember to claim the Section 6A tax credit on your tax return.`,
        severity: 'low',
      });
    }

    if (medicalAid.dependants > 0) {
      result.push({
        id: 'med-dependants',
        title: `${medicalAid.dependants} Dependant${medicalAid.dependants > 1 ? 's' : ''} Covered`,
        description:
          'Ensure all dependants are correctly registered. Life events (marriage, birth, turning 21/26) may require updating your membership.',
        severity: 'low',
      });
    }

    result.push({
      id: 'med-gap-cover',
      title: 'Do You Have Gap Cover?',
      description:
        "Gap cover bridges the difference between what specialists charge and what your medical aid pays. Check with your adviser if you're covered.",
      severity: 'low',
    });

    return result;
  }, [medicalAid, scrollToPanel]);

  const quickActions: ServicePageAction[] = [
    {
      label: 'Needs analysis',
      description: 'Analyse your healthcare needs',
      icon: Calculator,
      onClick: scrollToPanel,
      primary: true,
    },
    {
      label: 'Get a quote',
      description: 'Compare medical schemes',
      icon: FileText,
      onClick: () => setShowQuoteModal(true),
    },
    {
      label: 'Add a dependant',
      description: 'Update your beneficiaries',
      icon: Users,
      onClick: () => setShowDependantModal(true),
    },
  ];

  return (
    <div className="contents">
      <DynamicServicePageWrapper
        categoryId="medical_aid"
        serviceId="medical-aid"
        title="Medical aid"
        description="Your medical aid, who is on it, and what it costs each month."
        themeColor="red"
        quickActions={quickActions}
        insights={insights}
        topContent={topContent}
      />

      <ServiceRequestModal
        isOpen={showDependantModal}
        onClose={() => setShowDependantModal(false)}
        config={SERVICE_REQUEST_CONFIGS.add_dependant}
        requestType="add_dependant"
        productCategory="medical-aid"
      />

      <PortalQuoteFlowModal
        isOpen={showQuoteModal}
        onClose={() => setShowQuoteModal(false)}
        serviceId="medical-aid"
        user={user}
      />
    </div>
  );
}

export default MedicalAidDashboardPage;
