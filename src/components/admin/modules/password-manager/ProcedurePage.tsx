/**
 * One procedure as a page of its own (?tab=skills&procedure=<id>|new): read
 * the published version, or edit it. Super admins only, like the whole hub.
 */
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { ManualRecord } from '../../../../shared/operating-manual';
import { Button } from '../../../ui/button';
import { Skeleton } from '../../../ui/skeleton';
import { DsMeta, DsPill, ErrorState } from '../../layout/page';
import { ManualInstructions } from '../../components/ManualInstructions';
import { useProcedure } from './hooks';
import { ProcedureEditor } from './ProcedureEditor';
import { procedureStatus } from './skillRows';

function Header({
  title,
  record,
  onBack,
  onEdit,
}: {
  title: string;
  record?: ManualRecord;
  onBack: () => void;
  onEdit?: () => void;
}) {
  const status = record && procedureStatus(record);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="grid min-w-0 gap-1">
        <Button variant="ghost" size="sm" className="-ml-2 w-fit" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          Back to skills
        </Button>
        <h1 className="text-2xl font-semibold text-nw-ink [overflow-wrap:anywhere]">{title}</h1>
        {record && (
          <DsMeta className="[overflow-wrap:anywhere]">
            Procedure{record.category ? ' · ' + record.category : ''}
          </DsMeta>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {status && <DsPill tone={status.tone}>{status.label}</DsPill>}
        {onEdit && <Button onClick={onEdit}>Edit procedure</Button>}
      </div>
    </div>
  );
}

export function ProcedurePage({ id, onClose }: { id: string; onClose: () => void }) {
  const record = useProcedure(id);
  const [editing, setEditing] = useState(false);

  if (id === 'new')
    return (
      <div className="grid min-w-0 gap-5">
        <Header title="New procedure" onBack={onClose} />
        <ProcedureEditor close={onClose} />
      </div>
    );
  if (record.isError)
    return (
      <div className="grid min-w-0 gap-5">
        <Header title="Procedure" onBack={onClose} />
        <ErrorState title="This procedure did not open" onRetry={() => void record.refetch()} />
      </div>
    );
  if (!record.data)
    return (
      <div className="grid min-w-0 gap-5">
        <Header title="Procedure" onBack={onClose} />
        <Skeleton className="h-32 w-full" aria-label="Loading the procedure" />
      </div>
    );

  const skill = record.data;
  // A draft or a suspended procedure opens in the editor; a published one is read first.
  const edit = skill.state !== 'published' || editing;
  return (
    <div className="grid min-w-0 gap-5">
      <Header
        title={skill.title}
        record={skill}
        onBack={onClose}
        onEdit={edit ? undefined : () => setEditing(true)}
      />
      {edit ? (
        <ProcedureEditor key={skill.id + skill.version} record={skill} close={onClose} />
      ) : (
        <ManualInstructions skill={skill} />
      )}
    </div>
  );
}
