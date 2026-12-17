/**
 * useOpenField — which of the signer's fields is open for typing in place,
 * and the move to the next required field.
 *
 * One field is open at a time across the whole document: opening one closes
 * the last, and nothing else opens one. Each field used to keep its own
 * "editing" flag and the next required field was always drawn open as well,
 * so on a dense form two could be open at once (reported 2026-12-17).
 */
import { useCallback, useState } from 'react';

export function useOpenField(nextField: { id: string } | undefined) {
  const [openFieldId, setOpenFieldId] = useState<string | null>(null);

  /**
   * "I'm ready to sign" and "Complete N required fields": open the next
   * required field where it is, so the signer types straight into it, and
   * scroll to it. Fields that use a dialog (signatures, ID numbers) are only
   * scrolled to. With none left, scroll to the end of the document.
   *
   * It opens now, inside the tap, so a phone shows its keyboard; the scroll
   * waits a frame, until a change of phase has redrawn the page.
   */
  const goToNextField = useCallback(() => {
    if (!nextField) {
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
      return;
    }
    setOpenFieldId(nextField.id);
    requestAnimationFrame(() =>
      document
        .getElementById(`field-${nextField.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    );
  }, [nextField]);

  /** Another field was tapped: close the open one (it keeps what was typed). */
  const closeOpenField = useCallback(() => setOpenFieldId(null), []);

  /**
   * A field asks to open (the signer tapped it) or close (Enter, Escape or
   * leaving it). Closing clears the open field only while it is still this
   * one: tapping B while A is open, A's close can arrive after B has opened.
   */
  const makeOpenChange = (fieldId: string) => (open: boolean) =>
    setOpenFieldId((current) => (open ? fieldId : current === fieldId ? null : current));

  return { openFieldId, goToNextField, closeOpenField, makeOpenChange };
}
