/**
 * POLICY CATEGORY TAB COMPONENT (REFACTORED)
 * Displays and manages policies for a specific category with dynamic forms
 */

import React, { useState, useEffect, Suspense, useCallback, useMemo } from 'react';
import { Plus, Loader2, FileBarChart, Calculator } from 'lucide-react';
import { PolicyFormDialog } from './PolicyFormDialog';
import {
  DsButton,
  DsCount,
  DsSegmented,
  DsState,
  ErrorState,
  usePageTakeover,
  useUrlState,
} from '../layout/page';
import { ArchivePolicyDialog } from './ArchivePolicyDialog';
import { toast } from 'sonner';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../utils/api';
import { invalidateClientPolicies } from '../../../shared/api/clientPolicies';
import { DEFAULT_SCHEMAS } from './default-schemas';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { getFNAConfig, hasFNASupport } from './fna-config';
import { useFNAManagement } from '../modules/fna';
import { useInvalidateFnaBatchStatus } from '@/shared/fna-intake/hooks/useFnaBatchStatus';
import { FNACard, PublishFNADialog, ViewPublishedFNADialog } from '../modules/fna';
import { isPortalAutomationCategoryId } from '@/shared/integrations/portal-categories';
import type { PolicyRecord, SchemaField, LinkedGoalStatus } from './PolicyTable';

import { renderPolicyTables as renderPolicyTablesView } from './policyTables';

import { InvestmentINAApiService, goalLinksByPolicyId } from '../modules/investment-ina';
import { fnaKeys } from '../../../utils/queryKeys';
import { FNAManagementView as FNAManagementView } from '../modules/risk-planning-fna';
import { WillManagementView as WillManagementView } from '../modules/estate-planning-fna';
import { WillDraftingWizard as WillDraftingWizard } from '../modules/estate-planning-fna';
import { WillPdfView as WillPdfView } from '../modules/estate-planning-fna';
import { WillChatInterface as WillChatInterface } from '../modules/estate-planning-fna';
import { EstateDocumentsSection as EstateDocumentsSection } from '../modules/estate-planning-fna';
import { TaxDocumentsSection as TaxDocumentsSection } from '../modules/tax-planning-fna';

interface PolicyCategoryTabProps {
  categorySubtabId: string; // e.g., 'risk-planning'
  categoryName: string; // e.g., 'Risk Planning'
  icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
  description: string;
  clientId: string;
  /** Actual client display name (firstName + lastName) — used for will chat, PDF titles, etc. */
  clientDisplayName?: string;
  /** Active policies in this category, for the view switch; unknown while loading. */
  policyCount?: number;
  /** Open on this category's FNA list (where a publish lands the adviser). */
  openFNAListOnMount?: boolean;
  /** Open with the add-policy form open (the overview's "Add policy"). */
  openAddPolicyOnMount?: boolean;
  /** Highlight this FNA in the list — the one just published. */
  highlightFnaId?: string;
}

/** What a category shows: its policies, or its FNAs. In the address as ?pview=. */
const CATEGORY_VIEWS = ['policies', 'fnas'] as const;
type CategoryView = (typeof CATEGORY_VIEWS)[number];

