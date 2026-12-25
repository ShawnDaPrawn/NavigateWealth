/** What has happened to a submission since it came in, oldest first. */
import { DsCard, DsCardBody, DsCardHead } from '../../../layout/page';
import type { useTaskGlance } from '../../tasks/shell';
import { RECEIVED_FROM } from '../constants';
import { receivedAt } from '../submissionInbox';
import type { Submission } from '../types';

/** A busy card has more, and its own page shows it all. */
const SHOWN = 10;

interface Entry {
  key: string;
  at?: string;
  what: string;
  who?: string;
}

function made({ maker, madeBy, madeAt }: NonNullable<Submission['task']>): Entry {
  if (maker) return { key: 'made', at: madeAt, what: 'Made a task', who: maker };
  return { key: 'made', at: madeAt, what: madeBy ? 'Made a task' : 'Task made automatically' };
}

export function SubmissionHistory({
  submission,
  glance,
}: {
  submission: Submission;
  glance: ReturnType<typeof useTaskGlance>;
}) {
  const { task, status, submittedAt, sourceChannel, completedAt } = submission;
  // Until something has happened, the line under the title says it all.
  if (!task && !(status === 'completed' && completedAt)) return null;

  const since = (glance?.data?.history ?? []).filter(({ kind }) => kind !== 'created');
  const entries: Entry[] = [
    {
      key: 'received',
      at: submittedAt,
      what: 'Received from ' + (RECEIVED_FROM[sourceChannel] ?? sourceChannel),
    },
  ];
  if (task) entries.push(made(task));
  else entries.push({ key: 'handled', at: completedAt, what: 'Marked as handled without a task' });
  const earlier = since.length - SHOWN;
  if (earlier > 0)
    entries.push({ key: 'earlier', what: `${earlier} earlier on the task, not shown here` });
  for (const { id, createdAt, text, authorName, userName } of since.slice(-SHOWN))
    entries.push({ key: id, at: createdAt, what: text, who: authorName || userName });

  return (
    <DsCard>
      <DsCardHead title="History" />
      <DsCardBody>
        <ol aria-label="History" className="m-0 grid list-none divide-y divide-nw-line-2 p-0">
          {entries.map(({ key, at, what, who }) => (
            <li
              key={key}
              className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 py-2.5 text-sm first:pt-0 last:pb-0"
            >
              <span className="text-nw-text-3">
                {at && <time dateTime={at}>{receivedAt(at)}</time>}
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="line-clamp-4 whitespace-pre-wrap text-nw-ink">{what}</span>
                {who && <span className="block text-nw-text-3">{who}</span>}
              </span>
            </li>
          ))}
        </ol>
        {glance?.isError && (
          <p className="mt-3 text-sm text-nw-text-3">The task’s own history could not be loaded.</p>
        )}
      </DsCardBody>
    </DsCard>
  );
}
