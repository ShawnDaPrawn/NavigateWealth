import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '../../../../../ui/button';
import { Checkbox } from '../../../../../ui/checkbox';
import { Input } from '../../../../../ui/input';
import { NumberInputField } from '../../../../../ui/number-input';
import { Textarea } from '../../../../../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import {
  ANSWER_SOURCE_LABELS,
  MAX_ANSWER_POINTS,
  type AnswerSource,
  type RmcpAnswer,
  type RmcpQuestion,
} from '../../../../../../shared/compliance';
import { Field } from '../../parts';
import { Choice, MoveButtons } from './configParts';
import { move, newId, wholeNumber } from './configHelpers';

const SOURCES = (Object.keys(ANSWER_SOURCE_LABELS) as AnswerSource[]).map((value) => ({
  value,
  label: ANSWER_SOURCE_LABELS[value],
}));

/** Add or edit one question: its wording, where the answer comes from, and its answers. */
export function QuestionDialog({
  question,
  onClose,
  onSave,
  onDelete,
}: {
  question: RmcpQuestion | null;
  onClose: () => void;
  onSave: (question: RmcpQuestion) => void;
  onDelete: (id: string) => void;
}) {
  const [form, setForm] = useState<RmcpQuestion>(
    question
      ? structuredClone(question)
      : {
          id: newId('q'),
          text: '',
          answers: [
            { label: '', points: 0 },
            { label: '', points: 5 },
          ],
        },
  );
  const [error, setError] = useState('');

  const setAnswer = (index: number, patch: Partial<RmcpAnswer>) =>
    setForm({
      ...form,
      answers: form.answers.map((a, i) => (i === index ? { ...a, ...patch } : a)),
    });

  const submit = () => {
    if (!form.text.trim() || form.answers.some((a) => !a.label.trim())) {
      setError('Fill in the question and every answer.');
      return;
    }
    const saved: RmcpQuestion = {
      id: form.id,
      text: form.text.trim(),
      answers: form.answers.map((a) => ({
        label: a.label.trim(),
        points: a.points,
        ...(a.alwaysHigh ? { alwaysHigh: true } : {}),
        ...(a.atLeastMedium && !a.alwaysHigh ? { atLeastMedium: true } : {}),
      })),
    };
    if (form.source) saved.source = form.source;
    onSave(saved);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{question ? 'Edit question' : 'Add question'}</DialogTitle>
          <DialogDescription>
            Changes apply to new reports once the version is approved. Finalised reports keep the
            wording they were answered with.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="Question" htmlFor="question-text">
            <Textarea
              id="question-text"
              rows={2}
              maxLength={400}
              value={form.text}
              onChange={(e) => setForm({ ...form, text: e.target.value })}
            />
          </Field>
          <Field
            label="Where the answer comes from"
            htmlFor="question-source"
            hint="Answers filled in for the adviser are marked, and the adviser must confirm them."
          >
            <Choice
              id="question-source"
              value={form.source ?? ''}
              options={SOURCES}
              onChange={(source) => setForm({ ...form, source })}
            />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium text-nw-ink">Answers</legend>
            {form.answers.map((a, i) => (
              <div
                key={i}
                className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-2 rounded-md border border-nw-line-soft p-2 sm:grid-cols-[minmax(0,1fr)_4.5rem_auto_auto_auto_auto] sm:border-0 sm:p-0"
              >
                <Input
                  value={a.label}
                  maxLength={300}
                  aria-label={`Answer ${i + 1}`}
                  placeholder="Answer"
                  onChange={(e) => setAnswer(i, { label: e.target.value })}
                />
                <NumberInputField
                  value={a.points}
                  aria-label={`Points for answer ${i + 1}`}
                  className="text-right"
                  onValueChange={(v) =>
                    setAnswer(i, { points: wholeNumber(v, 0, MAX_ANSWER_POINTS) })
                  }
                />
                <label className="flex min-h-[44px] items-center gap-2 text-[13px] text-nw-text sm:min-h-0">
                  <Checkbox
                    checked={Boolean(a.alwaysHigh)}
                    onCheckedChange={(checked) => setAnswer(i, { alwaysHigh: checked === true })}
                    aria-label={`Answer ${i + 1} always rates High`}
                  />
                  Always High
                </label>
                <label className="flex min-h-[44px] items-center gap-2 text-[13px] text-nw-text sm:min-h-0">
                  <Checkbox
                    checked={Boolean(a.atLeastMedium) && !a.alwaysHigh}
                    disabled={Boolean(a.alwaysHigh)}
                    onCheckedChange={(checked) => setAnswer(i, { atLeastMedium: checked === true })}
                    aria-label={`Answer ${i + 1} rates at least Medium`}
                  />
                  At least Medium
                </label>
                <span className="flex items-center justify-end sm:contents">
                  <MoveButtons
                    name={`answer ${i + 1}`}
                    index={i}
                    count={form.answers.length}
                    onMove={(by) => setForm({ ...form, answers: move(form.answers, i, by) })}
                  />
                  <button
                    type="button"
                    aria-label={`Remove answer ${i + 1}`}
                    disabled={form.answers.length < 3}
                    onClick={() =>
                      setForm({ ...form, answers: form.answers.filter((_, n) => n !== i) })
                    }
                    className="inline-flex size-11 items-center justify-center rounded text-nw-text-2 hover:bg-nw-paper-2 disabled:opacity-30 sm:size-8"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </span>
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={form.answers.length >= 20}
                onClick={() =>
                  setForm({ ...form, answers: [...form.answers, { label: '', points: 0 }] })
                }
              >
                Add answer
              </Button>
            </div>
            <p className="text-[13px] text-nw-text-3">
              0 is no risk, {MAX_ANSWER_POINTS} is the most. An “Always High” answer rates the
              person High whatever the total.
            </p>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            {question && (
              <Button
                type="button"
                variant="ghost"
                className="text-red-700 sm:mr-auto"
                onClick={() => {
                  onDelete(question.id);
                  onClose();
                }}
              >
                Delete question
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save question</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
