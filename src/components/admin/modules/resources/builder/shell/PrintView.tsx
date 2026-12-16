/**
 * The builder's Print view: the form on the letterhead as it prints. With
 * test answers from the Fill view it is a completed copy: each answer in its
 * place, and the questions those answers skip left out. Without any it is the
 * blank form, every question in. Nothing here is saved.
 */
import { DsButton } from '../../../../layout/page';
import { DynamicFormRenderer } from '../../components/DynamicFormRenderer';
import { usePageFit } from '../hooks/usePageFit';
import type { FormBlock } from '../types';
import { givenAnswers } from './testAnswers';

/**
 * The page sits on the builder's paper as on the Design view, not in the PDF
 * viewer's grey frame. Unlayered, as the PDF stylesheet it overrides is.
 */
const ON_PAPER = '.nw-print-view .pdf-viewport { background: transparent; padding: 0; }';

function answersText(n: number): string {
  return `${n} test answer${n === 1 ? '' : 's'}`;
}

export function PrintView({
  title,
  blocks,
  responses,
  onFill,
  onClear,
}: {
  title: string;
  blocks: FormBlock[];
  responses: Record<string, unknown>;
  /** Go to the Fill view to give or change the answers. */
  onFill: () => void;
  onClear: () => void;
}) {
  const [pageColumn, pageFit] = usePageFit<HTMLDivElement>();
  const answered = givenAnswers(responses).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-nw-line bg-white px-3 py-2 sm:px-4">
        <p className="min-w-0 grow basis-60 text-sm text-nw-text-2" role="status">
          {answered > 0 ? (
            <>
              <span className="font-medium text-nw-ink">
                A completed copy, with your {answersText(answered)}.
              </span>{' '}
              Questions the answers skip are left out. Nothing here is saved.
            </>
          ) : (
            <>
              <span className="font-medium text-nw-ink">The blank form, every question in.</span>{' '}
              Answer it under Fill to see a completed copy.
            </>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          {answered > 0 && (
            <DsButton size="sm" variant="ghost" onClick={onClear}>
              Clear answers
            </DsButton>
          )}
          <DsButton size="sm" onClick={onFill}>
            {answered > 0 ? 'Change answers' : 'Fill it in'}
          </DsButton>
        </div>
      </div>

      <div
        ref={pageColumn}
        className="nw-print-view min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-nw-paper-2 px-3 py-4 sm:px-6 sm:py-6"
      >
        <style>{ON_PAPER}</style>
        {/* Drawn smaller where an A4 page is wider than the screen (see usePageFit). */}
        <div style={{ zoom: pageFit }}>
          <DynamicFormRenderer
            blocks={blocks}
            formName={title}
            answers={answered > 0 ? responses : undefined}
            blank={answered === 0}
          />
        </div>
      </div>
    </div>
  );
}
