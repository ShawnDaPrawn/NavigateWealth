/**
 * The builder's Fill view: the form as a client fills it in, with its show
 * when rules applied, and the answers given so far listed by question. The
 * Print view prints the same answers. Nothing typed here is saved.
 */
import { useMemo } from 'react';
import { DsButton } from '../../../../layout/page';
import { collectAnswerFields } from '@/shared/forms/blockVisibility';
import { InteractiveFormRenderer } from '../InteractiveFormRenderer';
import type { FormBlock } from '../types';
import { givenAnswers } from './testAnswers';

function shown(value: unknown): string {
  if (Array.isArray(value)) return `${value.length} row${value.length === 1 ? '' : 's'}`;
  if (value === true) return 'Ticked';
  return String(value ?? '');
}

export function FillView({
  title,
  blocks,
  responses,
  onChange,
  onClear,
}: {
  title: string;
  blocks: FormBlock[];
  responses: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  onClear: () => void;
}) {
  const labels = useMemo(
    () => new Map(collectAnswerFields(blocks).map((f) => [f.key, f.label] as const)),
    [blocks],
  );
  const given = givenAnswers(responses);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-nw-paper">
      <div className="mx-auto w-full max-w-3xl px-3 py-5 sm:px-6 sm:py-8">
        <div className="rounded-lg border border-nw-line bg-white px-4 py-4 sm:px-8 sm:py-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-nw-text-3">
            Test fill · answers are not saved
          </p>
          <h2 className="mt-1 break-words font-serif text-2xl font-medium tracking-[-0.012em] text-nw-ink">
            {title}
          </h2>
          <div className="mt-6">
            <InteractiveFormRenderer blocks={blocks} responses={responses} onChange={onChange} />
          </div>
        </div>

        {given.length > 0 && (
          <section className="mt-4 rounded-lg border border-nw-line bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-nw-line px-4 py-2.5">
              <h3 className="text-sm font-semibold text-nw-ink">Answers so far ({given.length})</h3>
              <DsButton size="sm" variant="ghost" onClick={onClear}>
                Clear answers
              </DsButton>
            </div>
            <dl className="divide-y divide-nw-line">
              {given.map(([key, value]) => (
                <div
                  key={key}
                  className="grid gap-y-0.5 px-4 py-2 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-x-4"
                >
                  <dt className="break-words text-nw-text-2">{labels.get(key) ?? key}</dt>
                  <dd className="break-words text-nw-ink">{shown(value)}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>
    </div>
  );
}