export function PolicyCategoryTab({
  categorySubtabId,
  categoryName,
  icon: Icon,
  iconColor,
  description,
  clientId,
  clientDisplayName,
  policyCount,
  openFNAListOnMount = false,
  openAddPolicyOnMount = false,
  highlightFnaId,
}: PolicyCategoryTabProps) {
  const queryClient = useQueryClient();
  // Policy State
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isFormOpen, setIsFormOpen] = useState(openAddPolicyOnMount);
  const [editingPolicy, setEditingPolicy] = useState<PolicyRecord | null>(null);
  const [deletingPolicy, setDeletingPolicy] = useState<PolicyRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [refreshingPolicyId, setRefreshingPolicyId] = useState<string | null>(null);
  const [tableStructure, setTableStructure] = useState<SchemaField[]>([]);
  const [subCategorySchemas, setSubCategorySchemas] = useState<Record<string, SchemaField[]>>({});

  // Archiving State
  const [archivingPolicy, setArchivingPolicy] = useState<PolicyRecord | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  // View FNA Dialog State
  const [viewFNADialogOpen, setViewFNADialogOpen] = useState(false);
  const [selectedHistoricalFnaId, setSelectedHistoricalFnaId] = useState<string | undefined>(
    undefined,
  );
  const [refreshFNAManagementTrigger, setRefreshFNAManagementTrigger] = useState(0);
  const [highlightedFnaId, setHighlightedFnaId] = useState(highlightFnaId);
  const invalidateFnaBatchStatus = useInvalidateFnaBatchStatus();

  // Will Management State (for Estate Planning)
  const [showWillManagement, setShowWillManagement] = useState(false);
  const [selectedWillId, setSelectedWillId] = useState<string | undefined>(undefined);
  const [willDraftingWizardOpen, setWillDraftingWizardOpen] = useState(false);
  const [livingWillDraftingWizardOpen, setLivingWillDraftingWizardOpen] = useState(false);
  const [willPdfViewOpen, setWillPdfViewOpen] = useState(false);
  const [willChatInterfaceOpen, setWillChatInterfaceOpen] = useState(false);
  // Resume Draft state
  const [resumeDraftWillId, setResumeDraftWillId] = useState<string | undefined>(undefined);
  const [resumeDraftWillType, setResumeDraftWillType] = useState<'last_will' | 'living_will'>(
    'last_will',
  );

  // FNA Configuration and Management
  const fnaConfig = getFNAConfig(categorySubtabId);
  const hasFNA = hasFNASupport(categorySubtabId);

  const fnaManagement = useFNAManagement({
    config: fnaConfig,
    clientId,
    enabled: hasFNA,
  });

  // Map subtab IDs to category IDs for API
  const categoryIdMap: Record<string, string> = {
    'risk-planning': 'risk_planning',
    'medical-aid': 'medical_aid',
    retirement: 'retirement_planning',
    investments: 'investments',
    'employee-benefits': 'employee_benefits',
    'tax-planning': 'tax_planning',
    'estate-planning': 'estate_planning',
  };

  const categoryId = categoryIdMap[categorySubtabId];

  const fnaListTitle = fnaConfig?.labels?.list ?? `${categoryName} FNAs`;

  // Policies and FNAs are two views of the category, one at a time. A category
  // without an FNA has only its policies.
  const hasFnaView = hasFNA && !!fnaConfig;
  const [urlView, setView] = useUrlState<CategoryView>('pview', 'policies', CATEGORY_VIEWS);
  const view: CategoryView = hasFnaView ? urlView : 'policies';
  const [fnaCount, setFnaCount] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (openFNAListOnMount && hasFnaView) setView('fnas');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the category opens
  }, []);

  // Investments: the goals each policy funds, from the latest published goals
  // analysis (the one the client sees). Refetched whenever this tab opens.
  const goalLinksQuery = useQuery({
    queryKey: [...fnaKeys.latestPublished(clientId), 'investments', 'goal-links'],
    queryFn: () => InvestmentINAApiService.getLatestPublished(clientId),
    enabled: categorySubtabId === 'investments',
    staleTime: 0,
  });
  const linkedGoalsMap = useMemo<Record<string, LinkedGoalStatus>>(
    () => (categorySubtabId === 'investments' ? goalLinksByPolicyId(goalLinksQuery.data) : {}),
    [categorySubtabId, goalLinksQuery.data],
  );
  const refreshPublishedFNA = () =>
    void queryClient.invalidateQueries({ queryKey: fnaKeys.latestPublished(clientId) });

  // A publish lands on this category's FNA list with the new FNA highlighted.
  const handleFNAPublished = (fnaId: string) => {
    fnaManagement.handleFNAComplete(fnaId);
    invalidateFnaBatchStatus(clientId);
    refreshPublishedFNA();
    setHighlightedFnaId(fnaId);
    setShowWillManagement(false);
    setView('fnas');
    setRefreshFNAManagementTrigger((prev) => prev + 1);
  };

  const loadTableStructure = useCallback(async () => {
    // Helper to fetch schema for a specific category with retry for cold-start resilience
    const fetchSchemaForCategory = async (catId: string, retries = 2): Promise<SchemaField[]> => {
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const data = await api.get<{ fields?: SchemaField[] } | SchemaField[]>(
            `/integrations/schemas?categoryId=${catId}`,
          );
          if (data && !Array.isArray(data) && data.fields) return data.fields;
          if (Array.isArray(data)) return data;
          break;
        } catch (err) {
          // Retry on transient network errors (cold-start / Failed to fetch)
          if (attempt < retries) {
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
            continue;
          }
          console.warn(`Error loading schema for ${catId} after ${retries + 1} attempts:`, err);
        }
      }
      // Final fallback to client-side defaults
      return (DEFAULT_SCHEMAS[catId]?.fields || []) as unknown as SchemaField[];
    };

    // Load main structure
    const mainFields = await fetchSchemaForCategory(categoryId);
    setTableStructure(mainFields);

    // Load sub-structures for composite categories in parallel
    if (categoryId === 'retirement_planning') {
      const [preFields, postFields, fixedFields] = await Promise.all([
        fetchSchemaForCategory('retirement_pre'),
        fetchSchemaForCategory('retirement_post'),
        fetchSchemaForCategory('retirement_post_fixed'),
      ]);
      setSubCategorySchemas({
        retirement_pre: preFields,
        retirement_post: postFields,
        retirement_post_fixed: fixedFields,
      });
    } else if (categoryId === 'investments') {
      const [volFields, guaFields] = await Promise.all([
        fetchSchemaForCategory('investments_voluntary'),
        fetchSchemaForCategory('investments_guaranteed'),
      ]);
      setSubCategorySchemas({
        investments_voluntary: volFields,
        investments_guaranteed: guaFields,
      });
    } else if (categoryId === 'employee_benefits') {
      const [riskFields, retFields] = await Promise.all([
        fetchSchemaForCategory('employee_benefits_risk'),
        fetchSchemaForCategory('employee_benefits_retirement'),
      ]);
      setSubCategorySchemas({
        employee_benefits_risk: riskFields,
        employee_benefits_retirement: retFields,
      });
    } else {
      setSubCategorySchemas({});
    }
  }, [categoryId]);

  const [policiesError, setPoliciesError] = useState<string | null>(null);
  const loadPolicies = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await api.get<{ policies?: PolicyRecord[] }>(
        `/integrations/policies?clientId=${clientId}&categoryId=${categoryId}&includeArchived=${showArchived}`,
      );
      setPolicies(data.policies || []);
      setPoliciesError(null);
    } catch (err) {
      console.error('Error loading policies:', err);
      // An error state in place of the table, not "No policies added".
      setPoliciesError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  }, [clientId, categoryId, showArchived]);

  useEffect(() => {
    loadPolicies();
    loadTableStructure();
  }, [categoryId, clientId, showArchived, loadPolicies, loadTableStructure]);

  const handleAddPolicy = () => {
    setEditingPolicy(null);
    setIsFormOpen(true);
  };

  // Assumptions (design: category header): project a policy's maturity value.
  // The tool lives on the policy form, so the button opens that policy's form
  // with the tool open — after asking which policy when there are several.
  const supportsAssumptions =
    categorySubtabId === 'retirement' || categorySubtabId === 'investments';
  const activePolicies = showArchived ? [] : policies.filter((p) => !p.archived);
  const [assumptionsPickerOpen, setAssumptionsPickerOpen] = useState(false);
  const [openAssumptions, setOpenAssumptions] = useState(false);
  const openPolicyAssumptions = (policy: PolicyRecord) => {
    setAssumptionsPickerOpen(false);
    setEditingPolicy(policy);
    setOpenAssumptions(true);
    setIsFormOpen(true);
  };
  const handleAssumptions = () => {
    if (activePolicies.length === 1) openPolicyAssumptions(activePolicies[0]);
    else setAssumptionsPickerOpen(true);
  };

  const handleEditPolicy = (policy: Record<string, unknown>) => {
    // onEdit hands back a loose record; it is in fact a PolicyRecord row.
    setEditingPolicy(policy as unknown as PolicyRecord);
    setIsFormOpen(true);
  };

  const handleDeletePolicy = async () => {
    if (!deletingPolicy) return;

    setIsDeleting(true);
    const toastId = toast.loading('Deleting policy...');

    try {
      await api.delete(`/integrations/policies?id=${deletingPolicy.id}&clientId=${clientId}`);

      toast.success('Policy deleted successfully', { id: toastId });
      setDeletingPolicy(null);
      loadPolicies();
      void invalidateClientPolicies(queryClient, clientId);
    } catch (err: unknown) {
      console.error('Error deleting policy:', err);
      toast.error((err as Error)?.message || 'Failed to delete policy', { id: toastId });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleArchivePolicy = async (reason: string) => {
    if (!archivingPolicy) return;

    setIsArchiving(true);
    const toastId = toast.loading('Archiving policy...');

    try {
      await api.post('/integrations/policies/archive', {
        id: archivingPolicy.id,
        clientId,
        reason,
      });

      toast.success('Policy archived successfully', { id: toastId });
      setArchivingPolicy(null);
      loadPolicies();
      void invalidateClientPolicies(queryClient, clientId);
    } catch (err: unknown) {
      console.error('Error archiving policy:', err);
      toast.error((err as Error)?.message || 'Failed to archive policy', { id: toastId });
    } finally {
      setIsArchiving(false);
    }
  };

  const handleReinstatePolicy = async (policy: Record<string, unknown>) => {
    const toastId = toast.loading('Reinstating policy...');
    try {
      await api.post('/integrations/policies/reinstate', {
        id: policy.id,
        clientId,
      });

      toast.success('Policy reinstated successfully', { id: toastId });
      loadPolicies();
      void invalidateClientPolicies(queryClient, clientId);
    } catch (err: unknown) {
      console.error('Error reinstating policy:', err);
      toast.error((err as Error)?.message || 'Failed to reinstate policy', { id: toastId });
    }
  };

  /**
   * Refresh ONE policy's values from the provider portal.
   *
   * Before this, the smallest unit of portal work was every policy the provider
   * has in this category, which is why the module read as a batch tool rather
   * than something you use on a client record. The job is scoped by policy id;
   * the queued run still stages into the same review step, so nothing is written
   * to the policy without review.
   */
  /**
   * Portal automation only runs for specific product subcategories. Legacy
   * records still carry the parent category ('retirement_planning',
   * 'investments') while being displayed in a child table, and the server
   * rejects those outright — so offering them the control would only ever
   * produce an error.
   */
  const canRefreshPolicy = (policy: PolicyRecord) =>
    Boolean((policy as Record<string, unknown>).providerId) &&
    isPortalAutomationCategoryId(String(policy.categoryId || ''));

  const handleRefreshPolicy = async (policy: PolicyRecord) => {
    const providerId = String((policy as Record<string, unknown>).providerId || '');
    const policyCategoryId = String(policy.categoryId || categoryId || '');

    if (!providerId) {
      toast.error('This policy has no provider linked, so it cannot be refreshed from a portal.');
      return;
    }

    setRefreshingPolicyId(policy.id);
    const toastId = toast.loading('Queueing a portal refresh for this policy...');
    try {
      await api.post('/integrations/portal-jobs', {
        providerId,
        categoryId: policyCategoryId,
        runMode: 'run',
        policyIds: [policy.id],
      });
      toast.success(
        'Portal refresh queued. The updated value appears in Review once the run finishes.',
        { id: toastId },
      );
    } catch (err: unknown) {
      console.error('Error queueing policy refresh:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to queue the portal refresh', {
        id: toastId,
      });
    } finally {
      setRefreshingPolicyId(null);
    }
  };

  // Helper to determine if we should split tables
  const renderPolicyTables = () =>
    renderPolicyTablesView({
      categoryId,
      clientId,
      policies,
      tableStructure,
      subCategorySchemas,
      linkedGoalsMap,
      handleEditPolicy,
      handleReinstatePolicy,
      setArchivingPolicy,
      setDeletingPolicy,
      handleRefreshPolicy,
      canRefreshPolicy,
      refreshingPolicyId,
    });

  // FNA wizards, the FNA report and the will wizards are pages of their own:
  // while one is open it takes the place of the category's content.
  const fnaPageOpen =
    (hasFNA && !!fnaConfig && fnaManagement.wizardOpen) ||
    (hasFNA && !!fnaConfig && !!selectedHistoricalFnaId && viewFNADialogOpen) ||
    (categorySubtabId === 'estate-planning' &&
      (willDraftingWizardOpen ||
        livingWillDraftingWizardOpen ||
        (willPdfViewOpen && !!selectedWillId)));
  // These pages take the whole client page (no client header, tabs or rails);
  // the AI will builder does too. The add / edit policy page only hides the rail.
  usePageTakeover(
    fnaPageOpen || (categorySubtabId === 'estate-planning' && willChatInterfaceOpen),
    'page',
  );
  usePageTakeover(isFormOpen, 'section');

  return (
    <div className="space-y-4">
      <Suspense
        fallback={
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-[#6d28d9]" />
          </div>
        }
      >
        {/* Add / edit policy is a page in place of the category */}
        {isFormOpen ? (
          <PolicyFormDialog
            isOpen
            onClose={() => {
              setIsFormOpen(false);
              setEditingPolicy(null);
              setOpenAssumptions(false);
            }}
            openAssumptions={openAssumptions}
            categorySubtabId={categorySubtabId}
            categoryName={categoryName}
            clientId={clientId}
            editingPolicy={
              editingPolicy as unknown as React.ComponentProps<
                typeof PolicyFormDialog
              >['editingPolicy']
            }
            onSave={() => {
              loadPolicies();
            }}
          />
        ) : fnaPageOpen ? null /* Show Will Management View for Estate Planning */ : categorySubtabId ===
            'estate-planning' && willChatInterfaceOpen ? (
          <WillChatInterface
            clientId={clientId}
            clientName={clientDisplayName || categoryName}
            onClose={() => setWillChatInterfaceOpen(false)}
            onWillSaved={() => {
              // Refresh will management after saving
              setShowWillManagement(false);
              setTimeout(() => setShowWillManagement(true), 100);
            }}
          />
        ) : categorySubtabId === 'estate-planning' && showWillManagement ? (
          <WillManagementView
            clientId={clientId}
            clientName={clientDisplayName || categoryName}
            onDraftLastWill={() => {
              setWillDraftingWizardOpen(true);
            }}
            onDraftLivingWill={() => {
              setLivingWillDraftingWizardOpen(true);
            }}
            onViewWill={(willId: string) => {
              setSelectedWillId(willId);
              setWillPdfViewOpen(true);
            }}
            onResumeDraft={(willId: string, willType: 'last_will' | 'living_will') => {
              setResumeDraftWillId(willId);
              setResumeDraftWillType(willType);
              if (willType === 'living_will') {
                setLivingWillDraftingWizardOpen(true);
              } else {
                setWillDraftingWizardOpen(true);
              }
            }}
            onClose={() => setShowWillManagement(false)}
            onAIWillBuilder={() => setWillChatInterfaceOpen(true)}
          />
        ) : (
          <div className="space-y-4">
            {/* Header: the category, and the open view's one primary action */}
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-lg font-medium flex items-center gap-2">
                  <Icon className={`h-5 w-5 ${iconColor}`} />
                  {categoryName}
                </h3>
                <p className="text-sm text-gray-600">{description}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {supportsAssumptions && view === 'policies' && (
                  <DsButton
                    onClick={handleAssumptions}
                    disabled={activePolicies.length === 0}
                    title={
                      activePolicies.length === 0
                        ? 'Add a policy first; assumptions project a policy’s value.'
                        : 'Project a policy’s maturity value from growth and escalation assumptions'
                    }
                  >
                    <Calculator className="h-4 w-4" aria-hidden="true" />
                    Assumptions
                  </DsButton>
                )}
                {categorySubtabId === 'estate-planning' && (
                  <DsButton onClick={() => setShowWillManagement(true)}>
                    <FileBarChart className="h-4 w-4" aria-hidden="true" />
                    Will management
                  </DsButton>
                )}
                {view === 'fnas' ? (
                  <DsButton variant="primary" onClick={() => fnaManagement.handleRunFNA()}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Run new {fnaConfig?.labels?.item ?? 'FNA'}
                  </DsButton>
                ) : (
                  <DsButton variant="primary" onClick={handleAddPolicy}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add policy
                  </DsButton>
                )}
              </div>
            </div>

            {hasFnaView && (
              <DsSegmented
                label={`${categoryName} view`}
                value={view}
                onChange={setView}
                options={[
                  {
                    value: 'policies',
                    label: (
                      <>Policies {policyCount !== undefined && <DsCount>{policyCount}</DsCount>}</>
                    ),
                  },
                  {
                    value: 'fnas',
                    label: (
                      <>
                        {fnaConfig?.labels?.list ?? 'FNAs'}{' '}
                        {fnaCount !== undefined && <DsCount>{fnaCount}</DsCount>}
                      </>
                    ),
                  },
                ]}
              />
            )}

            {/* Both views stay mounted, so switching is instant and each loads once. */}
            <div className="space-y-4" hidden={view !== 'policies'}>
              {/* Policies: active, or the archived ones */}
              <section className="ds-card overflow-hidden" aria-label="Policies">
                <div className="ds-card-h">
                  <h3 className="flex items-center gap-2">
                    {showArchived ? 'Archived policies' : 'Policies'}
                    {!isLoading && !policiesError && <DsCount>{policies.length}</DsCount>}
                  </h3>
                  {/* A filter on the list, not another level of navigation. */}
                  <button
                    type="button"
                    className={`ds-chip ${showArchived ? 'on' : ''}`}
                    aria-pressed={showArchived}
                    onClick={() => setShowArchived((shown) => !shown)}
                  >
                    Archived
                  </button>
                </div>
                {policiesError && !isLoading ? (
                  <div className="ds-card-b">
                    <ErrorState
                      title="Couldn't load policies"
                      description={`This client's ${categoryName.toLowerCase()} policies could not be loaded.`}
                      onRetry={() => void loadPolicies()}
                      details={policiesError}
                    />
                  </div>
                ) : isLoading ? (
                  <div className="flex items-center justify-center py-10">
                    <Loader2 className="h-6 w-6 animate-spin text-nw-text-3" aria-label="Loading" />
                  </div>
                ) : policies.length === 0 ? (
                  showArchived ? (
                    <DsState title="No archived policies">
                      Policies you archive in {categoryName.toLowerCase()} are kept here.
                    </DsState>
                  ) : (
                    <DsState icon={<Icon className="h-5 w-5" />} title="No policies added">
                      Add the client&apos;s {categoryName.toLowerCase()} policies to track cover,
                      values and premiums.
                    </DsState>
                  )
                ) : (
                  <div className="ds-card-b">{renderPolicyTables()}</div>
                )}
              </section>

              {/* Estate Documents Section — ad-hoc legal document uploads for estate planning */}
              {categorySubtabId === 'estate-planning' && (
                <div className="mt-8">
                  <EstateDocumentsSection
                    clientId={clientId}
                    clientName={clientDisplayName || categoryName}
                  />
                </div>
              )}

              {/* Tax Documents Section — ad-hoc tax document uploads for tax planning */}
              {categorySubtabId === 'tax-planning' && (
                <div className="mt-8">
                  <TaxDocumentsSection
                    clientId={clientId}
                    clientName={clientDisplayName || categoryName}
                  />
                </div>
              )}
            </div>

            <div className="space-y-4" hidden={view !== 'fnas'}>
              {/* FNA Card - Only show for draft FNAs (published FNAs are in the FNA list) */}
              {hasFNA &&
                fnaManagement.fna &&
                fnaConfig &&
                fnaManagement.fna.status !== 'published' && (
                  <FNACard
                    fna={fnaManagement.fna}
                    config={fnaConfig}
                    onEdit={fnaManagement.handleEditFNA}
                    onDelete={() => fnaManagement.setDeleteDialogOpen(true)}
                    onPublish={() => fnaManagement.setPublishDialogOpen(true)}
                    onView={() => {
                      if (fnaManagement.fna) {
                        setSelectedHistoricalFnaId(fnaManagement.fna.id as string);
                        setViewFNADialogOpen(true);
                      }
                    }}
                  />
                )}

              {/* The category's FNAs (Goals for Investments) */}
              {hasFNA && fnaConfig && (
                <div>
                  {/* Its own boundary: the policies stay up while the list's code loads. */}
                  <Suspense fallback={null}>
                    <FNAManagementView
                      key={refreshFNAManagementTrigger}
                      clientName={clientDisplayName || categoryName}
                      title={fnaListTitle}
                      fnaName={fnaConfig.name}
                      itemNoun={fnaConfig.labels?.item}
                      itemNounPlural={fnaConfig.labels?.items}
                      loadFNAs={() => fnaConfig.listForClient(clientId)}
                      highlightFnaId={highlightedFnaId}
                      onLoaded={setFnaCount}
                      onViewFNA={(fnaId: string) => {
                        setSelectedHistoricalFnaId(fnaId);
                        setViewFNADialogOpen(true);
                      }}
                    />
                  </Suspense>
                </div>
              )}
            </div>
          </div>
        )}
      </Suspense>

      {/* Assumptions: which policy to project */}
      <Dialog open={assumptionsPickerOpen} onOpenChange={setAssumptionsPickerOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Assumptions</DialogTitle>
            <DialogDescription>
              Choose the policy whose maturity value you want to project.
            </DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-gray-100 rounded-lg border">
            {activePolicies.map((policy, i) => (
              <li key={policy.id}>
                <button
                  type="button"
                  className="w-full px-3 py-2.5 text-left text-sm hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                  onClick={() => openPolicyAssumptions(policy)}
                >
                  <span className="font-medium text-nw-ink">
                    {String(policy.providerName ?? `Policy ${i + 1}`)}
                  </span>
                  {typeof policy.categoryId === 'string' && (
                    <span className="ml-2 text-xs text-nw-text-3">{policy.categoryId}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      {/* Archive Policy Dialog */}
      <ArchivePolicyDialog
        isOpen={!!archivingPolicy}
        onClose={() => setArchivingPolicy(null)}
        onArchive={handleArchivePolicy}
        isArchiving={isArchiving}
        policy={archivingPolicy}
      />

      {/* Delete Policy Confirmation Dialog */}
      <AlertDialog
        open={!!deletingPolicy}
        onOpenChange={(open) => !open && setDeletingPolicy(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Policy?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this policy? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeletePolicy}
              disabled={isDeleting}
              className="bg-red-600 hover:bg-red-700"
            >
              {isDeleting ? (
                <div className="contents">
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Deleting
                </div>
              ) : (
                'Delete Policy'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* FNA Wizard - Unified for all FNA types. Mounted per opening so every
          session starts on Step 1 with fresh state, like the intake hand-off. */}
      {hasFNA && fnaConfig && fnaManagement.wizardOpen && (
        <Suspense fallback={null}>
          <fnaConfig.Wizard
            open={fnaManagement.wizardOpen}
            onClose={() => fnaManagement.setWizardOpen(false)}
            clientId={clientId}
            clientName={clientDisplayName || undefined}
            onFNAComplete={handleFNAPublished}
          />
        </Suspense>
      )}

      {/* Delete FNA Confirmation Dialog - Unified for all FNA types */}
      {hasFNA && fnaConfig && (
        <AlertDialog
          open={fnaManagement.deleteDialogOpen}
          onOpenChange={fnaManagement.setDeleteDialogOpen}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {fnaConfig.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to delete this {fnaConfig.name}? This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={fnaManagement.deleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={fnaManagement.handleDeleteFNA}
                disabled={fnaManagement.deleting}
                className="bg-red-600 hover:bg-red-700"
              >
                {fnaManagement.deleting ? (
                  <div className="contents">
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Deleting
                  </div>
                ) : (
                  'Delete FNA'
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* Publish FNA Dialog - Unified for all FNA types */}
      {hasFNA && fnaConfig && fnaManagement.fna && (
        <PublishFNADialog
          open={fnaManagement.publishDialogOpen}
          onOpenChange={fnaManagement.setPublishDialogOpen}
          fnaType={fnaConfig.type}
          fnaTypeName={fnaConfig.name}
          fnaData={fnaManagement.fna}
          currentStatus={
            (fnaManagement.fna.status || 'draft') as 'draft' | 'published' | 'archived'
          }
          onPublishSuccess={() => fnaManagement.loadFNA()}
          publishFunction={fnaManagement.handlePublishFNA}
          unpublishFunction={fnaManagement.handleUnpublishFNA}
        />
      )}

      {/* View Historical FNA Dialog */}
      {hasFNA && fnaConfig && selectedHistoricalFnaId && (
        <ViewPublishedFNADialog
          key={JSON.stringify([clientId, fnaConfig.type, selectedHistoricalFnaId])}
          resume={{
            config: fnaConfig,
            clientId,
            clientName: clientDisplayName || undefined,
            onPublished: handleFNAPublished,
          }}
          open={viewFNADialogOpen && !!selectedHistoricalFnaId}
          onOpenChange={(open) => {
            setViewFNADialogOpen(open);
            if (!open) {
              setSelectedHistoricalFnaId(undefined);
            }
          }}
          fnaType={fnaConfig.type}
          fnaTypeName={fnaConfig.name}
          fnaId={selectedHistoricalFnaId}
          ResultsView={fnaConfig.ResultsView}
          loadFn={(fnaId) => fnaConfig.getById(fnaId, clientId)}
          deleteFn={(fnaId) => fnaConfig.deleteFNA(fnaId, clientId)}
          unpublishFn={(fnaId) => fnaConfig.unpublishFNA(fnaId, clientId)}
          onUnpublished={() => {
            refreshPublishedFNA();
            setRefreshFNAManagementTrigger((prev) => prev + 1);
            fnaManagement.loadFNA();
          }}
          backLabel={fnaListTitle}
          onDeleted={() => {
            refreshPublishedFNA();
            // Refresh the FNA management view
            setRefreshFNAManagementTrigger((prev) => prev + 1);
            // Reload the current FNA
            fnaManagement.loadFNA();
          }}
        />
      )}

      {/* Will Drafting Wizard — only mount when open to avoid two Radix Dialog
          instances coexisting (their focus-scope can interfere with each other) */}
      {categorySubtabId === 'estate-planning' && willDraftingWizardOpen && (
        <Suspense fallback={null}>
          <WillDraftingWizard
            open={willDraftingWizardOpen}
            onClose={() => {
              setWillDraftingWizardOpen(false);
              setResumeDraftWillId(undefined);
            }}
            clientId={clientId}
            clientName={clientDisplayName || categoryName}
            willType="last_will"
            existingWillId={resumeDraftWillType === 'last_will' ? resumeDraftWillId : undefined}
            onComplete={() => {
              setWillDraftingWizardOpen(false);
              setResumeDraftWillId(undefined);
              // Refresh the will management list
              setShowWillManagement(false);
              setTimeout(() => setShowWillManagement(true), 100);
            }}
          />
        </Suspense>
      )}
      {categorySubtabId === 'estate-planning' && livingWillDraftingWizardOpen && (
        <Suspense fallback={null}>
          <WillDraftingWizard
            open={livingWillDraftingWizardOpen}
            onClose={() => {
              setLivingWillDraftingWizardOpen(false);
              setResumeDraftWillId(undefined);
            }}
            clientId={clientId}
            clientName={clientDisplayName || categoryName}
            willType="living_will"
            existingWillId={resumeDraftWillType === 'living_will' ? resumeDraftWillId : undefined}
            onComplete={() => {
              setLivingWillDraftingWizardOpen(false);
              setResumeDraftWillId(undefined);
              // Refresh the will management list
              setShowWillManagement(false);
              setTimeout(() => setShowWillManagement(true), 100);
            }}
          />
        </Suspense>
      )}

      {/* Will PDF View — rendered when user clicks "View Will" from Will Management */}
      {categorySubtabId === 'estate-planning' && selectedWillId && (
        <Suspense fallback={null}>
          <WillPdfView
            open={willPdfViewOpen}
            onClose={() => {
              setWillPdfViewOpen(false);
              setSelectedWillId(undefined);
            }}
            clientName={clientDisplayName || categoryName}
            willId={selectedWillId}
          />
        </Suspense>
      )}
    </div>
  );
}
