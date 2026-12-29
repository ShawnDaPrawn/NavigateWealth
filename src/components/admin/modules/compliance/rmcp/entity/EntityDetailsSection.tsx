/** The details of a company or trust on its own record. */
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useUnfinishedWork } from '../../../../../shared/unsaved-changes';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  useConfirm,
} from '../../../../layout/page';
import {
  validateEntityDetails,
  type ComplianceEntity,
  type EntityDetails,
} from '../../../../../../shared/compliance';
import { complianceApi, errorText } from '../../api';
import { formatDate } from '../../format';
import { useComplianceMutation, type ComplianceAccess } from '../../hooks';
import { usePeople } from '../../subjects';
import { EntityDetailsForm } from './EntityDetailsForm';
import { detailsOf } from './entityHelpers';

export function EntityDetailsSection({
  entity,
  access,
  locked,
  hasReports,
  onRemoved,
}: {
  entity: ComplianceEntity;
  access: ComplianceAccess;
  locked: boolean;
  hasReports: boolean;
  onRemoved: () => void;
}) {
  const { people } = usePeople();
  const advisers = useMemo(() => people.filter((p) => p.kind === 'staff'), [people]);
  const { confirm, confirmDialog } = useConfirm();
  // Only what was changed here: the rest always shows what is stored.
  const [changed, setChanged] = useState<Partial<EntityDetails>>({});
  const [tried, setTried] = useState(false);
  const stored = detailsOf(entity);
  const details: EntityDetails = { ...stored, ...changed };

  const save = useComplianceMutation((input: EntityDetails) => {
    const { kind: _kind, ...rest } = input;
    return complianceApi.updateEntity(entity.id, rest);
  });
  const remove = useComplianceMutation(() => complianceApi.deleteEntity(entity.id));

  const disabled = locked || !access.canEdit;
  const problems = validateEntityDetails(details);
  const dirty = JSON.stringify(details) !== JSON.stringify(stored);

  /** Whether it was stored. */
  const store = async () => {
    setTried(true);
    if (problems.length) return false;
    try {
      await save.mutateAsync(details);
    } catch (error) {
      toast.error(errorText(error));
      return false;
    }
    toast.success('Details saved');
    setTried(false);
    setChanged((now) => (now === changed ? {} : now));
    return true;
  };
  const { finish, leaveDialog } = useUnfinishedWork({
    unfinished: dirty && !disabled,
    message: 'The changes to these details are not saved yet.',
    onSave: store,
  });

  const removeEntity = async () => {
    const ok = await confirm({
      title: `Remove ${entity.name}?`,
      description:
        'Use this only for a record added by mistake. It has no risk report, so nothing else is lost.',
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(undefined, {
      onSuccess: () => {
        toast.success(`${entity.name} removed`);
        finish();
        onRemoved();
      },
      onError: (e) => toast.error(errorText(e)),
    });
  };

  return (
    <DsCard>
      <DsCardHead title="Details" />
      <DsCardBody className="grid gap-4">
        <EntityDetailsForm
          value={details}
          advisers={advisers}
          disabled={disabled || save.isPending}
          onChange={(patch) => setChanged((now) => ({ ...now, ...patch }))}
        />
        {tried && problems.length > 0 && (
          <p role="alert" className="text-[13px] text-red-700">
            {problems[0]}
          </p>
        )}
        <DsMeta>
          Last changed {formatDate(entity.updatedAt)} by {entity.updatedBy || 'unknown'}. A risk
          report confirms these details against the registration document.
        </DsMeta>
        {!disabled && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {hasReports ? (
              <span />
            ) : (
              <DsButton
                variant="ghost"
                disabled={remove.isPending}
                onClick={() => void removeEntity()}
              >
                Remove this record
              </DsButton>
            )}
            <DsButton
              variant="primary"
              disabled={!dirty || save.isPending}
              onClick={() => void store()}
            >
              {save.isPending ? 'Saving' : 'Save details'}
            </DsButton>
          </div>
        )}
      </DsCardBody>
      {confirmDialog}
      {leaveDialog}
    </DsCard>
  );
}
