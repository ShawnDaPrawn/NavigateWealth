# Signing sessions

Both `SigningWorkflow` and `ESignWorkspace` render a session error before mounting
their active workspace. The key changes with the signing token, envelope or
signer. Refreshing the same session preserves the current phase. Switching
sessions unmounts the old workspace and cancels its document load.

- `useSigningWorkflow` owns the reading and signing phases, fields, validation
  and submission. It requires an active session.
- `useSigningPdf` loads the document once per URL or retry. It measures pages,
  paints nearby canvases and cancels earlier paint jobs on zoom. A failed load
  blocks the primary action. **Try Again** requests the PDF again.
- `useInProgressSignatures` owns the existing per-token progress behaviour.

Run `npm test -- SigningWorkflow.test` for the two session lifecycles. For a
browser check use a synthetic PDF. Fail its first request, retry, verify the
page paints, zoom, enter signing, then switch sessions without submitting.
Verify the next document starts in reading mode.
