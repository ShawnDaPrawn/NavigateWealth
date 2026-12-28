/**
 * ReminderConfigPanel — an envelope's automatic reminders: on or off, the
 * schedule (set days after the invitation, or a fixed interval), the most
 * any signer gets, and a last reminder before the envelope expires. A
 * sentence above the settings says what they will do, and follows the
 * edits as they are typed.
 *
 * Changes are kept on screen until Save, and saved in one request. The panel
 * used to save on every keystroke: each digit disabled the box (losing the
 * cursor), showed a toast, and an emptied box snapped back to its default.
 * Sending a reminder now is the page's own "Send reminder" button.
 *
 * SigningModeSelector, below, sets the order signers sign in.
 */

import { useId, useMemo, useState, type ReactNode } from 'react';
import { ListOrdered, Shuffle, CheckCircle2, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../ui/card';
import { Checkbox } from '../../../../ui/checkbox';
import { Input } from '../../../../ui/input';
import { NumberInputField } from '../../../../ui/number-input';
import { Skeleton } from '../../../../ui/skeleton';
import { Switch } from '../../../../ui/switch';
import { cn } from '../../../../ui/utils';
import { DsButton, DsSegmented } from '../../../layout/page/ds';
import { ErrorState } from '../../../layout/page/ErrorState';
import { useConfirm } from '../../../layout/page/useConfirm';
import { esignApi } from '../api';
import { useReminderConfig, useSaveReminderConfig } from '../hooks/useReminderConfig';
import type { ReminderConfig, SigningMode } from '../types';
import {
  describeReminders,
  readReminderDraft,
  reminderDraft,
  type ReminderDraft,
  type ReminderDraftErrors,
} from '../utils/reminderSchedule';
import { toast } from 'sonner';

// ==================== REMINDER CONFIG PANEL ====================

/** Envelopes still waiting for signatures; reminders are settled for the rest. */
const EDITABLE_STATUSES = ['sent', 'viewed', 'partially_signed', 'in_progress'];

interface ReminderConfigPanelProps {
  envelope: { id: string; status: string; expires_at?: string | null };
  /** How it sits in its host: under a rule, or in a box of its own. */
  frame?: 'divider' | 'card';
}

export function ReminderConfigPanel({ envelope, frame }: ReminderConfigPanelProps) {
  const { id: envelopeId, status: envelopeStatus, expires_at: expiresAt } = envelope;
  const { data: config, isLoading, isError, refetch } = useReminderConfig(envelopeId);
  const headingId = useId();
  const heading = (
    <h3 id={headingId} className="text-[15px] font-semibold text-nw-ink">
      Reminders
    </h3>
  );

  let body: ReactNode;
  if (isLoading) {
    body = (
      <div className="flex flex-col gap-3" aria-busy="true">
        {heading}
        <Skeleton className="h-4 w-full max-w-[520px]" />
        <Skeleton className="h-4 w-2/3 max-w-[360px]" />
      </div>
    );
  } else if (isError || !config) {
    body = (
      <div className="flex flex-col gap-3">
        {heading}
        <ErrorState
          title="Reminder settings could not load"
          description="Nothing was changed. Try again in a moment."
          onRetry={() => void refetch()}
        />
      </div>
    );
  } else if (!EDITABLE_STATUSES.includes(envelopeStatus)) {
    body = (
      <div className="flex flex-col gap-1">
        {heading}
        <p className="ds-meta">{describeReminders(config, expiresAt)}</p>
      </div>
    );
  } else {
    // A fresh form for each saved version, so saving starts it clean.
    body = (
      <ReminderForm
        key={JSON.stringify(config)}
        envelopeId={envelopeId}
        config={config}
        expiresAt={expiresAt}
        heading={heading}
      />
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        frame === 'divider' && 'border-t border-nw-line-2 pt-5',
        frame === 'card' && 'rounded-lg border border-nw-line bg-white p-5',
      )}
    >
      {body}
    </section>
  );
}

type ErrorKey = keyof ReminderDraftErrors;
const ERROR_FOR: Partial<Record<keyof ReminderDraft, ErrorKey>> = {
  days: 'days',
  intervalDays: 'intervalDays',
  maxReminders: 'maxReminders',
  daysBeforeExpiry: 'daysBeforeExpiry',
};

