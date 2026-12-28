/**
 * The twelve upload/publish/portal/config mutations of the integrations
 * tab, moved verbatim from IntegrationsTab.tsx into one hook. Every name
 * the mutations captured from the component scope arrives as an argument.
 */
import React from 'react';
import { useMutation, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  IntegrationConfig,
  IntegrationFieldBinding,
  IntegrationSyncRun,
  PortalFlowField,
  PortalJobPolicyItem,
  PortalJobRunMode,
  PortalProviderFlow,
  PortalSyncJob,
  PreviewData,
  isPortalAutomationCategory,
} from './types';
import { productManagementApi } from './api';
import { integrationsKeys } from '../../../../utils/queryKeys';
import { invalidateAllClientPolicies } from '../../../../shared/api/clientPolicies';
import {
  buildIntegrationBindingsForFields,
  buildLegacyFieldMappingFromBindings,
} from '@/shared/integrations/binding-utils';
import { useProductSchema } from './hooks/useProductSchema';

interface UseIntegrationsTabMutationsArgs {
  queryClient: QueryClient;
  selectedProviderId: string | null;
  selectedCategoryId: string;
  categoryFields: ReturnType<typeof useProductSchema>['currentFields'];
  configBindings: IntegrationFieldBinding[];
  configSettings: {
    autoMap: boolean;
    ignoreUnmatched: boolean;
    strictMode: boolean;
    autoPublish: boolean;
  };
  portalFlow: PortalProviderFlow | undefined;
  rawFile: File | null;
  visiblePortalJobForSelection: PortalSyncJob | null;
  visibleStagedRunForSelection: IntegrationSyncRun | null;
  setUploadedFile: React.Dispatch<
    React.SetStateAction<{ name: string; size: string; uploadedAt: string } | null>
  >;
  setRawFile: React.Dispatch<React.SetStateAction<File | null>>;
  setShowUploadPreview: React.Dispatch<React.SetStateAction<boolean>>;
  setPreviewData: React.Dispatch<React.SetStateAction<PreviewData | null>>;
  setStagedRun: React.Dispatch<React.SetStateAction<IntegrationSyncRun | null>>;
  setPortalJob: React.Dispatch<React.SetStateAction<PortalSyncJob | null>>;
}

