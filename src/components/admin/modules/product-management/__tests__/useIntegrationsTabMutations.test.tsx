import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { makeTestQueryClient } from '@/test/utils';
import { invalidateAllClientPolicies } from '@/shared/api/clientPolicies';
import { integrationsKeys as keys } from '@/utils/queryKeys';
import type {
  IntegrationSyncRun,
  PortalJobPolicyItem,
  PortalProviderFlow,
  PortalSyncJob,
} from '../types';
import { useIntegrationsTabMutations } from '../useIntegrationsTabMutations';

const api = vi.hoisted(() => ({
  uploadIntegrationFile: vi.fn(),
  publishIntegrationSyncRun: vi.fn(),
  downloadIntegrationTemplate: vi.fn(),
  createPortalJob: vi.fn(),
  startPortalConnectionTest: vi.fn(),
  fetchPortalJob: vi.fn(),
  submitPortalOtp: vi.fn(),
  retryPortalJobItem: vi.fn(),
  savePortalFlow: vi.fn(),
  resetPortalFlow: vi.fn(),
  savePortalCredentials: vi.fn(),
  saveIntegrationConfig: vi.fn(),
}));
vi.mock('../api', () => ({ productManagementApi: api }));
vi.mock('@/shared/api/clientPolicies', () => ({ invalidateAllClientPolicies: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

type Inputs = Parameters<typeof useIntegrationsTabMutations>[0];
const category = 'medical_aid',
  provider = 'insurer';
const job = { id: 'job-1' } as PortalSyncJob;
const item = { id: 'item-1' } as PortalJobPolicyItem;
const flow: PortalProviderFlow = {
  id: 'flow',
  providerId: provider,
  name: 'Medical',
  loginUrl: 'https://medical.example.test',
  credentialProfiles: [{ id: 'profile', label: 'Demo', source: 'environment' }],
  login: { usernameSelector: '#user', passwordSelector: '#password', submitSelector: '#submit' },
  otp: {
    mode: 'manual_sms',
    detectionSelectors: [],
    inputSelector: '#code',
    submitSelector: '#verify',
    timeoutMs: 60000,
    instructions: '',
  },
  navigation: {},
  notes: [],
  updatedAt: '2026-01-01T00:00:00Z',
  needsDiscovery: true,
  extraction: { policyRowSelector: '.row', fields: [] },
};
const scope = { credentialProfileId: 'profile', runMode: 'dry-run' } as const;
const credentials = { profileId: 'profile', username: 'test@example.test' };
const patch = { fields: [] };
const rawFile = new File(['policy,premium'], 'premiums.csv');
beforeEach(() => vi.resetAllMocks());

function setup(overrides: Partial<Inputs> = {}) {
  const queryClient = makeTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const args = {
    queryClient,
    selectedProviderId: provider,
    selectedCategoryId: category,
    categoryFields: [
      { id: 'policy', name: 'Policy number', type: 'text', required: true },
      { id: 'premium', name: 'Premium', type: 'currency', required: false },
    ] as Inputs['categoryFields'],
    configBindings: [{ targetFieldId: 'policy', columnName: ' Ref ' }],
    configSettings: {
      autoMap: false,
      ignoreUnmatched: false,
      strictMode: true,
      autoPublish: false,
    },
    portalFlow: flow,
    rawFile,
    visiblePortalJobForSelection: job,
    visibleStagedRunForSelection: null,
    setUploadedFile: vi.fn(),
    setRawFile: vi.fn(),
    setShowUploadPreview: vi.fn(),
    setPreviewData: vi.fn(),
    setStagedRun: vi.fn(),
    setPortalJob: vi.fn(),
    ...overrides,
  };
  const { result, rerender } = renderHook((inputs: Inputs) => useIntegrationsTabMutations(inputs), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
    initialProps: args,
  });
  return { args, invalidate, rerender, ...result.current };
}

it('brings validation errors to review and retains the file until the import is committed', async () => {
  const { args, invalidate, processFileMutation: upload } = setup();
  const preview = {
    mappedColumns: ['policy'],
    unmappedColumns: ['other'],
    validationErrors: ['Row 2'],
  };
  const stagedRun = { summary: { totalRows: 4 } };
  api.uploadIntegrationFile
    .mockResolvedValueOnce({ success: true, preview })
    .mockResolvedValueOnce({
      success: true,
      preview: { ...preview, validationErrors: [], sampleData: [['P1']] },
    })
    .mockResolvedValueOnce({ success: true, result: { stagedRun } })
    .mockResolvedValueOnce({ success: true, result: { insertedRows: 4 } });
  await act(async () => {
    await upload.mutateAsync({ mode: 'preview' });
    expect(api.uploadIntegrationFile).toHaveBeenCalledWith(rawFile, provider, category, 'preview');
    expect(args.setPreviewData).toHaveBeenCalledWith({
      headers: ['policy', 'other'],
      rows: [],
      validationErrors: ['Row 2'],
    });
    expect(args.setShowUploadPreview).toHaveBeenCalledWith(true);
    expect(toast.warning).toHaveBeenCalledWith('Found 1 validation issues.');
    await upload.mutateAsync({ mode: 'preview' });
    expect(args.setPreviewData).toHaveBeenLastCalledWith(
      expect.objectContaining({ rows: [['P1']] }),
    );
    expect(invalidate).not.toHaveBeenCalled();
    await upload.mutateAsync({ mode: 'commit' });
    expect(args.setStagedRun).toHaveBeenCalledWith(stagedRun);
    expect(args.setPreviewData).toHaveBeenLastCalledWith(null);
    expect(args.setRawFile).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Staged 4 rows for review.');
    await upload.mutateAsync({ mode: 'commit' });
    expect(args.setRawFile).toHaveBeenCalledWith(null);
    expect(args.setUploadedFile).toHaveBeenCalledWith(null);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.history(provider, category) });
  });
});

