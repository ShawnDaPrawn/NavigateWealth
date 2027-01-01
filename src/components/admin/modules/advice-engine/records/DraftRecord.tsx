/**
 * An open record: what is still missing first, then the files and notes, then
 * every part of the record to change, with the document itself beside it.
 */
import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { AdviceContract } from '../../../../../shared/advice-records/contract';
import { openChecks } from '../../../../../shared/advice-records/figures';
import { recordGaps } from '../../../../../shared/advice-records/gaps';
import { emptyTopic } from '../../../../../shared/advice-records/record';
import {
  adviceRecordsApi,
  SUMMARY_PART,
  type RecordFile,
  type ShownRecord,
} from '../../../../../utils/advice-records/adviceRecordsApi';
import { useUnfinishedWork } from '../../../../shared/unsaved-changes';
import { DsButton, DsPage, DsSegmented, Notice, useConfirm } from '../../../layout/page';
import { BackLink } from '../../../layout/page/FilterControls';
import { AddTopicDialog } from './AddTopicDialog';
import { FiguresToCheck } from './FiguresToCheck';
import { Fold } from './Fold';
import { OpenPoints } from './OpenPoints';
import { DecisionPart, OverviewPart, PeoplePart, TopicPart } from './parts';
import { namesLine } from './namesLine';
import { RecordHeader } from './RecordHeader';
import { RecordPreview } from './RecordPreview';
import { SourcesCard } from './SourcesCard';
import { TOPICS_MAX } from './useContracts';
import { useMinWidth } from './useMinWidth';
import { useRecordDraft } from './useRecordDraft';
import { useRecordWriting } from './useRecordWriting';
import { WritingCard } from './WritingCard';

/** From here the document fits beside the fields. */
const SIDE_BY_SIDE = 1280;

const plural = (count: number, one: string, several: string) =>
  `${count} ${count === 1 ? one : several}`;

const said = (error: unknown) =>
  error instanceof Error ? error.message : 'That did not work. Try again.';

