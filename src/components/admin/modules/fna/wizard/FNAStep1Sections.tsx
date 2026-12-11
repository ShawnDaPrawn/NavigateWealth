/**
 * The sections of a Step 1 form, and what stops "Run calculation".
 *
 * Step 1 of most wizards is split into sections (tabs) inside the four-step
 * flow. "Run calculation" checks every section, not only the one on screen,
 * so when it refuses, the adviser must be shown where and why:
 *
 * - `FNASectionTrigger` — a section tab that carries a red dot (and "has
 *   problems" for screen readers) while something in it stops the calculation.
 *   It is the containing block of that text, so a tab scrolled off a narrow
 *   strip does not carry it past the edge of the page.
 * - `FNAStep1Problems` — one notice above the form naming each section with a
 *   problem as a button that opens it ("Income & personal: 3 fields"). It
 *   scrolls into view when it appears (not as its text changes), so it is
 *   seen from the footer.
 *
 * The wizard also opens the first section with a problem itself. Messages
 * name the section and the problem in words, never a field key, and there is
 * no toast as well: the notice is the one place it is said.
 */

import { useEffect, useRef } from 'react';
import { AlertCircle } from 'lucide-react';
import { Alert, AlertDescription } from '../../../../ui/alert';
import { SegmentedTrigger } from '../../../layout/page';

export interface FNAStep1Problem {
  /** The section's tab value. */
  section: string;
  /** The section's tab label. */
  label: string;
  /** What is wrong, in words: "3 fields", "Select a risk profile". */
  detail: string;
}

export function FNASectionTrigger({
  value,
  label,
  hasProblem = false,
}: {
  value: string;
  label: string;
  hasProblem?: boolean;
}) {
  return (
    <SegmentedTrigger value={value} className="relative gap-1.5">
      {label}
      {hasProblem && (
        <>
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--nw-danger)]" aria-hidden="true" />
          <span className="sr-only">(has problems)</span>
        </>
      )}
    </SegmentedTrigger>
  );
}

export function FNAStep1Problems({
  problems,
  onOpen,
}: {
  problems: readonly FNAStep1Problem[];
  onOpen: (section: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = problems.length > 0;

  // Scroll when the notice appears, not each time its text changes: it
  // follows the inputs (an Investment goal's name is in it), and scrolling
  // on every keystroke pulled the page away from the field being typed in.
  useEffect(() => {
    const el = ref.current;
    if (!visible || !el || typeof el.scrollIntoView !== 'function') return;
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [visible]);

  if (problems.length === 0) return null;

  return (
    <div ref={ref}>
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription className="text-sm">
          <p className="font-semibold">Some details are missing or need a change.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {problems.map((problem) => (
              // A plain button: the shared Button never wraps, and a long message
              // then ran off a phone screen and widened the page.
              <button
                key={problem.section}
                type="button"
                className="max-w-full rounded-md border border-nw-line bg-white px-3 py-1.5 text-left text-sm font-medium text-nw-ink hover:bg-nw-paper focus-visible:ring-2 focus-visible:ring-nw-violet/60 focus-visible:outline-none"
                onClick={() => onOpen(problem.section)}
              >
                {problem.label}: {problem.detail}
              </button>
            ))}
          </div>
        </AlertDescription>
      </Alert>
    </div>
  );
}
