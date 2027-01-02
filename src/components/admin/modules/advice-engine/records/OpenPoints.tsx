/**
 * What the record does not say yet, in one list with a place to type each
 * answer. An answered one stays where it is until the record is opened or
 * written again, so the list does not jump while somebody types in it.
 */
import { useId, useState } from 'react';
import { Check, X } from 'lucide-react';
import { recordGaps, type Gap } from '../../../../../shared/advice-records/gaps';
import type { AdviceRecordContent } from '../../../../../shared/advice-records/record';
import { cn } from '../../../../ui/utils';
import { Textarea } from '../../../../ui/textarea';
import { DsButton, DsCard, DsCardBody, DsCardHead, DsPill } from '../../../layout/page';
import { answerTo, openLines } from './contentChanges';
import type { ContentChange } from './useRecordDraft';

const keyOf = ({ kind, topicId, field }: Gap) => `${kind}/${topicId ?? ''}/${field}`;

/** What a point with several lines is called, and what can be said of a line in one press. */
const LINES: Partial<Record<Gap['kind'], { title: string; none: string; about: string }>> = {
  comparison: {
    title: 'The comparison of the old with the new',
    none: 'Does not apply',
    about: 'Choose what does not apply, and fill in the rest.',
  },
  costs: {
    title: 'The amounts',
    none: 'None',
    about: 'Choose where there is none, and fill in the rest.',
  },
};

/** One that is answered in its topic, where its fields are. */
function Elsewhere({
  gap,
  content,
  onChange,
  onOpen,
}: {
  gap: Gap;
  content: AdviceRecordContent;
  onChange: (change: ContentChange) => void;
  onOpen: () => void;
}) {
  const words = LINES[gap.kind];
  const lines = openLines(gap, content);
  return (
    <div className="grid min-w-0 flex-1 gap-2">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-sm text-nw-ink">{words?.title ?? gap.ask}</span>
        <DsButton
          size="sm"
          className="-my-1 shrink-0"
          aria-label={`Fill in: ${words?.title ?? gap.label}`}
          onClick={onOpen}
        >
          Fill in
        </DsButton>
      </div>
      {words && lines.length > 0 && (
        <>
          <p className="m-0 text-[13px] text-nw-text-3">{words.about}</p>
          <div className="flex flex-wrap gap-1.5">
            {lines.map(({ name, none }) => (
              <button
                key={name}
                type="button"
                aria-label={`${words.none}: ${name}`}
                onClick={() => onChange(none)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-[4px] border border-nw-line bg-white px-2.5 py-1 text-left text-[13px] text-nw-text-2 transition-colors hover:border-nw-violet hover:bg-nw-violet-tint hover:text-nw-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nw-violet max-sm:min-h-10"
              >
                {name}
                <X className="size-3.5 shrink-0" aria-hidden="true" />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Point({
  gap,
  content,
  answered,
  onChange,
  onOpen,
}: {
  gap: Gap;
  content: AdviceRecordContent;
  answered: boolean;
  onChange: (change: ContentChange) => void;
  onOpen: () => void;
}) {
  const id = useId();
  const answer = answerTo(gap, content);
  return (
    <li className="grid gap-1.5">
      <div className="flex items-start gap-2">
        <span
          aria-hidden="true"
          className={cn(
            'mt-[3px] grid size-4 shrink-0 place-items-center rounded-full border',
            answered ? 'border-nw-violet bg-nw-violet text-white' : 'border-nw-line-heavy',
          )}
        >
          {answered && <Check className="size-3" />}
        </span>
        {answer ? (
          <label htmlFor={id} className="min-w-0 flex-1 text-sm text-nw-ink">
            {gap.ask}
          </label>
        ) : (
          <Elsewhere gap={gap} content={content} onChange={onChange} onOpen={onOpen} />
        )}
      </div>
      {answer && (
        <div className="pl-6">
          <Textarea
            id={id}
            rows={1}
            maxLength={answer.maxLength}
            className="min-h-10 py-2 leading-6"
            value={answer.value}
            onChange={(event) => onChange(answer.set(event.target.value))}
          />
        </div>
      )}
    </li>
  );
}

export function OpenPoints({
  content,
  onChange,
  onOpenTopic,
}: {
  content: AdviceRecordContent;
  onChange: (change: ContentChange) => void;
  onOpenTopic: (topicId: string) => void;
}) {
  const [listed] = useState(() => recordGaps(content));
  const open = new Set(recordGaps(content).map(keyOf));
  const left = listed.filter((gap) => open.has(keyOf(gap))).length;
  if (listed.length === 0) return null;

  const groups = [
    { id: null, title: 'The client' },
    ...content.topics.map((topic) => ({ id: topic.id, title: topic.contract.title })),
  ]
    .map((group) => ({ ...group, gaps: listed.filter(({ topicId }) => topicId === group.id) }))
    .filter(({ gaps }) => gaps.length > 0);

  return (
    <DsCard aria-label="Still open">
      <DsCardHead
        title="Still open"
        actions={
          <DsPill tone={left > 0 ? 'warn' : 'ok'}>
            {left > 0 ? `${left} open` : 'All answered'}
          </DsPill>
        }
      />
      <DsCardBody className="grid gap-5">
        <p className="m-0 text-sm text-nw-text-2">
          Answer what you can. What stays open is printed in the record, with what it means for the
          advice.
        </p>
        {groups.map(({ id, title, gaps }) => (
          <div key={id ?? 'client'} className="grid gap-3">
            <h3 className="m-0 text-[13px] font-semibold text-nw-text-2">{title}</h3>
            <ul className="m-0 grid list-none gap-3.5 p-0">
              {gaps.map((gap) => (
                <Point
                  key={keyOf(gap)}
                  gap={gap}
                  content={content}
                  answered={!open.has(keyOf(gap))}
                  onChange={onChange}
                  onOpen={() => gap.topicId && onOpenTopic(gap.topicId)}
                />
              ))}
            </ul>
          </div>
        ))}
      </DsCardBody>
    </DsCard>
  );
}
