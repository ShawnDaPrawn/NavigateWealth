/** Changes what a record asks, explains and discloses for one kind of advice, or adds one. */
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ADVICE_GROUPS,
  type AdviceGroup,
  type ContractEntry,
} from '../../../../../shared/advice-records/contract';
import { TEXT_LENGTH } from '../../../../../shared/advice-records/record';
import {
  adviceRecordsApi,
  type ContractsChanged,
  type SentContract,
} from '../../../../../utils/advice-records/adviceRecordsApi';
import { adviceEngineKeys } from '../../../../../utils/queryKeys';
import { useUnfinishedWork } from '../../../../shared/unsaved-changes/useUnfinishedWork';
import { Input } from '../../../../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { Switch } from '../../../../ui/switch';
import { DsButton, DsCard, DsCardBody, DsPage, useConfirm } from '../../../layout/page';
import { BackLink } from '../../../layout/page/FilterControls';
import { FieldLabel, PointsField, RowsField } from './fields';

type Lists = 'covers' | 'compares' | 'costs' | 'disclosures' | 'documents' | 'rules';
const LISTS: ReadonlyArray<{ key: Lists; label: string; one: string; maxLength?: number }> = [
  { key: 'covers', label: 'What the advice explains', one: 'point' },
  // These two become the names of rows in a record.
  {
    key: 'compares',
    label: 'What is compared, the old with the new',
    one: 'feature',
    maxLength: TEXT_LENGTH.name,
  },
  { key: 'costs', label: 'Which costs are shown', one: 'cost', maxLength: TEXT_LENGTH.name },
  { key: 'disclosures', label: 'What is disclosed, word for word', one: 'disclosure' },
  { key: 'documents', label: 'Useful files', one: 'file' },
  { key: 'rules', label: 'Rules it follows', one: 'rule' },
];
const EMPTY: SentContract['contract'] = {
  ...{ group: 'Risk cover', title: '', about: '', questions: [] },
  ...{ covers: [], compares: [], costs: [], disclosures: [], documents: [], rules: [] },
};
interface Question {
  id: string;
  label: string;
  ask: string;
}

