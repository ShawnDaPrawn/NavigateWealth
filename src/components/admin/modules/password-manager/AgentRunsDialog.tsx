/**
 * How one agent runs: the steps and instructions to give it a schedule in its
 * own tool, and how often that is, for staff who hand it a card.
 */
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog';
import { hubSwitches } from '../../../../shared/agent-hub-tools';
import { ROUTINE } from '../../../../shared/agent-runs';
import {
  connectionTools,
  RUNS_LIMIT,
  type ConnectionTool,
  type VaultConnection,
} from '../../../../shared/password-manager';
import { Notice } from '../../layout/page';
import { errorText, vaultApi } from './api';
import { useVaultMutation } from './hooks';
import { CopyButton, Field } from './parts';

/** Checked against each tool's help pages in December 2026 (docs/runbooks/agent-tasks.md). */
const STEPS: Record<ConnectionTool, ReactNode[]> = {
  claude: [
    'Start a new chat in Claude and turn off every connector except the Agent Hub. A scheduled run can use whatever is on in that chat, email included.',
    'Write “Schedule this every hour from 07:00 to 18:00 on weekdays”, then paste the instructions. Check the summary and choose Schedule. Every run counts towards your Claude plan.',
    'In Claude’s connector settings, check that no Agent Hub tool is set to Always ask. A run would stop there and wait for you.',
    <>
      Open{' '}
      <a
        href="https://claude.ai/scheduled-task"
        target="_blank"
        rel="noreferrer"
        className="font-medium text-nw-ink underline underline-offset-2"
      >
        Scheduled in Claude
      </a>{' '}
      and run it once. Then look here: “Checked its tasks” shows the time of the run.
    </>,
  ],
  chatgpt: [
    'In ChatGPT, open Scheduled and start a new task. Paste the instructions and choose how often it runs, at most once an hour.',
    'Let the task use the app you connected to the Agent Hub, and no app it does not need.',
    'Run it once while you watch. ChatGPT can stop to ask you before an app changes something. If it does, a card waits until you approve.',
    'Then look here: “Checked its tasks” shows the time of the run.',
  ],
  other: [
    'Give your tool these instructions, on a schedule of its own.',
    'Run it once, then look here: “Checked its tasks” shows the time of the run.',
  ],
};

export function AgentRunsDialog({
  agent,
  onClose,
}: {
  agent: VaultConnection;
  onClose: () => void;
}) {
  const [runs, setRuns] = useState(agent.runs ?? '');
  const [error, setError] = useState('');
  const save = useVaultMutation(() =>
    vaultApi.editAgent(agent.id, { runs: runs.trim().replace(/\.+$/, '') }),
  );
  const tool = agent.tool === 'other' ? 'its own tool' : connectionTools[agent.tool];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-labelledby="agent-runs-title"
        aria-describedby="agent-runs-about"
        className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle id="agent-runs-title">How {agent.name} runs</DialogTitle>
          <DialogDescription id="agent-runs-about">
            Navigate Wealth cannot start {agent.name}. You set its schedule in {tool}, and it then
            checks its tasks by itself.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            save.mutate(undefined, {
              onSuccess: () => {
                toast.success('Schedule saved');
                onClose();
              },
              onError: (err) => setError(errorText(err)),
            });
          }}
        >
          {hubSwitches.tasks.isOn(agent) ? (
            <>
              <ol className="grid list-decimal gap-2 pl-5 text-sm text-nw-text-2">
                {STEPS[agent.tool].map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
              <section aria-labelledby="agent-routine" className="grid min-w-0 gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p id="agent-routine" className="text-sm font-medium text-nw-ink">
                    Instructions to paste
                  </p>
                  <CopyButton value={ROUTINE} label="Instructions" />
                </div>
                <p
                  tabIndex={0}
                  className="max-h-48 overflow-y-auto rounded-md border border-nw-line bg-nw-paper p-3 text-[13px] whitespace-pre-wrap text-nw-text-2 [overflow-wrap:anywhere]"
                >
                  {ROUTINE}
                </p>
              </section>
            </>
          ) : (
            <Notice title="Its tasks are off.">
              It cannot be given a To-Do card, so there are no instructions to copy. Switch them on
              under Change.
            </Notice>
          )}
          <Field
            label="How often it runs"
            hint="Staff see this when they give it a card. Leave it empty if it has no schedule. It does not change the schedule itself."
            htmlFor="agent-runs"
          >
            <Input
              id="agent-runs"
              value={runs}
              maxLength={RUNS_LIMIT}
              onChange={(e) => setRuns(e.target.value)}
              placeholder="For example: every hour, 07:00–18:00 on weekdays"
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
