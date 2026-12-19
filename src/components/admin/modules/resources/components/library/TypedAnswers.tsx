/**
 * Answers typed on a form's page: each form as a client fills it in, with its
 * show when rules applied, over the details already filled in from the client
 * record. The pages below print them, and leave out the questions they skip.
 * Nothing typed here is saved.
 *
 * Until 2026-12-19 this was the builder's Fill view. The builder only builds;
 * a finished form is filled in here.
 */
import React, { Suspense, useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { DsButton, DsCardHead } from '../../../../layout/page';
import type { FormDefinition } from '../../types';
import type { FormBlock } from '../../builder/types';
import { givenAnswers } from './givenAnswers';

const InteractiveFormRenderer = React.lazy(() =>
  import('../../builder/InteractiveFormRenderer').then((m) => ({
    default: m.InteractiveFormRenderer,
  })),
);

function answersText(n: number): string {
  return `${n} answer${n === 1 ? '' : 's'} typed`;
}

export function TypedAnswers({
  id,
  forms,
  data,
  typed,
  onChange,
  onClear,
}: {
  id: string;
  /** The forms with questions to answer: built forms, not letters. */
  forms: FormDefinition[];
  /** The details already filled in, which the answers go over. */
  data: Record<string, unknown>;
  typed: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  onClear: () => void;
}) {
  const responses = useMemo(() => ({ ...data, ...typed }), [data, typed]);
  const given = givenAnswers(typed).length;
  const several = forms.length > 1;

  return (
    <section id={id} className="ds-card" aria-label="Answers">
      <DsCardHead
        title="Answers"
        actions={
          <>
            <span className="ds-meta" role="status">
              {given > 0 ? answersText(given) : 'Printed on the form, never saved'}
            </span>
            {given > 0 && (
              <DsButton size="sm" variant="ghost" onClick={onClear}>
                Clear answers
              </DsButton>
            )}
          </>
        }
      />
      <div className="ds-card-b space-y-8">
        <Suspense fallback={<Loader2 className="h-5 w-5 animate-spin text-nw-violet" />}>
          {forms.map((form) => (
            // break-words: a form's "I ____" line is one long word, and on a
            // phone it pushed the page sideways.
            <div key={form.id} className="min-w-0 break-words">
              {several && (
                <h3 className="mb-4 break-words font-serif text-lg font-medium text-nw-ink">
                  {form.name}
                </h3>
              )}
              <InteractiveFormRenderer
                blocks={(form.blocks ?? []) as FormBlock[]}
                responses={responses}
                onChange={onChange}
              />
            </div>
          ))}
        </Suspense>
      </div>
    </section>
  );
}
