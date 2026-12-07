## What this changes

<!-- What is different after this merges, and why. Lead with the problem, not the
     diff — a reviewer can read the diff. One or two paragraphs is usually right. -->

## How it was verified

Paste the summary `npm run verify` prints, down to its `RESULT` line. It runs
every gate CI enforces and reads each one the way CI does;
`docs/runbooks/shipping.md` explains the gates and their traps.

```text

```

<!-- If a gate could not run, say which and paste the error. A PARTIAL or
     INCOMPLETE result is not a pass.

     If a screen, or a flow that crosses the browser and the server, changed:
     say what you opened and what you saw. If the session could not open it,
     say so. -->

## Ratchets

- [ ] No baseline in `quality/baselines/` moved the wrong way
- [ ] If one had to rise, the reason is stated here

## Documentation

- [ ] `docs/STATUS.md` still describes reality after this change
- [ ] Any moved or deleted file's inbound references were updated
- [ ] New behaviour a future maintainer would not guess is written down somewhere findable

<!-- Docs conventions: docs/README.md. Status is rewritten, never appended to. -->

## Risk

<!-- What could this break, and what would the first symptom be? "Nothing" is a
     valid answer for a docs-only change; say it rather than deleting the section. -->
