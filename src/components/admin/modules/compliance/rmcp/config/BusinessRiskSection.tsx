/** Business risk assessment: where the practice itself is exposed (FICA s42(2)(a)). */
import { useState, type ReactNode } from 'react';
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
import { DsButton, DsState } from '../../../../layout/page';
import type { BusinessRiskRow } from '../../../../../../shared/compliance';
import { BandPill, Field } from '../../parts';
import { CardFoot, Choice, ConfigCard, type SectionProps } from './configParts';
import { BAND_OPTIONS, newId } from './configHelpers';

export function BusinessRiskSection({ config, edit, readOnly }: SectionProps) {
  const [open, setOpen] = useState<BusinessRiskRow | 'new' | null>(null);
  const rows = config.businessRisk;

  return (
    <ConfigCard
      title="Business risk assessment"
      hint="Where the practice itself is exposed to money laundering, terrorist financing and proliferation financing, before and after controls."
      actions={
        !readOnly && (
          <DsButton size="sm" onClick={() => setOpen('new')}>
            Add area
          </DsButton>
        )
      }
    >
      {rows.length === 0 ? (
        <DsState title="No risk areas yet">
          Add each area of the practice and say how exposed it is before and after your controls.
        </DsState>
      ) : (
        <ul>
          <li
            aria-hidden="true"
            className="hidden gap-4 border-b border-nw-line-soft px-5 py-2 text-xs font-semibold text-nw-text-3 lg:grid lg:grid-cols-[1.1fr_1.6fr_7rem_1.6fr_7rem_4rem]"
          >
            <span>Area</span>
            <span>What we see</span>
            <span>Before controls</span>
            <span>Controls</span>
            <span>After controls</span>
            <span />
          </li>
          {rows.map((row) => (
            <li
              key={row.id}
              className="grid gap-x-4 gap-y-2 border-t border-nw-line-soft px-5 py-3 text-sm first:border-t-0 lg:grid-cols-[1.1fr_1.6fr_7rem_1.6fr_7rem_4rem] lg:items-start"
            >
              <b className="font-semibold text-nw-ink">{row.area}</b>
              <Cell label="What we see">{row.observation || 'Nothing written yet'}</Cell>
              <Cell label="Before controls">
                <BandPill band={row.inherent} />
              </Cell>
              <Cell label="Controls">{row.controls || 'Nothing written yet'}</Cell>
              <Cell label="After controls">
                <BandPill band={row.residual} />
              </Cell>
              {!readOnly && (
                <DsButton
                  size="sm"
                  variant="ghost"
                  className="justify-self-start lg:justify-self-end"
                  aria-label={`Edit ${row.area}`}
                  onClick={() => setOpen(row)}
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
          Review this when products, the client base or the way you deal with clients change.
        </span>
      </CardFoot>

      {open && (
        <RiskAreaDialog
          row={open === 'new' ? null : open}
          onClose={() => setOpen(null)}
          onSave={(row) =>
            edit((c) => {
              const at = c.businessRisk.findIndex((r) => r.id === row.id);
              if (at >= 0) c.businessRisk[at] = row;
              else c.businessRisk.push(row);
            })
          }
          onDelete={(id) =>
            edit((c) => {
              c.businessRisk = c.businessRisk.filter((r) => r.id !== id);
            })
          }
        />
      )}
    </ConfigCard>
  );
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 text-nw-text">
      <span className="mr-2 text-xs font-semibold text-nw-text-3 lg:hidden">{label}</span>
      {children}
    </div>
  );
}

function RiskAreaDialog({
  row,
  onClose,
  onSave,
  onDelete,
}: {
  row: BusinessRiskRow | null;
  onClose: () => void;
  onSave: (row: BusinessRiskRow) => void;
  onDelete: (id: string) => void;
}) {
  const [form, setForm] = useState<BusinessRiskRow>(
    row ?? {
      id: newId('b'),
      area: '',
      observation: '',
      inherent: 'low',
      controls: '',
      residual: 'low',
    },
  );
  const [error, setError] = useState('');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{row ? 'Edit risk area' : 'Add risk area'}</DialogTitle>
          <DialogDescription>
            Say what you see in this part of the practice, how risky it is on its own, and how risky
            it is once your controls are in place.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.area.trim()) {
              setError('Give the area a name.');
              return;
            }
            onSave({ ...form, area: form.area.trim() });
            onClose();
          }}
        >
          <Field label="Area" htmlFor="bra-area" error={error}>
            <Input
              id="bra-area"
              value={form.area}
              maxLength={120}
              onChange={(e) => setForm({ ...form, area: e.target.value })}
              placeholder="For example, Products and services"
            />
          </Field>
          <Field label="What we see" htmlFor="bra-observation">
            <Textarea
              id="bra-observation"
              rows={3}
              maxLength={800}
              value={form.observation}
              onChange={(e) => setForm({ ...form, observation: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Risk before controls" htmlFor="bra-inherent">
              <Choice
                id="bra-inherent"
                value={form.inherent}
                options={BAND_OPTIONS}
                onChange={(inherent) => setForm({ ...form, inherent })}
              />
            </Field>
            <Field label="Risk after controls" htmlFor="bra-residual">
              <Choice
                id="bra-residual"
                value={form.residual}
                options={BAND_OPTIONS}
                onChange={(residual) => setForm({ ...form, residual })}
              />
            </Field>
          </div>
          <Field label="Controls" htmlFor="bra-controls">
            <Textarea
              id="bra-controls"
              rows={3}
              maxLength={800}
              value={form.controls}
              onChange={(e) => setForm({ ...form, controls: e.target.value })}
            />
          </Field>
          <DialogFooter>
            {row && (
              <Button
                type="button"
                variant="ghost"
                className="text-red-700 sm:mr-auto"
                onClick={() => {
                  onDelete(row.id);
                  onClose();
                }}
              >
                Delete area
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
