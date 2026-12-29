import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';

import {
  Provider,
  SaveProviderRequest,
  getPortalAutomationCategoryOptions,
  getProductCategoryLabel,
  type ProductCategoryId,
} from './types';
import { useProviders } from './hooks/useProviders';
import { DsButton, ErrorState, useBreadcrumbTrail } from '../../layout/page';
import { ProviderList } from './components/ProviderList';
import { ProviderFormDialog } from './components/ProviderFormDialog';
import { ProviderDeleteDialog } from './components/ProviderDeleteDialog';
import { ProviderPage } from './components/ProviderPage';
import { openProviderId } from './providerPage';
import { productManagementApi } from './api';
import { integrationsKeys } from '../../../../utils/queryKeys';
import { useInboxList } from './inbox/useInbox';

/**
 * Providers: the list, and one provider on a page of its own when one is open
 * (`?tab=providers&provider=…`, design PM-Provider).
 */
export function ProviderManagementTab() {
  const {
    providers,
    isLoading,
    error,
    fetchProviders,
    addProvider,
    updateProvider,
    deleteProvider,
  } = useProviders();
  const [searchParams, setSearchParams] = useSearchParams();
  // The list's sign-in and Inbox columns (PM-Providers): what the Integrations
  // tab's connections list showed, on the list that replaced it.
  const connections = useQuery({
    queryKey: integrationsKeys.portalConnections(),
    queryFn: () => productManagementApi.fetchPortalConnections(),
  });
  const signIn = useMemo(
    () =>
      connections.data
        ? Object.fromEntries(connections.data.map((entry) => [entry.providerId, entry.state]))
        : null,
    [connections.data],
  );
  const { waitingByProvider } = useInboxList('waiting');
  const openId = openProviderId(searchParams);
  const openProvider = openId ? providers.find((p) => p.id === openId) : undefined;
  const setOpen = (id: string | null) =>
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (id) params.set('provider', id);
      else params.delete('provider');
      return params;
    });
  useBreadcrumbTrail(
    openProvider
      ? [{ label: 'Providers', onClick: () => setOpen(null) }, { label: openProvider.name }]
      : [{ label: 'Providers' }],
  );
  // A link to a provider that no longer exists falls back to the list.
  const missing = !isLoading && !error && !!openId && !openProvider;
  useEffect(() => {
    if (!missing) return;
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      params.delete('provider');
      return params;
    });
  }, [missing, setSearchParams]);

  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<Provider | null>(null);
  const [providerToDelete, setProviderToDelete] = useState<Provider | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const filteredProviders = providers.filter(
    (p) =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.description || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      getPortalAutomationCategoryOptions(p.categoryIds).some((categoryId) =>
        getProductCategoryLabel(categoryId).toLowerCase().includes(searchQuery.toLowerCase()),
      ),
  );

  // The dialog starts over with each new object, so it gets one per provider.
  const editedDetails = useMemo(
    () =>
      editingProvider
        ? {
            name: editingProvider.name,
            description: editingProvider.description || '',
            categoryIds: editingProvider.categoryIds as unknown as ProductCategoryId[],
            logo: editingProvider.logo || '',
          }
        : undefined,
    [editingProvider],
  );

  const handleOpenModal = (provider?: Provider) => {
    if (provider) {
      setEditingProvider(provider);
    } else {
      setEditingProvider(null);
    }
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingProvider(null);
  };

  const handleSave = async (data: SaveProviderRequest) => {
    setIsSaving(true);
    try {
      if (editingProvider) {
        await updateProvider(editingProvider.id, data);
      } else {
        await addProvider(data);
      }
      handleCloseModal();
    } catch (_error) {
      // Error is handled in hook
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteClick = (provider: Provider) => {
    setProviderToDelete(provider);
  };

  const handleCancelDelete = () => {
    setProviderToDelete(null);
  };

  const handleConfirmDelete = async () => {
    if (!providerToDelete) return;

    setIsDeleting(true);
    try {
      await deleteProvider(providerToDelete.id);
      if (providerToDelete.id === openId) setOpen(null);
      setProviderToDelete(null);
    } catch (_error) {
      // Error is handled in hook (toast)
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {openProvider ? (
        <ProviderPage
          key={openProvider.id}
          provider={openProvider}
          onBack={() => setOpen(null)}
          onEdit={handleOpenModal}
        />
      ) : error ? (
        <ErrorState
          title="Unable to load providers"
          onRetry={() => void fetchProviders()}
          details={(error as Error).message}
        />
      ) : !isLoading && providers.length === 0 ? (
        <ProviderList
          providers={[]}
          isLoading={false}
          onEdit={handleOpenModal}
          onAdd={() => handleOpenModal()}
        />
      ) : (
        <section className="ds-card overflow-hidden">
          {/* PM-Providers: search, count and Add provider sit in the card's toolbar */}
          <div className="ds-toolbar">
            <input
              className="ds-input"
              placeholder="Search providers…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search providers"
            />
            <span className="grow" />
            <span className="ds-meta tabular-nums">
              {isLoading
                ? 'Providers'
                : `${providers.length} ${providers.length === 1 ? 'provider' : 'providers'}`}
            </span>
            <DsButton size="sm" variant="primary" onClick={() => handleOpenModal()}>
              Add provider
            </DsButton>
          </div>
          <ProviderList
            providers={filteredProviders}
            isLoading={isLoading}
            onOpen={(provider) => setOpen(provider.id)}
            onEdit={handleOpenModal}
            onDelete={handleDeleteClick}
            isFiltered={searchQuery.trim().length > 0}
            onAdd={() => handleOpenModal()}
            signIn={signIn}
            waiting={waitingByProvider}
          />
        </section>
      )}

      <ProviderFormDialog
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        initialData={editedDetails}
        onSave={handleSave}
        isSaving={isSaving}
        onDelete={
          editingProvider
            ? () => {
                const provider = editingProvider;
                handleCloseModal();
                handleDeleteClick(provider);
              }
            : undefined
        }
      />

      <ProviderDeleteDialog
        isOpen={!!providerToDelete}
        onClose={handleCancelDelete}
        provider={providerToDelete}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
      />
    </div>
  );
}
