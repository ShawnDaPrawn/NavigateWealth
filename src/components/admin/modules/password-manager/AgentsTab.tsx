/**
 * AI agents: how to connect Claude, ChatGPT or another MCP client, the agents
 * connected so far, and the sign-in approval a tool sends you here for.
 */
import { useState } from 'react';
import { Bot, MoreHorizontal, Pause, Play, Plus, Unplug } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../ui/dropdown-menu';
import {
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  DsPill,
  DsState,
  ErrorState,
  Notice,
  useConfirm,
} from '../../layout/page';
import { accessLabels, hubSwitches } from '../../../../shared/agent-hub-tools';
import { runsWhere } from '../../../../shared/agent-runs';
import { connectionTools, type VaultConnection } from '../../../../shared/password-manager';
import { VASCO_AGENT_ID, type AgentWorkload } from '../../../../shared/task-agents';
import { clearConsent, consentApi, errorText, pendingConsent, vaultApi } from './api';
import { useAgents, useServices, useVaultMutation } from './hooks';
import { CopyButton, Loading } from './parts';
import { formatDate, formatDateTime } from './format';
import { signInProblem } from './agentSignIn';
import { AgentDialog } from './AgentDialog';
import { AgentRunsDialog } from './AgentRunsDialog';

/**
 * The Agent Hub's own function, not www.navigatewealth.co: the website's edge
 * firewall can drop an assistant's calls. The same as hubResourceUrl in
 * vault-connections.ts (postDeploySmoke.test.ts keeps the two in step).
 */
export const MCP_SERVER_URL = 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/agent-hub/mcp';

