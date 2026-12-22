/**
 * Writes a procedure: steps staff, team Vasco and chosen agents follow. Moved
 * here from To-Do → Skills when the two skill lists became one (slice 3).
 *
 * Given an agent's suggestion, it opens with the agent's text over the
 * procedure's own sharing (the agent never chooses who a procedure reaches).
 * Publishing or saving a draft goes through the manual as usual; then the
 * suggestion is settled, and newer text the agent sent meanwhile stays waiting.
 */
import { type ChangeEvent, useState } from 'react';
import { toast } from 'sonner';
import type { ManualInput, ManualRecord } from '../../../../shared/operating-manual';
import type { ProcedureSuggestion } from '../../../../shared/password-manager';
import { UnsavedChangesDialog, useUnsavedChangesGuard } from '../../../shared/unsaved-changes';
import { Input } from '../../../ui/input';
import { Textarea } from '../../../ui/textarea';
import { Skeleton } from '../../../ui/skeleton';
import {
  DsCard,
  DsCardBody,
  DsCardHead,
  DsButton,
  Notice,
  ErrorState,
  useConfirm,
} from '../../layout/page';
import { errorText, vaultApi } from './api';
import { useProcedureEditor, useRefresh } from './hooks';

const fields = [
  ['title', 'Skill name *', 140],
  ['category', 'Category *', 80],
  ['whenToUse', 'When to use it *', 600],
  ['requirements', 'Before you start', 1500],
  ['steps', 'Steps * (up to 30 lines, 500 characters per step)', 15029],
  ['stopWhen', 'When to stop and ask for help', 1000],
  ['completion', 'Completion criteria *', 1000],
] as const;

function content(skill?: ManualRecord): ManualInput {
  return {
    title: skill?.title ?? '',
    category: skill?.category ?? '',
    whenToUse: skill?.whenToUse ?? '',
    requirements: skill?.requirements ?? '',
    steps: skill?.steps ?? [],
    stopWhen: skill?.stopWhen ?? '',
    completion: skill?.completion ?? '',
    serviceId: skill?.serviceId ?? null,
    agentIds: skill?.agentIds ?? [],
    vasco: skill?.vasco ?? false,
  };
}

/** The agent's text over the procedure's sharing. */
function suggested(base: ManualRecord | undefined, s: ProcedureSuggestion): ManualInput {
  const { title, category, whenToUse, requirements, steps, stopWhen, completion } = s;
  return {
    ...content(base),
    ...{ title, category, whenToUse, requirements, steps, stopWhen, completion },
  };
}

