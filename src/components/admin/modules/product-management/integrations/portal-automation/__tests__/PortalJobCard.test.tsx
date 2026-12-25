import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { PortalJobCard } from '../PortalJobCard';
import { usePortalFieldSelectors } from '../usePortalFieldSelectors';
import type {
  IntegrationSyncRun,
  PortalDiscoveryReport,
  PortalJobPolicyItem,
  PortalProviderFlow,
  PortalSyncJob,
} from '../../../types';

const updatedAt = '2026-06-10T08:00:00Z';
const job: PortalSyncJob = {
  id: 'job',
  status: 'running',
  updatedAt,
  createdAt: updatedAt,
  providerId: 'p',
  providerName: 'Sample',
  categoryId: 'risk_planning',
  flowId: 'flow',
  credentialProfileId: 'profile',
};
const defaults = {
  provider: { id: 'p', name: 'Sample', categoryIds: [job.categoryId] },
  selectedCategoryId: job.categoryId,
  jobItems: [],
  isLoadingJobItems: false,
  isLoadingDiscoveryReport: false,
  isSubmittingOtp: false,
  isApplyingFlow: false,
  onRetryItem: vi.fn(),
  onApplyFlow: vi.fn(),
  onOpenUploadTab: vi.fn(),
  onSubmitOtp: vi.fn(),
  fieldSelectors: [],
  updateFieldSelector: vi.fn(),
  buildProviderFallbackFields: () => [],
};
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

it('prevents duplicate SMS submissions and switches to app approval without a code field', () => {
  const waiting = { ...job, status: 'waiting_for_otp' } as const;
  const submit = vi.fn();
  const view = (current: PortalSyncJob) => (
    <PortalJobCard {...defaults} job={current} onSubmitOtp={submit} />
  );
  const { rerender } = render(view(waiting));
  const otp = () => screen.getByPlaceholderText<HTMLInputElement>('Enter OTP');
  fireEvent.change(otp(), { target: { value: '123 ' } });
  expect(button('Submit OTP').disabled).toBe(true);
  fireEvent.change(otp(), { target: { value: '012345' } });
  fireEvent.click(button('Submit OTP'));
  expect(submit).toHaveBeenCalledWith('012345');
  expect(screen.queryByPlaceholderText('Enter OTP')).toBeNull();
  fireEvent.click(button('Enter Different OTP'));
  expect(otp().value).toBe('');
  rerender(view({ ...waiting, currentStep: 'push_approval_pending' }));
  expect(screen.getByText(/Approve the sign-in/)).toBeTruthy();
  expect(screen.queryByPlaceholderText('Enter OTP')).toBeNull();
  expect(submit).toHaveBeenCalledTimes(1);
});

it('links to the captured portal page and shows only the most recent warning', () => {
  const signedUrl = 'https://example.test/capture';
  const current: PortalSyncJob = {
    ...job,
    status: 'failed',
    workerId: 'worker',
    currentStep: 'manual_cloudflare_verification',
    actionsRunUrl: 'https://example.test/logs',
    warnings: ['Old warning', 'Check screen'],
    error: 'Manual check needed',
    liveView: { capturedAt: updatedAt, signedUrl, note: 'Paused' },
  };
  render(<PortalJobCard {...defaults} job={current} variant="latest" />);
  expect(screen.getByRole('img').getAttribute('src')).toBe(signedUrl);
  expect(screen.getByRole('link', { name: 'Open image' }).getAttribute('href')).toBe(signedUrl);
  expect(screen.getByText(/Manual Cloudflare verification is required/)).toBeTruthy();
  expect(screen.getByText('Check screen')).toBeTruthy();
  expect(screen.queryByText('Old warning')).toBeNull();
});

