/** Connect an AI agent, or change what a connected one may do. */
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/input';
import { Checkbox } from '../../../ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { hubSwitches } from '../../../../shared/agent-hub-tools';
import {
  connectionTools,
  passwordAccessHelp,
  passwordAccessLabels,
  type ConnectionTool,
  type IssuedConnection,
  type PasswordAccess,
  type VaultConnection,
} from '../../../../shared/password-manager';
import { errorText, vaultApi } from './api';
import { DsMeta, DsSegmented } from '../../layout/page';
import { formatDate } from './format';
import { useServices, useVaultMutation } from './hooks';
import { CopyButton, Field } from './parts';
import { CALLBACK_HINTS, KNOWN_CALLBACKS, callbackReady } from './agentCallbacks';

const PASSWORDS: PasswordAccess[] = ['never', 'ask', 'allowed'];
const GROUP = 'text-[11px] font-semibold uppercase tracking-[0.1em] text-nw-muted';

export function AgentDialog({ agent, onClose }: { agent?: VaultConnection; onClose: () => void }) {
  const services = useServices();
  const [name, setName] = useState(agent?.name ?? '');
  const [tool, setTool] = useState<ConnectionTool>(agent?.tool ?? 'claude');
  const [reach, setReach] = useState<'all' | 'some'>(agent?.serviceIds ? 'some' : 'all');
  const [chosen, setChosen] = useState<string[]>(agent?.serviceIds ?? []);
  const [passwords, setPasswords] = useState<PasswordAccess>(agent?.passwords ?? 'ask');
  const [tasks, setTasks] = useState<'off' | 'work'>(
    agent && !hubSwitches.tasks.isOn(agent) ? 'off' : 'work',
  );
  const [makes, setMakes] = useState<'off' | 'on'>(agent?.makesTasks ? 'on' : 'off');
  const [clients, setClients] = useState<'off' | 'task'>(
    agent && hubSwitches.clients.isOn(agent) ? 'task' : 'off',
  );
  const [submissions, setSubmissions] = useState(agent?.submissions ?? 'off');
  const [skills, setSkills] = useState<'read' | 'suggest'>(
    agent?.writesSkills ? 'suggest' : 'read',
  );
  const [callback, setCallback] = useState(agent?.redirectUri ?? KNOWN_CALLBACKS.claude);
  const [days, setDays] = useState('90');
  const [error, setError] = useState('');
  const [issued, setIssued] = useState<IssuedConnection | null>(null);
  const save = useVaultMutation(async () => {
    const access = {
      name,
      serviceIds: reach === 'all' ? null : chosen,
      passwords,
      tasks,
      makesTasks: makes === 'on',
      // It reads the client of a card it works on, so with no cards it reads none.
      clients: tasks === 'off' ? 'off' : clients,
      submissions,
      writesSkills: skills === 'suggest',
    };
    if (agent) {
      await vaultApi.editAgent(agent.id, access);
      return null;
    }
    return vaultApi.addAgent({
      ...access,
      tool,
      redirectUri: callback.trim(),
      expiresInDays: Number(days),
    });
  });

  if (issued) return <Issued issued={issued} onClose={onClose} />;

  const ready =
    name.trim() &&
    (reach === 'all' || chosen.length > 0) &&
    (agent !== undefined || callbackReady(tool, callback));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {agent ? 'What ' + agent.name + ' can do' : 'Connect an AI agent'}
          </DialogTitle>
          <DialogDescription>
            It only gets the tools you switch on here, and can never complete a task.
            {!agent &&
              ' Make one connection per person per AI tool, so you can see who did what and switch one off without touching the others.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            save.mutate(undefined, {
              onSuccess: (result) => {
                if (result) setIssued(result);
                else {
                  toast.success('Agent saved');
                  onClose();
                }
              },
              onError: (err) => setError(errorText(err)),
            });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="agent-name">
              <Input
                id="agent-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Claude — Shawn"
                autoFocus={!agent}
              />
            </Field>
            {!agent && (
              <Field label="AI tool">
                <Select
                  value={tool}
                  onValueChange={(v) => {
                    setTool(v as ConnectionTool);
                    setCallback(KNOWN_CALLBACKS[v as ConnectionTool]);
                  }}
                >
                  <SelectTrigger className="border-nw-line bg-white" aria-label="AI tool">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(connectionTools) as ConnectionTool[]).map((t) => (
                      <SelectItem key={t} value={t}>
                        {connectionTools[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </div>

          <div>
            <p className={GROUP}>Work</p>
            <AccessRow
              label="Tasks"
              value={tasks}
              onChange={setTasks}
              options={[
                {
                  value: 'off',
                  label: 'Off',
                  help: 'It cannot be given a To-Do card. A card it has now waits until you take it back.',
                },
                {
                  value: 'work',
                  label: 'Do work',
                  help: 'Collect the To-Do cards given to it, tick steps, add notes and files, and send for review.',
                },
              ]}
            />
            <AccessRow
              label="Make tasks"
              value={makes}
              onChange={setMakes}
              options={[
                { value: 'off', label: 'Off', help: 'It cannot add a card of its own to To-Do.' },
                {
                  value: 'on',
                  label: 'On',
                  help: 'Add new cards to To-Do, for example from the practice inbox. The same email never makes two.',
                },
              ]}
            />
            <AccessRow
              label="Skills"
              value={skills}
              onChange={setSkills}
              options={[
                {
                  value: 'read',
                  label: 'Read',
                  help: 'Read the procedures shared with it, and the skills for the logins it can see.',
                },
                {
                  value: 'suggest',
                  label: 'Read and suggest',
                  help: 'What it suggests waits under Skills for a super admin to publish. Nobody follows it before then.',
                },
              ]}
            />
          </div>
          <div>
            <p className={GROUP}>Access</p>
            {tasks === 'work' && (
              <AccessRow
                label="Clients"
                value={clients}
                onChange={setClients}
                options={[
                  {
                    value: 'off',
                    label: 'Off',
                    help: 'It sees only what is on its card.',
                  },
                  {
                    value: 'task',
                    label: 'The client on its task',
                    help: 'Contact details, policies and the names of their documents. Read only. ID, tax and bank numbers are removed.',
                  },
                ]}
              />
            )}
            <AccessRow
              label="Passwords"
              value={passwords}
              onChange={setPasswords}
              options={PASSWORDS.map((v) => ({
                value: v,
                label: passwordAccessLabels[v],
                help: passwordAccessHelp[v],
              }))}
            />
            <AccessRow
              label="Services"
              value={reach}
              onChange={setReach}
              options={[
                {
                  value: 'all',
                  label: 'Every service',
                  help: 'Including services you add later.',
                },
                { value: 'some', label: 'Only some', help: 'Choose them here.' },
              ]}
            >
              {reach === 'some' && (
                <fieldset className="grid gap-2 rounded-md border border-nw-line p-3">
                  <legend className="sr-only">Services this agent can work in</legend>
                  {services.data?.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={chosen.includes(s.id)}
                        onCheckedChange={(v) =>
                          setChosen((c) =>
                            v === true ? [...c, s.id] : c.filter((x) => x !== s.id),
                          )
                        }
                      />
                      {s.name}
                    </label>
                  ))}
                </fieldset>
              )}
            </AccessRow>
          </div>

          <div>
            <p className={GROUP}>Hand-overs</p>
            <AccessRow
              label="Submissions"
              value={submissions}
              onChange={setSubmissions}
              options={[
                { value: 'off', label: 'Off', help: 'It cannot see what people send in.' },
                {
                  value: 'read',
                  label: 'Read',
                  help: 'See who sent something on the website and what they asked for, while it has no task. Email addresses and phone numbers are removed.',
                },
                {
                  value: 'tasks',
                  label: 'Make tasks',
                  help: 'Read them and make their tasks, as “Make a task” does. A submission never gets two.',
                },
              ]}
            />
          </div>

          {!agent && (
            <>
              <Field label="Callback address" hint={CALLBACK_HINTS[tool]} htmlFor="agent-callback">
                <Input
                  id="agent-callback"
                  value={callback}
                  onChange={(e) => setCallback(e.target.value)}
                  placeholder={
                    tool === 'chatgpt' ? 'https://chatgpt.com/connector/oauth/…' : 'https://'
                  }
                />
              </Field>
              <Field label="Stays connected for">
                <Select value={days} onValueChange={setDays}>
                  <SelectTrigger
                    className="border-nw-line bg-white"
                    aria-label="Stays connected for"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30">30 days</SelectItem>
                    <SelectItem value="90">90 days</SelectItem>
                    <SelectItem value="180">6 months</SelectItem>
                    <SelectItem value="365">1 year</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </>
          )}

          {agent && (
            <DsMeta>
              Connected on {formatDate(agent.createdAt)} · until {formatDate(agent.expiresAt)}
            </DsMeta>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || save.isPending}>
              {agent ? 'Save' : 'Connect agent'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One thing an agent may or may not do: the choice, and what the choice means. */
function AccessRow<T extends string>({
  label,
  value,
  onChange,
  options,
  children,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; help: string }[];
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-x-4 gap-y-1.5 border-b border-nw-line-soft py-3 last:border-b-0 sm:grid-cols-[110px_minmax(0,1fr)]">
      <span className="text-sm font-medium text-nw-ink sm:pt-2">{label}</span>
      <div className="grid min-w-0 gap-1.5">
        <DsSegmented label={label} value={value} onChange={onChange} options={options} />
        <p aria-live="polite" className="text-[13px] text-nw-text-3">
          {options.find((o) => o.value === value)?.help}
        </p>
        {children}
      </div>
    </div>
  );
}

/** The one-time credentials for a new agent. */
function Issued({ issued, onClose }: { issued: IssuedConnection; onClose: () => void }) {
  const tool = connectionTools[issued.connection.tool];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{issued.connection.name} is ready</DialogTitle>
          <DialogDescription>
            Copy these into {tool} now. The secret is shown only once.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {issued.clientSecret ? (
            <>
              <Secret label="OAuth Client ID" value={issued.connection.id} />
              <Secret label="OAuth Client Secret" value={issued.clientSecret} />
              <p className="text-sm text-nw-text-2">
                In {tool}, paste these into the connector’s advanced settings, then connect. {tool}{' '}
                sends you to Navigate Wealth to approve the sign-in; approve it and you are done.
              </p>
            </>
          ) : (
            <>
              <Secret label="Token" value={issued.token ?? ''} />
              <p className="text-sm text-nw-text-2">
                Give your tool this token as a header:{' '}
                <code className="rounded bg-nw-paper px-1">
                  Authorization: Bearer &lt;token&gt;
                </code>
              </p>
            </>
          )}
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Secret({ label, value }: { label: string; value: string }) {
  return (
    <Field label={label}>
      <div className="flex gap-2">
        <Input readOnly value={value} onFocus={(e) => e.target.select()} className="font-mono" />
        <CopyButton value={value} label={label} />
      </div>
    </Field>
  );
}
