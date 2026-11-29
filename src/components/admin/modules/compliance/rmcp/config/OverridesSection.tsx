/** Override rules: what applies whatever the score says, and who may change a rating. */
import { useState } from 'react';
import { Button } from '../../../../../ui/button';
import { Input } from '../../../../../ui/input';
import { Textarea } from '../../../../../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import { DsButton, DsPill, DsState } from '../../../../layout/page';
import type { OverrideRule } from '../../../../../../shared/compliance';
import { Field } from '../../parts';
import {
  BasisChip,
  CardFoot,
  ConfigCard,
  NotAutomatic,
  SwitchRow,
  type FrameworkSectionProps,
} from './configParts';
import { newId } from './configHelpers';

export function OverridesSection({ config, edit, readOnly, kind }: FrameworkSectionProps) {
  const rules = config.frameworks[kind].overrides;
  const [open, setOpen] = useState<OverrideRule | 'new' | null>(null);

  return (
    <>
      <ConfigCard
        title="Override rules"
        hint="These apply whatever the score says."
        actions={
          !readOnly && (
            <DsButton size="sm" onClick={() => setOpen('new')}>
              Add rule
            </DsButton>
          )
        }
      >
        {rules.length === 0 ? (
          <DsState title="No override rules">
            Add a rule for anything that should set the rating whatever the score is.
          </DsState>
        ) : (
          <ul>
            {rules.map((rule) => (
              <li
                key={rule.id}
                className="flex flex-wrap items-start gap-x-3 gap-y-2 border-t border-nw-line-soft px-5 py-3 text-sm first:border-t-0"
              >
                <div className="min-w-0 flex-1 basis-60">
                  <b className="block font-medium text-nw-ink">{rule.when}</b>
                  <span className="text-[13px] text-nw-text-2">{rule.outcome}</span>
                </div>
                <BasisChip locked={rule.locked}>{rule.basis}</BasisChip>
                {!readOnly && (
                  <DsButton
                    size="sm"
                    variant="ghost"
                    aria-label={`Edit rule: ${rule.when}`}
                    onClick={() => setOpen(rule)}
                  >
                    Edit
                  </DsButton>
                )}
              </li>
            ))}
          </ul>
        )}
        <CardFoot>
          <span>
            These rules are written guidance shown to the person preparing a report. The system
            itself rates a person High when they choose an answer marked “Always High” under
            Questions and scoring.
          </span>
        </CardFoot>
      </ConfigCard>

      <ConfigCard as="h3" title="Changing a rating by hand">
        <div className="ds-card-b grid gap-4">
          <SwitchRow
            id="advisers-may-raise"
            label="Advisers may raise a rating, with a written reason"
            hint="This setting applies to every account type."
            badge={<NotAutomatic />}
            checked={config.settings.advisersMayRaise}
            disabled={readOnly}
            onChange={(checked) =>
              edit((c) => {
                c.settings.advisersMayRaise = checked;
              })
            }
          />
          <SwitchRow
            id="approver-lowers"
            label="Only a person who may approve can lower a rating"
            hint="The reason and the calculated score both stay on the report."
            badge={<DsPill>Always on</DsPill>}
            checked
            disabled
          />
        </div>
      </ConfigCard>

      {open && (
        <RuleDialog
          rule={open === 'new' ? null : open}
          onClose={() => setOpen(null)}
          onSave={(rule) =>
            edit((c) => {
              const list = c.frameworks[kind].overrides;
              const at = list.findIndex((x) => x.id === rule.id);
              if (at >= 0) list[at] = rule;
              else list.push(rule);
            })
          }
          onDelete={(id) =>
            edit((c) => {
              const f = c.frameworks[kind];
              f.overrides = f.overrides.filter((x) => x.id !== id);
            })
          }
        />
      )}
    </>
  );
}

function RuleDialog({
  rule,
  onClose,
  onSave,
  onDelete,
}: {
  rule: OverrideRule | null;
  onClose: () => void;
  onSave: (rule: OverrideRule) => void;
  onDelete: (id: string) => void;
}) {
  const [form, setForm] = useState<OverrideRule>(
    rule ?? { id: newId('o'), when: '', outcome: '', basis: 'RMCP' },
  );
  const [error, setError] = useState('');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{rule ? 'Edit override rule' : 'Add override rule'}</DialogTitle>
          <DialogDescription>
            {rule?.locked
              ? 'This rule comes from the Act. You can change the wording but not remove it.'
              : 'Advisers see these rules beside the score. The rule is written guidance: the person preparing the report applies it.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.when.trim() || !form.outcome.trim()) {
              setError('Fill in both the condition and what happens.');
              return;
            }
            onSave({
              ...form,
              when: form.when.trim(),
              outcome: form.outcome.trim(),
              basis: form.basis.trim() || 'RMCP',
            });
            onClose();
          }}
        >
          <Field label="When this is true" htmlFor="rule-when">
            <Input
              id="rule-when"
              value={form.when}
              maxLength={200}
              onChange={(e) => setForm({ ...form, when: e.target.value })}
              placeholder="For example, Client refuses to say where funds come from"
            />
          </Field>
          <Field label="What happens" htmlFor="rule-outcome">
            <Textarea
              id="rule-outcome"
              rows={2}
              maxLength={400}
              value={form.outcome}
              onChange={(e) => setForm({ ...form, outcome: e.target.value })}
              placeholder="For example, Rated High."
            />
          </Field>
          <Field label="Basis" htmlFor="rule-basis">
            <Input
              id="rule-basis"
              value={form.basis}
              maxLength={80}
              disabled={rule?.locked}
              onChange={(e) => setForm({ ...form, basis: e.target.value })}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            {rule && !rule.locked && (
              <Button
                type="button"
                variant="ghost"
                className="text-red-700 sm:mr-auto"
                onClick={() => {
                  onDelete(rule.id);
                  onClose();
                }}
              >
                Delete rule
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save rule</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
