/** The parts of a record under their own names: the overview, the clients, a topic, the decision. */
import {
  TEXT_LENGTH,
  type AdviceRecordContent,
  type Decision,
  type TopicAdvice,
} from '../../../../../shared/advice-records/record';
import { DECISION_WORDS } from '../../../../../shared/advice-records/standing';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { DsButton } from '../../../layout/page';
import { usePersonnel } from '../hooks/usePersonnel';
import { answerWith, overviewWith, topicWith } from './contentChanges';
import { BlocksField, FieldLabel, PointsField, RowsField, TextField } from './fields';
import type { ContentChange } from './useRecordDraft';

interface PartProps {
  content: AdviceRecordContent;
  onChange: (change: ContentChange) => void;
}

const NO_LINE = { label: '', value: '' };
const LINE = [
  { key: 'label', label: 'What it is' },
  { key: 'value', label: 'Detail', grow: 2 },
] as const;

export function OverviewPart({ content: { overview }, onChange }: PartProps) {
  const set = (change: Parameters<typeof overviewWith>[0]) => onChange(overviewWith(change));
  return (
    <>
      <TextField
        label="The advice in short"
        value={overview.summary}
        onChange={(summary) => set({ summary })}
      />
      <TextField
        label="What the client asked for"
        value={overview.request}
        onChange={(request) => set({ request })}
      />
      <TextField
        label="Where they are now"
        value={overview.circumstances}
        onChange={(circumstances) => set({ circumstances })}
      />
      <PointsField
        label="What they want to reach"
        one="goal"
        values={overview.objectives}
        onChange={(objectives) => set({ objectives })}
      />
      <TextField
        label="How much risk suits them"
        value={overview.riskProfile}
        onChange={(riskProfile) => set({ riskProfile })}
      />
      <TextField
        label="Other limits of this advice"
        value={overview.limits}
        onChange={(limits) => set({ limits })}
      />
      <PointsField
        label="What happens next"
        one="step"
        values={overview.nextSteps}
        onChange={(nextSteps) => set({ nextSteps })}
      />
    </>
  );
}

/** Who gave the advice. A list that does not load leaves the name as it is. */
function AdviserField({ content: { adviser }, onChange }: PartProps) {
  const { data: staff = [] } = usePersonnel();
  const others = staff.filter(({ id, name }) => id && name && id !== adviser.userId);
  return (
    <div className="grid gap-1.5">
      <FieldLabel>Adviser</FieldLabel>
      <Select
        value={adviser.userId}
        onValueChange={(userId) => {
          const chosen = staff.find(({ id }) => id === userId);
          if (!chosen) return;
          // The server fills in the rest from the personnel file.
          onChange((content) => ({
            ...content,
            adviser: { userId, name: chosen.name, jobTitle: '', email: chosen.email ?? '' },
          }));
        }}
      >
        <SelectTrigger aria-label="Adviser">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={adviser.userId}>{adviser.name || 'No name on file'}</SelectItem>
          {others.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function PeoplePart({ content, onChange }: PartProps) {
  return (
    <>
      {content.people.map((person, at) => (
        <RowsField
          key={person.clientId}
          label={`What we know about ${person.name}`}
          one="detail"
          columns={LINE}
          empty={NO_LINE}
          rows={person.facts}
          onChange={(facts) =>
            onChange((now) => ({
              ...now,
              people: now.people.map((one, index) => (index === at ? { ...one, facts } : one)),
            }))
          }
        />
      ))}
      <AdviserField content={content} onChange={onChange} />
    </>
  );
}

const CHOICES: Array<[Decision, string]> = [
  ['open', 'The client chooses when signing'],
  ['accepts', DECISION_WORDS.accepts.choice],
  ['differs', DECISION_WORDS.differs.choice],
  ['declines', DECISION_WORDS.declines.choice],
];

export function DecisionPart({ content: { decision }, onChange }: PartProps) {
  const set = (change: Partial<AdviceRecordContent['decision']>) =>
    onChange((now) => ({ ...now, decision: { ...now.decision, ...change } }));
  return (
    <>
      <div className="grid gap-1.5">
        <FieldLabel>What the client decided</FieldLabel>
        <Select value={decision.kind} onValueChange={(kind) => set({ kind: kind as Decision })}>
          <SelectTrigger aria-label="What the client decided">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CHOICES.map(([kind, words]) => (
              <SelectItem key={kind} value={kind}>
                {words}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <TextField
        label="In the client’s words, if it differs"
        value={decision.note}
        onChange={(note) => set({ note })}
      />
    </>
  );
}

export function TopicPart({
  topic,
  onChange,
  onWriteAgain,
  onRemove,
  busy,
}: {
  topic: TopicAdvice;
  onChange: (change: ContentChange) => void;
  onWriteAgain: () => void;
  onRemove: () => void;
  busy: boolean;
}) {
  const set = (change: Partial<TopicAdvice>) => onChange(topicWith(topic.id, change));
  return (
    <>
      <TextField
        label="What we recommend"
        value={topic.recommendation}
        onChange={(recommendation) => set({ recommendation })}
      />
      <RowsField
        label="The terms"
        one="term"
        columns={LINE}
        empty={NO_LINE}
        rows={topic.terms}
        onChange={(terms) => set({ terms })}
      />
      <TextField
        label="What the client needs"
        value={topic.need}
        onChange={(need) => set({ need })}
      />
      <PointsField
        label="Why it suits them"
        one="reason"
        values={topic.reasons}
        onChange={(reasons) => set({ reasons })}
      />
      <BlocksField
        label="What was considered"
        one="option"
        columns={[
          { key: 'name', label: 'Provider and product' },
          { key: 'detail', label: 'What it offers' },
          { key: 'cost', label: 'Cost' },
          { key: 'outcome', label: 'Why it was chosen, or not' },
        ]}
        empty={{ name: '', detail: '', cost: '', outcome: '' }}
        rows={topic.options}
        onChange={(options) => set({ options })}
      />
      {(topic.contract.compares.length > 0 || topic.comparison.length > 0) && (
        <RowsField
          label="Now, against what is proposed"
          one="row"
          columns={[
            { key: 'feature', label: 'Feature' },
            { key: 'current', label: 'Now' },
            { key: 'proposed', label: 'Proposed' },
          ]}
          empty={{ feature: '', current: '', proposed: '' }}
          rows={topic.comparison}
          onChange={(comparison) => set({ comparison })}
        />
      )}
      <PointsField
        label="Risks and limits"
        one="risk"
        values={topic.risks}
        onChange={(risks) => set({ risks })}
      />
      <RowsField
        label="What it costs, and what we earn"
        one="cost"
        columns={[
          { key: 'item', label: 'What for' },
          { key: 'amount', label: 'Amount' },
        ]}
        empty={{ item: '', amount: '' }}
        rows={topic.costs}
        onChange={(costs) => set({ costs })}
      />
      <div className="grid gap-4">
        <h3 className="m-0 text-[13px] font-semibold text-nw-text-2">What the client told us</h3>
        {topic.contract.questions.map(({ id, ask }) => (
          <TextField
            key={id}
            label={ask}
            maxLength={TEXT_LENGTH.answer}
            value={topic.answers[id] ?? ''}
            onChange={(answer) => onChange(answerWith(topic.id, id, answer))}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-nw-line-soft pt-4">
        <DsButton size="sm" disabled={busy} onClick={onWriteAgain}>
          Write this part again
        </DsButton>
        <DsButton size="sm" variant="ghost" disabled={busy} onClick={onRemove}>
          Remove this topic
        </DsButton>
      </div>
    </>
  );
}
