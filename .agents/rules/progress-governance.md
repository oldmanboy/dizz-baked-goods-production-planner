---
trigger: always_on
description: Enforces cross-conversation progress tracking, [FEAT]/[FIX]/[DOCS]/[CHORE] tagging, categorized checklists, cloud-sync conflict safety, and 20-entry auto-archiving in PROGRESS.md.
---

# Progress Tracking Governance

Every conversation that modifies code, configuration, or documentation MUST maintain `@PROGRESS.md` as the single source of truth for project state (paired with `@MEMORY.md` for durable architecture and environment facts).

## 1. Start of Conversation
- Read `@PROGRESS.md` (and `@MEMORY.md` if present) before proposing an Implementation Plan or editing files.
- If `PROGRESS.md` does not exist yet, create it using the structure in Section 5.
- Align your plan with open items in the **Master Checklist** and avoid redoing completed work.

## 2. End of Conversation (Mandatory)
Before concluding any task that changes the workspace or updates tracking state (or when the user invokes `/handoff` or `/handoff-md`), update `@PROGRESS.md`:

1. **Update the Master Checklist:**
   - Place items under the appropriate category (`### Features`, `### Bugs & Tech Debt`, or `### Chore & Docs`).
   - Use `[x]` for completed, `[/]` for partially completed (note what remains in parentheses), and `[ ]` for newly discovered gaps or follow-up tasks.
2. **Prepend to the Session Log:**
   - Add a new entry at the **top** of `## Session Log` (reverse-chronological order) using the exact format in Section 5.
   - Prefix the session title with one tag: `[FEAT]`, `[FIX]`, `[REFACTOR]`, `[CHORE]`, or `[DOCS]`.
   - Explicitly list what was **Achieved**, what is **Still Missing**, and the **Next Suggested Action**.

## 3. Auto-Archiving Rule
- Keep `## Session Log` in `@PROGRESS.md` capped at **20 entries**.
- If appending a new entry causes the log to exceed 20 entries:
  1. Move the oldest entries beyond the 20 most recent into `@PROGRESS_ARCHIVE.md` (create the file if it does not exist, prepending the moved entries under `# Progress Archive` so reverse-chronological order is preserved).
  2. Do **not** archive open `[ ]` or `[/]` items from the Master Checklist. Completed `[x]` items may be pruned from the Master Checklist once their corresponding session entry is archived.

## 4. Parallel Session & Cloud-Sync Safety (OneDrive / Dropbox / Google Drive)
- **Git Workspaces:** If you encounter a Git merge conflict in `PROGRESS.md`, preserve **both** session log entries and merge checklist states rather than overwriting the other branch's progress.
- **Cloud-Synced Non-Git Workspaces:**
  - Before editing `PROGRESS.md` or `MEMORY.md`, check the workspace root for cloud-sync conflict copies (e.g., `PROGRESS-*conflict*.md`, `PROGRESS-<HOSTNAME>.md`, `MEMORY-<HOSTNAME>.md`).
  - If a conflict copy exists, merge **both** session logs (keeping reverse-chronological order) and take the union of checklist progress (`[x]` > `[/]` > `[ ]` when verified), then alert the user so the stale duplicate can be removed.
  - Always re-read `PROGRESS.md` immediately before writing to minimize stale-overwrite races across synced devices.
  - Never rely on `.lock` files or assume `.git` is present; reconcile workspace state via file timestamps and markdown tracker files.

## 5. Required Format for `PROGRESS.md`

```markdown
# Project Progress & Session Ledger

## Master Checklist
### Features
- [ ] Example feature

### Bugs & Tech Debt
- [ ] Example bug fix

### Chore & Docs
- [ ] Example maintenance task

## Session Log
### YYYY-MM-DD — [FEAT|FIX|REFACTOR|CHORE|DOCS] Short Session Title
- **Conversation:** [Short label](conversation://<conversation-id>) *(optional)*
- **Files / Trackers Updated:** Key workspace or markdown files touched.
- **Achieved:** Concrete summary of changes and verified findings.
- **Still Missing:** Remaining work, edge cases, or unverified tests (write `None` if closed).
- **Next Suggested Action:** Clear starting point for the next conversation.
```
