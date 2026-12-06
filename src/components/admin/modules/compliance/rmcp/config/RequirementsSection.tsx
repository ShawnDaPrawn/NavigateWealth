/** What each rating requires: the due diligence matrix. */
import { useState } from 'react';
import { Button } from '../../../../../ui/button';
import { Input } from '../../../../../ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import { DsButton, DsState } from '../../../../layout/page';
import {
  NEED_LABELS,
  RISK_BANDS,
  RISK_BAND_LABELS,
  type DueDiligenceRequirement,
  type Need,
} from '../../../../../../shared/compliance';
import { Field } from '../../parts';
import { BasisChip, CardFoot, Choice, ConfigCard, type FrameworkSectionProps } from './configParts';
import { newId } from './configHelpers';

const NEEDS = (Object.keys(NEED_LABELS) as Need[]).map((value) => ({
  value,
  label: NEED_LABELS[value],
}));

const NEED_TONE: Record<Need, string> = {
  required: 'border-nw-violet-100 bg-nw-violet-50',
  optional: '',
  none: 'text-nw-text-3',
};

const GRID = 'lg:grid lg:grid-cols-[minmax(0,1fr)_8.5rem_8.5rem_8.5rem_5rem] lg:items-center';

export function RequirementsSection({ config, edit, readOnly, kind }: FrameworkSectionProps) {
  const requirements = config.frameworks[kind].requirements;
  const [adding, setAdding] = useState(false);

  return (
    <ConfigCard
      title="What each rating requires"
      hint="The checklist on each person’s record for their rating. A report shows which items are still outstanding; apart from identity and screening, nothing stops a report being finalised while items are open."
      actions={
        !readOnly && (
          <DsButton size="sm" onClick={() => setAdding(true)}>
            Add requirement
          </DsButton>
        )
      }
    >
      {requirements.length === 0 ? (
        <DsState title="No requirements yet">
          Add what must be on file before a report can be finalised.
        </DsState>
      ) : (
        <ul>
          <li
            aria-hidden="true"
            className={`hidden gap-3 border-b border-nw-line-soft px-5 py-2 text-xs font-semibold text-nw-text-3 ${GRID}`}
          >
            <span>Requirement</span>
            {RISK_BANDS.map((band) => (
              <span key={band}>{RISK_BAND_LABELS[band]}</span>
            ))}
            <span />
          </li>
          {requirements.map((r) => (
            <li
              key={r.id}
              className={`grid gap-3 border-t border-nw-line-soft px-5 py-3 text-sm first:border-t-0 ${GRID}`}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="min-w-0 font-medium text-nw-ink">{r.name}</span>
                <BasisChip locked={r.statutory}>{r.basis}</BasisChip>
              </div>
              <div className="grid grid-cols-3 gap-2 lg:contents">
                {RISK_BANDS.map((band) => (
                  <div key={band} className="min-w-0">
                    <span className="mb-1 block text-xs font-semibold text-nw-text-3 lg:hidden">
                      {RISK_BAND_LABELS[band]}
                    </span>
                    <Choice
                      aria-label={`${RISK_BAND_LABELS[band]}: ${r.name}`}
                      value={r[band]}
                      options={NEEDS}
                      disabled={readOnly || r.statutory}
                      className={NEED_TONE[r[band]]}
                      onChange={(need) =>
                        edit((c) => {
                          const row = c.frameworks[kind].requirements.find((x) => x.id === r.id);
                          if (row) row[band] = need;
                        })
                      }
                    />
                  </div>
                ))}
              </div>
              <div className="lg:justify-self-end">
                {r.statutory ? (
                  <span className="ds-meta">Set by the Act</span>
                ) : (
                  !readOnly && (
                    <DsButton
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove ${r.name}`}
                      onClick={() =>
                        edit((c) => {
                          const f = c.frameworks[kind];
                          f.requirements = f.requirements.filter((x) => x.id !== r.id);
                        })
                      }
                    >
                      Remove
                    </DsButton>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <CardFoot>
        <span>
          Items the Act requires for every rating are locked to Required and cannot be removed.
        </span>
      </CardFoot>

      {adding && (
        <RequirementDialog
          onClose={() => setAdding(false)}
          onSave={(requirement) =>
            edit((c) => {
              c.frameworks[kind].requirements.push(requirement);
            })
          }
        />
      )}
    </ConfigCard>
  );
}

function RequirementDialog({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (requirement: DueDiligenceRequirement) => void;
}) {
  const [name, setName] = useState('');
  const [basis, setBasis] = useState('RMCP');
  const [error, setError] = useState('');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add requirement</DialogTitle>
          <DialogDescription>
            It starts as not needed for Low, optional for Medium and required for High. Change that
            in the table afterwards.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) {
              setError('Describe the requirement.');
              return;
            }
            onSave({
              id: newId('r'),
              name: name.trim(),
              basis: basis.trim() || 'RMCP',
              low: 'none',
              medium: 'optional',
              high: 'required',
            });
            onClose();
          }}
        >
          <Field label="Requirement" htmlFor="requirement-name" error={error}>
            <Input
              id="requirement-name"
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              placeholder="For example, Bank statement for the last 3 months"
            />
          </Field>
          <Field
            label="Basis"
            htmlFor="requirement-basis"
            hint="The section of the Act, or “RMCP” if it is your own rule."
          >
            <Input
              id="requirement-basis"
              value={basis}
              maxLength={80}
              onChange={(e) => setBasis(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Add requirement</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
