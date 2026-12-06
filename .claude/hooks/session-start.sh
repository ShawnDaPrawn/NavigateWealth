#!/bin/bash
#
# SessionStart hook for Claude Code on the web.
#
# Installs npm dependencies and Deno so the agent can run the same quality gates
# CI runs (`npm run verify`: prettier, eslint, vitest, vite build, deno check)
# BEFORE committing. Without
# this, a web/agent session has no node_modules, cannot run `npm run format` /
# `npm run lint` / `npm test` / `npm run build` or the lint-staged pre-commit
# hook, and ends up committing unformatted / unverified code that then fails the
# "Quality Check" workflow on push (historically the Prettier format gate).
#
# Runs synchronously so deps are guaranteed ready before the agent loop starts.
# It never aborts the session: a failed install prints a clear diagnostic and
# still exits 0 so the session can start (the agent sees the message in context).

# Note: no `-e` — we handle install failure ourselves instead of aborting.
set -uo pipefail

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
cd "$PROJECT_DIR" || exit 0

echo "[session-start] Installing npm dependencies (npm install)..."
# `npm install` (not `npm ci`) so the cached container layer is reused on
# resume/clear and the step is idempotent.
if npm install --no-audit --no-fund; then
  echo "[session-start] Dependencies installed. Run every CI gate with:"
  echo "[session-start]   npm run verify   # see docs/runbooks/shipping.md"
else
  echo "[session-start] WARNING: npm install failed — node_modules is NOT ready."
  echo "[session-start] If the error above is a 403 on https://npm.jsr.io, this"
  echo "[session-start] environment's network policy is blocking the JSR registry,"
  echo "[session-start] which hosts the @jsr/* dependencies (e.g."
  echo "[session-start] @jsr/supabase__supabase-js). Fix: allow 'npm.jsr.io' in the"
  echo "[session-start] environment's network policy (see"
  echo "[session-start] https://code.claude.com/docs/en/claude-code-on-the-web)."
  echo "[session-start] Until then the agent cannot format/lint/test/build locally,"
  echo "[session-start] so changes must be verified in CI before merging."
fi

# Deno, for `npm run typecheck:deno` — the only check of the Edge Function
# source. The version is read from the workflow so CI stays the one place it is
# pinned. Skipped when that version is already on PATH.
DENO_VERSION="$(grep -oE 'deno-version: v[0-9.]+' .github/workflows/quality-check.yml | grep -oE 'v[0-9.]+' | head -n1)"
if [ -z "$DENO_VERSION" ]; then
  echo "[session-start] WARNING: no deno-version found in quality-check.yml; Deno not installed."
elif [ "$(deno --version 2>/dev/null | head -n1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+')" = "${DENO_VERSION#v}" ]; then
  echo "[session-start] Deno ${DENO_VERSION} already installed."
elif curl -fsSL "https://github.com/denoland/deno/releases/download/${DENO_VERSION}/deno-x86_64-unknown-linux-gnu.zip" -o /tmp/deno.zip \
  && unzip -qo /tmp/deno.zip -d /usr/local/bin && chmod +x /usr/local/bin/deno; then
  rm -f /tmp/deno.zip
  echo "[session-start] Deno ${DENO_VERSION} installed."
else
  echo "[session-start] WARNING: could not install Deno ${DENO_VERSION}. \`npm run verify\` will"
  echo "[session-start] report typecheck:deno as COULD NOT RUN; docs/runbooks/shipping.md has the"
  echo "[session-start] manual install."
fi

# Always succeed so a blocked install never prevents the session from starting.
exit 0