export function ProcedureEditor({
  record,
  suggestion,
  close,
}: {
  record?: ManualRecord;
  suggestion?: ProcedureSuggestion;
  close: () => void;
}) {
  const { options, save } = useProcedureEditor();
  const refresh = useRefresh();
  const { confirm, confirmDialog } = useConfirm();
  // Keep the revision that was opened, even after a background refresh.
  const [base] = useState(record);
  const [start] = useState(() => (suggestion ? suggested(base, suggestion) : content(base)));
  const [form, setForm] = useState(start);
  const dirty = JSON.stringify(form) !== JSON.stringify(start);
  const guard = useUnsavedChangesGuard({
    isDirty: dirty,
    onSave: () => submit('draft', false),
    onDiscard: () => {},
    message: 'Save this skill as a draft before leaving?',
  });

  const agents =
    options.data?.agents.filter(
      (a) => !form.serviceId || a.serviceIds === null || a.serviceIds.includes(form.serviceId),
    ) ?? [];
  const unavailable = form.agentIds.some((id) => !agents.some((a) => a.id === id));
  const missingService =
    form.serviceId && !options.data?.services.some((s) => s.id === form.serviceId);

  async function submit(state: ManualRecord['state'], leave = true): Promise<boolean> {
    if (save.isPending) return false;
    if (
      state === 'published' &&
      !(await confirm({
        title: 'Approve and publish this skill?',
        description:
          'Staff and the selected assistants will receive this version. Check the instructions and remove any client or login details first.',
        confirmLabel: 'Publish',
      }))
    )
      return false;
    if (
      state === 'suspended' &&
      !(await confirm({
        title: 'Suspend this skill?',
        destructive: true,
        confirmLabel: 'Suspend',
        description:
          'Withdraw the published version from staff, team Vasco and assigned agents.' +
          (dirty ? ' Unsaved edits will be discarded.' : ''),
      }))
    )
      return false;
    const skill =
      state === 'suspended'
        ? content(base)
        : { ...form, steps: form.steps.map((s) => s.trim()).filter(Boolean) };
    try {
      await save.mutateAsync({ id: base?.id ?? null, version: base?.version ?? 0, state, skill });
      toast.success(
        state === 'draft'
          ? 'Draft saved'
          : state === 'published'
            ? 'Skill published'
            : 'Skill suspended',
      );
      if (suggestion) await settle(state === 'published' ? 'published' : 'draft');
      if (leave) {
        guard.markResolved();
        close();
      }
      return true;
    } catch {
      return false;
    }
  }
  /** Removes the suggestion this page worked from; a newer one from the agent stays. */
  async function settle(outcome: 'published' | 'draft' | 'discarded') {
    try {
      await vaultApi.settleProcedureSuggestion(suggestion!.id, suggestion!.revision, outcome);
    } catch (e) {
      // The procedure is saved either way; the suggestion stays waiting.
      toast.warning(
        (outcome === 'discarded' ? '' : 'Saved, but the suggestion is still waiting: ') +
          errorText(e),
      );
    } finally {
      void refresh();
    }
  }

  async function discard() {
    if (
      !(await confirm({
        title: 'Discard this suggestion?',
        destructive: true,
        confirmLabel: 'Discard',
        description: 'The agent’s text is removed. The procedure stays as it is.',
      }))
    )
      return;
    await settle('discarded');
    guard.markResolved();
    close();
  }

  if (options.isError)
    return (
      <ErrorState title="Unable to load sharing options" onRetry={() => void options.refetch()} />
    );
  if (!options.data) return <Skeleton className="h-32" />;
  return (
    <fieldset className="grid min-w-0 gap-4 text-sm" disabled={save.isPending}>
      {confirmDialog}
      <UnsavedChangesDialog {...guard.dialogProps} />
      {base?.publishedVersion && (
        <Notice title={`Version ${base.publishedVersion} is published.`}>
          Saving a draft keeps that version available.
        </Notice>
      )}
      <DsCard>
        <DsCardHead
          title={suggestion ? 'The suggested procedure' : base ? 'Edit procedure' : 'New procedure'}
        />
        <DsCardBody className="grid gap-4 sm:grid-cols-2">
          <p className="text-nw-text-2 sm:col-span-2">
            Leave out client details, passwords and one-time codes. * Required to publish. A draft
            needs a name.
          </p>
          {fields.map(([field, label, maxLength]) => {
            const Component = field === 'title' || field === 'category' ? Input : Textarea;
            return (
              <label
                key={field}
                className={`grid min-w-0 gap-1 ${Component === Textarea ? 'sm:col-span-2' : ''}`}
              >
                {label}
                <Component
                  maxLength={maxLength}
                  value={field === 'steps' ? form.steps.join('\n') : form[field]}
                  onChange={(e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                    setForm({
                      ...form,
                      [field]: field === 'steps' ? e.target.value.split('\n') : e.target.value,
                    })
                  }
                />
              </label>
            );
          })}
        </DsCardBody>
      </DsCard>
      <DsCard>
        <DsCardHead title="Access after publication" />
        <DsCardBody className="grid min-w-0 gap-3">
          <label className="grid min-w-0 gap-1">
            System it is for
            <select
              className="w-full min-w-0 rounded border bg-white p-2"
              value={form.serviceId ?? ''}
              onChange={(e) =>
                setForm({ ...form, serviceId: e.target.value || null, agentIds: [] })
              }
            >
              <option value="">General procedure</option>
              {missingService && <option value={form.serviceId!}>Unavailable service</option>}
              {options.data.services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.vasco}
              onChange={(e) => setForm({ ...form, vasco: e.target.checked })}
            />
            Share with team Vasco
          </label>
          <fieldset className="grid min-w-0 gap-2 sm:grid-cols-2">
            <legend className="mb-2 font-medium">MCP agents with read access</legend>
            {!agents.length && <p>No eligible agents connected.</p>}
            {agents.map((a) => (
              <label className="flex items-center gap-2 [overflow-wrap:anywhere]" key={a.id}>
                <input
                  type="checkbox"
                  checked={form.agentIds.includes(a.id)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      agentIds: e.target.checked
                        ? [...form.agentIds, a.id]
                        : form.agentIds.filter((id) => id !== a.id),
                    })
                  }
                />
                {a.name}
              </label>
            ))}
            {unavailable && (
              <DsButton
                onClick={() =>
                  setForm({
                    ...form,
                    agentIds: form.agentIds.filter((id) => agents.some((a) => a.id === id)),
                  })
                }
              >
                Remove unavailable agents
              </DsButton>
            )}
          </fieldset>
        </DsCardBody>
      </DsCard>
      {save.error && (
        <Notice kind="error" title="Could not save skill.">
          {save.error.message}
        </Notice>
      )}
      <div className="ds-toolbar">
        {suggestion ? (
          <DsButton variant="danger" onClick={() => void discard()}>
            Discard
          </DsButton>
        ) : (
          base?.publishedVersion && (
            <DsButton variant="danger" onClick={() => void submit('suspended')}>
              Suspend
            </DsButton>
          )
        )}
        <DsButton disabled={!form.title.trim()} onClick={() => void submit('draft')}>
          Save draft
        </DsButton>
        <DsButton
          variant="primary"
          disabled={
            !form.title.trim() ||
            !form.category.trim() ||
            !form.whenToUse.trim() ||
            !form.steps.some((s) => s.trim()) ||
            !form.completion.trim()
          }
          onClick={() => void submit('published')}
        >
          Approve and publish
        </DsButton>
      </div>
    </fieldset>
  );
}
