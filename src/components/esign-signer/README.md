# Signing sessions

Both `SigningWorkflow` and `ESignWorkspace` render a session error before mounting
their active workspace. The key changes with the signing token, envelope or
signer. Refreshing the same session preserves the current phase. Switching
sessions unmounts the old workspace and cancels its document load.

- `useSigningWorkflow` owns the reading and signing phases, fields, validation
  and submission. It requires an active session.
- `useSigningPdf` loads the document once per URL or retry. It measures pages,
  paints nearby canvases and cancels earlier paint jobs on zoom. A failed load
  blocks the primary action. **Try Again** requests the PDF again. A page is
  drawn off screen and then swapped in, and its canvas always fills its page
  box, so a page waiting to be redrawn at a new zoom shows its last drawing
  stretched under its fields rather than going blank.
- `usePageZoom` owns zoom. Each page is one box at the PDF page's size times
  the zoom; the drawing fills it and the fields are percentages of it, so they
  cannot drift apart. Never cap the box's width (a page wider than the screen
  scrolls sideways) and never animate it. The page opens fitted to a phone's
  width from the PDF's own page width, and zooming keeps the spot in the
  middle of the view.
- `useFieldSteps` owns the way through the form. The main button reads
  **Start**, then **Next field**, then **Finish**. Each step goes to the next
  empty required field in reading order (page, then line, then left to right)
  and opens it: free text and dates in place with the caret in them, anything
  else that takes a value in its dialog. A tick box or an attachment is only
  brought into view and focused; the signer ticks it. Saving a required field
  (Enter in place, or a dialog's Save) moves on; Escape, Cancel and leaving a
  field do not. A field left empty comes round again once the rest are done.
  One field is open at a time across the document.
- On a phone (640px wide or less, `usePhoneLayout`) the Navigator design
  types nothing in place: each text and date field is asked in the field
  sheet (`src/site/sections/ESignFieldSheet.tsx`), under the field's own
  label, with the keyboard its format needs and a 16px input so iOS does not
  zoom. Next keeps a value that passes its checks and moves on; it reads
  "Skip for now" while a required field is empty. Back goes to the required
  field before. Each step brings its field to the top of the view, above the
  sheet. The legacy design and a desktop are unchanged.
- `fieldTextRules` holds which text fields are typed in place and the format
  checks (SA ID, email, phone and the rest), for the dialog, the in-place
  editor and the steps alike.
- `useInProgressSignatures` owns the existing per-token progress behaviour.

Run `npm test -- SigningWorkflow.test` for the two session lifecycles. For a
browser check use a synthetic PDF. Fail its first request, retry, verify the
page paints, zoom, enter signing, then switch sessions without submitting.
Verify the next document starts in reading mode. `e2e/isolated/signing-steps.pw.ts`
drives Start, Enter and Next field through a form on a desktop, and the
field sheet's Next, Skip and Back through the same form on a phone.
