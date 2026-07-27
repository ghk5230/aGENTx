# aGENTx v0.4.x → v1.0 Upgrade Plan

**This file plus `git log` is the durable source of truth for this upgrade.**
It spans multiple sessions. At the start of every session: read this file, cross-check
against `git log --oneline -20`, and resume at the first unchecked milestone. Do not
re-derive the plan from conversation history.

Work one milestone at a time: verify real paths → implement → run the verification gate →
commit → tick the box and add a one-line note.

---

## Ground rules (non-negotiable)

1. **Renderer stays sandboxed.** `contextIsolation: true`, no Node integration. ALL file
   I/O, network, shell, git, SQLite and MCP connections live in the Electron **main**
   process. New capability = new explicit IPC channel via `preload.cjs`, minimal surface,
   validated inputs.
2. **Everything side-effecting goes through the permission gate** (ask-edits /
   ask-commands / auto), with diff previews where applicable. Read-only tools never prompt.
3. **Never bypass path containment** (`resolveSafe` in `electron/agent/tools.js`). Only
   sanctioned extension: per-subagent worktree roots in Phase 3.1, with their own scope.
4. **ESM everywhere except `preload.cjs`** (must stay CJS).
5. **Preserve the provider contract**: async generators yielding `text` / `tool_calls` /
   `usage` / `meta`. New tools must work across Ollama, OpenAI-compatible and Anthropic —
   adapt tool schemas per provider format.
6. **Docs discipline**: update `CLAUDE.md`, `AGENTS.md`, `DOCUMENTATION.md` and `README.md`
   for every user-facing or architectural change. `npm run docs:check` must pass.
7. **Verification gate before every commit**: `npm run build`, `npm test`,
   `npm run docs:check`, plus the Playwright smoke suite once it exists (0.2). Never
   commit on red.
8. **Git discipline**: one commit per milestone, conventional messages. Never force-push,
   never rewrite history, never commit secrets. **No AI co-author trailers** — the user
   deliberately purged those from history.
