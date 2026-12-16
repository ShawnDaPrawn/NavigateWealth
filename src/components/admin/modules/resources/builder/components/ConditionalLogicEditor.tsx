/**
 * The inspector's "Show when" tab: a block shown only when answers match.
 * Conditions pick a question from this form, an operator in plain words and,
 * for a question with fixed choices, one of its choices. The rule logic lives
 * in src/shared/forms/blockVisibility.ts so the fill views read it the same way.
 */
import { Plus, X } from 'lucide-react';
import { DsButton } from '../../../../layout/page';
import { Input } from '../../../../../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import {
  VISIBILITY_OPERATORS,
  operatorNeedsValue,
  ruleText,
  type AnswerField,
  type VisibilityCondition,
  type VisibilityOperator,
  type VisibilityRule,
} from '@/shared/forms/blockVisibility';

interface ConditionalLogicEditorProps {
  rule: VisibilityRule | undefined;
  onChange: (rule: VisibilityRule | undefined) => void;
  /** The answers on this form a condition can read. */
  fields: AnswerField[];
}

const NEW_CONDITION: VisibilityCondition = { fieldKey: '', operator: 'equals', value: '' };

export function ConditionalLogicEditor({ rule, onChange, fields }: ConditionalLogicEditorProps) {
  if (!rule) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-nw-text-2">Always shown.</p>
        {fields.length === 0 ? (
          <p className="text-sm text-nw-text-3">This form has no questions to depend on yet.</p>
        ) : (
          <DsButton
            size="sm"
            onClick={() => onChange({ matchAny: false, conditions: [{ ...NEW_CONDITION }] })}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add a rule
          </DsButton>
        )}
      </div>
    );
  }

  const update = (index: number, patch: Partial<VisibilityCondition>) =>
    onChange({
      ...rule,
      conditions: rule.conditions.map((c, i) => (i === index ? { ...c, ...patch } : c)),
    });
  const remove = (index: number) => {
    const conditions = rule.conditions.filter((_, i) => i !== index);
    onChange(conditions.length > 0 ? { ...rule, conditions } : undefined);
  };
  const complete = rule.conditions.filter((c) => c.fieldKey);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-nw-text">
        <span>Show this block when</span>
        {rule.conditions.length > 1 && (
          <Select
            value={rule.matchAny ? 'any' : 'all'}
            onValueChange={(v) => onChange({ ...rule, matchAny: v === 'any' })}
          >
            <SelectTrigger aria-label="Match" className="h-8 w-auto gap-1.5 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">all of these hold</SelectItem>
              <SelectItem value="any">any of these holds</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>

      <ul className="space-y-2">
        {rule.conditions.map((condition, index) => (
          <ConditionRow
            key={index}
            index={index}
            condition={condition}
            fields={fields}
            onChange={(patch) => update(index, patch)}
            onRemove={() => remove(index)}
          />
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        <DsButton
          size="sm"
          variant="ghost"
          onClick={() =>
            onChange({ ...rule, conditions: [...rule.conditions, { ...NEW_CONDITION }] })
          }
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add condition
        </DsButton>
        <DsButton size="sm" variant="ghost" onClick={() => onChange(undefined)}>
          Remove rule
        </DsButton>
      </div>

      {complete.length > 0 && (
        <p className="rounded-md border border-nw-line bg-nw-paper px-3 py-2 text-[13px] text-nw-text-2">
          {ruleText({ ...rule, conditions: complete }, fields)}.
        </p>
      )}
    </div>
  );
}

function ConditionRow({
  index,
  condition,
  fields,
  onChange,
  onRemove,
}: {
  index: number;
  condition: VisibilityCondition;
  fields: AnswerField[];
  onChange: (patch: Partial<VisibilityCondition>) => void;
  onRemove: () => void;
}) {
  const field = fields.find((f) => f.key === condition.fieldKey);
  // A saved condition can name an answer this form no longer asks; keep it listed.
  const listed =
    condition.fieldKey && !field
      ? [...fields, { key: condition.fieldKey, label: condition.fieldKey, blockId: '' }]
      : fields;
  const n = index + 1;

  return (
    <li className="space-y-2 rounded-md border border-nw-line bg-white p-2.5">
      <div className="flex items-start gap-2">
        <Select
          value={condition.fieldKey || undefined}
          onValueChange={(key) => onChange({ fieldKey: key, value: '' })}
        >
          <SelectTrigger
            aria-label={`Question ${n}`}
            className="h-auto min-h-8 flex-1 whitespace-normal py-1.5 text-left text-sm"
          >
            <SelectValue placeholder="Choose a question" />
          </SelectTrigger>
          <SelectContent>
            {listed.map((f) => (
              <SelectItem key={f.key} value={f.key}>
                {f.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DsButton
          size="sm"
          variant="ghost"
          aria-label={`Remove condition ${n}`}
          onClick={onRemove}
          className="w-8 shrink-0 px-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </DsButton>
      </div>
      <div className="flex flex-wrap gap-2">
        <Select
          value={condition.operator}
          onValueChange={(op: VisibilityOperator) =>
            onChange({ operator: op, ...(operatorNeedsValue(op) ? {} : { value: undefined }) })
          }
        >
          <SelectTrigger aria-label={`Condition ${n}`} className="h-8 w-[140px] text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {VISIBILITY_OPERATORS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {operatorNeedsValue(condition.operator) &&
          (field?.options?.length ? (
            <Select
              value={condition.value ? String(condition.value) : undefined}
              onValueChange={(value) => onChange({ value })}
            >
              <SelectTrigger
                aria-label={`Answer ${n}`}
                className="h-8 min-w-[120px] flex-1 text-sm"
              >
                <SelectValue placeholder="Choose an answer" />
              </SelectTrigger>
              <SelectContent>
                {field.options.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              aria-label={`Answer ${n}`}
              value={condition.value ?? ''}
              onChange={(e) => onChange({ value: e.target.value })}
              className="h-8 min-w-[120px] flex-1 text-sm"
            />
          ))}
      </div>
    </li>
  );
}
