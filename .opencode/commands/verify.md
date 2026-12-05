---
description: Run ChiPanel's documented verification commands and report regressions
agent: build
---

Verify the current state of the repository.

Context:

!`git status --short`
!`git diff --stat`

Run the commands documented in `CLAUDE.md`:
- backend: `cargo check` and `cargo test` from `backend/`
- frontend: `npm run check` from `frontend/`

Compare `npm run check` against the known baseline of pre-existing `any`-typed errors in the `players`/`worlds`/`plugins` routes — do not report that baseline as a regression.

Report only: failed commands, new errors versus baseline, and the exact command needed to reproduce each. Do not modify files.