function ReminderForm({
  envelopeId,
  config,
  expiresAt,
  heading,
}: {
  envelopeId: string;
  config: ReminderConfig;
  expiresAt?: string | null;
  heading: ReactNode;
}) {
  const saved = useMemo(() => reminderDraft(config), [config]);
  const [draft, setDraft] = useState(saved);
  const [errors, setErrors] = useState<ReminderDraftErrors>({});
  const save = useSaveReminderConfig(envelopeId);
  const ids = {
    days: useId(),
    interval: useId(),
    max: useId(),
    lastChance: useId(),
    before: useId(),
  };

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const reading = readReminderDraft(draft);
  // The sentence follows the edits while they make sense, else the saved settings.
  const summary = describeReminders(
    'updates' in reading ? { ...config, ...reading.updates } : config,
    expiresAt,
  );

  const set = <K extends keyof ReminderDraft>(key: K, value: ReminderDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    const errorKey = ERROR_FOR[key];
    if (errorKey) setErrors((e) => ({ ...e, [errorKey]: undefined }));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if ('errors' in reading) {
      setErrors(reading.errors);
      return;
    }
    save.mutate(reading.updates);
  };

  const discard = () => {
    setDraft(saved);
    setErrors({});
    save.reset();
  };

  const errorProps = (key: ErrorKey, id: string) =>
    errors[key]
      ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` }
      : { 'aria-invalid': false as const };

  return (
    <form onSubmit={submit} noValidate>
      {/* Held still while saving: the saved settings replace the form when the
          save lands, so anything typed meanwhile would be lost. */}
      <fieldset disabled={save.isPending} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            {heading}
            <p className="ds-meta mt-1" aria-live="polite">
              {summary}
            </p>
          </div>
          <label className="flex shrink-0 cursor-pointer items-center gap-2.5 text-sm font-medium text-nw-ink">
            <Switch checked={draft.autoRemind} onCheckedChange={(on) => set('autoRemind', on)} />
            Automatic
          </label>
        </div>

        {draft.autoRemind && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <span className="ds-lbl">Schedule</span>
              <DsSegmented
                label="Schedule"
                value={draft.schedule}
                onChange={(schedule) => set('schedule', schedule)}
                options={[
                  { value: 'escalating', label: 'Set days' },
                  { value: 'fixed', label: 'Fixed interval' },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-start gap-x-8 gap-y-5">
              {draft.schedule === 'escalating' ? (
                <Field id={ids.days} label="Days after the invitation" error={errors.days}>
                  <Input
                    id={ids.days}
                    value={draft.days}
                    onChange={(e) => set('days', e.target.value)}
                    inputMode="numeric"
                    autoComplete="off"
                    className="w-48"
                    {...errorProps('days', ids.days)}
                  />
                </Field>
              ) : (
                <Field id={ids.interval} label="Every" suffix="days" error={errors.intervalDays}>
                  <NumberInputField
                    id={ids.interval}
                    value={draft.intervalDays ?? ''}
                    onValueChange={(v) => set('intervalDays', v)}
                    className="w-20"
                    {...errorProps('intervalDays', ids.interval)}
                  />
                </Field>
              )}

              <Field
                id={ids.max}
                label="No more than"
                suffix="per signer"
                error={errors.maxReminders}
              >
                <NumberInputField
                  id={ids.max}
                  value={draft.maxReminders ?? ''}
                  onValueChange={(v) => set('maxReminders', v)}
                  className="w-20"
                  {...errorProps('maxReminders', ids.max)}
                />
              </Field>

              {/* With no expiry date there is nothing to warn about. */}
              {expiresAt && (
                <Field
                  id={ids.before}
                  label="Last reminder"
                  error={errors.daysBeforeExpiry}
                  lead={
                    <Checkbox
                      id={ids.lastChance}
                      checked={draft.lastChance}
                      onCheckedChange={(on) => set('lastChance', on === true)}
                      aria-label="Send a last reminder before the envelope expires"
                    />
                  }
                  suffix="days before it expires"
                >
                  <NumberInputField
                    id={ids.before}
                    value={draft.daysBeforeExpiry ?? ''}
                    onValueChange={(v) => set('daysBeforeExpiry', v)}
                    disabled={!draft.lastChance}
                    aria-label="Days before it expires"
                    className="w-20"
                    {...errorProps('daysBeforeExpiry', ids.before)}
                  />
                </Field>
              )}
            </div>
          </div>
        )}

        {(dirty || save.isError) && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-nw-line-2 pt-4">
            {save.isError && (
              <p role="alert" className="mr-auto text-sm text-red-700">
                {save.error instanceof Error && save.error.message
                  ? `Not saved: ${save.error.message}`
                  : 'Not saved. Try again.'}
              </p>
            )}
            <DsButton onClick={discard}>Discard</DsButton>
            <DsButton type="submit">{save.isPending ? 'Saving' : 'Save'}</DsButton>
          </div>
        )}
      </fieldset>
    </form>
  );
}

/** A label over its control, an optional word after it, and its error under it. */
function Field({
  id,
  label,
  lead,
  suffix,
  error,
  children,
}: {
  id: string;
  label: string;
  lead?: ReactNode;
  suffix?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="ds-lbl">
        {label}
      </label>
      <div className="flex items-center gap-2.5">
        {lead}
        {children}
        {suffix && <span className="text-sm text-nw-text-2">{suffix}</span>}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

// ==================== SIGNING MODE SELECTOR ====================

interface SigningModeSelectorProps {
  envelopeId: string;
  currentMode: SigningMode;
  envelopeStatus: string;
  onModeChange?: (mode: SigningMode) => void;
}

export function SigningModeSelector({
  envelopeId,
  currentMode,
  envelopeStatus,
  onModeChange,
}: SigningModeSelectorProps) {
  const [mode, setMode] = useState<SigningMode>(currentMode);
  const [saving, setSaving] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  const canChange = ['draft', 'sent'].includes(envelopeStatus);

  const handleChange = async (newMode: SigningMode) => {
    if (newMode === mode || !canChange) return;
    // On a document that is out already, "any order" writes to people.
    if (newMode === 'parallel' && envelopeStatus === 'sent') {
      const sure = await confirm({
        title: 'Let everyone sign in any order?',
        description:
          'This document has been sent. Every signer who is still waiting for their turn is emailed their invitation now.',
        confirmLabel: 'Invite everyone',
        cancelLabel: 'Keep the order',
      });
      if (!sure) return;
    }
    try {
      setSaving(true);
      const { invited, refused } = await esignApi.updateSigningMode(envelopeId, newMode);
      setMode(newMode);
      onModeChange?.(newMode);
      if (refused?.length) {
        toast.error(
          `Signing order updated, but no email could be sent to ${refused.join(', ')}. Send a reminder to try again.`,
        );
      } else {
        const people = invited === 1 ? '1 signer' : `${invited} signers`;
        toast.success(`Signing order updated${invited ? `, ${people} invited` : ''}`);
      }
    } catch (err) {
      console.error('Failed to update signing mode:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to update the signing order');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          {mode === 'sequential' ? (
            <ListOrdered className="h-4 w-4 text-purple-600" />
          ) : (
            <Shuffle className="h-4 w-4 text-blue-600" />
          )}
          Signing Order
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            aria-pressed={mode === 'sequential'}
            onClick={() => handleChange('sequential')}
            disabled={saving || !canChange}
            className={`relative p-3 rounded-lg border-2 text-left transition-all ${
              mode === 'sequential'
                ? 'border-purple-400 bg-purple-50'
                : 'border-gray-200 hover:border-gray-300'
            } ${!canChange ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <div className="flex items-center gap-2 mb-1">
              <ListOrdered
                className={`h-4 w-4 ${mode === 'sequential' ? 'text-purple-600' : 'text-gray-400'}`}
              />
              <span
                className={`text-sm font-medium ${mode === 'sequential' ? 'text-purple-700' : 'text-gray-700'}`}
              >
                Sequential
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-tight">
              Signers sign one at a time, in order. Next is notified when previous completes.
            </p>
            {mode === 'sequential' && (
              <div className="absolute top-2 right-2">
                <CheckCircle2 className="h-4 w-4 text-purple-600" />
              </div>
            )}
          </button>

          <button
            type="button"
            aria-pressed={mode === 'parallel'}
            onClick={() => handleChange('parallel')}
            disabled={saving || !canChange}
            className={`relative p-3 rounded-lg border-2 text-left transition-all ${
              mode === 'parallel'
                ? 'border-blue-400 bg-blue-50'
                : 'border-gray-200 hover:border-gray-300'
            } ${!canChange ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <div className="flex items-center gap-2 mb-1">
              <Shuffle
                className={`h-4 w-4 ${mode === 'parallel' ? 'text-blue-600' : 'text-gray-400'}`}
              />
              <span
                className={`text-sm font-medium ${mode === 'parallel' ? 'text-blue-700' : 'text-gray-700'}`}
              >
                Parallel
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-tight">
              All signers are invited at once and can sign in any order.
            </p>
            {mode === 'parallel' && (
              <div className="absolute top-2 right-2">
                <CheckCircle2 className="h-4 w-4 text-blue-600" />
              </div>
            )}
          </button>
        </div>

        {!canChange && (
          <p className="text-[11px] text-muted-foreground mt-2">
            Signing mode can only be changed for draft or sent envelopes.
          </p>
        )}

        {saving && (
          <p className="text-[11px] text-muted-foreground mt-2 flex items-center gap-1">
            <Loader2 className="h-3 w-3 animate-spin" />
            Updating...
          </p>
        )}
        {confirmDialog}
      </CardContent>
    </Card>
  );
}