it.each([
  ['published', 'success', 'Published 1 policy row.'],
  // A policy corrected after the run was read is held back by the server.
  [
    'pending',
    'warning',
    'Published 0 policy rows. 1 row was not published: see the status and warnings below.',
  ],
] as const)(
  'publishes only pending changed matches and says how it went when the row is %s',
  async (publishStatus, kind, message) => {
    const changed = {
      matchStatus: 'matched',
      diffs: [{ fieldId: 'premium' }],
      publishStatus: 'pending',
    };
    const others = [
      { ...changed, id: 'same', diffs: [] },
      { ...changed, id: 'unknown', matchStatus: 'unmatched' },
      ...['published', 'failed', 'skipped'].map((id) => ({ ...changed, id, publishStatus: id })),
    ];
    const run = {
      id: 'run',
      summary: { publishedRows: 1 },
      rows: [{ ...changed, id: 'ready' }, ...others],
    } as IntegrationSyncRun;
    const { args, publishRunMutation } = setup({ visibleStagedRunForSelection: run });
    const next = { ...run, rows: [{ ...changed, id: 'ready', publishStatus }, ...others] };
    api.publishIntegrationSyncRun.mockResolvedValue(next);
    await act(async () => {
      await publishRunMutation.mutateAsync();
    });
    expect(api.publishIntegrationSyncRun).toHaveBeenCalledWith('run', provider, category, [
      'ready',
    ]);
    expect(args.setStagedRun).toHaveBeenCalledWith(next);
    expect(toast[kind]).toHaveBeenCalledWith(message);
    expect(vi.mocked(toast.success).mock.calls.length).toBe(kind === 'success' ? 1 : 0);
    expect(invalidateAllClientPolicies).toHaveBeenCalledWith(args.queryClient);
  },
);

it('distinguishes scoped refreshes, full runs and worker dispatch failures', async () => {
  const {
    args,
    createPortalJobMutation: create,
    startConnectionTestMutation: connect,
    invalidate,
  } = setup();
  await act(async () => {
    for (const policyIds of [undefined, ['P1'], ['P1', 'P2']]) {
      api.createPortalJob.mockResolvedValue({ job: { ...job, scopedPolicyIds: policyIds } });
      await create.mutateAsync({ ...scope, policyIds });
      expect(api.createPortalJob).toHaveBeenLastCalledWith(
        provider,
        category,
        'profile',
        'dry-run',
        expect.objectContaining({ policyIds }),
      );
      expect(toast.success).toHaveBeenLastCalledWith(
        expect.stringContaining(
          policyIds ? (policyIds.length === 1 ? '1 policy ' : '2 policies ') : 'Portal job queued',
        ),
      );
    }
    const failed = { ...job, actionsDispatchError: 'Worker offline' };
    api.createPortalJob.mockResolvedValue({ job: failed });
    api.startPortalConnectionTest.mockResolvedValue({ job: failed });
    await create.mutateAsync(scope);
    await connect.mutateAsync('profile');
    expect(toast.warning).toHaveBeenCalledTimes(2);
    expect(toast.warning).toHaveBeenCalledWith('Worker offline');
    expect(args.setPortalJob).toHaveBeenLastCalledWith(failed);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.portalConnections() });
  });
});

it('ties progress, a retry and the sign-in code to the selected job', async () => {
  const m = setup();
  const staged = { ...job, stagedRunId: 's', discoveryReportId: 'r' };
  api.fetchPortalJob.mockResolvedValueOnce(job).mockResolvedValueOnce(staged);
  api.submitPortalOtp.mockResolvedValue(job);
  api.retryPortalJobItem.mockResolvedValue({ job });
  const report = { queryKey: keys.portalDiscoveryReport(job.id) };
  await act(async () => {
    await m.submitPortalOtpMutation.mutateAsync('000000');
    await m.retryPortalJobItemMutation.mutateAsync(item);
    expect(api.submitPortalOtp).toHaveBeenCalledWith(job.id, '000000', provider, category);
    expect(api.retryPortalJobItem).toHaveBeenCalledWith(job.id, item.id, provider, category);
    await m.refreshPortalJobMutation.mutateAsync();
    expect(m.invalidate).not.toHaveBeenCalledWith(report);
    await m.refreshPortalJobMutation.mutateAsync();
    expect(m.invalidate).toHaveBeenCalledWith(report);
    expect(m.args.setPortalJob).toHaveBeenLastCalledWith(staged);
  });
});

