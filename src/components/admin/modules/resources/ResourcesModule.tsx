/**
 * Resources: tools, calculators, data keys and corporate identity.
 *
 * Forms and legal documents moved to the Compliance module (2026-11). Links
 * that still point at them here are sent on to their new home.
 */

import React, { useCallback, useEffect, Suspense } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Tabs, TabsContent } from '../../../ui/tabs';
import { Loader2 } from 'lucide-react';
import { PageHeader, NavTabsList, NavTabsTrigger } from '../../layout/page';
import { movedResourcesLink } from './movedLinks';

// Each tab loads when it is opened.
const CalculatorsManager = React.lazy(() =>
  import('./calculators/CalculatorsManager').then((m) => ({ default: m.CalculatorsManager })),
);
const UniversalKeyManager = React.lazy(() =>
  import('./UniversalKeyManager').then((m) => ({ default: m.UniversalKeyManager })),
);
const ToolsTab = React.lazy(() =>
  import('./tools/ToolsTab').then((m) => ({ default: m.ToolsTab })),
);
const CorporateIdentityTab = React.lazy(() =>
  import('./components/CorporateIdentityTab').then((m) => ({ default: m.CorporateIdentityTab })),
);

function LazyFallback() {
  return (
    <div className="flex items-center justify-center py-12">
      <Loader2 className="h-6 w-6 animate-spin text-purple-600" />
    </div>
  );
}

const TABS = ['tools', 'calculators', 'keys', 'brand'] as const;
type ResourcesTab = (typeof TABS)[number];

export function ResourcesModule() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const formTemplatesClientId = searchParams.get('formTemplatesClientId') ?? undefined;
  const formTemplateId = searchParams.get('formTemplateId') ?? undefined;
  const requested = searchParams.get('resourcesTab');
  const resourcesTab: ResourcesTab = TABS.includes(requested as ResourcesTab)
    ? (requested as ResourcesTab)
    : 'tools';

  const moved = movedResourcesLink(searchParams);
  useEffect(() => {
    if (moved) navigate(moved, { replace: true });
  }, [moved, navigate]);

  const handleResourcesTabChange = useCallback(
    (value: string) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value === 'tools') {
            next.delete('resourcesTab');
          } else {
            next.set('resourcesTab', value);
          }
          // Pages opened inside a tab (a tool, a calculator) belong to that
          // tab; leaving the tab closes them.
          for (const key of ['tool', 'calculator', 'keys', 'brandSection']) {
            next.delete(key);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  if (moved) return <LazyFallback />;

  return (
    <div className="ds-page">
      <PageHeader
        title="Resources"
        description="Tools, calculators, data keys and corporate identity. Forms and legal documents are in Compliance."
      />

      <Tabs value={resourcesTab} onValueChange={handleResourcesTabChange} className="gap-5">
        <NavTabsList aria-label="Resources">
          <NavTabsTrigger value="tools">Tools</NavTabsTrigger>
          <NavTabsTrigger value="calculators">Calculators</NavTabsTrigger>
          <NavTabsTrigger value="keys">Key manager</NavTabsTrigger>
          <NavTabsTrigger value="brand">Corporate identity</NavTabsTrigger>
        </NavTabsList>

        {/* Tools Tab */}
        <TabsContent value="tools">
          <Suspense fallback={<LazyFallback />}>
            <ToolsTab
              formTemplatesClientId={formTemplatesClientId}
              formTemplateId={formTemplateId}
            />
          </Suspense>
        </TabsContent>

        {/* Calculators Tab */}
        <TabsContent value="calculators">
          <Suspense fallback={<LazyFallback />}>
            <CalculatorsManager />
          </Suspense>
        </TabsContent>

        {/* Key Manager Tab */}
        <TabsContent value="keys">
          <Suspense fallback={<LazyFallback />}>
            <UniversalKeyManager />
          </Suspense>
        </TabsContent>

        {/* Corporate Identity Tab */}
        <TabsContent value="brand">
          <Suspense fallback={<LazyFallback />}>
            <CorporateIdentityTab />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  );
}
