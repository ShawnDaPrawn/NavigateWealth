/**
 * useFieldSteps — the signer's way through the form: the field in hand, the
 * one open for typing in place, and the move to the next.
 *
 * Start, then "Next field", takes the signer to each required field in
 * reading order and opens it: a field typed in place opens where it is, one
 * that uses a dialog (a signature, an ID number, a list) opens its dialog,
 * and a tick box or an attachment is brought into view and marked for the
 * signer to tap. Saving a required field (Enter, or a dialog's Save) moves on
 * to the next one still empty, so the signer is taken through the form one
 * field at a time. A field left empty is skipped and comes round again once
 * the rest are done. The signer used to be scrolled to the first empty field
 * and had to find and tap anything that used a dialog themselves (the owner
 * asked for this on 2026-12-21, after the DocuSign flow).
 *
 * On a phone nothing is typed in place (`inPlace` says no): every text and
 * date field is asked in the field sheet, which also offers Back, to the
 * required field before this one.
 *
 * One field is open at a time across the whole document: opening one closes
 * the last, and nothing else opens one. Each field used to keep its own
 * "editing" flag and the next required field was always drawn open as well,
 * so on a dense form two could be open at once (reported 2026-12-17).
 */
import { useCallback, useEffect, useState } from 'react';
import { typesInPlace } from '../fieldTextRules';

interface StepField {
  id: string;
  type: string;
  metadata?: Record<string, unknown> | null;
}

/**
 * Field types whose value is entered in a dialog when it is not typed in
 * place. A date is typed in place on a desktop and asked in the field sheet
 * on a phone.
 */
const USES_DIALOG = new Set(['signature', 'initials', 'text', 'date', 'dropdown', 'radio']);

/** The first field in `steps` after `from` (wrapping round) that is still empty. */
export function nextEmptyStep<F extends StepField>(
  steps: readonly F[],
  from: string | null,
  isDone: (field: F) => boolean,
): F | undefined {
  const start = from ? steps.findIndex((f) => f.id === from) : -1;
  for (let k = 1; k <= steps.length; k++) {
    const field = steps[(start + k) % steps.length];
    if (field && field.id !== from && !isDone(field)) return field;
  }
  return undefined;
}

function scrollToField(field: StepField, focus: boolean, block: ScrollLogicalPosition) {
  const el = document.getElementById(`field-${field.id}`);
  if (!el) return;
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block, inline: 'nearest' });
  if (focus) el.focus({ preventScroll: true });
}

/** A move to the next empty step after `from`, or to one step by its id (Back). */
type Move = { from: string | null } | { to: string };

export function useFieldSteps<F extends StepField>({
  steps,
  isDone,
  open,
  inPlace = typesInPlace,
  block = 'center',
}: {
  /** The signer's required fields, in reading order. */
  steps: readonly F[];
  isDone: (field: F) => boolean;
  /** Opens a field whose value is entered in a dialog (the field's own tap). */
  open: (field: F) => void;
  /** Whether a field is typed where it is on the page (never, on a phone). */
  inPlace?: (field: F) => boolean;
  /** Where a step brings its field in the view: the middle, or (on a phone,
   * where a sheet covers the lower half) the top. */
  block?: ScrollLogicalPosition;
}) {
  const [openFieldId, setOpenFieldId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  // A move is made once the change that asked for it has been drawn: a save
  // and the move after it arrive together, and the move must see the save
  // (adopting a signature fills every empty signature box), as Start must see
  // the signing phase it switches on.
  const [move, setMove] = useState<Move | null>(null);

  useEffect(() => {
    if (!move) return;
    setMove(null);
    const target =
      'to' in move ? steps.find((f) => f.id === move.to) : nextEmptyStep(steps, move.from, isDone);
    if (!target) {
      setActiveId(null);
      setOpenFieldId(null);
      return;
    }
    setActiveId(target.id);
    const typed = inPlace(target);
    const dialog = !typed && USES_DIALOG.has(target.type);
    // Open now, inside the commit that follows the tap, so a phone shows its
    // keyboard; scroll a frame later, once the open field has been drawn.
    setOpenFieldId(typed ? target.id : null);
    if (dialog) open(target);
    requestAnimationFrame(() => scrollToField(target, !typed && !dialog, block));
  }, [move, steps, isDone, open, inPlace, block]);

  /** Start and "Next field": the next empty required field after the one in hand. */
  const next = useCallback(() => setMove({ from: activeId }), [activeId]);

  /** A field was saved: a required one moves the signer on. */
  const advanceFrom = useCallback(
    (fieldId: string) => {
      if (steps.some((f) => f.id === fieldId)) setMove({ from: fieldId });
    },
    [steps],
  );

  /** The sheet's Next, from any field: on to the next empty required one. */
  const nextFrom = useCallback((fieldId: string) => setMove({ from: fieldId }), []);

  /** The required field before this one in reading order, if there is one. */
  const previousOf = (fieldId: string) => {
    const index = steps.findIndex((f) => f.id === fieldId);
    return index > 0 ? steps[index - 1] : undefined;
  };

  /** The sheet's Back: to the required field before this one, filled or not. */
  const backFrom = useCallback(
    (fieldId: string) => {
      const index = steps.findIndex((f) => f.id === fieldId);
      if (index > 0) setMove({ to: steps[index - 1]!.id });
    },
    [steps],
  );

  /** The signer tapped a field: it is the one in hand. */
  const markActive = useCallback((fieldId: string) => setActiveId(fieldId), []);

  /** Another field was tapped: close the open one (it keeps what was typed). */
  const closeOpenField = useCallback(() => setOpenFieldId(null), []);

  /**
   * A field asks to open (the signer tapped it) or close (Enter, Escape or
   * leaving it). Closing clears the open field only while it is still this
   * one: tapping B while A is open, A's close can arrive after B has opened.
   */
  const makeOpenChange = (fieldId: string) => (isOpen: boolean) => {
    if (isOpen) setActiveId(fieldId);
    setOpenFieldId((current) => (isOpen ? fieldId : current === fieldId ? null : current));
  };

  // The one field drawn as next: the one in hand while it is empty, else the
  // next empty one after it.
  const active = steps.find((f) => f.id === activeId);
  const guideFieldId =
    (active && !isDone(active) ? active : nextEmptyStep(steps, activeId, isDone))?.id ?? null;

  return {
    openFieldId,
    guideFieldId,
    next,
    advanceFrom,
    nextFrom,
    backFrom,
    previousOf,
    markActive,
    closeOpenField,
    makeOpenChange,
  };
}