export function useIntegrationsTabMutations({
  queryClient,
  selectedProviderId,
  selectedCategoryId,
  categoryFields,
  configBindings,
  configSettings,
  portalFlow,
  rawFile,
  visiblePortalJobForSelection,
  visibleStagedRunForSelection,
  setUploadedFile,
  setRawFile,
  setShowUploadPreview,
  setPreviewData,
  setStagedRun,
  setPortalJob,
}: UseIntegrationsTabMutationsArgs) {
  // Upload/Process File Mutation
  const processFileMutation = useMutation({
    mutationFn: async (params: { mode: 'preview' | 'commit' }) => {
      if (!rawFile || !selectedProviderId || !selectedCategoryId)
        throw new Error('Missing requirements');

      return productManagementApi.uploadIntegrationFile(
        rawFile,
        selectedProviderId,
        selectedCategoryId,
        params.mode,
      );
    },
    onSuccess: (data, variables) => {
      if (variables.mode === 'preview') {
        if (data.success && data.preview) {
          const headers = [...data.preview.mappedColumns, ...data.preview.unmappedColumns];
          setPreviewData({
            headers: headers,
            rows: data.preview.sampleData || [],
            validationErrors: data.preview.validationErrors,
          });
          setShowUploadPreview(true);
          if (data.preview.validationErrors?.length > 0) {
            toast.warning(`Found ${data.preview.validationErrors.length} validation issues.`);
          } else {
            toast.success('File processed successfully.');
          }
        }
      } else {
        // Commit success
        if (data.success && data.result) {
          if (data.result.stagedRun) {
            setStagedRun(data.result.stagedRun);
            setShowUploadPreview(false);
            setPreviewData(null);
            toast.success(
              `Staged ${data.result.stagedRows || data.result.stagedRun.summary.totalRows} rows for review.`,
            );
          } else {
            toast.success(`Successfully imported ${data.result.insertedRows} rows.`);
            setUploadedFile(null);
            setRawFile(null);
            setShowUploadPreview(false);
            setPreviewData(null);
          }

          // Refresh stats
          queryClient.invalidateQueries({
            queryKey: integrationsKeys.history(selectedProviderId, selectedCategoryId),
          });
        }
      }
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Operation failed');
    },
  });

  const publishRunMutation = useMutation({
    mutationFn: async () => {
      if (!visibleStagedRunForSelection) throw new Error('No staged run selected');
      const rowIds = visibleStagedRunForSelection.rows
        .filter(
          (row) =>
            row.matchStatus === 'matched' &&
            row.diffs.length > 0 &&
            row.publishStatus !== 'published' &&
            row.publishStatus !== 'failed' &&
            row.publishStatus !== 'skipped',
        )
        .map((row) => row.id);
      const run = await productManagementApi.publishIntegrationSyncRun(
        visibleStagedRunForSelection.id,
        selectedProviderId!,
        selectedCategoryId,
        rowIds,
      );
      return { run, rowIds };
    },
    onSuccess: ({ run, rowIds }) => {
      const asked = run.rows.filter((row) => rowIds.includes(row.id));
      const published = asked.filter((row) => row.publishStatus === 'published').length;
      // A policy corrected since, one that is gone, or one whose fields are
      // locked is not written, and the server says so on its row.
      const left = asked.length - published;
      setStagedRun(run);
      const text = `Published ${published} policy row${published === 1 ? '' : 's'}.`;
      if (left === 0) toast.success(text);
      else {
        const leftText = left === 1 ? '1 row was' : `${left} rows were`;
        toast.warning(`${text} ${leftText} not published: see the status and warnings below.`);
      }
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.history(selectedProviderId, selectedCategoryId),
      });
      // Published rows are now on clients' policies: their views refetch.
      void invalidateAllClientPolicies(queryClient);
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to publish staged rows');
    },
  });

  const downloadTemplateMutation = useMutation({
    mutationFn: async () => {
      if (!selectedProviderId || !selectedCategoryId) throw new Error('Missing selection');
      return productManagementApi.downloadIntegrationTemplate(
        selectedProviderId,
        selectedCategoryId,
      );
    },
    onSuccess: () => {
      toast.success('Integration template downloaded');
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to download template');
    },
  });

  /**
   * Start a sign-in test.
   *
   * Separate from createPortalJobMutation rather than a flag on it, because
   * everything around the call differs: it takes no run mode, no policy scope
   * and no artifact options, and its success is "we got in", not "N policies
   * queued". Folding it in would have meant a `connectionTest` branch in every
   * one of those places.
   */
  const startConnectionTestMutation = useMutation({
    mutationFn: async (credentialProfileId: string) => {
      if (!selectedProviderId || !selectedCategoryId)
        throw new Error('Missing provider or category');
      return productManagementApi.startPortalConnectionTest(
        selectedProviderId,
        selectedCategoryId,
        credentialProfileId,
      );
    },
    onSuccess: ({ job }) => {
      setPortalJob(job);
      if (job.actionsDispatchError) {
        toast.warning(job.actionsDispatchError);
      }
      queryClient.invalidateQueries({ queryKey: integrationsKeys.portalConnections() });
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.latestPortalJob(selectedProviderId, selectedCategoryId),
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to start the sign-in test');
    },
  });

  const createPortalJobMutation = useMutation({
    mutationFn: async (params: {
      credentialProfileId: string;
      runMode: PortalJobRunMode;
      policySchedule?: PortalProviderFlow['policySchedule'];
      documentArtifacts?: PortalProviderFlow['documentArtifacts'];
      /** Scope to specific policies; omitted means the whole provider book. */
      policyIds?: string[];
    }) => {
      if (!selectedProviderId || !selectedCategoryId)
        throw new Error('Missing provider or category');
      if (!isPortalAutomationCategory(selectedCategoryId)) {
        throw new Error('Portal automation can only run for specific product subcategories.');
      }
      return productManagementApi.createPortalJob(
        selectedProviderId,
        selectedCategoryId,
        params.credentialProfileId,
        params.runMode,
        {
          policySchedule: params.policySchedule,
          documentArtifacts: params.documentArtifacts,
          policyIds: params.policyIds,
        },
      );
    },
    onSuccess: ({ job }) => {
      setPortalJob(job);
      if (job.actionsDispatchError) {
        toast.warning(job.actionsDispatchError);
      } else if (job.scopedPolicyIds && job.scopedPolicyIds.length > 0) {
        const count = job.scopedPolicyIds.length;
        toast.success(
          `Refreshing ${count} polic${count === 1 ? 'y' : 'ies'} from the provider portal.`,
        );
      } else {
        toast.success('Portal job queued. GitHub Actions is starting the Playwright worker.');
      }
      queryClient.invalidateQueries({ queryKey: integrationsKeys.portalJob(job.id) });
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.latestPortalJob(selectedProviderId, selectedCategoryId),
      });
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.portalJobHistory(selectedProviderId, selectedCategoryId),
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to create portal job');
    },
  });

  const refreshPortalJobMutation = useMutation({
    mutationFn: async () => {
      if (!visiblePortalJobForSelection) throw new Error('No portal job selected');
      return productManagementApi.fetchPortalJob(
        visiblePortalJobForSelection.id,
        selectedProviderId!,
        selectedCategoryId,
      );
    },
    onSuccess: (job) => {
      setPortalJob(job);
      if (job.stagedRunId) {
        toast.success('Portal extraction staged. Open Upload & Sync to review the sync run.');
      }
      if (job.discoveryReportId) {
        queryClient.invalidateQueries({ queryKey: integrationsKeys.portalDiscoveryReport(job.id) });
      }
      queryClient.invalidateQueries({ queryKey: integrationsKeys.portalJobItems(job.id) });
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.portalJobHistory(selectedProviderId, selectedCategoryId),
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to refresh portal job');
    },
  });

  const submitPortalOtpMutation = useMutation({
    mutationFn: async (otp: string) => {
      if (!visiblePortalJobForSelection) throw new Error('No portal job selected');
      return productManagementApi.submitPortalOtp(
        visiblePortalJobForSelection.id,
        otp,
        selectedProviderId!,
        selectedCategoryId,
      );
    },
    onSuccess: (job) => {
      setPortalJob(job);
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.latestPortalJob(selectedProviderId, selectedCategoryId),
      });
      toast.success('OTP submitted. The worker will continue shortly.');
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to submit OTP');
    },
  });

  const retryPortalJobItemMutation = useMutation({
    mutationFn: async (item: PortalJobPolicyItem) => {
      if (!visiblePortalJobForSelection) throw new Error('No portal job selected');
      return productManagementApi.retryPortalJobItem(
        visiblePortalJobForSelection.id,
        item.id,
        selectedProviderId!,
        selectedCategoryId,
      );
    },
    onSuccess: ({ job }) => {
      setPortalJob(job);
      if (job.actionsDispatchError) toast.warning(job.actionsDispatchError);
      else toast.success('Policy queued for retry.');
      queryClient.invalidateQueries({ queryKey: integrationsKeys.portalJobItems(job.id) });
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.latestPortalJob(selectedProviderId, selectedCategoryId),
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to retry policy');
    },
  });

  const applyPortalFlowMutation = useMutation({
    mutationFn: async (patch: { policyRowSelector?: string; fields: PortalFlowField[] }) => {
      if (!selectedProviderId || !portalFlow) throw new Error('Portal flow is not loaded');
      if (!selectedCategoryId) throw new Error('No category selected');
      return productManagementApi.savePortalFlow(selectedProviderId, selectedCategoryId, {
        ...portalFlow,
        extraction: {
          ...portalFlow.extraction,
          policyRowSelector: patch.policyRowSelector || portalFlow.extraction.policyRowSelector,
          fields: patch.fields,
        },
        needsDiscovery: false,
      });
    },
    onSuccess: () => {
      toast.success('Portal flow selectors updated. Run dry-run before staging.');
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.portalFlow(selectedProviderId, selectedCategoryId),
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to update portal flow');
    },
  });

  const savePortalFlowMutation = useMutation({
    mutationFn: async (flow: PortalProviderFlow) => {
      if (!selectedProviderId || !selectedCategoryId)
        throw new Error('No provider or category selected');
      return productManagementApi.savePortalFlow(selectedProviderId, selectedCategoryId, flow);
    },
    onSuccess: () => {
      toast.success('Portal automation flow saved.');
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.portalFlow(selectedProviderId, selectedCategoryId),
      });
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.portalBrainMemory(selectedProviderId, selectedCategoryId),
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to save portal flow');
    },
  });

  const resetPortalFlowMutation = useMutation({
    mutationFn: async () => {
      if (!selectedProviderId || !selectedCategoryId)
        throw new Error('No provider or category selected');
      return productManagementApi.resetPortalFlow(selectedProviderId, selectedCategoryId);
    },
    onSuccess: () => {
      toast.success('This product flow was reset. Provider credentials were kept.');
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.portalFlow(selectedProviderId, selectedCategoryId),
      });
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.portalBrainMemory(selectedProviderId, selectedCategoryId),
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to reset portal flow');
    },
  });

  const savePortalCredentialsMutation = useMutation({
    mutationFn: async (params: { profileId: string; username: string; password?: string }) => {
      if (!selectedProviderId || !selectedCategoryId)
        throw new Error('No provider or category selected');
      return productManagementApi.savePortalCredentials(
        selectedProviderId,
        params.profileId,
        selectedCategoryId,
        {
          username: params.username,
          password: params.password,
        },
      );
    },
    onSuccess: (_, variables) => {
      toast.success('Provider portal credentials saved in Supabase.');
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.portalCredentialStatus(
          selectedProviderId,
          `${selectedCategoryId}:${variables.profileId}`,
        ),
      });
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.portalFlow(selectedProviderId, selectedCategoryId),
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Failed to save portal credentials');
    },
  });

  // Save Config Mutation
  const saveConfigMutation = useMutation({
    // Without a key of its own, a save that ends after another product was opened
    // would be handled as a save of that one.
    mutationKey: integrationsKeys.config(selectedProviderId, selectedCategoryId),
    mutationFn: async () => {
      if (!selectedProviderId || !selectedCategoryId) throw new Error('Missing selection');
      const fieldBindings = buildIntegrationBindingsForFields(
        categoryFields,
        configBindings,
        buildLegacyFieldMappingFromBindings(configBindings),
      ).filter(
        (binding) => binding.columnName && binding.targetFieldId,
      ) as IntegrationFieldBinding[];

      const config: IntegrationConfig = {
        fieldBindings,
        fieldMapping: buildLegacyFieldMappingFromBindings(fieldBindings),
        settings: configSettings,
      };

      return productManagementApi.saveIntegrationConfig(
        selectedProviderId,
        selectedCategoryId,
        config,
      );
    },
    onSuccess: () => {
      toast.success('Configuration saved successfully');
      queryClient.invalidateQueries({
        queryKey: integrationsKeys.config(selectedProviderId, selectedCategoryId),
      });
    },
    onError: () => {
      toast.error('Failed to save configuration');
    },
  });

  return {
    processFileMutation,
    publishRunMutation,
    downloadTemplateMutation,
    createPortalJobMutation,
    startConnectionTestMutation,
    refreshPortalJobMutation,
    submitPortalOtpMutation,
    retryPortalJobItemMutation,
    applyPortalFlowMutation,
    savePortalFlowMutation,
    resetPortalFlowMutation,
    savePortalCredentialsMutation,
    saveConfigMutation,
  };
}
