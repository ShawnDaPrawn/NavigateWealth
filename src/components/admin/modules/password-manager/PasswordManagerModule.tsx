/**
 * Agent Hub (once the Password Manager) — where outside AI agents connect,
 * what they may reach, and the skills they and staff follow. Super admins only.
 *
 *   Agents     — connect Claude, ChatGPT or another MCP client
 *   Skills     — one list: procedures (staff, Vasco and chosen agents) and
 *                sign-in skills (how an agent works with one system's logins)
 *   Logins     — saved sign-ins, grouped by service (Navigate Wealth first)
 *   Tools      — what agents can do here, and who has each tool switched on
 *   Activity   — password requests waiting for you, and everything that happened
 *
 * One login (?login=<id>), one sign-in skill (?skill=new|<id>), one
 * procedure (?procedure=new|<id>) and one sign-in skill or procedure an
 * agent suggested (?suggestion=<id>, ?procedureSuggestion=<id>) open as pages
 * of their own: the module header and tabs
 * step aside while they are open.
 */
import { Tabs, TabsContent } from '../../../ui/tabs';
import {
  NavTabsList,
  NavTabsTrigger,
  PageHeader,
  useBreadcrumbTrail,
  useUrlState,
} from '../../layout/page';
import {
  useApprovals,
  useLogins,
  useProcedure,
  useProcedureSuggestions,
  useSkills,
  useSuggestions,
} from './hooks';
import { LoginsTab } from './LoginsTab';
import { LoginPage } from './LoginPage';
import { SkillsTab } from './SkillsTab';
import { SkillEditor, SuggestionReview } from './SkillEditor';
import { AgentsTab } from './AgentsTab';
import { ToolsTab } from './ToolsTab';
import { ActivityTab } from './ActivityTab';
import { ProcedurePage } from './ProcedurePage';
import { ProcedureSuggestionReview } from './ProcedureSuggestionReview';

import { DEFAULT_TAB, useModulePages, type Tab } from './pages';

const TABS = [
  { id: 'agents', label: 'Agents', description: 'Connect Claude, ChatGPT and other agents' },
  { id: 'skills', label: 'Skills', description: 'Procedures and sign-in skills, in one list' },
  { id: 'logins', label: 'Logins', description: 'Saved sign-ins, grouped by service' },
  { id: 'tools', label: 'Tools', description: 'What agents can do here, and who has it' },
  { id: 'activity', label: 'Activity', description: 'Requests waiting for you, and the log' },
] as const satisfies readonly { id: Tab; label: string; description: string }[];
const TAB_IDS = TABS.map((t) => t.id) as readonly Tab[];

export function PasswordManagerModule() {
  const [tab, setTab] = useUrlState<Tab>('tab', DEFAULT_TAB, TAB_IDS);
  const pages = useModulePages();
  const { data: approvals } = useApprovals();
  const { data: logins } = useLogins();
  const { data: skills } = useSkills();
  const { data: suggestions } = useSuggestions();
  const { data: procedureSuggestions } = useProcedureSuggestions();
  const { data: procedure } = useProcedure(pages.procedureId);

  const tabLabel = TABS.find((t) => t.id === tab)?.label ?? '';
  const login = pages.loginId ? logins?.find((l) => l.id === pages.loginId) : undefined;
  const skill =
    pages.skillId && pages.skillId !== 'new'
      ? skills?.find((s) => s.id === pages.skillId)
      : undefined;
  const pageOpen = Boolean(
    pages.loginId ||
    pages.skillId ||
    pages.procedureId ||
    pages.suggestionId ||
    pages.procedureSuggestionId,
  );
  const counts: Partial<Record<Tab, number>> = {
    skills: (suggestions?.items.length ?? 0) + (procedureSuggestions?.items.length ?? 0),
    activity: approvals?.length ?? 0,
  };

  useBreadcrumbTrail(
    pages.suggestionId || pages.procedureSuggestionId
      ? [
          { label: 'Skills', onClick: pages.close },
          { label: pages.suggestionId ? 'Suggested skill' : 'Suggested procedure' },
        ]
      : pages.procedureId
        ? [
            { label: 'Skills', onClick: pages.close },
            {
              label:
                pages.procedureId === 'new' ? 'New procedure' : (procedure?.title ?? 'Procedure'),
            },
          ]
        : pages.skillId
          ? [
              { label: tabLabel, onClick: pages.close },
              { label: pages.skillId === 'new' ? 'New sign-in skill' : (skill?.name ?? 'Skill') },
            ]
          : pages.loginId
            ? [{ label: 'Logins', onClick: pages.close }, { label: login?.name ?? 'Login' }]
            : [{ label: tabLabel }],
  );

  return (
    <div className="min-h-screen pb-10">
      <div className="ds-page">
        {!pageOpen && (
          <PageHeader
            title="Agent Hub"
            description="Connect outside AI agents, choose what each one may do, and keep the skills they follow."
          />
        )}

        {pages.suggestionId ? (
          <SuggestionReview
            key={pages.suggestionId}
            id={pages.suggestionId}
            onClose={pages.close}
          />
        ) : pages.procedureSuggestionId ? (
          <ProcedureSuggestionReview
            key={pages.procedureSuggestionId}
            id={pages.procedureSuggestionId}
            onClose={pages.close}
          />
        ) : pages.procedureId ? (
          <ProcedurePage key={pages.procedureId} id={pages.procedureId} onClose={pages.close} />
        ) : pages.skillId ? (
          <SkillEditor
            key={pages.skillId}
            skillId={pages.skillId}
            presetServiceId={pages.skillService}
            presetLoginId={pages.skillLogin}
            onClose={pages.close}
          />
        ) : pages.loginId ? (
          <LoginPage
            key={pages.loginId}
            loginId={pages.loginId}
            onClose={pages.close}
            onOpenSkill={pages.openSkill}
          />
        ) : (
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="gap-6">
            <NavTabsList aria-label="Agent Hub sections">
              {TABS.map((t) => (
                <NavTabsTrigger
                  key={t.id}
                  value={t.id}
                  title={t.description}
                  count={counts[t.id] || undefined}
                >
                  {t.label}
                </NavTabsTrigger>
              ))}
            </NavTabsList>
            <TabsContent value="agents">
              <AgentsTab />
            </TabsContent>
            <TabsContent value="skills">
              <SkillsTab
                onOpenSkill={pages.openSkill}
                onOpenProcedure={pages.openProcedure}
                onOpenSuggestion={pages.openSuggestion}
              />
            </TabsContent>
            <TabsContent value="logins">
              <LoginsTab onOpenLogin={pages.openLogin} onOpenSkill={pages.openSkill} />
            </TabsContent>
            <TabsContent value="tools">
              <ToolsTab />
            </TabsContent>
            <TabsContent value="activity">
              <ActivityTab />
            </TabsContent>
          </Tabs>
        )}
      </div>
    </div>
  );
}