export function DraftRecord({
  shown,
  writeNow,
  onShown,
  onDownload,
  onDeleted,
  onClose,
}: {
  shown: ShownRecord;
  /** Just started: the assistant writes it straight away. */
  writeNow: boolean;
  /** The record as the server has it now: finished, or loaded again. */
  onShown: (shown: ShownRecord) => void;
  onDownload: () => Promise<void>;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const { record } = shown;
  const draft = useRecordDraft(record);
  const { content } = draft;
  const { confirm, confirmDialog } = useConfirm();
  const [files, setFiles] = useState<RecordFile[]>(shown.files);
  const [openParts, setOpenParts] = useState<ReadonlySet<string>>(new Set());
  const [view, setView] = useState<'fields' | 'document'>('fields');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const wide = useMinWidth(SIDE_BY_SIDE);
  const writing = useRecordWriting(record.id, draft, writeNow);
  const { leave, leaveDialog } = useUnfinishedWork({
    unfinished: draft.unsaved,
    message: 'The last change to this record is not saved yet.',
    onSave: draft.state === 'changed' ? undefined : draft.save,
  });

  const gaps = recordGaps(content);
  const gapsOf = (topicId: string | null) => gaps.filter((gap) => gap.topicId === topicId).length;
  const toggle = (part: string) =>
    setOpenParts((now) => {
      const next = new Set(now);
      if (!next.delete(part)) next.add(part);
      return next;
    });
  const openTopic = (topicId: string) => {
    setOpenParts((now) => new Set(now).add(topicId));
    requestAnimationFrame(() =>
      document.getElementById(`part-${topicId}`)?.scrollIntoView({ behavior: 'smooth' }),
    );
  };

  /** Runs something that leaves or replaces the draft, once everything is saved. */
  const afterSaving = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      if (await draft.save()) await work();
      else toast.error('The last change is not saved yet, so nothing was done.');
    } catch (error) {
      toast.error(said(error));
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    if (!draft.unsaved || (await draft.save())) onClose();
    else leave(onClose);
  };

  const finish = async () => {
    const checks = openChecks(content).length;
    const ok = await confirm({
      title: 'Finish this Record of Advice?',
      description: [
        gaps.length > 0
          ? `${plural(gaps.length, 'point is', 'points are')} still open and will be printed in it.`
          : 'Every question is answered.',
        checks > 0 ? `${plural(checks, 'amount is', 'amounts are')} not checked yet.` : '',
        'It is filed with the client’s documents and cannot be changed after this. To correct it you start a new version.',
      ]
        .filter(Boolean)
        .join(' '),
      confirmLabel: 'Finish',
    });
    if (!ok) return;
    await afterSaving(async () => {
      const done = await adviceRecordsApi.finish(record.id, draft.revisionNow());
      toast.success('The record is finished');
      onShown(done);
    });
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this draft?',
      description: 'The draft and the files on it are deleted. This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    try {
      await adviceRecordsApi.remove(record.id);
      toast.success('Draft deleted');
      onDeleted();
    } catch (error) {
      toast.error(said(error));
    }
  };

  const loadNewest = async () => {
    try {
      onShown(await adviceRecordsApi.get(record.id));
    } catch (error) {
      toast.error(said(error));
    }
  };

  const writeAgain = async (parts: string[] | undefined, what: string) => {
    const ok = await confirm({
      title: `Write ${what} again?`,
      description:
        'The assistant writes the text anew from the files, the notes and the answers. What was typed in the text is replaced. The answers stay.',
      confirmLabel: 'Write again',
    });
    if (ok) await writing.write({ parts, again: true });
  };

  const removeTopic = async (topicId: string, title: string) => {
    const ok = await confirm({
      title: 'Remove this topic?',
      description: `“${title}” and everything that is filled in for it are taken out of the record. The assistant then writes the summary and the next steps again.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    // Nothing of it may stay behind in the summary or the next steps.
    const others = content.topics.length > 1;
    draft.change((now) => ({
      ...now,
      topics: now.topics.filter(({ id }) => id !== topicId),
      overview: others ? now.overview : { ...now.overview, summary: '', nextSteps: [] },
    }));
    if (others && content.overview.summary.trim()) void writing.write({ parts: [SUMMARY_PART] });
    else writing.relist();
  };

  const addTopics = (contracts: AdviceContract[]) => {
    setAdding(false);
    const taken = content.topics.map(({ id }) => id);
    const added = contracts.map((contract) => {
      const topic = emptyTopic(contract, taken);
      taken.push(topic.id);
      return topic;
    });
    draft.change((now) => ({ ...now, topics: [...now.topics, ...added] }));
    void writing.write({ parts: [...added.map(({ id }) => id), SUMMARY_PART] });
  };

  const fields = writing.busy ? (
    <WritingCard what="The assistant is writing" />
  ) : (
    <>
      <OpenPoints
        key={writing.round}
        content={content}
        onChange={draft.change}
        onOpenTopic={openTopic}
      />
      <FiguresToCheck content={content} onChange={draft.change} />
      <SourcesCard
        recordId={record.id}
        content={content}
        files={files}
        onFiles={setFiles}
        onChange={draft.change}
        onWrite={() => void writing.write({})}
        busy={busy}
      />
      {content.topics.map((topic) => (
        <Fold
          key={topic.id}
          id={`part-${topic.id}`}
          title={topic.contract.title}
          about={topic.recommendation || 'No recommendation yet'}
          gaps={gapsOf(topic.id)}
          open={openParts.has(topic.id)}
          onToggle={() => toggle(topic.id)}
        >
          <TopicPart
            topic={topic}
            busy={busy}
            onChange={draft.change}
            onWriteAgain={() => void writeAgain([topic.id], 'this part')}
            onRemove={() => void removeTopic(topic.id, topic.contract.title)}
          />
        </Fold>
      ))}
      {content.topics.length < TOPICS_MAX && (
        <DsButton className="justify-self-start" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" />
          Add a topic
        </DsButton>
      )}
      <Fold
        id="part-overview"
        title="Summary and goals"
        about={content.overview.summary || 'Nothing written yet'}
        open={openParts.has('overview')}
        onToggle={() => toggle('overview')}
      >
        <OverviewPart content={content} onChange={draft.change} />
      </Fold>
      <Fold
        id="part-people"
        title={
          content.people.length > 1 ? 'The clients and the adviser' : 'The client and the adviser'
        }
        about={namesLine([...record.clientNames, content.adviser.name])}
        open={openParts.has('people')}
        onToggle={() => toggle('people')}
      >
        <PeoplePart content={content} onChange={draft.change} />
      </Fold>
      <Fold
        id="part-decision"
        title="What the client decided"
        about={
          content.decision.kind === 'open' ? 'The client chooses when signing' : 'Filled in already'
        }
        open={openParts.has('decision')}
        onToggle={() => toggle('decision')}
      >
        <DecisionPart content={content} onChange={draft.change} />
      </Fold>
    </>
  );

  const pages = <RecordPreview id={record.id} revision={draft.revision} title="Record of Advice" />;
  const saved = { saved: 'Saved', saving: 'Saving', failed: 'Not saved', changed: 'Not saved' };

  return (
    <DsPage>
      <BackLink label="Back to records" onClick={() => void close()} />
      <RecordHeader
        record={record}
        adviserName={content.adviser.name}
        saved={saved[draft.state]}
        menu={[
          {
            label: 'Write everything again',
            onSelect: () => void writeAgain(undefined, 'the whole record'),
          },
          { label: 'Delete draft', onSelect: () => void remove(), destructive: true },
        ]}
        actions={
          <>
            <DsButton disabled={busy || writing.busy} onClick={() => void afterSaving(onDownload)}>
              <Download aria-hidden="true" />
              Download draft
            </DsButton>
            <DsButton
              variant="primary"
              disabled={busy || writing.busy || draft.state === 'changed'}
              onClick={() => void finish()}
            >
              Finish
            </DsButton>
          </>
        }
      />
      {draft.state === 'changed' && (
        <Notice
          kind="attention"
          title="This record was changed somewhere else."
          action={
            <DsButton size="sm" onClick={() => void loadNewest()}>
              Show the newest
            </DsButton>
          }
        >
          What you typed since then is not saved.
        </Notice>
      )}
      {draft.state === 'failed' && (
        <Notice
          kind="error"
          title="The last change is not saved."
          action={
            <DsButton size="sm" onClick={() => void draft.save()}>
              Save again
            </DsButton>
          }
        >
          {draft.problem}
        </Notice>
      )}
      {writing.problem && (
        <Notice
          kind="error"
          title={writing.problem}
          action={
            <DsButton size="sm" onClick={() => void writing.write({})}>
              Try again
            </DsButton>
          }
        />
      )}
      {wide ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-5">
          <div className="grid min-w-0 gap-4">{fields}</div>
          <aside
            aria-label="The document"
            className="sticky top-4 max-h-[calc(100dvh-6.5rem)] overflow-y-auto rounded-[6px] bg-nw-paper-2 p-4"
          >
            {pages}
          </aside>
        </div>
      ) : (
        <>
          <DsSegmented
            label="Show"
            value={view}
            onChange={setView}
            options={[
              { value: 'fields', label: 'Record' },
              { value: 'document', label: 'Document' },
            ]}
          />
          {view === 'fields' ? <div className="grid min-w-0 gap-4">{fields}</div> : pages}
        </>
      )}
      {adding && (
        <AddTopicDialog
          room={TOPICS_MAX - content.topics.length}
          onAdd={addTopics}
          onClose={() => setAdding(false)}
        />
      )}
      {confirmDialog}
      {leaveDialog}
    </DsPage>
  );
}
