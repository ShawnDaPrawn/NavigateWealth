/**
 * A procedure an agent suggested (?procedureSuggestion=<id>), opened from
 * Skills → Waiting for you: who sent it and why, what it would change, and
 * the agent's text in the operating manual's own editor. Publishing or saving
 * a draft goes through the manual, which keeps versions and sharing; then the
 * suggestion is removed.
 */
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { ManualRecord } from '../../../../shared/operating-manual';
import type { ProcedureSuggestion } from '../../../../shared/password-manager';
import { Button } from '../../../ui/button';
import { DsMeta, ErrorState, Notice } from '../../layout/page';
import { ManualInstructions } from '../../components/ManualInstructions';
import { formatDate } from './format';
import { useProcedure, useProcedureSuggestions } from './hooks';
import { Loading, SuggestionChanged } from './parts';
import { ProcedureEditor } from './ProcedureEditor';
import { useOpenedSuggestion } from './openedSuggestion';
import { Gone } from './SkillEditor';

function SuggestedBy({
  suggestion,
  current,
}: {
  suggestion: ProcedureSuggestion;
  current: ManualRecord | undefined;
}) {
  const later =
    current?.publishedVersion && current.publishedVersion !== suggestion.baseVersion
      ? current.publishedVersion
      : null;
  return (
    <div className="grid gap-3">
      <Notice
        kind="attention"
        title={
          'Suggested by ' + suggestion.connectionName + ' on ' + formatDate(suggestion.suggestedAt)
        }
      >
        {current
          ? 'It changes the procedure “' +
            current.title +
            '” and keeps who that procedure is shared with. '
          : 'It adds a procedure: choose below who it is shared with. '}
        No one follows it until you publish it.
      </Notice>
      {later && (
        <Notice title={`Version ${later} was published after the agent read it.`}>
          The agent worked from version {suggestion.baseVersion}. Check that this does not undo what
          changed since.
        </Notice>
      )}
      {current?.state === 'draft' && (
        <Notice title="A draft of this procedure is waiting.">
          Publishing or saving this suggestion replaces the draft’s text.
        </Notice>
      )}
      {current?.state === 'suspended' && (
        <Notice title="This procedure is suspended.">
          Publishing this suggestion makes it available again.
        </Notice>
      )}
      {suggestion.note && (
        <p className="text-sm text-nw-text-2">
          <span className="font-medium text-nw-ink">The agent’s note: </span>
          {suggestion.note}
        </p>
      )}
      {current && (
        <details className="rounded border border-nw-line bg-white px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium text-nw-ink">
            {current.state === 'draft' ? 'The waiting draft' : 'The procedure as it stands'}
          </summary>
          <div className="mt-3">
            <ManualInstructions skill={current} />
          </div>
        </details>
      )}
    </div>
  );
}

export function ProcedureSuggestionReview({ id, onClose }: { id: string; onClose: () => void }) {
  const suggestions = useProcedureSuggestions();
  // The text being reviewed stays put while the list refreshes underneath it.
  const {
    opened: suggestion,
    newer,
    settled,
    show,
  } = useOpenedSuggestion(suggestions.data?.items.find((s) => s.id === id));
  const record = useProcedure(suggestion?.procedureId ?? null);

  const header = (
    <div className="grid min-w-0 gap-1">
      <Button variant="ghost" size="sm" className="-ml-2 w-fit" onClick={onClose}>
        <ArrowLeft aria-hidden="true" />
        Back to skills
      </Button>
      <h1 className="text-2xl font-semibold text-nw-ink">Review a suggested procedure</h1>
      {suggestion && (
        <DsMeta className="[overflow-wrap:anywhere]">
          Procedure · suggested by {suggestion.connectionName}
        </DsMeta>
      )}
    </div>
  );
  const page = (body: ReactNode) => (
    <div className="grid min-w-0 gap-5">
      {header}
      {body}
    </div>
  );

  if (suggestions.isError && !suggestion)
    return page(
      <ErrorState
        title="This suggestion did not open"
        onRetry={() => void suggestions.refetch()}
      />,
    );
  if (suggestions.isLoading) return page(<Loading what="the suggestion" />);
  if (!suggestion)
    return page(<Gone onClose={onClose}>This suggestion was already published or discarded.</Gone>);
  if (suggestion.procedureId && record.isError && !record.data)
    return page(
      <ErrorState
        title="The procedure it changes did not open"
        onRetry={() => void record.refetch()}
      />,
    );
  if (suggestion.procedureId && !record.data) return page(<Loading what="the procedure" />);

  return page(
    <>
      <SuggestionChanged
        newer={Boolean(newer)}
        settled={settled}
        onShow={() => newer && show(newer)}
      />
      <SuggestedBy suggestion={suggestion} current={record.data} />
      <ProcedureEditor
        key={suggestion.revision}
        record={record.data}
        suggestion={suggestion}
        close={onClose}
      />
    </>,
  );
}
