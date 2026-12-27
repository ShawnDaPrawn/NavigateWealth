import { expect, vi, it } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import { PrefillBanner } from '../PrefillBanner';
import { FNACard } from '../../fna/components/FNACard';
import { PublishFNADialog } from '../../fna/PublishFNADialog';
import type { FNAConfig } from '../../fna/types';

it('keeps a complex client id intact in the profile link', () => {
  const clientId = 'client/32&mode=any';
  render(
    <MemoryRouter>
      <PrefillBanner clientId={clientId} missingProfileHints={['Age', 'Salary']} />
    </MemoryRouter>,
  );
  expect(screen.getByText(/Age, Salary/)).toBeTruthy();
  const link = screen.getByRole('link', { name: 'Edit client profile' }) as HTMLAnchorElement;
  expect(new URL(link.href).searchParams.get('clientId')).toBe(clientId);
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
