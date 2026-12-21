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
- `useInProgressSignatures` owns the existing per-token progress behaviour.

Run `npm test -- SigningWorkflow.test` for the two session lifecycles. For a
browser check use a synthetic PDF. Fail its first request, retry, verify the
page paints, zoom, enter signing, then switch sessions without submitting.
Verify the next document starts in reading mode.
