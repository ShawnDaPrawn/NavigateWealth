/**
 * Advice Engine: Ask Vasco, the Records of Advice, and for a super admin the
 * contracts the records follow.
 *
 * @module advice-engine
 */

import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../../auth/AuthContext';
import { Tabs, TabsContent } from '../../../ui/tabs';
import {
  NavTabsList,
  NavTabsTrigger,
  PageHeader,
  useBreadcrumbTrail,
  useUrlState,
} from '../../layout/page';
import { AskAIInterface } from './components/AskAIInterface';
import { useOpenContract, useOpenRecord } from './records/useOpenRecord';

// Only loaded once their tab is opened.
const RecordsTab = React.lazy(() =>
  import('./records/RecordsTab').then((m) => ({ default: m.RecordsTab })),
);
const ContractsTab = React.lazy(() =>
  import('./records/ContractsTab').then((m) => ({ default: m.ContractsTab })),
);

const TABS = ['ask-vasco', 'records', 'roa-contracts'] as const;
type Tab = (typeof TABS)[number];

const LABELS: Record<Tab, string> = {
  'ask-vasco': 'Ask Vasco',
  records: 'Records of Advice',
  'roa-contracts': 'RoA contracts',
};

function TabFallback() {
  return (
    <div className="flex items-center justify-center py-16" role="status" aria-label="Loading">
      <Loader2 className="h-6 w-6 animate-spin text-nw-violet" aria-hidden="true" />
    </div>
  );
}

/** Names the tab in the top bar. Records of Advice name themselves. */
function TabTrail({ tab, children }: { tab: Tab; children: React.ReactNode }) {
  useBreadcrumbTrail([{ label: LABELS[tab] }]);
  return children;
}

export function AdviceEngineModule() {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin' || user?.role === 'super-admin';
  const tabs = isSuperAdmin ? TABS : TABS.slice(0, 2);
  const [tab, setTab] = useUrlState<Tab>('tab', 'ask-vasco', tabs, {
    clears: ['record', 'contract'],
  });
  const openRecord = useOpenRecord();
  const openContract = useOpenContract();

  // A record, or a contract, is a page of its own: it has the whole width, without the tabs.
  if (tab === 'records' && openRecord) {
    return (
      <Suspense fallback={<TabFallback />}>
        <RecordsTab />
      </Suspense>
    );
  }

  if (tab === 'roa-contracts' && openContract) {
    return (
      <Suspense fallback={<TabFallback />}>
        <ContractsTab />
      </Suspense>
    );
  }

  return (
    <div className="ds-page">
      <PageHeader
        title="Advice Engine"
        description="Ask Vasco about a client, and write Records of Advice."
      />
      <Tabs value={tab} onValueChange={(next) => setTab(next as Tab)} className="gap-5">
        <NavTabsList aria-label="Advice Engine">
          {tabs.map((id) => (
            <NavTabsTrigger key={id} value={id}>
              {LABELS[id]}
            </NavTabsTrigger>
          ))}
        </NavTabsList>
        <TabsContent value="ask-vasco">
          <TabTrail tab="ask-vasco">
            <AskAIInterface />
          </TabTrail>
        </TabsContent>
        <TabsContent value="records">
          <Suspense fallback={<TabFallback />}>
            <RecordsTab />
          </Suspense>
        </TabsContent>
        {isSuperAdmin && (
          <TabsContent value="roa-contracts">
            <Suspense fallback={<TabFallback />}>
              <ContractsTab />
            </Suspense>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
