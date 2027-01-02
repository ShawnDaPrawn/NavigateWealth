/**
 * Starting a Record of Advice, on one page: who it is for, what it is about, and
 * what the adviser has. From there the assistant writes it.
 */
import { useState } from 'react';
import { Loader2, Plus, UserPlus } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { adviceRecordsApi } from '../../../../../utils/advice-records/adviceRecordsApi';
import { useUnfinishedWork } from '../../../../shared/unsaved-changes';
import { Skeleton } from '../../../../ui/skeleton';
import { DsButton, DsCard, DsCardBody, DsCardHead, DsPage, ErrorState } from '../../../layout/page';
import { BackLink } from '../../../layout/page/FilterControls';
import { ClientChoice, type ChosenClient } from './ClientChoice';
import { TextField } from './fields';
import { FilesField } from './FilesField';
import { readSource } from './sourceFile';
import { TopicPicker } from './TopicPicker';
import { TOPICS_MAX, useContracts } from './useContracts';

export function NewRecord({
  client = null,
  onStarted,
  onClose,
}: {
  /** Chosen already, when it is started from a client's page. */
  client?: ChosenClient | null;
  /** The record exists; `write` when the assistant is to write it. */
  onStarted: (id: string, write: boolean) => void;
  onClose: () => void;
}) {
  const contracts = useContracts();
  const [first, setFirst] = useState<ChosenClient | null>(client);
  const [second, setSecond] = useState<ChosenClient | null>(null);
  const [joint, setJoint] = useState(false);
  const [topics, setTopics] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [notes, setNotes] = useState('');
  const [step, setStep] = useState('');

  const { leave, finish, leaveDialog } = useUnfinishedWork({
    unfinished: !!(
      (first && first.id !== client?.id) ||
      topics.length > 0 ||
      files.length > 0 ||
      notes.trim()
    ),
    message: 'This record is not started yet. What you filled in here will be lost.',
  });

  const toggle = (id: string) =>
    setTopics((now) => {
      if (now.includes(id)) return now.filter((one) => one !== id);
      if (now.length >= TOPICS_MAX) {
        toast.error(`A record takes ${TOPICS_MAX} topics at most.`);
        return now;
      }
      return [...now, id];
    });

  const start = async (write: boolean) => {
    if (!first) return;
    setStep('Starting the record');
    try {
      const { record } = await adviceRecordsApi.create({
        clientId: first.id,
        secondClientId: joint && second ? second.id : undefined,
        topics,
        notes,
      });
      const missed: string[] = [];
      for (const [at, one] of files.entries()) {
        setStep(`Adding file ${at + 1} of ${files.length}`);
        try {
          const { file, text } = await readSource(one);
          await adviceRecordsApi.addFile(record.id, file, text);
        } catch {
          missed.push(one.name);
        }
      }
      if (missed.length > 0) {
        toast.error(`Not added: ${missed.join(', ')}. Add it again on the record.`);
      }
      finish();
      // The assistant waits when a file is missing: it would write without it.
      onStarted(record.id, write && missed.length === 0);
    } catch (error) {
      setStep('');
      toast.error(error instanceof Error ? error.message : 'The record could not be started.');
    }
  };

  const helpful = [
    ...new Set(
      (contracts.data ?? [])
        .filter(({ id }) => topics.includes(id))
        .flatMap(({ documents }) => documents),
    ),
  ];
  const ready = !!first && topics.length > 0;

  return (
    <DsPage>
      <BackLink label="Back to records" onClick={() => leave(onClose)} />
      <h1 className="m-0 text-[26px] leading-tight font-semibold tracking-tight text-nw-ink">
        New Record of Advice
      </h1>

      <DsCard>
        <DsCardHead
          title="Who is it for?"
          actions={
            <Link
              to="/admin?module=clients&add=single"
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-nw-violet underline-offset-2 hover:underline"
            >
              <UserPlus className="size-4" aria-hidden="true" />
              Add a new client
            </Link>
          }
        />
        <DsCardBody className="grid gap-3">
          <div className="grid items-start gap-3 md:grid-cols-2">
            <ClientChoice
              label="Client"
              chosen={first}
              onChoose={setFirst}
              leaveOut={second?.id}
              autoFocus
            />
            {joint && (
              <ClientChoice
                label="Second client"
                chosen={second}
                onChoose={setSecond}
                leaveOut={first?.id}
              />
            )}
          </div>
          <DsButton
            size="sm"
            className="justify-self-start"
            onClick={() => {
              setJoint(!joint);
              setSecond(null);
            }}
          >
            {!joint && <Plus aria-hidden="true" />}
            {joint ? 'For one client only' : 'Add a second client'}
          </DsButton>
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead
          title="What is the advice about?"
          actions={
            topics.length > 0 && (
              <span className="text-[13px] text-nw-text-3" role="status">
                {topics.length} chosen
              </span>
            )
          }
        />
        <DsCardBody>
          {contracts.data ? (
            <TopicPicker contracts={contracts.data} chosen={topics} onToggle={toggle} />
          ) : contracts.isError ? (
            <ErrorState
              title="The topics did not load"
              details={contracts.error.message}
              onRetry={() => void contracts.refetch()}
            />
          ) : (
            <Skeleton className="h-64" aria-label="Loading the topics" />
          )}
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead title="What do you have?" />
        <DsCardBody className="grid gap-4">
          {helpful.length > 0 && (
            <p className="m-0 text-sm text-nw-text-2">Useful for this: {helpful.join(', ')}.</p>
          )}
          <FilesField
            files={files.map((file, at) => ({
              key: `${file.name}/${at}`,
              ...{ name: file.name, bytes: file.size },
              onRemove: step ? undefined : () => setFiles(files.filter((one) => one !== file)),
            }))}
            onAdd={step ? undefined : (added) => setFiles((now) => [...now, ...added])}
          />
          <TextField
            label="Your notes"
            hint="What the client asked for, what you recommend and why. A few lines are enough."
            value={notes}
            onChange={setNotes}
          />
          <p className="m-0 text-[13px] text-nw-text-3">
            The assistant reads these files and notes. Identity, tax, bank and policy numbers are
            taken out first.
          </p>
        </DsCardBody>
      </DsCard>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {step ? (
          <span role="status" className="flex items-center gap-2 text-sm text-nw-text-2">
            <Loader2 className="size-4 animate-spin text-nw-violet" aria-hidden="true" />
            {step}
          </span>
        ) : (
          !ready && (
            <span className="text-[13px] text-nw-text-3">
              {first ? 'Choose what the advice is about to go on.' : 'Choose a client to go on.'}
            </span>
          )
        )}
        <DsButton disabled={!ready || !!step} onClick={() => void start(false)}>
          Fill it in myself
        </DsButton>
        <DsButton variant="primary" disabled={!ready || !!step} onClick={() => void start(true)}>
          Write the record
        </DsButton>
      </div>
      {leaveDialog}
    </DsPage>
  );
}
