import { expect, vi, it } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import { PrefillDomainPicker } from '../PrefillDomainPicker';
import { PrefillBanner } from '../PrefillBanner';
import { PrefillHistoryPanel } from '../PrefillHistoryPanel';
import { FillExternalFormButton } from '../FillExternalFormButton';
import { FNACard } from '../../fna/components/FNACard';
import { PublishFNADialog } from '../../fna/PublishFNADialog';
import type { FNAConfig } from '../../fna/types';

const service = vi.hoisted(() => ({ resolveFormPrefill: vi.fn(), fetchPrefillAudit: vi.fn() }));
vi.mock('@/services/form-prefill-api', () => service);
it('keeps a complex client id intact in profile and template links', () => {
  const clientId = 'client/32&mode=any';
  render(
    <MemoryRouter>
      <PrefillBanner clientId={clientId} missingProfileHints={['Age', 'Salary']} />
      <FillExternalFormButton clientId={clientId} />
    </MemoryRouter>,
  );
  expect(screen.getByText(/Age, Salary/)).toBeTruthy();
  const link = (name: string) =>
    new URL((screen.getByRole('link', { name }) as HTMLAnchorElement).href).searchParams;
  expect(link('Edit client profile').get('clientId')).toBe(clientId);
  expect(link('Fill external form').get('formTemplatesClientId')).toBe(clientId);
});
it('previews risk matches using both policies and client keys', async () => {
  service.resolveFormPrefill.mockResolvedValue({
    matches: [],
    unmatchedFormFields: ['age'],
    resolverVersion: '2',
  });
  render(
    <MemoryRouter>
      <PrefillDomainPicker clientId="client1" />
    </MemoryRouter>,
  );
  fireEvent.keyDown(screen.getByRole('button', { name: 'Prefill FNA data' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Risk Planning FNA' }));
  expect(await screen.findByText('Prefill from client record')).toBeTruthy();
  expect(service.resolveFormPrefill).toHaveBeenCalledWith({
    clientId: 'client1',
    formId: 'risk-fna-step1',
    currentFormValues: {},
    options: { includePolicies: true, includeClientKeys: true },
  });
});
it('refreshes an unavailable history with the applied field count and resolver version', async () => {
  service.fetchPrefillAudit
    .mockRejectedValueOnce(new Error('Temporarily unavailable'))
    .mockResolvedValueOnce([
      { formId: 'medical-fna-step1', appliedFields: ['age', 'income'], resolverVersion: '2' },
    ]);
  render(<PrefillHistoryPanel clientId="client2" />);
  await screen.findByText('Temporarily unavailable');
  fireEvent.click(screen.getByRole('button'));
  expect(await screen.findByText('2 applied · v2')).toBeTruthy();
  expect(service.fetchPrefillAudit).toHaveBeenLastCalledWith('client2');
  expect(screen.queryByText('Temporarily unavailable')).toBeNull();
});

it.each(['draft', 'published'] as const)(
  'offers and confirms the correct visibility change for a %s analysis',
  async (status) => {
    const name = status === 'draft' ? 'Publish to Client' : 'Unpublish';
    const onPublish = vi.fn(),
      onOpenChange = vi.fn(),
      onPublishSuccess = vi.fn(),
      publishFunction = vi.fn(),
      unpublishFunction = vi.fn();
    const fna = {
      id: 'plan3',
      status,
      createdAt: '2026-05-08',
      updatedAt: '2026-05-08',
      version: 1,
    };
    const config = { type: 'risk', name: 'Risk Planning FNA' } as FNAConfig;
    const card = render(
      <FNACard
        fna={fna}
        config={config}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onPublish={onPublish}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name }));
    expect(onPublish).toHaveBeenCalledOnce();
    card.unmount();
    render(
      <PublishFNADialog
        open
        fnaData={fna}
        currentStatus={status}
        fnaType="risk"
        fnaTypeName={config.name}
        {...{ publishFunction, unpublishFunction, onPublishSuccess, onOpenChange }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onPublishSuccess).toHaveBeenCalledOnce();
    expect(status === 'draft' ? publishFunction : unpublishFunction).toHaveBeenCalledWith('plan3');
    expect(status === 'draft' ? unpublishFunction : publishFunction).not.toHaveBeenCalled();
  },
);