export function ContractEditor({
  entry: newest,
  onClose,
}: {
  /** Null for a new one. */
  entry: ContractEntry | null;
  onClose: () => void;
}) {
  // The one that was opened: a version a colleague saves meanwhile must not
  // pass for the one these changes were made to.
  const [entry] = useState(newest);
  const client = useQueryClient();
  const id = useId();
  const { confirm, confirmDialog } = useConfirm();
  const [contract, setContract] = useState<SentContract['contract']>(entry?.contract ?? EMPTY);
  const [hidden, setHidden] = useState(entry?.hidden ?? false);
  const [busy, setBusy] = useState(false);
  const changed = contract !== (entry?.contract ?? EMPTY) || hidden !== (entry?.hidden ?? false);
  const { leave, finish, leaveDialog } = useUnfinishedWork({
    unfinished: changed,
    message: 'What you changed in this contract is not saved yet.',
  });

  const set = (over: Partial<SentContract['contract']>) =>
    setContract((now) => ({ ...now, ...over }));
  const during = async (work: () => Promise<ContractsChanged>, done: string) => {
    setBusy(true);
    try {
      const { contracts } = await work();
      // The short list a new record is started from goes stale with it.
      void client.invalidateQueries({
        queryKey: adviceEngineKeys.records.contracts(),
        exact: true,
      });
      client.setQueryData(adviceEngineKeys.records.contractEntries(), contracts);
      toast.success(done);
      finish();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That did not work. Try again.');
      void client.invalidateQueries({ queryKey: adviceEngineKeys.records.contractEntries() });
      setBusy(false);
    }
  };
  const save = () => {
    const questions = contract.questions.map(({ id: own, ...words }) =>
      own ? { id: own, ...words } : words,
    );
    const sent = { version: entry?.version ?? 0, hidden, contract: { ...contract, questions } };
    return during(
      () =>
        entry
          ? adviceRecordsApi.saveContract(entry.contract.id, sent)
          : adviceRecordsApi.addContract(sent),
      'Contract saved',
    );
  };
  const reset = async () => {
    if (!entry) return;
    const own = entry.from === 'own';
    const ok = await confirm({
      title: own ? 'Delete this contract?' : 'Go back to the original wording?',
      description: own
        ? 'It can no longer be chosen for a new record. Records that use it keep it.'
        : 'Everything that was changed in this contract is undone. Records that use it keep it as it was.',
      confirmLabel: own ? 'Delete contract' : 'Undo the changes',
      destructive: true,
    });
    if (ok) {
      await during(
        () => adviceRecordsApi.resetContract(entry.contract.id),
        own ? 'Contract deleted' : 'The original wording is back',
      );
    }
  };

  return (
    <DsPage>
      <BackLink label="Back to contracts" onClick={() => leave(onClose)} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="grid min-w-0 gap-2">
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] text-nw-ink">
            {entry?.contract.title ?? 'New contract'}
          </h1>
          <p className="m-0 max-w-[70ch] text-sm text-nw-text-3">
            A change counts for new records. A record that exists keeps the contract it was started
            with. Nothing in it is required of the adviser.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          {entry && entry.from !== 'library' && (
            <DsButton disabled={busy} onClick={() => void reset()}>
              {entry.from === 'own' ? 'Delete' : 'Original wording'}
            </DsButton>
          )}
          <DsButton
            variant="primary"
            disabled={busy || !changed || !contract.title.trim()}
            onClick={() => void save()}
          >
            {busy ? 'Saving' : 'Save'}
          </DsButton>
        </div>
      </div>
      <DsCard>
        <DsCardBody className="grid gap-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="grid content-start gap-1.5">
              <FieldLabel id={`${id}-title`}>Name</FieldLabel>
              <Input
                id={`${id}-title`}
                maxLength={120}
                value={contract.title}
                onChange={(event) => set({ title: event.target.value })}
              />
            </div>
            <div className="grid content-start gap-1.5">
              <FieldLabel id={`${id}-group`}>Group</FieldLabel>
              <Select
                value={contract.group}
                onValueChange={(group) => set({ group: group as AdviceGroup })}
              >
                <SelectTrigger id={`${id}-group`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ADVICE_GROUPS.map((group) => (
                    <SelectItem key={group} value={group}>
                      {group}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-1.5">
            <FieldLabel id={`${id}-about`}>In one line</FieldLabel>
            <Input
              id={`${id}-about`}
              maxLength={TEXT_LENGTH.name}
              value={contract.about}
              onChange={(event) => set({ about: event.target.value })}
            />
          </div>
          <div className="flex items-center gap-3">
            <Switch
              id={`${id}-offered`}
              checked={!hidden}
              onCheckedChange={(offered) => setHidden(!offered)}
            />
            <FieldLabel id={`${id}-offered`}>Offered for new records</FieldLabel>
          </div>
        </DsCardBody>
      </DsCard>
      <DsCard>
        <DsCardBody className="grid gap-6">
          <RowsField<Question>
            label="What the adviser is asked"
            one="question"
            rows={contract.questions.map((one) => ({ id: '', ...one }))}
            columns={[
              { key: 'label', label: 'Name in the record' },
              { key: 'ask', label: 'Question', grow: 2 },
            ]}
            empty={{ id: '', label: '', ask: '' }}
            onChange={(questions) => set({ questions })}
          />
          {LISTS.map(({ key, label, one, maxLength }) => (
            <PointsField
              key={key}
              label={label}
              one={one}
              values={contract[key]}
              maxLength={maxLength}
              onChange={(values) => set({ [key]: values })}
            />
          ))}
        </DsCardBody>
      </DsCard>
      {confirmDialog}
      {leaveDialog}
    </DsPage>
  );
}
