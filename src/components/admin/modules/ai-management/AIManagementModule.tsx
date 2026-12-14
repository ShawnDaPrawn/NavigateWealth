/**
 * AI Management Module
 *
 * Control plane for Vasco: one assistant working in three places (the website,
 * the client portal, the team's admin panel). Five tabs, each with one job:
 *
 *   Overview      — where Vasco works, what it reads there, how it is used
 *   Knowledge     — your own material, in the General, Advanced and Team-only
 *                   libraries (Markdown upload, entries, linked pages)
 *   Instructions  — the house tone and rules for each place
 *   Feedback      — ratings people gave to answers
 *   Leads         — visitors who asked to speak to an adviser
 *   Wills         — wills the rules held for an adviser to read and issue
 *
 * Client and practice figures are not managed here: Vasco reads those from
 * the platform itself.
 *
 * The tab is in the address (?tab=knowledge). A knowledge base entry being
 * created or edited is a page of its own (?tab=knowledge&entry=new|<id>): the
 * module header and tabs step aside while it is open. So do they for a held
 * will (?tab=wills&will=<id>).
 *
 * Guidelines: §7, §8.3, §8.4
 */

import { useSearchParams } from 'react-router';
import { Tabs, TabsContent } from '../../../ui/tabs';
import {
  NavTabsList,
  NavTabsTrigger,
  PageHeader,
  useBreadcrumbTrail,
  useUrlState,
} from '../../layout/page';
import { HELD_WILL_PARAM, KB_ENTRY_PARAM, TAB_CONFIG } from './constants';
import { OverviewTab } from './components/OverviewTab';
import { KnowledgeBase } from './components/KnowledgeBase';
import { PromptStudio } from './components/PromptStudio';
import { FeedbackReview } from './components/FeedbackReview';
import { HandoffQueue } from './components/HandoffQueue';
import { HeldWills } from './components/HeldWills';
import { useHandoffs, useHeldWills } from './hooks';
import type { AIManagementTab } from './types';

const AI_TABS = TAB_CONFIG.map((tab) => tab.id) as readonly AIManagementTab[];

export function AIManagementModule() {
  const [activeTab, setActiveTab] = useUrlState<AIManagementTab>('tab', 'overview', AI_TABS);
  const [searchParams, setSearchParams] = useSearchParams();
  // Same query the Overview's "Leads waiting" figure uses, so it is shared.
  const { data: newLeads } = useHandoffs('new');
  const { data: heldWills } = useHeldWills();

  // A knowledge entry form is open: it is the page.
  const entryPageOpen = activeTab === 'knowledge' && searchParams.has(KB_ENTRY_PARAM);
  // A held will is open: it is the page.
  const heldWillId = activeTab === 'wills' ? searchParams.get(HELD_WILL_PARAM) : null;
  const openHeldWill = (id: string | null) =>
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (id) params.set(HELD_WILL_PARAM, id);
      else params.delete(HELD_WILL_PARAM);
      return params;
    });
  const pageOpen = entryPageOpen || heldWillId !== null;

  // The tabs that count what is waiting: new leads, and wills held for an adviser.
  const countFor = (tab: AIManagementTab) => {
    const waiting = tab === 'leads' ? newLeads?.length : tab === 'wills' ? heldWills?.length : 0;
    return waiting ? waiting : undefined;
  };

  // Top-bar breadcrumb: AI Management / <tab> (/ New entry or Edit entry).
  const tabLabel = TAB_CONFIG.find((tab) => tab.id === activeTab)?.label ?? '';
  useBreadcrumbTrail(
    entryPageOpen
      ? [
          {
            label: tabLabel,
            onClick: () =>
              setSearchParams((current) => {
                const params = new URLSearchParams(current);
                params.delete(KB_ENTRY_PARAM);
                return params;
              }),
          },
          { label: searchParams.get(KB_ENTRY_PARAM) === 'new' ? 'New entry' : 'Edit entry' },
        ]
      : heldWillId
        ? [{ label: tabLabel, onClick: () => openHeldWill(null) }, { label: 'Held will' }]
        : [{ label: tabLabel }],
  );

  return (
    <div className="min-h-screen pb-10">
      <div className="ds-page">
        {!pageOpen && (
          <PageHeader
            title="AI Management"
            description="Where Vasco works, the material you give it, and how it should sound."
          />
        )}

        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as AIManagementTab)}
          className="gap-6"
        >
          {!pageOpen && (
            <NavTabsList aria-label="AI Management sections">
              {TAB_CONFIG.map((tab) => (
                <NavTabsTrigger
                  key={tab.id}
                  value={tab.id}
                  title={tab.description}
                  count={countFor(tab.id)}
                >
                  {tab.label}
                </NavTabsTrigger>
              ))}
            </NavTabsList>
          )}

          <TabsContent value="overview">
            <OverviewTab onNavigate={setActiveTab} />
          </TabsContent>
          <TabsContent value="knowledge">
            <KnowledgeBase />
          </TabsContent>
          <TabsContent value="prompts">
            <PromptStudio />
          </TabsContent>
          <TabsContent value="feedback">
            <FeedbackReview />
          </TabsContent>
          <TabsContent value="leads">
            <HandoffQueue />
          </TabsContent>
          <TabsContent value="wills">
            <HeldWills openId={heldWillId} onOpen={openHeldWill} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
