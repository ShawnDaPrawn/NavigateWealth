/**
 * POLICY DETAILS SECTION - WITH SUBTABS
 * Comprehensive policy management with 8 financial planning categories
 */

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Download,
  Loader2,
  Shield,
  Heart,
  PiggyBank,
  Briefcase,
  FileText,
  Landmark,
  Target,
  TrendingUp,
} from 'lucide-react';
import { PolicyCategoryTab } from './PolicyCategoryTab';
import { PolicyOverviewTab } from './PolicyOverviewTab';
import type { FNAListFocus } from '../modules/fna';
import { DsButton, useUrlState, usePageTakeoverActive } from '../layout/page';
import { useClientSubCrumbs } from '../layout/page';
import {
  clientPoliciesQueryOptions,
  filterPoliciesForCategory,
} from '../../../shared/api/clientPolicies';
import { SUBTAB_TO_CATEGORY } from './policyFormModel';
import { toast } from 'sonner';
import { reportsApi, saveFile } from '../../../utils/reports/reportsApi';

const POLICY_VIEWS = [
  'overview',
  'risk-planning',
  'medical-aid',
  'retirement',
  'investments',
  'employee-benefits',
  'tax-planning',
  'estate-planning',
] as const;
type PolicyView = (typeof POLICY_VIEWS)[number];

/** Sub-categories a parent category's count includes. */
const COMPOSITE: Record<string, readonly string[]> = {
  retirement_planning: ['retirement_pre', 'retirement_post', 'retirement_post_fixed'],
  investments: ['investments_voluntary', 'investments_guaranteed'],
  employee_benefits: ['employee_benefits_risk', 'employee_benefits_retirement'],
};

interface PolicyDetailsSectionProps {
  selectedClient: { id: string; firstName?: string; lastName?: string; [key: string]: unknown };
  /** Open on this category's FNA list (after an FNA is published elsewhere). */
  fnaFocus?: FNAListFocus;
}

