# Repository Agent Instructions

## 1. Read Handoff First
Before editing, building, or deploying anything in this repository, read:
- `DNFGameCapture/AI_HANDOFF.md`

It documents the exact MSBuild/solution paths, frontend asset sync paths, production SSH/deploy steps, core business rules, and known pitfalls.

## 2. Update `AI_HANDOFF.md` on Every `git commit`
Whenever the user asks to commit changes to Git (`git commit`):
1. **Before running `git add` / `git commit`**, update `DNFGameCapture/AI_HANDOFF.md` with high-signal internal details from your changes:
   - Build, run, or deploy pitfalls (exact tool paths, asset sync paths, server/service notes, shell quirks).
   - Confirmed business rules, permission boundaries, sync/merge invariants, prohibited regressions, and UI/naming preferences.
   - Substantive code/protocol/DB schema changes, verification/test summaries, and remaining optional todos.
2. Keep `AI_HANDOFF.md` concise and up to date: refresh the top date and replace outdated descriptions instead of appending stale history.
3. Stage and commit **source code, scripts, and documentation (`AI_HANDOFF.md`) only** — never commit compiled binaries (`.exe`, `.pdb`), local databases (`.sqlite`, `.db`), temporary test files, or preview mockup folders (`DNFGameCapture/design/`).
