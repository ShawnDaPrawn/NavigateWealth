/**
 * Who a calculation is for: a client on the system, or a person who is not
 * (a prospect, a what-if). The choice names the report and, for a client,
 * unlocks saved scenarios.
 */
import { useId } from 'react';
import { ClientPicker } from '../../../../../shared/ClientPicker';
import { Input } from '../../../../../ui/input';
import { Label } from '../../../../../ui/label';
import { DsCard, DsCardBody, DsCardHead, DsSegmented } from '../../../../layout/page';
import type { CalculatorSubject } from './subject';

const KINDS = [
  { value: 'client', label: 'Existing client' },
  { value: 'new', label: 'New person' },
] as const;

export function CalculatorSubjectCard({
  subject,
  onChange,
}: {
  subject: CalculatorSubject;
  onChange: (next: CalculatorSubject) => void;
}) {
  const nameId = useId();
  return (
    <DsCard>
      <DsCardHead
        title="Who is this for?"
        actions={
          <DsSegmented
            label="Who is this for?"
            value={subject.kind}
            options={KINDS}
            onChange={(kind) =>
              onChange(
                kind === 'client' ? { kind: 'client', client: null } : { kind: 'new', name: '' },
              )
            }
          />
        }
      />
      <DsCardBody>
        {subject.kind === 'client' ? (
          <ClientPicker
            selectedClient={subject.client}
            onSelect={(client) => onChange({ kind: 'client', client })}
          />
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={nameId}>Name on the report</Label>
            <Input
              id={nameId}
              value={subject.name}
              maxLength={120}
              autoComplete="off"
              onChange={(event) => onChange({ kind: 'new', name: event.target.value })}
            />
            <p className="ds-meta">Not saved to the system. Leave empty to print without a name.</p>
          </div>
        )}
      </DsCardBody>
    </DsCard>
  );
}