export function PolicyDetailsSection({ selectedClient, fnaFocus }: PolicyDetailsSectionProps) {
  // The open category is in the address (?pcat=). Opening another category
  // drops the view that was open inside the last one (?pview=), so every
  // category opens on its policies.
  const [activePolicyTab, setActivePolicyTab] = useUrlState<PolicyView>(
    'pcat',
    'overview',
    POLICY_VIEWS,
    { clears: ['pview'] },
  );
  useEffect(() => {
    // Only when it is not open already: setting it again would drop the FNA
    // view the category is opening on.
    if (fnaFocus?.categorySubtabId && fnaFocus.categorySubtabId !== activePolicyTab) {
      setActivePolicyTab(fnaFocus.categorySubtabId as PolicyView);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when opened on an FNA
  }, []);

  // What the overview asked for when it opened a category: the add-policy form
  // or the FNA list. Cleared when the rail opens a category.
  const [entry, setEntry] = useState<{ tab: PolicyView; action: 'add' | 'fna' } | null>(null);
  const openFromOverview = (tab: string, action?: 'add' | 'fna') => {
    setEntry(action ? { tab: tab as PolicyView, action } : null);
    setActivePolicyTab(tab as PolicyView);
  };

  // The category reads it once, as it opens; clear it so Back to that category
  // later does not open the form again.
  useEffect(() => {
    if (entry && activePolicyTab === entry.tab) setEntry(null);
  }, [entry, activePolicyTab]);

  /** The focus props for one category tab: its FNA list open, the new FNA highlighted. */
  const focusFor = (categorySubtabId: string) => ({
    ...(fnaFocus?.categorySubtabId === categorySubtabId
      ? { openFNAListOnMount: true, highlightFnaId: fnaFocus.fnaId }
      : {}),
    ...(entry?.tab === categorySubtabId && entry.action === 'fna'
      ? { openFNAListOnMount: true }
      : {}),
    ...(entry?.tab === categorySubtabId && entry.action === 'add'
      ? { openAddPolicyOnMount: true }
      : {}),
  });

  // Derive the actual client display name
  const clientDisplayName =
    [selectedClient?.firstName, selectedClient?.lastName].filter(Boolean).join(' ') || 'Client';
  const clientId = selectedClient?.id || 'client_1';

  // Category rail
  const policySubtabs = [
    { id: 'risk-planning', label: 'Risk planning', icon: Shield },
    { id: 'medical-aid', label: 'Medical aid', icon: Heart },
    { id: 'retirement', label: 'Retirement planning', icon: PiggyBank },
    { id: 'investments', label: 'Investments', icon: TrendingUp },
    { id: 'employee-benefits', label: 'Employee benefits', icon: Briefcase },
    { id: 'tax-planning', label: 'Tax planning', icon: FileText },
    { id: 'estate-planning', label: 'Estate planning', icon: Landmark },
  ] as const;

  // An FNA / will page or the policy form takes the rail's place.
  const railHidden = usePageTakeoverActive() !== null;
  const policiesQuery = useQuery(clientPoliciesQueryOptions(clientId));
  const counts = useMemo(() => {
    const all = policiesQuery.data ?? [];
    return Object.fromEntries(
      policySubtabs.map((tab) => {
        const categoryId = SUBTAB_TO_CATEGORY[tab.id];
        const ids = new Set(
          [categoryId, ...(COMPOSITE[categoryId] ?? [])].flatMap((id) =>
            filterPoliciesForCategory(all, id).map((p) => p.id),
          ),
        );
        return [tab.id, ids.size];
      }),
    ) as Record<string, number>;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- policySubtabs is static
  }, [policiesQuery.data]);

  // No count while loading or when the read failed (not a false 0).
  const countFor = (tabId: string) => (policiesQuery.isSuccess ? (counts[tabId] ?? 0) : undefined);

  const activeLabel =
    activePolicyTab === 'overview'
      ? 'Portfolio overview'
      : (policySubtabs.find((t) => t.id === activePolicyTab)?.label ?? '');
  useClientSubCrumbs(activeLabel ? [{ label: activeLabel }] : []);

  // The policy summary PDF (design: Report 1-5). The reports function builds
  // it from the policies on record, keeps a copy in the client's documents
  // and audits it; the browser only saves the file.
  const [makingReport, setMakingReport] = useState(false);
  const downloadReport = async () => {
    setMakingReport(true);
    try {
      const file = await reportsApi.makePolicySummary(clientId);
      saveFile(file.blob, file.fileName);
      toast.success('Policy summary made', {
        description: `A copy is in ${clientDisplayName}'s documents.`,
      });
    } catch (error: unknown) {
      toast.error('The policy summary could not be made', {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setMakingReport(false);
    }
  };

  const railItem = (id: PolicyView, label: string, Icon: typeof Shield, count?: number) => {
    const active = activePolicyTab === id;
    return (
      <li key={id}>
        <button
          type="button"
          onClick={() => {
            setEntry(null);
            setActivePolicyTab(id);
          }}
          aria-current={active ? 'page' : undefined}
          className={`flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60 ${
            active
              ? 'bg-nw-violet-50 font-medium text-nw-violet-600'
              : 'text-nw-text-2 hover:bg-gray-50 hover:text-nw-ink'
          }`}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">{label}</span>
          {count !== undefined && (
            <span className="text-xs tabular-nums text-nw-text-3">{count}</span>
          )}
        </button>
      </li>
    );
  };

  return (
    <div className={railHidden ? '' : 'grid gap-6 lg:grid-cols-[220px_1fr]'}>
      <nav
        aria-label="Policy categories"
        // min-w-0: on a phone the rail scrolls sideways inside its own row
        // instead of widening the page to the width of every category.
        className="min-w-0 lg:sticky lg:top-4 lg:self-start"
        hidden={railHidden}
      >
        <ul className="flex gap-1 overflow-x-auto lg:flex-col">
          {railItem('overview', 'Portfolio overview', Target)}
        </ul>
        <p className="mb-1 mt-4 hidden px-3 text-xs font-medium text-nw-text-3 lg:block">
          Categories
        </p>
        <ul className="flex gap-1 overflow-x-auto lg:flex-col">
          {policySubtabs.map((tab) => railItem(tab.id, tab.label, tab.icon, countFor(tab.id)))}
        </ul>
        <ul className="mt-4 flex gap-1 overflow-x-auto lg:flex-col">
          <li>
            <button
              type="button"
              onClick={() => void downloadReport()}
              disabled={makingReport}
              aria-busy={makingReport || undefined}
              className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-nw-text-2 hover:bg-gray-50 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60 disabled:cursor-wait disabled:opacity-60"
            >
              {makingReport ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              Download report
            </button>
          </li>
        </ul>
      </nav>

      <div className="min-w-0 space-y-6">
        {/* Overview Tab Content */}
        {activePolicyTab === 'overview' && (
          <PolicyOverviewTab
            clientId={selectedClient?.id || 'client_1'}
            showComparison={false}
            headerAction={
              <DsButton
                onClick={() => void downloadReport()}
                disabled={makingReport}
                aria-busy={makingReport || undefined}
              >
                {makingReport && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Download report
              </DsButton>
            }
            onRunFNA={(categoryId) => openFromOverview(categoryId, 'fna')}
            onAddPolicy={(categoryId) => openFromOverview(categoryId, 'add')}
            onViewDetails={(categoryId) => openFromOverview(categoryId)}
          />
        )}

        {/* Risk Planning Tab Content */}
        {activePolicyTab === 'risk-planning' && (
          <PolicyCategoryTab
            categorySubtabId="risk-planning"
            categoryName="Risk planning"
            icon={Shield}
            iconColor="text-[#6d28d9]"
            description="Life insurance, disability cover, and income protection"
            clientId={selectedClient?.id || 'client_1'}
            clientDisplayName={clientDisplayName}
            policyCount={countFor('risk-planning')}
            {...focusFor('risk-planning')}
          />
        )}

        {/* Medical Aid Tab Content */}
        {activePolicyTab === 'medical-aid' && (
          <PolicyCategoryTab
            categorySubtabId="medical-aid"
            categoryName="Medical aid"
            icon={Heart}
            iconColor="text-red-500"
            description="Healthcare coverage and medical scheme memberships"
            clientId={selectedClient?.id || 'client_1'}
            clientDisplayName={clientDisplayName}
            policyCount={countFor('medical-aid')}
            {...focusFor('medical-aid')}
          />
        )}

        {/* Retirement Planning Tab Content */}
        {activePolicyTab === 'retirement' && (
          <PolicyCategoryTab
            categorySubtabId="retirement"
            categoryName="Retirement planning"
            icon={PiggyBank}
            iconColor="text-green-600"
            description="Pension funds, retirement annuities, and preservation funds"
            clientId={selectedClient?.id || 'client_1'}
            clientDisplayName={clientDisplayName}
            policyCount={countFor('retirement')}
            {...focusFor('retirement')}
          />
        )}

        {/* Investments Tab Content */}
        {activePolicyTab === 'investments' && (
          <PolicyCategoryTab
            categorySubtabId="investments"
            categoryName="Investments"
            icon={TrendingUp}
            iconColor="text-[#6d28d9]"
            description="Unit trusts, tax-free savings, and offshore investments"
            clientId={selectedClient?.id || 'client_1'}
            clientDisplayName={clientDisplayName}
            policyCount={countFor('investments')}
            {...focusFor('investments')}
          />
        )}

        {/* Employee Benefits Tab Content */}
        {activePolicyTab === 'employee-benefits' && (
          <PolicyCategoryTab
            categorySubtabId="employee-benefits"
            categoryName="Employee benefits"
            icon={Briefcase}
            iconColor="text-blue-600"
            description="Employer-sponsored benefits and group schemes"
            clientId={selectedClient?.id || 'client_1'}
            clientDisplayName={clientDisplayName}
            policyCount={countFor('employee-benefits')}
            {...focusFor('employee-benefits')}
          />
        )}

        {/* Tax Planning Tab Content */}
        {activePolicyTab === 'tax-planning' && (
          <PolicyCategoryTab
            categorySubtabId="tax-planning"
            categoryName="Tax planning"
            icon={FileText}
            iconColor="text-[#6d28d9]"
            description="Tax-efficient investment strategies and planning"
            clientId={selectedClient?.id || 'client_1'}
            clientDisplayName={clientDisplayName}
            policyCount={countFor('tax-planning')}
            {...focusFor('tax-planning')}
          />
        )}

        {/* Estate Planning Tab Content */}
        {activePolicyTab === 'estate-planning' && (
          <PolicyCategoryTab
            categorySubtabId="estate-planning"
            categoryName="Estate planning"
            icon={Landmark}
            iconColor="text-[#6d28d9]"
            description="Wills, trusts, and estate management"
            clientId={selectedClient?.id || 'client_1'}
            clientDisplayName={clientDisplayName}
            policyCount={countFor('estate-planning')}
            {...focusFor('estate-planning')}
          />
        )}
      </div>
    </div>
  );
}