it('says when no worker started for a retried policy', async () => {
  const m = setup();
  api.retryPortalJobItem.mockResolvedValue({ job: { ...job, actionsDispatchError: 'Bad token' } });
  await act(async () => {
    await m.retryPortalJobItemMutation.mutateAsync(item);
  });
  expect(toast.warning).toHaveBeenCalledWith('Bad token');
  expect(toast.success).not.toHaveBeenCalled();
});

it('saves explicit and default columns, applies selector edits and refreshes the selected profile', async () => {
  const m = setup();
  await act(async () => {
    await m.downloadTemplateMutation.mutateAsync();
    expect(api.downloadIntegrationTemplate).toHaveBeenCalledWith(provider, category);
    await m.saveConfigMutation.mutateAsync();
    expect(api.saveIntegrationConfig).toHaveBeenCalledWith(provider, category, {
      settings: m.args.configSettings,
      fieldMapping: { Ref: 'policy', Premium: 'premium' },
      fieldBindings: [
        expect.objectContaining({ targetFieldId: 'policy', columnName: 'Ref' }),
        expect.objectContaining({ targetFieldId: 'premium', columnName: 'Premium' }),
      ],
    });
    await m.applyPortalFlowMutation.mutateAsync(patch);
    expect(api.savePortalFlow).toHaveBeenCalledWith(provider, category, {
      ...flow,
      needsDiscovery: false,
    });
    await m.applyPortalFlowMutation.mutateAsync({ ...patch, policyRowSelector: '.new' });
    expect(api.savePortalFlow).toHaveBeenLastCalledWith(provider, category, {
      ...flow,
      extraction: { ...patch, policyRowSelector: '.new' },
      needsDiscovery: false,
    });
    await m.savePortalFlowMutation.mutateAsync(flow);
    await m.resetPortalFlowMutation.mutateAsync();
    expect(api.resetPortalFlow).toHaveBeenCalledWith(provider, category);
    await m.savePortalCredentialsMutation.mutateAsync(credentials);
    expect(m.invalidate).toHaveBeenCalledWith({
      queryKey: keys.portalCredentialStatus(provider, category + ':profile'),
    });
  });
});

it('rejects incomplete selections before any upload, publication or portal request', async () => {
  const m = setup({ selectedProviderId: null, visiblePortalJobForSelection: null });
  const parent = setup({ selectedCategoryId: 'investments' });
  await act(async () => {
    const failures = await Promise.allSettled([
      m.processFileMutation.mutateAsync({ mode: 'preview' }),
      m.publishRunMutation.mutateAsync(),
      m.saveConfigMutation.mutateAsync(),
      m.startConnectionTestMutation.mutateAsync('test'),
      m.downloadTemplateMutation.mutateAsync(),
      m.createPortalJobMutation.mutateAsync(scope),
      parent.createPortalJobMutation.mutateAsync(scope),
      m.refreshPortalJobMutation.mutateAsync(),
      m.retryPortalJobItemMutation.mutateAsync(item),
      m.submitPortalOtpMutation.mutateAsync('000000'),
      m.applyPortalFlowMutation.mutateAsync(patch),
      m.resetPortalFlowMutation.mutateAsync(),
      m.savePortalFlowMutation.mutateAsync(flow),
      m.savePortalCredentialsMutation.mutateAsync(credentials),
    ]);
    expect(failures.every((result) => result.status === 'rejected')).toBe(true);
    expect(toast.error).toHaveBeenCalledTimes(failures.length);
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('specific product subcategories'),
    );
    for (const method of Object.values(api)) expect(method).not.toHaveBeenCalled();
  });
});

it('keeps the upload for retry when the provider rejects a commit', async () => {
  const m = setup();
  api.uploadIntegrationFile.mockRejectedValue(new Error('Duplicate policy'));
  await act(async () => {
    await expect(m.processFileMutation.mutateAsync({ mode: 'commit' })).rejects.toThrow(
      'Duplicate policy',
    );
  });
  expect(toast.error).toHaveBeenCalledWith('Duplicate policy');
  expect(m.args.setRawFile).not.toHaveBeenCalled();
  expect(m.args.setStagedRun).not.toHaveBeenCalled();
  expect(m.invalidate).not.toHaveBeenCalled();
});

it('reads the saved mapping again, also when another product was opened before the answer', async () => {
  const { args, invalidate, rerender, saveConfigMutation } = setup();
  let answer = () => {};
  api.saveIntegrationConfig.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
  await act(async () => saveConfigMutation.mutate());
  rerender({ ...args, selectedCategoryId: 'investments' });
  await act(async () => answer());
  expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.config(provider, category) });
  expect(invalidate).not.toHaveBeenCalledWith({ queryKey: keys.config(provider, 'investments') });
});
