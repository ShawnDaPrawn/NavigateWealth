/** Add a company or a trust to Compliance. The people behind it are added on its record. */
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../../../../ui/dialog';
import { DsButton } from '../../../../layout/page';
import {
  emptyEntityDetails,
  validateEntityDetails,
  type ComplianceEntity,
  type EntityDetails,
  type EntityKind,
} from '../../../../../../shared/compliance';
import { complianceApi, errorText } from '../../api';
import { useComplianceMutation } from '../../hooks';
import { usePeople } from '../../subjects';
import { EntityDetailsForm } from './EntityDetailsForm';
import { kindWord } from './entityHelpers';

export function EntityDialog({
  kind,
  onClose,
  onCreated,
}: {
  /** Null keeps the dialog closed. */
  kind: EntityKind | null;
  onClose: () => void;
  onCreated: (entity: ComplianceEntity) => void;
}) {
  return (
    <Dialog open={kind !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        {/* The title and description sit directly in the content so the dialog is named by them. */}
        <DialogTitle>Add a {kind ? kindWord(kind) : 'company'}</DialogTitle>
        <DialogDescription className="-mt-2">
          This record lives in Compliance only: it is not a client record. Type the details from the{' '}
          {kind === 'trust' ? 'trust deed and letters of authority' : 'registration documents'}.
          Nothing is checked against {kind === 'trust' ? 'the Master’s Office' : 'CIPC'}.
        </DialogDescription>
        {kind && <Body key={kind} kind={kind} onClose={onClose} onCreated={onCreated} />}
      </DialogContent>
    </Dialog>
  );
}

function Body({
  kind,
  onClose,
  onCreated,
}: {
  kind: EntityKind;
  onClose: () => void;
  onCreated: (entity: ComplianceEntity) => void;
}) {
  const { people } = usePeople();
  const advisers = useMemo(() => people.filter((p) => p.kind === 'staff'), [people]);
  const [details, setDetails] = useState<EntityDetails>(() => emptyEntityDetails(kind));
  const [tried, setTried] = useState(false);
  const create = useComplianceMutation((input: EntityDetails) => complianceApi.createEntity(input));
  const problems = validateEntityDetails(details);

  const submit = () => {
    setTried(true);
    if (problems.length) return;
    create.mutate(details, {
      onSuccess: (entity) => {
        toast.success(`${entity.name} added`);
        onCreated(entity);
      },
      onError: (e) => toast.error(errorText(e)),
    });
  };

  return (
    <>
      <EntityDetailsForm
        value={details}
        advisers={advisers}
        disabled={create.isPending}
        onChange={(patch) => setDetails((current) => ({ ...current, ...patch }))}
      />
      {tried && problems.length > 0 && (
        <p role="alert" className="text-[13px] text-red-700">
          {problems[0]}
        </p>
      )}
      <DialogFooter className="gap-2">
        <DsButton onClick={onClose} disabled={create.isPending}>
          Cancel
        </DsButton>
        <DsButton variant="primary" onClick={submit} disabled={create.isPending}>
          {create.isPending ? 'Adding…' : `Add the ${kindWord(kind)}`}
        </DsButton>
      </DialogFooter>
    </>
  );
}
