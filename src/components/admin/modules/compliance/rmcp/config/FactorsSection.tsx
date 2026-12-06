/** Questions and scoring: risk factors, their weights, questions and answer points. */
import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { NumberInputField } from '../../../../../ui/number-input';
import { DsButton, DsState, useConfirm } from '../../../../layout/page';
import {
  ANSWER_SOURCE_LABELS,
  MAX_ANSWER_POINTS,
  SUBJECT_KIND_LABELS,
  type RmcpFactor,
  type RmcpFramework,
  type RmcpQuestion,
} from '../../../../../../shared/compliance';
import { plural } from '../../format';
import { CardFoot, ConfigCard, MoveButtons, type FrameworkSectionProps } from './configParts';
import { move, wholeNumber } from './configHelpers';
import { FactorDialog } from './FactorDialog';
import { QuestionDialog } from './QuestionDialog';

type QuestionTarget = { factorId: string; question: RmcpQuestion | null };

export function FactorsSection({ config, edit, readOnly, kind }: FrameworkSectionProps) {
  const fw = config.frameworks[kind];
  const [openId, setOpenId] = useState<string | null>(fw.factors[0]?.id ?? null);
  const [factorDialog, setFactorDialog] = useState<RmcpFactor | 'new' | null>(null);
  const [questionDialog, setQuestionDialog] = useState<QuestionTarget | null>(null);
  const { confirm, confirmDialog } = useConfirm();

  const total = fw.factors.reduce((sum, f) => sum + (Number(f.weight) || 0), 0);
  const questions = fw.factors.reduce((sum, f) => sum + f.questions.length, 0);

  const change = (fn: (framework: RmcpFramework) => void) => edit((c) => fn(c.frameworks[kind]));
  const changeFactor = (id: string, fn: (factor: RmcpFactor) => void) =>
    change((f) => {
      const factor = f.factors.find((x) => x.id === id);
      if (factor) fn(factor);
    });

  const removeFactor = async (factor: RmcpFactor) => {
    const ok = await confirm({
      title: `Delete “${factor.name}”?`,
      description: `This removes its ${plural(factor.questions.length, 'question')} from new reports. Finalised reports are not changed. You will need to share its ${factor.weight}% weight among the other factors.`,
      confirmLabel: 'Delete factor',
      destructive: true,
    });
    if (!ok) return;
    change((f) => {
      f.factors = f.factors.filter((x) => x.id !== factor.id);
    });
  };

  return (
    <ConfigCard
      title={SUBJECT_KIND_LABELS[kind]}
      hint="Each answer carries points. Points are scaled by the factor’s weight to give a score out of 100."
      actions={
        !readOnly && (
          <DsButton size="sm" onClick={() => setFactorDialog('new')}>
            Add risk factor
          </DsButton>
        )
      }
    >
      {fw.factors.length === 0 && (
        <DsState title="No risk factors yet">
          Add a risk factor, give it a weight and add the questions that measure it.
        </DsState>
      )}
      {fw.factors.map((factor, index) => {
        const open = openId === factor.id;
        return (
          <div key={factor.id} className="border-t border-nw-line-soft first:border-t-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : factor.id)}
                className="flex min-h-[44px] min-w-0 flex-1 basis-56 items-start gap-2 text-left"
              >
                {open ? (
                  <ChevronDown className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0">
                  <b className="block text-sm font-semibold text-nw-ink">
                    {factor.name || 'Unnamed factor'}
                  </b>
                  <span className="ds-meta block">{factor.description}</span>
                </span>
              </button>
              <span className="ds-meta whitespace-nowrap">
                {plural(factor.questions.length, 'question')}
              </span>
              <span className="flex items-center gap-1.5">
                <label htmlFor={`weight-${factor.id}`} className="ds-meta">
                  Weight
                </label>
                <NumberInputField
                  id={`weight-${factor.id}`}
                  className="h-11 w-16 text-right sm:h-9"
                  value={factor.weight}
                  disabled={readOnly}
                  aria-label={`Weight of ${factor.name}, percent`}
                  onValueChange={(v) =>
                    changeFactor(factor.id, (f) => {
                      f.weight = wholeNumber(v, 0, 100);
                    })
                  }
                />
                <span className="ds-meta">%</span>
              </span>
              {!readOnly && (
                <MoveButtons
                  name={factor.name}
                  index={index}
                  count={fw.factors.length}
                  onMove={(by) =>
                    change((f) => {
                      f.factors = move(f.factors, index, by);
                    })
                  }
                />
              )}
            </div>

            {open && (
              <div className="grid gap-3 bg-nw-paper-2 px-5 py-4">
                {factor.questions.length === 0 && (
                  <p className="text-sm text-nw-text-2">
                    This factor has no questions yet, so it adds nothing to the score.
                  </p>
                )}
                {factor.questions.map((q, qi) => (
                  <div key={q.id} className="rounded-md border border-nw-line bg-white p-3">
                    <div className="flex flex-wrap items-start gap-2">
                      <b className="min-w-0 flex-1 basis-48 text-sm font-medium text-nw-ink">
                        {q.text || 'Question with no text'}
                      </b>
                      {q.source && (
                        <span className="rounded bg-nw-violet-50 px-1.5 py-0.5 text-xs text-nw-violet-600">
                          Filled in from: {ANSWER_SOURCE_LABELS[q.source]}
                        </span>
                      )}
                      {!readOnly && (
                        <span className="flex items-center">
                          <MoveButtons
                            name={`question ${qi + 1}`}
                            index={qi}
                            count={factor.questions.length}
                            onMove={(by) =>
                              changeFactor(factor.id, (f) => {
                                f.questions = move(f.questions, qi, by);
                              })
                            }
                          />
                          <DsButton
                            size="sm"
                            variant="ghost"
                            aria-label={`Edit question: ${q.text}`}
                            onClick={() => setQuestionDialog({ factorId: factor.id, question: q })}
                          >
                            Edit
                          </DsButton>
                        </span>
                      )}
                    </div>
                    <div className="mt-2 grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-x-3 gap-y-1.5 text-sm">
                      <span className="text-xs font-semibold text-nw-text-3">Answer</span>
                      <span className="text-xs font-semibold text-nw-text-3">Points</span>
                      {q.answers.map((a, ai) => (
                        <AnswerRow
                          key={ai}
                          label={a.label}
                          points={a.points}
                          alwaysHigh={Boolean(a.alwaysHigh)}
                          atLeastMedium={Boolean(a.atLeastMedium) && !a.alwaysHigh}
                          readOnly={readOnly}
                          onPoints={(points) =>
                            changeFactor(factor.id, (f) => {
                              f.questions[qi].answers[ai].points = points;
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>
                ))}
                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-2">
                    <DsButton
                      size="sm"
                      onClick={() => setQuestionDialog({ factorId: factor.id, question: null })}
                    >
                      Add question
                    </DsButton>
                    <span className="flex-1" />
                    <DsButton size="sm" variant="ghost" onClick={() => setFactorDialog(factor)}>
                      Rename factor
                    </DsButton>
                    <DsButton size="sm" variant="danger" onClick={() => void removeFactor(factor)}>
                      Delete factor
                    </DsButton>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      <CardFoot>
        <span role={total === 100 ? undefined : 'alert'}>
          Weights add up to{' '}
          <b className={total === 100 ? 'text-green-700' : 'text-red-700'}>{total}%</b>
          {total === 100 ? '' : '. They must add up to 100% before this version can be approved.'}
        </span>
        <span>{plural(questions, 'question')}</span>
      </CardFoot>

      {factorDialog && (
        <FactorDialog
          factor={factorDialog === 'new' ? null : factorDialog}
          onClose={() => setFactorDialog(null)}
          onSave={(saved) => {
            change((f) => {
              const at = f.factors.findIndex((x) => x.id === saved.id);
              if (at >= 0) f.factors[at] = saved;
              else f.factors.push(saved);
            });
            setOpenId(saved.id);
          }}
        />
      )}
      {questionDialog && (
        <QuestionDialog
          question={questionDialog.question}
          onClose={() => setQuestionDialog(null)}
          onSave={(saved) =>
            changeFactor(questionDialog.factorId, (f) => {
              const at = f.questions.findIndex((x) => x.id === saved.id);
              if (at >= 0) f.questions[at] = saved;
              else f.questions.push(saved);
            })
          }
          onDelete={(id) =>
            changeFactor(questionDialog.factorId, (f) => {
              f.questions = f.questions.filter((x) => x.id !== id);
            })
          }
        />
      )}
      {confirmDialog}
    </ConfigCard>
  );
}

function AnswerRow({
  label,
  points,
  alwaysHigh,
  atLeastMedium,
  readOnly,
  onPoints,
}: {
  label: string;
  points: number;
  alwaysHigh: boolean;
  atLeastMedium?: boolean;
  readOnly: boolean;
  onPoints: (points: number) => void;
}) {
  return (
    <>
      <span className="min-w-0 text-nw-text">
        {label || 'Empty answer'}
        {alwaysHigh && (
          <span className="ml-2 whitespace-nowrap rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-700">
            Always High
          </span>
        )}
        {atLeastMedium && (
          <span className="ml-2 whitespace-nowrap rounded bg-nw-amber-100 px-1.5 py-0.5 text-xs font-medium text-nw-amber-700">
            At least Medium
          </span>
        )}
      </span>
      <NumberInputField
        className="h-11 text-right sm:h-8"
        value={points}
        disabled={readOnly}
        aria-label={`Points for ${label}`}
        onValueChange={(v) => onPoints(wholeNumber(v, 0, MAX_ANSWER_POINTS))}
      />
    </>
  );
}