export function AgentsTab() {
  const agents = useAgents();
  const services = useServices();
  const [dialog, setDialog] = useState<VaultConnection | 'new' | null>(null);
  const [schedule, setSchedule] = useState<VaultConnection | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const pause = useVaultMutation(vaultApi.pauseAll);
  const setAllPaused = (value: boolean) =>
    pause.mutate(value, { onError: (e) => toast.error(errorText(e)) });
  const edit = useVaultMutation((a: { id: string; status: 'active' | 'paused' }) =>
    vaultApi.editAgent(a.id, { status: a.status }),
  );
  const disconnect = useVaultMutation(vaultApi.disconnectAgent);

  if (agents.isLoading) return <Loading what="agents" />;
  if (agents.error)
    return (
      <ErrorState
        title="Agents did not load"
        description={errorText(agents.error)}
        onRetry={() => void agents.refetch()}
      />
    );

  const list = (agents.data?.items ?? []).filter((a) => a.status !== 'revoked');
  const paused = agents.data?.aiPaused ?? false;
  const work = agents.data?.work ?? null;
  const serviceName = new Map((services.data ?? []).map((s) => [s.id, s.name]));

  return (
    <div className="grid gap-5">
      <ConsentRequest />

      {paused && (
        <Notice
          kind="attention"
          title="All AI access is paused."
          action={
            <Button size="sm" variant="outline" onClick={() => setAllPaused(false)}>
              Resume
            </Button>
          }
        >
          No agent can use any tool until you resume.
        </Notice>
      )}

      <DsCard>
        <DsCardHead title="How to connect an AI agent" />
        <DsCardBody>
          <ol className="grid gap-4 text-sm text-nw-text-2 md:grid-cols-3">
            <li className="grid content-start gap-2">
              <span className="font-semibold text-nw-ink">1. Connect it here</span>
              <span>
                Press <strong>Connect agent</strong> below, choose what it can do, and copy the
                Client ID and secret you get.
              </span>
            </li>
            <li className="grid content-start gap-2">
              <span className="font-semibold text-nw-ink">2. Add the server in your AI tool</span>
              <span>
                In Claude: Settings → Connectors → Add custom connector. In ChatGPT: Settings → Apps
                &amp; Connectors → Create (developer mode). Paste this address and the Client ID and
                secret:
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <code className="rounded border border-nw-line bg-nw-paper px-2 py-1.5 text-xs break-all text-nw-ink">
                  {MCP_SERVER_URL}
                </code>
                <CopyButton value={MCP_SERVER_URL} label="Server address" />
              </span>
              <DsMeta>
                Every agent uses this one address. Agents connected with the older one keep working.
              </DsMeta>
            </li>
            <li className="grid content-start gap-2">
              <span className="font-semibold text-nw-ink">3. Approve the sign-in</span>
              <span>
                Your tool sends you back here once. Approve it, and the agent can start working.
                Then ask it something like “Download October’s statement for broker 1234 from Allan
                Gray”. To have it check its tasks by itself, set up its schedule below.
              </span>
            </li>
          </ol>
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead
          title="Agents"
          actions={
            <>
              {!paused && (
                <Button size="sm" variant="outline" onClick={() => setAllPaused(true)}>
                  <Pause aria-hidden="true" />
                  Pause all
                </Button>
              )}
              <Button size="sm" onClick={() => setDialog('new')}>
                <Plus aria-hidden="true" />
                Connect agent
              </Button>
            </>
          }
        />
        {list.length === 0 && (
          <DsState icon={<Bot />} title="No outside agents connected yet">
            Connect Claude or ChatGPT to let it find logins and follow your skills.
          </DsState>
        )}
        <ul className="divide-y divide-nw-line">
          {list.map((a) => (
            <li key={a.id} className={ROW}>
              <AgentMark />
              <div className={ABOUT}>
                <AgentName
                  name={a.name}
                  problem={a.status === 'paused' ? 'Paused' : signInProblem(a)?.label}
                  open={openTasks(work, a.id)}
                />
                <span className="block text-[13px] text-nw-text-3">
                  {connectionTools[a.tool]} ·{' '}
                  {a.serviceIds
                    ? a.serviceIds.map((id) => serviceName.get(id) ?? 'removed service').join(', ')
                    : 'Every service'}
                </span>
                <Abilities name={a.name} labels={accessLabels(a)} />
                <SignInHelp agent={a} />
                <p className="text-[13px] text-nw-text-2">
                  {a.runs
                    ? 'Runs ' + runsWhere(a.tool) + ': ' + a.runs
                    : 'No schedule: it works only when someone asks it to'}{' '}
                  <button
                    type="button"
                    className="min-h-6 text-[13px] font-medium text-nw-ink underline underline-offset-2"
                    aria-label={(a.runs ? 'Change' : 'Set up') + ' schedule for ' + a.name}
                    onClick={() => setSchedule(a)}
                  >
                    {a.runs ? 'Change' : 'Set up'} schedule
                  </button>
                </p>
                <DsMeta>{lastSeen(a)}</DsMeta>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="ml-12 sm:ml-0"
                onClick={() => setDialog(a)}
              >
                Change
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="ghost" aria-label={'More for ' + a.name}>
                    <MoreHorizontal aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() =>
                      edit.mutate(
                        { id: a.id, status: a.status === 'paused' ? 'active' : 'paused' },
                        { onError: (e) => toast.error(errorText(e)) },
                      )
                    }
                  >
                    {a.status === 'paused' ? (
                      <Play aria-hidden="true" />
                    ) : (
                      <Pause aria-hidden="true" />
                    )}
                    {a.status === 'paused' ? 'Resume' : 'Pause'}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-red-700"
                    onClick={async () => {
                      if (
                        !(await confirm({
                          title: 'Disconnect ' + a.name + '?',
                          description:
                            'It stops working straight away. To use it again you connect it afresh.',
                          confirmLabel: 'Disconnect',
                          destructive: true,
                        }))
                      )
                        return;
                      disconnect.mutate(a.id, {
                        onSuccess: (r) =>
                          toast.success(
                            a.name +
                              ' disconnected' +
                              (r.seen.length
                                ? '. It had received ' +
                                  r.seen.length +
                                  ' passwords; consider changing them.'
                                : ''),
                          ),
                        onError: (e) => toast.error(errorText(e)),
                      });
                    }}
                  >
                    <Unplug aria-hidden="true" />
                    Disconnect
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
          <li className={ROW}>
            <AgentMark />
            <div className={ABOUT}>
              <AgentName
                name="Vasco"
                problem={paused ? 'Paused' : undefined}
                open={openTasks(work, VASCO_AGENT_ID)}
              />
              <span className="block text-[13px] text-nw-text-3">Built in</span>
              <Abilities name="Vasco" labels={['Tasks: drafts only', 'Skills: read']} />
              <p className="text-[13px] text-nw-text-2">
                Runs inside Navigate Wealth: it starts as soon as a card is given to it
              </p>
              {work && <DsMeta>{lastStarted(work[VASCO_AGENT_ID])}</DsMeta>}
            </div>
          </li>
        </ul>
      </DsCard>

      {dialog && (
        <AgentDialog
          agent={dialog === 'new' ? undefined : dialog}
          onClose={() => setDialog(null)}
        />
      )}
      {schedule && <AgentRunsDialog agent={schedule} onClose={() => setSchedule(null)} />}
      {confirmDialog}
    </div>
  );
}

const ROW = 'flex flex-wrap items-center gap-3 px-5 py-3';
const ABOUT = 'min-w-0 flex-1 basis-[calc(100%-3rem)] sm:basis-0';

const AgentMark = () => (
  <span
    className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-nw-violet-50 text-nw-violet"
    aria-hidden="true"
  >
    <Bot className="h-4 w-4" />
  </span>
);

interface AgentNameProps {
  name: string;
  /** Why it can do nothing at the moment. */
  problem: string | undefined;
  open: string;
}

const AgentName = ({ name, problem, open }: AgentNameProps) => (
  <span className="flex flex-wrap items-center gap-2 font-medium text-nw-ink">
    {name}
    {problem && <DsPill tone="warn">{problem}</DsPill>}
    <span className="text-[13px] font-normal text-nw-text-2">{open}</span>
  </span>
);

const Abilities = ({ name, labels }: { name: string; labels: string[] }) => (
  <ul aria-label={'What ' + name + ' can do'} className="my-1.5 flex flex-wrap gap-1.5">
    {labels.map((label) => (
      <li key={label}>
        <DsPill>{label}</DsPill>
      </li>
    ))}
  </ul>
);

const SignInHelp = ({ agent }: { agent: VaultConnection }) => {
  const problem = signInProblem(agent);
  return problem && <p className="mb-1.5 text-[13px] text-nw-ink">{problem.help}</p>;
};

/** The cards it has now: with it in To do, not yet in Review. */
function openTasks(work: AgentWorkload | null, id: string) {
  if (!work) return 'Open tasks did not load';
  const open = work[id]?.open ?? 0;
  return open === 0 ? 'No tasks open' : open === 1 ? '1 task open' : open + ' tasks open';
}

/** Says nothing of a card that was sent back and is not started again yet. */
function lastStarted(vasco: AgentWorkload[string] | undefined) {
  if (!vasco) return 'Has not had a card yet';
  return vasco.startedAt && 'Last started a card ' + formatDateTime(vasco.startedAt);
}

/** When it last looked for work, which shows a schedule that has stopped. */
function lastSeen(a: VaultConnection) {
  const seen = [
    a.lastUsed ? 'Last used ' + formatDateTime(a.lastUsed) : 'Not used yet',
    'connected until ' + formatDate(a.expiresAt),
  ];
  if (hubSwitches.tasks.isOn(a))
    seen.unshift(
      a.tasksCheckedAt
        ? 'Checked its tasks ' + formatDateTime(a.tasksCheckedAt)
        : 'No task check recorded yet',
    );
  return seen.join(' · ');
}

/** The sign-in approval Claude or ChatGPT sends you here for. */
function ConsentRequest() {
  const [request, setRequest] = useState(pendingConsent);
  const [details, setDetails] = useState<{ name: string; redirectUri: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!request) return null;
  const dismiss = () => {
    clearConsent();
    setRequest(null);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Notice
      kind="attention"
      title={details ? details.name + ' wants to sign in.' : 'An AI tool is asking to sign in.'}
      action={
        <span className="flex gap-2">
          {details ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const r = await consentApi.approve(request);
                  clearConsent();
                  window.location.assign(r.redirect);
                })
              }
            >
              Approve
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void run(async () => setDetails(await consentApi.details(request)))}
            >
              Review
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={dismiss}>
            Dismiss
          </Button>
        </span>
      }
    >
      {details
        ? 'Approving lets it use the access you gave it here. You are then sent back to ' +
          new URL(details.redirectUri).hostname +
          '.'
        : 'Review who is asking before you approve.'}
    </Notice>
  );
}