9. **Trust the code over the spec.** Verify real structure before editing; record any
   drift under [Deviations](#deviations).
10. **Stop and ask** before: changing the IPC/preload security surface beyond what a
    milestone specifies, deleting user data, adding an unlisted dependency, or anything
    needing credentials.

---

## Verified repo facts (Step 0, 2026-07-28)

Confirmed against the real tree — the CLAUDE.md file map is accurate, no drift found.

| Fact | Value |
|---|---|
| Version at plan start | `0.4.2` (commit `04336af`) |
| Scripts | `build`=`vite build`, `test`=`vitest run`, `docs:check`=`node scripts/check-docs.js`, `dist`=`vite build && electron-builder --win`, `dev`, `start` |
| Runtime deps | `fast-glob`, `mammoth`, `pdf-parse` |
| Renderer deps | in **devDependencies** on purpose (Vite bundles into `dist/`) — electron-builder must not pack them |
| Key versions | Electron 43, React 19.2, Vite 8, vitest 4 |
| Tests at start | 45 passing across 6 files |
| CI | `.github/workflows/ci.yml` — **windows-latest only**, runs test + docs:check + build |
| Agent loop | `electron/agent/loop.js` (`runTurn`, `checkPermission`, `handleToolCall`, `maybeCompact`) |
| Tools | `electron/agent/tools.js` (`TOOL_DEFS`, `READ_ONLY_TOOLS`, `executeTool`, `resolveSafe`, `permissionScope`) |
| Providers | `electron/providers/{ollama,openai,anthropic,util}.js` |
| Pure/testable modules | `store-normalize.js`, `agent/compact.js`, `model-scan.js`, `src/lib/context.js` |
| Branch protection | `main` requires PR + 1 review + CODEOWNERS + green CI; force-push disabled |

**Pre-existing untracked file:** `hermes_suggestions.txt` — not part of this work, left alone.

---

## Phase 0 — Hardening & cross-platform

- [x] **0.1 Shell abstraction for `run_command`**
  New `electron/agent/shell.js` exporting `getShell()` → `{ shellName, cmd, args }`.
  win32: prefer `pwsh`, else `powershell.exe`. linux/darwin: `process.env.SHELL`, else
  `/bin/bash`. Refactor `run_command` to use it; keep the 120s timeout but make it a
  setting. Surface the active shell name in the command permission prompt and tool result
  header. Vitest coverage for selection + arg handling per platform (mock `process.platform`).
  **Accept:** `run_command` runs `echo hello` correctly on both Linux and Windows code
  paths; tests green.
  <br>_Status:_ **done** 2026-07-28 · _Notes:_ `electron/agent/shell.js` + `ACTIVE_SHELL`
  export from tools.js. Also fixed the hardcoded `OS: Windows … PowerShell` line in the
  loop system prompt. Setting `commandTimeoutSec` (default 120, clamp 5–3600) added to
  store-normalize + Settings → Behavior → Commands. Result header is now
  `[<shell>] exit N | timed out after Ns | cancelled`. Tests 45 → 59.
  Windows path verified live (`echo hello` → `[powershell] exit 0\nhello`; `exit 3`
  surfaced; 5s timeout killed a 30s command at 5.0s). **POSIX spawn not yet executed on a
  real POSIX host** — argv construction is unit-tested and ubuntu CI in 0.2 will exercise
  it for real.

- [ ] **0.2 Test infrastructure + CI**
  Add `@playwright/test` with Electron support (`_electron` launcher) and a smoke suite:
  app launches, main window renders, Agent and Chat tabs mount, Settings opens/closes.
  Expand vitest: containment edge cases (`..`, symlink-ish, absolute escapes), compaction
  trigger logic, provider event-stream parsing. GitHub Actions running build + vitest +
  docs check on **ubuntu-latest and windows-latest** (xvfb for headless Playwright).
  **Accept:** CI green on a branch push; smoke suite runs locally.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **0.3 Cross-platform packaging**
  Extend electron-builder: Linux `AppImage` + `deb`, Windows `nsis`, macOS `dmg`
  (unsigned OK; note signing as a TODO in docs). Verify a Linux build produces artifacts.
  **Accept:** the dist script yields a Linux artifact without errors.
  <br>_Status:_ not started · _Notes:_ current `dist` is `--win` only.

- [ ] **0.4 Background-turn UI updates**
  Fix the known v1 limitation where UI updates are dropped when the user is on another
  tab (renderer currently ignores events where `ev.sessionId !== activeIdRef.current`).
  Buffer per-session stream events and replay/reconcile on focus.
  **Accept:** start an agent turn, switch to Chat mid-stream, switch back — transcript
  intact, context meter correct.
  <br>_Status:_ not started · _Notes:_ —

**Phase 0 gate:** all accepted; build + tests + docs check green on Linux; 5-line phase
report below.

---

## Phase 1 — Agent-loop parity

- [ ] **1.1 MCP client layer**
  New `electron/mcp/` using `@modelcontextprotocol/sdk` (pinned v1.x), stdio + Streamable
  HTTP transports, `zod`-validated schemas. Server configs in settings:
  `{ name, transport, command/args/env | url, enabled }`. On session start connect enabled
  servers, list tools, register namespaced `mcp__<server>__<tool>`, translated per provider
  format. **Every MCP call routes through the permission gate** (command-class; always-allow
  scoped per server+tool). Handle crash/exit with status + manual reconnect. Settings: MCP
  Manager panel (add/edit/remove/enable, status, discovered tools, test connection). New IPC
  only for: list, upsert, remove, connect/disconnect, status events.
  **Accept:** configure the reference filesystem server (or `server-everything`) and complete
  an end-to-end turn where the model calls an MCP tool, the user approves, result streams back.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **1.2 Git awareness tools**
  Main-process tools shelling out to `git` (no heavy library), cwd pinned to workspace,
  containment enforced: `git_status`, `git_diff` (vs HEAD, optional path scope), `git_log`
  (brief), `git_commit` (message required; command-class), `git_restore` (command-class,
  diff preview first). Degrade gracefully outside a repo. Renderer: "Changes vs HEAD" view
  reusing the existing diff renderer.
  **Accept:** in a test repo the agent reports status, shows a diff, commits an approved
  change, restores a file — each gated correctly.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **1.3 Plan mode**
  Plan toggle on the agent composer. When active the loop's tool set is **enforced** to
  read-only (`read_file`, `list_dir`, `glob`, `grep`, `git_status`, `git_diff`, plus
  `memory_search`/`get_repo_map` once they exist); system-prompt addendum asks for a numbered
  plan ending in a checklist. UI renders the plan with **Approve & Execute**, which flips to
  normal mode and seeds the todo list (1.4). Rejecting keeps plan mode for iteration.
  **Accept:** a planning turn makes zero write/command calls (enforced in the loop, not just
  the prompt); approval hands off with the checklist populated.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **1.4 Todo tracking**
  Always-allowed tool `todo_write` with `{ items: [{ id, text, status }] }`, stored on the
  session and persisted in session JSON. Renderer: live checklist panel beside the
  transcript. System prompt instructs the model to maintain it for multi-step tasks.
  **Accept:** a 3-step task shows live transitions and survives app restart.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **1.5 Rewind timeline**
  Upgrade existing pre-edit snapshots (`session.checkpoints`) into per-turn checkpoints with
  a manifest (files snapshotted + conversation index + commands run). Renderer: Timeline view
  with restore **code only** / **conversation only** / **both**. Cap checkpoints (default 100,
  setting) with oldest-first pruning. On restore, explicitly warn that `run_command` side
  effects are NOT reverted, listing commands from the rolled-back turns.
  **Accept:** edits across 3 turns, rewind to turn 1 code+conversation, files and transcript
  both match turn-1 state.
  <br>_Status:_ not started · _Notes:_ —

**Phase 1 gate:** all accepted; verification green; phase report; pause for user review
unless told to continue autonomously.

---

## Phase 2 — Memory system

- [ ] **2.1 Hierarchical AGENTS.md loader**
  New `electron/memory/instructions.js`: merge global `~/.agentx/AGENTS.md` → workspace root
  `AGENTS.md` (fall back to `CLAUDE.md` at each level) → nested `AGENTS.md` in touched
  directories (lazy on first touch). Inject in delimited blocks with source paths, each
  truncated to a budget (default ~4,000 chars) with an explicit truncation notice.
  De-duplicate against existing doc ingestion. Settings toggle to disable.
  **Accept:** rules in only the global file and only the project file each demonstrably steer
  a turn; truncation notice appears for an oversized file.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **2.2 Tree-sitter repo map**
  New `electron/memory/repomap.js` using `web-tree-sitter` (**WASM only, not native**). Ship
  JS/TS + Python grammars; postinstall copies `tree-sitter.wasm` + grammars into resources
  with `asarUnpack` so it works packaged. Per-file definition lists + cross-file reference
  graph, PageRank ranking, token-budgeted output (default ~1,000 tokens, setting). Cache keyed
  by path + mtime/hash; incremental update on `write_file`/`edit_file`. Read-only tool
  `get_repo_map`; optional auto-inject at session start for workspaces under a size threshold.
  **Accept:** in a ~50-file JS repo the agent answers "where is X defined and who calls it?"
  using `get_repo_map` + at most one `read_file`, no grep sweeps; rebuild reflects edits.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **2.3 Episodic memory (SQLite + FTS5)**
  New `electron/memory/db.js` using `better-sqlite3` (main only; electron-rebuild/prebuilds
  wired for packaging). Per-workspace DB under `userData`. Schema: `sessions`, `turns`, FTS5
  over `task`/`lesson`/`files_json`. At turn end record task, touched files, outcome, and a
  one-line lesson (cheapest configured model; heuristic fallback). **Redact key-like tokens
  and `.env` values before writing.** Read-only tool `memory_search(query, k=5)`. Settings:
  disable, clear.
  **Accept:** fix a seeded bug in session A; in fresh session B `memory_search` surfaces it
  and the agent uses it.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **2.4 Session handoff summaries**
  On session end and on auto-compaction, write a structured handoff (goal, done, in-progress,
  next steps, gotchas) into the session record and `<workspace>/.agentx/HANDOFF.md`. Next
  session in that workspace offers one-click "Resume from last session".
  **Accept:** kill the app mid-task; on restart, resuming injects the handoff and the agent
  picks up coherently.
  <br>_Status:_ not started · _Notes:_ —

**Phase 2 gate:** all accepted; verification green; phase report; pause for review.

---

## Phase 3 — Orchestration & routing

- [ ] **3.1 Writable subagents with git worktrees**
  Evolve the read-only Agent Team (`electron/agent/team.js`) into true subagents: orchestrator
  spawns N children (cap setting, default 3), each with its own context, model choice, tool
  policy, and — in a git repo — an isolated worktree (`git worktree add` on a scratch branch
  under a temp dir). **Each child's containment scopes to its own worktree root only.** Child
  writes stay permission-gated (batched approval UI OK). Children return a structured summary +
  branch; parent fast-forward merges when clean, else shows conflicts in the diff viewer.
  Always clean up worktrees (success, failure, cancel). Per-agent cost/token readout + a
  visible warning that parallel agents multiply spend.
  **Accept:** a 3-file refactor split across 2 subagents in separate worktrees merges cleanly;
  cancel mid-run leaves no orphan worktrees.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **3.2 Parallel run queue**
  Renderer queue view: queued/running/done/failed, cancel buttons, concurrency limit setting,
  per-run summary on completion.
  **Accept:** enqueue 3 runs with concurrency 1, observe correct sequential transitions.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **3.3 Cost-aware model router**
  New `electron/agent/router.js`. Three tiers in settings — **local** (Ollama), **mid**,
  **frontier** — each an existing provider+model config. Heuristic v1: task verbs, file count
  in context, prior failed attempts this session (escalate one tier after a failure), plan-mode
  output size. Per-turn manual override in the composer. HUD chip showing tier + estimated cost
  (user-editable price table; **label estimates as estimates**). Log every decision + outcome
  into the episodic DB. **Router defaults OFF.**
  **Accept:** a mixed 10-task workload routes some tasks local and some frontier with visible
  tier/cost; disabling restores single-model behavior.
  <br>_Status:_ not started · _Notes:_ —

**Phase 3 gate:** all accepted; verification green; phase report; pause for review.

---

## Phase 4 — Differentiators

- [ ] **4.1 `test_run` tool + self-healing loop**
  Command-class tool `test_run`: auto-detect runner (`package.json` scripts.test, `pytest`,
  `go test`, …) or take an explicit command; parse exit code and extract failing test
  names/messages into a structured result. Self-heal toggle: on failure feed structured
  failures back, iterate up to N attempts (default 3, setting), stop early if the failure set
  stops shrinking. Still respects permission mode.
  **Accept:** seed a failing unit test; self-heal fixes it within budget, or stops with a clear
  report.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **4.2 Skills (SKILL.md)**
  Load from `<workspace>/.agentx/skills/*/SKILL.md` and `~/.agentx/skills/*/SKILL.md`. Parse
  frontmatter `name` + `description`; inject **only the index** into the system prompt; expose
  read-only `read_skill(name)` for full content. Settings panel lists discovered skills with
  enable/disable.
  **Accept:** a sample "release-notes generator" skill is discovered, listed, loaded on demand,
  and demonstrably followed.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **4.3 Spec-driven mode**
  Built-in skill implementing specify → plan → tasks → implement: writes
  `specs/<feature>/{spec,plan,tasks}.md`, integrates with plan mode (1.3) and todos (1.4),
  implements task-by-task with a commit per task.
  **Accept:** run end-to-end on a small feature; artifacts exist and implementation follows
  the tasks file.
  <br>_Status:_ not started · _Notes:_ —

- [ ] **4.4 Optional Docker exec sandbox**
  Opt-in "Run commands in container": when enabled and Docker detected, `run_command` and
  `test_run` execute in a container (default `node:lts`, overridable) with the workspace
  bind-mounted rw and **network disabled by default** (per-session toggle). Clear fallback when
  Docker is absent. **Document honestly that the default mode is path containment, not a kernel
  sandbox.**
  **Accept:** with the setting on, a command touching a path outside the workspace fails inside
  the container; without Docker it degrades gracefully.
  <br>_Status:_ not started · _Notes:_ —

**Phase 4 gate:** all accepted; verification green; final phase report; bump to `1.0.0-rc`
and update the README feature list + screenshots list.

---

## Dependency policy

Only these may be added without asking:

| Package | Purpose | Notes |
|---|---|---|
| `@modelcontextprotocol/sdk` | MCP client | Pin stable v1.x |
| `zod` | Schema validation for MCP/tool configs | |
| `web-tree-sitter` + JS/TS + Python `.wasm` | Repo map | WASM only; postinstall copy + `asarUnpack` |
| `better-sqlite3` | Episodic memory | Main process only; verify packaged build |
| `@vscode/ripgrep` | Fast content search for `grep` at scale | Optional swap-in; keep JS fallback |
| `@playwright/test` | E2E smoke tests | devDependency |

Keep `fast-glob` and `diff`. Renderer-bundled libs stay in devDependencies.

---

## Deviations

Record any place where reality differed from the spec, and what was done instead.

| Date | Spec said | Reality / action taken |
|---|---|---|
| 2026-07-28 | File paths "may drift from reality" | No drift found — `electron/agent/{loop,tools,team,chat,compact}.js`, `electron/providers/*`, `src/lib/context.js` all exist as documented. Plan proceeds against the documented layout. |
| 2026-07-28 | Verification gate includes docs check | Confirmed as `npm run docs:check` (`scripts/check-docs.js`). Note it enforces changelog/section/tool coverage, so tool additions require doc updates in the same commit. |

---

## Phase reports

Written at each phase gate: shipped / deviations / known gaps / next.

_(none yet — Phase 0 in progress)_
