---
name: ship
description: Ship the change in this session to main — verify every CI gate locally, open the pull request, arm auto-merge, clear what blocks the merge and report in the agreed words. Use when the owner says "ship", "ship it", "deploy", "merge it" or "get this on main", and whenever a change is ready to push.
---

# Ship a change

The rules are in `AGENTS.md` under "Shipping a change". This skill does not
restate them, so there is one copy to keep true. Read that section now and do
all five steps in this turn:

1. `npm run verify`, and push only on `RESULT: PASS`.
2. Open a changed screen or browser-to-server flow in a real browser.
3. Commit, push and open the pull request, with the verify summary in it.
4. Arm auto-merge and clear what blocks it, review conversations included.
5. Report "Merged", "Auto-merge armed, not merged yet" or "Blocked".

When a gate fails, cannot run or reads oddly, the detail is in
`docs/runbooks/shipping.md`. When the owner said "deploy", also confirm the
`Deploy Supabase Edge Function` run after the merge, as `AGENTS.md` says under
"Deployment".

Never end the turn waiting on CI, and never say "live" or "done" for a change
you have not seen on `main`.
