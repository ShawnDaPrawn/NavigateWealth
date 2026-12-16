import React, { Suspense, useEffect } from 'react';
import { Tabs, TabsContent } from '../../../ui/tabs';
import { BookOpen, ChevronLeft, Loader2 } from 'lucide-react';
import { ProviderManagementTab } from './ProviderManagementTab';
import { ProductManagementTab } from './ProductManagementTab';
import { openStructureId } from './productStructures';
import { openProviderId } from './providerPage';
import { IntegrationsTab } from './IntegrationsTab';
import { InboxTab } from './inbox/InboxTab';
import { openRunId } from './inbox/inboxModel';
import { useInboxWaitingCount } from './inbox/useInbox';
import { UniversalKeyManager } from '../resources';
import { PageHeader, NavTabsList, NavTabsTrigger, NoAccess, useUrlState } from '../../layout/page';
import { useCurrentUserPermissions } from '../personnel';
import { useSearchParams } from 'react-router';
import { moduleSearchParams } from '../../layout/moduleSearchParams';
import { ProductManagementSkeleton } from './components/ProductManagementSkeleton';

// The fund library is read rarely next to the other tabs, so it loads on open.
const FundLibraryTab = React.lazy(() =>
  import('./fund-library/FundLibraryTab').then((m) => ({ default: m.FundLibraryTab })),
);

const PRODUCT_TABS = ['inbox', 'providers', 'products', 'funds', 'keys', 'integrations'] as const;

const tabFallback = (
  <div className="flex items-center justify-center py-16">
    <Loader2 className="h-8 w-8 animate-spin text-purple-600" />
  </div>
);

export function ProductManagementModule() {
  const { can, isLoading } = useCurrentUserPermissions();
  // The open tab is in the address (?tab=keys).
  const [activeTab, setActiveTab] = useUrlState('tab', 'providers', PRODUCT_TABS, {
    clears: ['view', 'run'],
  });
  // An open integration, provider or product structure is a page of its own: it
  // replaces the module header and tabs with its own header and back link.
  // So is the key dictionary, reached from its link beside the tabs.
  const [searchParams, setSearchParams] = useSearchParams();
  // Document AI's two views moved (design PM-Map): an old link opens where each went.
  const oldDocAi =
    searchParams.get('tab') === 'document-ai' ? searchParams.get('docai') || 'extraction' : null;
  useEffect(() => {
    if (!oldDocAi) return;
    if (oldDocAi === 'renewals') {
      const tasks = moduleSearchParams('tasks');
      tasks.set('tab', 'renewals');
      setSearchParams(tasks, { replace: true });
      return;
    }
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('tab', 'inbox');
        next.set('view', 'accuracy');
        next.delete('docai');
        return next;
      },
      { replace: true },
    );
  }, [oldDocAi, setSearchParams]);
  const pageOpen =
    (activeTab === 'inbox' && !!openRunId(searchParams)) ||
    (activeTab === 'integrations' && !!searchParams.get('integration')) ||
    (activeTab === 'products' && !!openStructureId(searchParams)) ||
    (activeTab === 'providers' && !!openProviderId(searchParams)) ||
    activeTab === 'keys';

  const canAccess = can('product-management');
  const waitingCount = useInboxWaitingCount(canAccess);

  if (isLoading) {
    return <ProductManagementSkeleton />;
  }

  if (!canAccess) {
    return (
      <div className="ds-page">
        <PageHeader
          title="Product Management"
          description="Product providers, product data structures and external data integrations."
        />
        <NoAccess what="Product Management" />
      </div>
    );
  }

  return (
    <div className="ds-page">
      {!pageOpen && (
        <PageHeader
          title="Product Management"
          description="Product providers, product data structures and external data integrations."
        />
      )}

      {/* Main Navigation */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as (typeof PRODUCT_TABS)[number])}
        className="gap-5"
      >
        <div className="flex items-end gap-2 border-b border-nw-line" hidden={pageOpen}>
          <NavTabsList aria-label="Product Management" className="min-w-0 flex-1 border-b-0">
            <NavTabsTrigger value="inbox" count={waitingCount || undefined}>
              Inbox
            </NavTabsTrigger>
            <NavTabsTrigger value="providers">Providers</NavTabsTrigger>
            <NavTabsTrigger value="products">Products</NavTabsTrigger>
            <NavTabsTrigger value="funds">Fund library</NavTabsTrigger>
            <NavTabsTrigger value="integrations">Integrations</NavTabsTrigger>
          </NavTabsList>
          {/* The key dictionary is reference, not a daily task: a link, not a tab. */}
          <button
            type="button"
            onClick={() => setActiveTab('keys')}
            className="mb-2 inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-1 text-[13px] font-medium text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            Key dictionary
          </button>
        </div>

        <TabsContent value="inbox" className="m-0 focus-visible:outline-none">
          <InboxTab />
        </TabsContent>

        <TabsContent value="providers" className="m-0 focus-visible:outline-none">
          <ProviderManagementTab />
        </TabsContent>

        <TabsContent value="products" className="m-0 focus-visible:outline-none">
          <ProductManagementTab />
        </TabsContent>

        <TabsContent value="funds" className="m-0 focus-visible:outline-none">
          <Suspense fallback={tabFallback}>
            <FundLibraryTab />
          </Suspense>
        </TabsContent>

        <TabsContent value="keys" className="m-0 flex flex-col gap-4 focus-visible:outline-none">
          <button
            type="button"
            onClick={() => setActiveTab('products')}
            className="inline-flex w-fit items-center gap-1 rounded text-sm text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Products
          </button>
          <PageHeader
            title="Key dictionary"
            description="The client facts a product field can fill, and the keys that name them."
          />
          <UniversalKeyManager trailLabel="Key dictionary" />
        </TabsContent>

        <TabsContent value="integrations" className="m-0 focus-visible:outline-none">
          <IntegrationsTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