it('counts terminal items, shows mixed document outcomes and retries the failed policy only', () => {
  const attached = {
    id: 'a',
    label: 'PDF',
    status: 'attached',
    fileName: 'ok.pdf',
    updatedAt,
  } as const;
  const failed = {
    ...attached,
    status: 'failed',
    id: 'b',
    error: 'Bad PDF',
    fileName: 'bad.pdf',
  } as const;
  const items = [
    {
      status: 'completed',
      artifactStatuses: [failed, attached],
      documentFileName: 'obsolete.pdf',
      rawData: { Fee: 0, '_NW id': 'private', blank: ' ', Breakdown: { rate: 2 } },
    },
    {
      status: 'failed',
      artifactStatuses: [failed],
      currentStep: 'Download',
      message: 'Try again',
      warning: 'Partial',
      error: 'Report failed',
    },
    { status: 'skipped', documentAttached: true, documentFileName: 'saved.pdf' },
    { status: 'in_progress', artifactStatuses: [{ ...attached, status: 'started' }] },
    { status: 'queued' },
  ].map((item, i) => ({ ...item, id: String(i), policyNumber: 'REF' + i }) as PortalJobPolicyItem);
  const current = {
    ...job,
    documentArtifacts: [{ id: 'a', label: 'Schedule', steps: [] }],
    currentPolicyNumber: 'REF3',
  };
  render(<PortalJobCard {...defaults} job={current} jobItems={items} isLoadingJobItems />);
  expect(screen.getByText('60% processed')).toBeTruthy();
  const row = (i: number) => screen.getByText('REF' + i).closest('tr')?.textContent;
  expect(row(0)).toContain('ok.pdf');
  expect(row(0)).toContain('bad.pdf');
  expect(row(0)).toContain('Bad PDF');
  expect(row(0)).not.toMatch(/_NW id|private|blank|obsolete\.pdf|Retry/);
  expect(row(0)).toContain('Fee: 0');
  expect(row(0)).toContain('{"rate":2}');
  expect(row(1)).toContain('Bad PDF');
  expect(row(2)).toContain('saved.pdf');
  expect(row(4)).toContain('Not attached');
  fireEvent.click(button('Retry'));
  expect(defaults.onRetryItem).toHaveBeenCalledOnce();
  expect(defaults.onRetryItem).toHaveBeenCalledWith(items[1]);
});

it('previews the matching queued policy and counts only unpublished actionable changes', () => {
  const diff = { fieldId: 'fee', fieldName: 'Cost', oldValue: null, newValue: 0 };
  const row = {
    matchStatus: 'matched',
    publishStatus: 'pending',
    policyNumber: 'X',
    diffs: [diff],
  };
  const preview = {
    ...row,
    policyNumber: 'REF',
    matchMethod: 'template_metadata',
    rawData: { Fee: 'Zero' },
  };
  const rows = [
    { ...row, publishStatus: 'published' },
    preview,
    { ...row, diffs: [] },
    { ...row, matchStatus: 'unmatched' },
    { ...row, publishStatus: 'failed' },
    { ...row, publishStatus: 'skipped' },
  ];
  const stagedRun = {
    rows,
    summary: { totalRows: rows.length, publishedRows: 1 },
  } as IntegrationSyncRun;
  render(
    <PortalJobCard
      {...defaults}
      job={{ ...job, stagedRunId: 'run' }}
      stagedRun={stagedRun}
      jobItems={[{ id: '1', status: 'completed', policyNumber: 'REF' } as PortalJobPolicyItem]}
    />,
  );
  expect(screen.getByText(/1 row still need/)).toBeTruthy();
  expect(screen.getByText(/View extracted values for REF/)).toBeTruthy();
  expect(screen.getByText(/Matched via hidden template metadata/)).toBeTruthy();
  expect(screen.getByText('Zero')).toBeTruthy();
  expect(screen.getByText('- -> 0')).toBeTruthy();
  fireEvent.click(button('Open Upload & Sync'));
  expect(defaults.onOpenUploadTab).toHaveBeenCalledOnce();
});

it('keeps the provider default for untouched fields while applying an edited discovery selector', () => {
  const report = {
    mode: 'dry-run',
    urlHost: 'example.test',
    warnings: ['Confirm columns'],
    summary: { extractedRowCount: 0 },
    selectorCandidates: [
      { purpose: 'input', selector: '#query', confidence: 'low', notes: 'Search' },
      { purpose: 'policy_row', selector: '.policy', confidence: 'high', label: 'Row' },
    ],
  } as PortalDiscoveryReport;
  const flow = {
    extraction: {
      fields: [
        { sourceHeader: 'Premium', selector: '.original', labels: ['Cost'], attribute: 'value' },
      ],
    },
  } as PortalProviderFlow;
  const fields = [
    { targetFieldId: 'fee', columnName: 'Premium', portalSelector: '.mapped' },
    { targetFieldId: 'code', columnName: 'Code', required: true },
  ];
  function Review() {
    const selectors = usePortalFieldSelectors(fields, flow);
    return <PortalJobCard {...defaults} {...selectors} job={job} discoveryReport={report} />;
  }
  render(<Review />);
  expect(button('Apply To Flow').disabled).toBe(true);
  expect(screen.queryByText('Use low candidate')).toBeNull();
  fireEvent.click(button('Use high candidate'));
  expect(screen.getByDisplayValue('.policy')).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText('table tbody tr'), { target: { value: ' .rows ' } });
  fireEvent.change(screen.getAllByPlaceholderText('td:nth-child(1)')[1], {
    target: { value: ' .reference ' },
  });
  fireEvent.click(button('Apply To Flow'));
  expect(defaults.onApplyFlow).toHaveBeenCalledWith({
    policyRowSelector: '.rows',
    fields: [
      expect.objectContaining({ selector: '.original', labels: ['Cost'], attribute: 'value' }),
      expect.objectContaining({ targetFieldId: 'code', selector: '.reference', required: true }),
    ],
  });
});
