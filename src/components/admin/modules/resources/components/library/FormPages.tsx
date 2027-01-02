/**
 * One or more forms as their printed pages, one after another, and the frame
 * that shrinks them to fit a narrow screen.
 *
 * The pages sit inside one `data-pdf-export-root`, so printing takes every
 * form at once: each starts on a sheet of its own and numbers its own pages.
 * An uploaded PDF's pages are pictures of its pages, one to a sheet, blank or
 * filled from the client.
 *
 * The renderers load on demand and an uploaded PDF draws its pages one by one,
 * and printing copies the pages as they stand, so `onStateChange` says when
 * every form has drawn: until then a download would print the spinner.
 */
import React, {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Loader2 } from 'lucide-react';
import type { FormDefinition } from '../../types';
import type { PickedClient } from './clientRecord';
import { isUploaded } from './formLibrary';
import type { DrawState } from '../../../../../shared/pdf/PdfPreview';

const DynamicFormRenderer = React.lazy(() => import('../DynamicFormRenderer'));
const LetterRenderer = React.lazy(() =>
  import('../LetterRenderer').then((m) => ({ default: m.LetterRenderer })),
);
// pdf.js comes with it, so it loads only when an uploaded PDF is among the forms.
const UploadedSheets = React.lazy(() => import('./UploadedSheets'));

/**
 * Screen: the forms in a column. Print: each form begins a new sheet. An
 * uploaded PDF's page fills an A4 sheet of its own, kept to its proportions.
 */
const STACK_CSS = `
.nw-form-stack { display: flex; flex-direction: column; gap: 24px; }
.nw-form-stack .pdf-viewport { min-height: 0; padding: 0; background: transparent; }
.nw-pdf-sheets { display: flex; flex-direction: column; gap: 24px; width: 210mm; }
.nw-pdf-sheet {
  width: 210mm;
  height: 297mm;
  overflow: hidden;
  background: #ffffff;
  border: 1px solid rgba(229,231,235,0.9);
  box-shadow: 0 10px 30px rgba(15,23,42,0.10);
}
.nw-pdf-sheet img { display: block; width: 100%; height: 100%; max-width: none; object-fit: contain; }
@media print {
  .nw-form-stack, .nw-pdf-sheets { display: block; }
  .nw-pdf-sheet {
    margin: 0;
    border: none;
    box-shadow: none;
    break-after: page;
    page-break-after: always;
  }
  .nw-pdf-sheet:last-child { break-after: auto; page-break-after: auto; }
  .nw-form-stack-item + .nw-form-stack-item .pdf-page:first-child,
  .nw-form-stack-item + .nw-form-stack-item .letter-page:first-child,
  .nw-form-stack-item + .nw-form-stack-item .nw-pdf-sheet:first-child {
    break-before: page;
    page-break-before: always;
  }
}
`;

function Loading() {
  return (
    <div className="flex items-center justify-center py-12">
      <Loader2 className="h-6 w-6 animate-spin text-nw-violet" aria-label="Loading the form" />
    </div>
  );
}

/** Mounts only once everything beside it in its Suspense boundary has loaded. */
function Drawn({ onReady }: { onReady?: () => void }) {
  useEffect(() => {
    onReady?.();
  }, [onReady]);
  return null;
}

export function FormPages({
  forms,
  data,
  answers,
  client = null,
  onStateChange,
}: {
  forms: FormDefinition[];
  data: Record<string, unknown>;
  /**
   * Answers typed on the page, over `data`: a built form prints them and
   * leaves out the questions they skip. Without any, every question prints.
   */
  answers?: Record<string, unknown>;
  /** The client an uploaded PDF is filled for on the server; none, blank. */
  client?: PickedClient | null;
  /** 'drawn' once every form has drawn its pages; 'failed' if one cannot. */
  onStateChange?: (state: DrawState) => void;
}) {
  const [builtDrawn, setBuiltDrawn] = useState(false);
  const [sheets, setSheets] = useState<Readonly<Record<string, DrawState>>>({});
  const markBuilt = useCallback(() => setBuiltDrawn(true), []);
  const markSheets = useCallback(
    (formId: string, state: DrawState) =>
      setSheets((current) =>
        current[formId] === state ? current : { ...current, [formId]: state },
      ),
    [],
  );
  const uploaded = forms.filter(isUploaded);
  const state: DrawState = uploaded.some((form) => sheets[form.id] === 'failed')
    ? 'failed'
    : builtDrawn && uploaded.every((form) => sheets[form.id] === 'drawn')
      ? 'drawn'
      : 'drawing';
  const reportTo = useRef(onStateChange);
  reportTo.current = onStateChange;
  useEffect(() => {
    reportTo.current?.(state);
  }, [state]);

  return (
    <div data-pdf-export-root="true" className="nw-form-stack">
      <style dangerouslySetInnerHTML={{ __html: STACK_CSS }} />
      {/* One boundary for every form: the forms show, and are ready, together. */}
      <Suspense fallback={<Loading />}>
        {forms.map((form) => (
          <section key={form.id} className="nw-form-stack-item" aria-label={form.name}>
            {isUploaded(form) ? (
              <UploadedSheets form={form} client={client} onStateChange={markSheets} />
            ) : form.renderer === 'letter' ? (
              <LetterRenderer
                data={data}
                blocks={form.blocks}
                formName={form.name}
                letterMeta={form.letterMeta}
              />
            ) : (
              <DynamicFormRenderer
                data={data}
                answers={answers}
                blank={!answers}
                blocks={form.blocks}
                formName={form.name}
              />
            )}
          </section>
        ))}
        <Drawn onReady={markBuilt} />
      </Suspense>
    </div>
  );
}

/**
 * Shrinks what it holds to the width there is, never enlarging it: an A4 page
 * is wider than a phone. It scales rather than reflows, so the pages break
 * where they print, and it sets its own height to the scaled height.
 */
export function FitToWidth({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ scale: number; height?: number }>({ scale: 1 });

  useLayoutEffect(() => {
    const box = outer.current;
    const content = inner.current;
    if (!box || !content || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const width = content.offsetWidth;
      const scale = width > 0 ? Math.min(1, box.clientWidth / width) : 1;
      const height = content.offsetHeight * scale;
      setFit((current) =>
        current.scale === scale && current.height === height ? current : { scale, height },
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(box);
    observer.observe(content);
    update();
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={outer} className="overflow-hidden" style={{ height: fit.height }}>
      <div
        ref={inner}
        className="mx-auto w-max origin-top-left"
        style={fit.scale < 1 ? { transform: `scale(${fit.scale})` } : undefined}
      >
        {children}
      </div>
    </div>
  );
}
