# aGENTx — LLM Working Context

> **Machine edition** of the project docs. Human companion: [DOCUMENTATION.md](DOCUMENTATION.md).
>
> **MAINTENANCE CONTRACT (binding for every future session):** any change to code or behavior
> MUST update BOTH this file (file map, schemas, protocols, gotchas as applicable) AND
> DOCUMENTATION.md (features, diagrams, troubleshooting as applicable), plus a changelog entry
> in each. Do this in the same turn as the code change, not "later".

## Project summary

Claude Code-style desktop coding agent. Electron (ESM main process) + React 19 via Vite.
Providers: Ollama (local), OpenAI-compatible endpoints (NVIDIA NIM / OpenRouter / Groq /
LM Studio / OpenAI), Anthropic Messages API. All provider calls, file I/O, and shell execution
happen in the Electron **main** process; renderer is sandboxed (contextIsolation, no Node).

User priorities: Ollama-first; must never be locked to a dropdown of models (free-text model
field + pull-any-model UI + OpenAI-compatible custom endpoints); keep absorbing features from
modern coding agents.

## Commands

```powershell
npm run dev        # vite dev server + electron with hot reload (VITE_DEV_SERVER_URL)
npm run build      # vite build -> dist/
npm start          # build + electron (production mode, loads dist/index.html)
npm test           # vitest: pure helpers (containment, perms, expansion, normalize, compact)
npm run docs:check # docs drift check (changelog versions, sections, tool coverage)
npm run dist       # electron-builder -> release/ (Windows NSIS installer)
```

CI (.github/workflows/ci.yml) runs test+docs:check+build on windows-latest for every
push/PR; branch protection on main requires that check + 1 review + CODEOWNERS.

Verify changes with `npm run build` + `npm test` + `npm run docs:check` (all must pass) and a
manual launch. Node ESM everywhere except `preload.cjs` (must stay CJS).

## File map

```
electron/
  main.js            App entry. BrowserWindow (titleBarStyle hidden + titleBarOverlay),
                     all ipcMain handlers, run registry (Map sessionId->AbortController),
                     pendingPermissions (Map permId->{resolve,sessionId}).
  preload.cjs        contextBridge -> window.agentx. CJS ON PURPOSE (sandboxed preload).
  store.js           settings + sessions as JSON under app.getPath('userData')/agentx-data/.
                     Atomic writes (tmp+rename), corrupt files renamed *.corrupt, API keys
                     encrypted at rest via safeStorage ('enc:v1:<b64>'; plaintext fallback).
  store-normalize.js PURE (no electron): DEFAULT_SETTINGS, normalizeSettings/normalizeSession,
                     schemaVersion stamps, autoAllow->allowRules migration. Unit-tested.
  attachments.js     Chat-tab file reading in MAIN process: pickAndRead/readMany. Text files
                     direct, PDF via pdf-parse v2 (PDFParse class), DOCX via mammoth (both
                     lazy-imported). 25MB raw refusal, 1MB extracted-text cap per file.
  model-scan.js      PURE NODE (no electron): local model discovery. quickScan (Ollama
                     manifests parsed from disk — works with server down; LM Studio,
                     GPT4All, HF cache) + deepScan (all drives, .gguf/.safetensors ≥50MB,
                     progress callback + AbortSignal). detectOllamaModelsPath lives here.
  agent/
    loop.js          runTurn(): provider-agnostic agent loop, max 40 iterations.
                     systemPrompt(), checkPermission(), handleToolCall().
                     Exports PROVIDERS + CONFIG_KEYS (reused by team.js).
    team.js          runTeamTurn(): Agent Team. ROLES list (10 role/focus pairs),
                     runPool concurrency (ollama:2, cloud:4), per-member mini-loop
                     (max 8 rounds, READ-ONLY tools enforced here), then team-lead
                     synthesis streamed via text_delta. No permissions needed.
    chat.js          runChatTurn(): Chat tab. tools:[] always, no permissions, history in
                     session.chatMessages, usage in session.chatUsage. expandChatContent()
                     (exported, tested) turns attachments into delimited prompt sections.
    prompt.js        PURE: expandChatContent() folds a message's attachments into
                     delimited prompt sections. Lives here, NOT in chat.js, because
                     loop.js needs it too and chat.js imports loop.js (cycle).
                     chat.js re-exports it for existing callers/tests.
    compact.js       PURE: pickCompactionCut (safe user-boundary cut), summaryRequest,
                     compactedMessage. Used by loop.js maybeCompact (85% trigger).
    errors.js        PURE: friendlyError() maps raw provider failures (ensureOk throws
                     `HTTP <status>: <body>`, often non-English JSON) to actionable text —
                     out of credit, bad key, rate limit, unknown model, 5xx, unreachable
                     host, no tool support. Appends the provider's own message so the
                     failure stays diagnosable. Used by loop.js, chat.js AND team.js.
    shell.js         PURE (no electron): getShell() picks the run_command shell per
                     platform (pwsh > powershell on win32; $SHELL > /bin/bash on POSIX),
                     spawnArgsFor() appends the command last, clampTimeoutSec() bounds
                     the timeout. platform/env/exists are injectable for tests.
    tools.js         TOOL_DEFS (JSON-schema), READ_ONLY_TOOLS set, executeTool(),
                     buildPermissionPreview(), resolveSafe (containment), permissionScope +
                     matchesAllowRule (scoped perms). Tools: read_file, write_file, edit_file,
                     list_dir, glob, grep, run_command (read_file/list_dir/glob/grep read-only).
  providers/
    util.js          streamLines(res) NDJSON/SSE line splitter; ensureOk(res);
                     parseToolArgs() strict JSON object/required-key validation,
                     requireStreamEnd() rejects incomplete provider streams.
    ollama.js        chat() /api/chat NDJSON; listModels() /api/tags; pull() /api/pull.
    openai.js        chat() {baseUrl}/chat/completions SSE; accumulates tool-call arg
                     string fragments by index.
    anthropic.js     chat() api.anthropic.com/v1/messages SSE; groups consecutive tool
                     results into ONE user message (API requirement).
src/
  main.jsx           entry; imports highlight.js CSS + styles.css.
  App.jsx            all app state; chat-event dispatcher; itemsFromMessages() rebuilds
                     transcript items from stored messages.
  styles.css         entire design system (CSS vars in :root).
  lib/markdown.js    marked v18 + DOMPurify + highlight.js. NOTE: marked v13+ renderer
                     receives token OBJECT: code({text, lang}).
  lib/models.js      PURE (tested): matchesModelQuery/filterModels for the composer's model
                     list. Token-based, NOT substring — "nemotron-ultra" must match
                     "nvidia/nemotron-3-ultra-550b-a55b" despite the "3-" in between.
  lib/sessions.js    PURE (tested): session list organization. bucketFor/groupSessions
                     (local-midnight date buckets, BUCKET_ORDER), filterSessions
                     (title OR cwd substring), folderName (last path segment),
                     recentProjects (distinct cwds, case-insensitive, newest first,
                     each carrying its newest session id — powers the Home tiles).
  components/
    Icons.jsx        inline SVG icon set.
    Skeleton.jsx     Skeleton (one shimmer block) + SkeletonLines (paragraph stand-in).
                     The ONLY loading-placeholder primitive — no spinners anywhere.
    Sidebar.jsx      sessions grouped into date buckets via lib/sessions.js (sticky
                     bucket headers, per-row project-folder label, count chip, filter
                     box shown only at >=6 sessions), skeleton while loading, + lazy
                     FileTree (fs:listDir per expand, skeleton rows on first read).
    Chat.jsx         header (model badge, usage, tabs, rail toggle), transcript,
                     Markdown, ToolCard (status dot + collapse).
    Home.jsx         no-session screen: tile dashboard over REAL state — recent projects
                     (lib/sessions.js recentProjects, click resumes that folder's newest
                     session), active-provider/model tile with an ok|warn|bad status dot,
                     new-session tile. Skeleton tiles while sessions load. Each tile sets
                     `--i` for the staggered entrance.
    ContextRail.jsx  right-hand rail (312px, toggled from the chat header). Panels:
                     Changes (files touched, derived from session.checkpoints —
                     prev===null means created), Todo (empty until milestone 1.4),
                     Timeline (checkpoints grouped by turn; only the newest turn
                     offers Restore, wired to the existing undoLastTurn).
    Composer.jsx     textarea, provider select, model popup with curated presets
                     per provider (ANTHROPIC_MODELS, OPENAI_COMPAT_PRESETS +
                     datalist of ollama models), send/stop.
    PermissionModal.jsx  DiffView built on diffLines() from 'diff' pkg.
    SettingsModal.jsx    providers tab (incl. Ollama pull UI + PRESETS array with
                     per-preset model suggestions + ANTHROPIC_MODELS datalist),
                     behavior tab.
index.html           has CSP meta tag — keep it when editing.
scripts/check-docs.js docs drift checker (npm run docs:check).
tests/               vitest suites for the pure helpers listed above.
```

## Internal message format (session.messages)

```js
{ role: 'user',      content: string }
{ role: 'assistant', content: string, toolCalls: [{ id, name, args /* object */ }],
  team?: { size, members: [{ role, report }] } }  // present on Agent Team answers;
                                                  // provider converters IGNORE it —
                                                  // only the synthesis text re-enters context
{ role: 'tool',      toolCallId: string, toolName: string, content: string /* result */ }
```
Each provider module converts this neutral format to its wire format. Tool args are always
parsed **objects** internally; openai.js stringifies on the way out, parses on the way in.

## Provider contract

`chat({ messages, tools, model, system, config, signal })` is an **async generator** yielding:

```js
{ type: 'text', text }                          // streamed content delta
{ type: 'tool_calls', calls: [{id,name,args}] } // once, after stream ends
{ type: 'usage', input, output }                // token counts
{ type: 'meta', model }                         // once: model id the SERVER says it used
```
Throw on HTTP/stream errors (loop catches and emits chat error). Respect `signal`.
Do not emit pending tool calls until the response is complete. Invalid JSON, missing required
keys, malformed frames or explicit truncation are errors, not empty arguments. Preserve
string whitespace and tool IDs exactly; permission checks remain in loop.js.

## IPC surface (preload -> main)

| window.agentx.* | channel | notes |
|---|---|---|
| getSettings/saveSettings | settings:get/save | |
| listSessions/createSession/getSession/deleteSession/updateSession | sessions:* | update patch keys: title/provider/model/cwd |
| sendMessage(sessionId,text,opts) | chat:send | opts:{team:true} -> runTeamTurn; opts:{attachments?} works in BOTH modes; opts:{mode:'chat'} -> runChatTurn (msg goes to chatMessages); returns {error} if a turn is already running (agent+chat share the per-session lock) |
| pickChatFiles() | chat:pickFiles | dialog + read + extract in main; returns attachment objects |
| readChatFiles(paths) | chat:readFiles | read + extract given absolute paths (drag/drop) |
| getPathForFile(file) | (preload only) | webUtils.getPathForFile — dropped File objects have no .path in modern Electron |
| cancelTurn(sessionId) | chat:cancel | aborts fetch + denies pending permission |
| undoLastTurn(sessionId) | chat:undoLastTurn | restores files from the last turn's checkpoints; refuses while running |
| respondPermission(permId,result) | permission:respond | result: 'allow'\|'allow-always'\|'deny' |
| listOllamaModels/pullOllamaModel | ollama:models/pull | pull streams 'ollama:pullProgress' events |
| getOllamaModelsPath() | ollama:modelsPath | OLLAMA_MODELS env → %LOCALAPPDATA%\Ollama\server.log parse → ~/.ollama/models. Shown in the pull confirmation |
| scanLocalModels/deepScanLocalModels/cancelModelScan | models:quickScan/deepScan/cancelScan | deep scan streams 'models:scanProgress' {dirs,found}; single scan at a time |
| onModelScanProgress(cb) | models:scanProgress | return unsubscribe fn |
| listCompatModels() | compat:models | live GET {baseUrl}/models with the stored key; {models:[{name}]} or {error} |
| listDir/pickFolder | fs:listDir, dialog:pickFolder | |
| onChatEvent(cb), onPullProgress(cb) | chat:event, ollama:pullProgress | return unsubscribe fn |

## chat:event protocol (main -> renderer, all include sessionId AND mode)

| type | payload | renderer behavior |
|---|---|---|
| turn_start | | running=true |
| text_delta | text | buffered 40ms then appended to streamText |
| assistant_message | message | finalize: push assistant item + pending tool items; clear stream |
| tool_start | callId,name,args | item status -> running |
| tool_end | callId,ok,output(≤4000ch) | status -> done/error, attach output |
| permission_request | permId,callId,name,args,preview | show modal. preview.kind: 'diff'{path,oldText,newText} \| 'command'{command} \| 'text'{text} |
| usage | usage{input,output}, context, estimated? | update badge; context = THIS call's in+out tokens → feeds the context meter (per-mode). `estimated:true` when the provider reported no usage and it was approximated from text length — renderer shows a `~` prefix |
| model_info | model | server-reported model id → ✓/⚠ on the header model badge (mismatch = warn) |
| compact_start | | push info item "summarizing older conversation…" |
| compact_end | dropped \| failed | push info item (success: N messages compacted; failure: continuing with full history) |
| error | message,cancelled? | push error item |
| turn_end | | running=false, refresh sessions, close live team item |
| team_start | size, members[{agentId,role}] | push {kind:'team', live:true} item |
| team_agent_start | agentId | member status -> running |
| team_agent_tool | agentId, name | member tools counter +1 |
| team_agent_end | agentId, ok, report | member status done/error + report |
| team_synthesis_start | | team item synthesizing=true; lead answer then streams as text_delta |

Order guarantee: assistant_message ALWAYS precedes its tool_start events (loop pushes the
message before executing calls). Renderer relies on this to pre-create tool items.

Every event carries `mode`. Renderer routes chat-mode events to chatItems/chatUsage and
agent-mode events to items/usage; streamText is shared but only rendered when
turnMode === active tab. Chat mode emits only: turn_start, text_delta, usage,
assistant_message, error, turn_end (no tool_* / team_* / permission events).

## Data schemas

```js
// settings.json  (schemaVersion 2; API keys stored as 'enc:v1:<b64>' when safeStorage available)
{ schemaVersion, defaultProvider: 'ollama'|'openai-compat'|'anthropic',
  permissionMode: 'ask-edits'|'ask-commands'|'auto',
  commandTimeoutSec: 120,               // run_command kill deadline, clamped 5-3600
  teamEnabled: true,                    // master switch; false hides Team UI + backend ignores {team}
  teamSize: 4,                          // Agent Team members, clamped 2-10
  ollama: { host, model, numCtx },
  compatProfiles: [{ id, name, baseUrl, apiKey, model }],  // named OpenAI-compatible profiles
  activeCompatProfile: 'default',       // which profile is live
  openaiCompat: { baseUrl, apiKey, model },  // DERIVED from active profile by normalize —
                                             // backend reads ONLY this; UI edits profiles
  anthropic: { apiKey, model } }

// sessions/<id>.json  (schemaVersion 2)
{ schemaVersion, id, title, cwd, provider, model, createdAt, updatedAt,
  messages: [...],                    // AGENT transcript (internal format above)
  chatMessages: [...],                // CHAT tab history: {role, content, attachments?}
  usage: { input, output },           // cumulative AGENT tokens
  chatUsage: { input, output },       // cumulative CHAT tokens
  lastContext: { agent, chat },       // last request's in+out tokens per tab (context meter seed)
  allowRules: [{ tool, scope }],      // scoped perms: scope='*'|exact command|lowercased path
                                      // (legacy autoAllow:[tool] migrated to scope:'*')
  checkpoints: [{ ts, turn, path, prev }] }  // pre-edit file snapshots; prev=null => file was
                                             // created; cap 100 entries, files >1MB skipped

// chat attachment object (in chatMessages[].attachments and IPC results)
{ id, name, mime, size, text, truncated, error? }
```

Provider key -> settings key mapping: `ollama->ollama`, `openai-compat->openaiCompat`,
`anthropic->anthropic` (CONFIG_KEYS in loop.js).

## Recipes

**Add a tool:** (1) TOOL_DEFS entry + implementation + executeTool case in
electron/agent/tools.js; (2) add to READ_ONLY_TOOLS if it never mutates, else add a
buildPermissionPreview branch; (3) summarizeArgs case in src/components/Chat.jsx;
(4) mention in systemPrompt guidelines (loop.js) only if usage guidance is needed;
(5) update both docs.

**Add a provider:** (1) new module in electron/providers/ implementing the generator
contract; (2) register in PROVIDERS + CONFIG_KEYS (loop.js); (3) DEFAULT_SETTINGS entry
(store.js) + createSession default-model mapping; (4) PROVIDER_LABELS (Composer.jsx);
(5) settings card (SettingsModal.jsx); (6) docs.

**Add an IPC endpoint:** handler in main.js + method in preload.cjs + this file's table.

**Add a settings/session field:** put the default + normalization in store-normalize.js
(NOT ad-hoc in store.js), bump the relevant schemaVersion if the shape changes, add a
normalize.test.js case, then wire UI. Never trust a loaded field's type — normalize it.

**Add an attachment file type:** extend TEXT_EXTS / MIME_BY_EXT or add an extractor in
attachments.js (lazy-import heavy deps). Keep the 1MB/file cap and binary (\0) guard.

## Gotchas / invariants

- `package.json` has `"type": "module"`; Electron main is ESM. **preload.cjs must stay CJS.**
- marked v18: custom renderer gets a token object (`code({text, lang})`), not (code, lang).
- Ollama: default context is tiny — we always send `options.num_ctx` (settings.ollama.numCtx).
  Ollama tool_calls may deliver `arguments` as object OR string; ollama.js handles both.
  Tool-call ids: newer Ollama (0.31.x) DOES send an `id`, but ollama.js synthesizes its own —
  harmless because the Ollama wire format correlates tool results by tool_name, not id.
- Ollama `:cloud` models (e.g. glm-5.2:cloud) error with "requires a subscription" unless the
  user has a paid Ollama account; the error surfaces cleanly through ensureOk → chat error.
- openai.js sends `stream_options:{include_usage:true}` — most servers accept/ignore; if a
  server 400s on it, that's the first thing to remove.
- anthropic.js: consecutive role:'tool' messages MUST merge into one user message of
  tool_result blocks; `max_tokens` is required (currently 8192).
- Permission deadlock prevention: chat:cancel resolves that session's pending permissions
  with 'deny' — keep this when touching cancellation.
- Renderer only processes events where `ev.sessionId === activeIdRef.current`; concurrent
  background turns still run in main but their UI updates are dropped (accepted v1 limit).
- run_command shell is chosen by `electron/agent/shell.js` getShell(): win32 → `pwsh` if on
  PATH else `powershell.exe` (`-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command`),
  POSIX → `$SHELL` else `/bin/bash` (`-c`). The command is ALWAYS the last argv entry, so
  `spawnArgsFor(shell, cmd)` works on both. tools.js resolves it ONCE into the exported
  `ACTIVE_SHELL` (used by the run_command tool description, the system prompt, and the
  permission preview's `shell` field). Timeout is `settings.commandTimeoutSec` (default 120,
  clamped 5–3600); output capped 200k collected / 60k returned. Result output is prefixed
  `[<shell>] exit N` / `timed out after Ns` / `cancelled` (code is null when killed).
- grep/glob ignore node_modules/.git/dist/build; grep caps: 3000 files, 1.5MB/file,
  200 matches; binary detection = contains \0.
- index.html carries the CSP meta tag (connect-src includes ws: for Vite HMR).
- Session title auto-set from first user message (first 48 chars) in chat:send.
- All three providers OMIT the `tools` key when the tools array is empty (synthesis pass
  runs tool-free; some servers reject `tools: []`).
- Agent Team: read-only enforcement lives in team.js runMember (non-read tools get a
  refusal result), NOT in the permission system — team runs never prompt.
- Renderer team item: live one is flagged `live:true` and closed (live:false) at
  turn_end; stored sessions rebuild team items from message.team in itemsFromMessages.
  Keep that flag logic when touching team events, or updates will hit stale cards.
- Path containment: ALL path tools go through resolveSafe (rejects escapes, case-insensitive
  for Windows). glob/grep also reject '..' in the pattern. Never bypass it. Preview builders
  catch resolveSafe throws and return a 'text' preview with the block reason.
- Scoped perms: "always allow" records {tool, scope} via permissionScope — exact command for
  run_command, lowercased resolved path for write/edit, '*' otherwise. matchesAllowRule is
  tool-specific (a write_file rule does NOT authorize edit_file). Legacy autoAllow migrates
  to scope:'*' in normalizeSession.
- Store: writes are atomic (tmp+rename); corrupt session JSON is renamed *.corrupt and skipped;
  loaded settings/sessions ALWAYS pass through normalize (clamps enums, numbers, missing fields).
- safeStorage keys: loadSettings returns DECRYPTED plaintext to the app; saveSettings re-encrypts.
  If safeStorage unavailable (some Linux), keys stay plaintext. NEVER log key values.
- Chat tab shares the per-session run lock with Agent/Team (one turn per session at a time).
  Dropped files: modern Electron File has no .path — use webUtils.getPathForFile (in preload).
- Compat profiles invariant: settings.openaiCompat is DERIVED from the active profile in
  normalizeSettings — provider/backend code reads only openaiCompat and must stay that way;
  the Settings UI edits compatProfiles, never openaiCompat directly. Profile apiKeys are
  individually safeStorage-encrypted in store.js. **Corollary (bug fixed 2026-08-18):**
  anything holding a settings object it did not get from normalizeSettings has a STALE
  openaiCompat. `settings:save` therefore RETURNS the normalized settings and App.jsx
  adopts the return value instead of the object it sent — otherwise a model saved in
  Settings does not appear in the composer's model menu until the app restarts.
  store.saveSettings encrypts a COPY for disk and returns plaintext.
- Checkpoints/undo: captured in loop.js handleToolCall AFTER permission, BEFORE execution
  (write_file/edit_file only). chat:undoLastTurn restores the newest turn group in reverse
  and refuses while a run is active. Renderer refetches session at turn_end for canUndo.
- Compaction: maybeCompact runs at turn start when lastContext.agent > 85% of window and
  messages ≥ 10; cut only at a user-message boundary (never splits tool groups); failures
  are swallowed (best-effort). loop.js imports src/lib/context.js — that module must stay
  pure (no DOM, no electron) since BOTH processes use it.
- Packaging: renderer-only deps (react, marked, …) live in devDependencies ON PURPOSE —
  vite bundles them into dist/, so electron-builder must not pack them. Main-process
  runtime deps (fast-glob, pdf-parse, mammoth) MUST stay in dependencies.
- streamLines has a 180s idle-stall guard — a silent provider now errors instead of hanging.
- Model identity: LLMs routinely CLAIM to be Claude/GPT (training-data echo) — even the
  user's local qwythos does. Never trust self-reports; the model_info event carries the
  server-reported id from response metadata (openai: chunk.model, ollama: chunk.model,
  anthropic: message_start.message.model) and drives the ✓/⚠ badge. modelsMatch() in
  Chat.jsx compares loosely (case/substring) since servers echo ids with suffixes.
- Context meter: window size from src/lib/context.js contextWindowFor — EXACT for ollama
  (numCtx), substring-lookup heuristic for cloud (fallback 128k). Used tokens = usage event's
  `context` + streamText.length/4 while streaming. Meter renders in Chat.jsx header.
- ModelMenu (Composer): openai-compat uses LIVE compat:models list (curated
  OPENAI_COMPAT_PRESETS only as fallback); session.model + settings default are always
  pinned into the list so the connected model is never missing. List render capped at 200.
- Ollama pull now requires a confirmation step (requestPull → pull-confirm panel showing
  the resolved models path → startPull). Keep the two-step flow.
- Loading states: use Skeleton/SkeletonLines shaped like the content being awaited — never a
  spinner, never a bare "Loading…" string. Sites: chat waiting for the first token, file-tree
  dir expansion, sessions list, model-scan results. Skeletons render only on FIRST load of a
  given key (cached dirs re-render instantly). Shimmer is off under prefers-reduced-motion.
- Design constraints (deliberate, keep them): no gradients — flat `--accent` or a flat rgba
  tint of it, never a `linear-gradient` (there is no `--grad` var); no emoji/glyph chrome in
  UI strings (✓/✗/⚠/↩/↻) — status is carried by colored dots and CSS classes, e.g.
  `.model-dot.ok|.warn` for served-model verification.
  **Motion policy amended 2026-08-18** (was "no decorative animation" after the welcome orb
  was removed): motion is now allowed where it tracks state or hierarchy — the Home tiles'
  staggered `tile-in` entrance (stagger driven by an `--i` custom property set per element in
  Home.jsx) and their hover lift. It is still NOT allowed as ambient decoration: nothing may
  loop forever purely for looks. Every animation must sit behind the
  `prefers-reduced-motion: reduce` guard, which disables entrances and hover transforms while
  leaving the layout identical. Existing keyframes: `pulse` (`.status-dot.running`), `shimmer`
  (skeletons), `ctxpulse` (live context meter), `rise` (messages/cards), `tile-in` (Home).
- Attachment caps: 1MB extracted text per file (attachments.js), 5MB total per message
  (Composer addFiles). Truncation/errors are shown in UI AND injected into the prompt via
  expandChatContent — unsupported/binary files produce an error attachment, never silence.

## Verification checklist (after changes)

1. `npm run build` passes.
2. `npm test` passes; `npm run docs:check` passes.
3. Launch (`npx electron .`) — window opens, no errors in `--enable-logging` output.
4. If loop/providers touched: one end-to-end turn against Ollama (needs `ollama serve`)
   including a tool call with a permission prompt.
5. Update DOCUMENTATION.md + this file + AGENTS.md (if present) + all changelogs.

## Changelog

### Unreleased — v1.0 upgrade, Phase 0 (hardening & cross-platform)
Plan of record: [docs/UPGRADE_PLAN.md](docs/UPGRADE_PLAN.md). Resume from the first
unchecked milestone there.

- **Dependency and stream hardening (2026-12-25)** — Electron 45.8.2, Vite 8.1.7
  (Rolldown 1.1.8), and the wait-on Axios override 1.23.0; dev server explicitly
  binds localhost. The providers share strict tool argument decoding in util.js:
  JSON objects only, required keys present, exact string content preserved.
  Completed streams are required (OpenAI-compatible finish_reason/[DONE], Ollama
  done:true, Anthropic message_stop and closed blocks). Malformed data, incomplete
  calls, output-limit stops and provider errors fail before the pending tool batch
  can run. Synthetic provider and runTurn checks cover byte fidelity, parallel
  ID pairing, local-only read-tool round trip, and writes gated by approval with
  checkpoints; the Windows-only path assertions use native paths on POSIX without
  removing their Windows coverage. See the manual offline smoke-test in DOCUMENTATION.md.
- **0.1 Shell abstraction** — new `electron/agent/shell.js` (pure, injectable) ends the
  Windows-only assumption in run_command. getShell() prefers `pwsh` then `powershell.exe`
  on win32, `$SHELL` then `/bin/bash` elsewhere; the command is always the last argv entry
  so one spawn path serves both families. tools.js exports the resolved `ACTIVE_SHELL`,
  which now feeds the run_command tool description, the loop system prompt (previously
  hardcoded "OS: Windows … PowerShell"), and the permission preview (`preview.shell`,
  rendered in the modal header). Timeout became `settings.commandTimeoutSec` (default 120,
  clamped 5–3600, editable in Settings → Behavior → Commands) and result output is prefixed
  `[<shell>] exit N` / `timed out after Ns` / `cancelled`. Tests 45 → 59.
- **Usage always visible, estimated when the provider is silent** (user request) — the
  token badge and context meter only appeared when the provider reported usage, and many
  OpenAI-compatible gateways ignore `stream_options.include_usage`, so both stayed blank —
  most noticeably in Chat. loop.js and chat.js now track whether a `usage` event arrived and,
  if none did, emit one built from `estimateUsage()` (new, in the already-shared pure
  `src/lib/context.js`): ~4 chars per token over the system prompt, every outbound message,
  and tool-call args. The event carries `estimated: true`, which the renderer keeps per tab
  and renders as a `~` prefix plus an explanatory tooltip — an approximation must never look
  like a measurement. Tests 101 → 104.
- **Attachments in Agent mode + chat without a project** (user request) — Agent turns
  now accept file attachments: the composer's Attach button and drag-and-drop are no
  longer Chat-only, `chat:send` stores `attachments` on the agent message the same way it
  always did for chat, and loop.js expands them via the new exported `providerMessages()`
  when building the provider payload — so the transcript keeps the user's words while the
  model sees the file text. `expandChatContent` moved out of chat.js into the new pure
  `electron/agent/prompt.js`; loop.js importing it from chat.js would have created a
  loop.js ↔ chat.js cycle (chat.js imports PROVIDERS from loop.js). chat.js re-exports it.
  Separately, Chat no longer requires a project: the Home "Just chat" tile creates a
  session with an empty cwd, selectSession opens such sessions on the Chat tab, the Agent
  tab is disabled until a folder is attached (via the cwd chip, which reads "Choose a
  folder"), and the chat system prompt no longer claims a folder is open. Tests 99 → 101.
- **Fix: model filter hid models it should have matched** (user-reported) — ModelMenu
  filtered with `name.toLowerCase().includes(query)`. Filtering `nemotron-ultra` therefore
  matched `llama-3.1-nemotron-ultra-253b` but NOT `nvidia/nemotron-3-ultra-550b-a55b`,
  because of the `3-` between the two words — so the model the user had just configured
  looked absent while a different one appeared. New pure `src/lib/models.js` splits the
  query into tokens and requires each to appear anywhere in the id, making vendor naming
  irrelevant (`nemotron ultra`, `ultra nemotron`, `550` all match). Tests 89 → 99.
- **Fix: saved compat model missing from the model menu** (user-reported) — the renderer
  called `saveSettings(next)` then `setSettings(next)`, keeping the object the Settings modal
  built. That object carries a stale `openaiCompat`, because the modal edits
  `compatProfiles[].model` and `openaiCompat` is DERIVED during normalization. The composer
  pins `settings.openaiCompat.model` into the model list, so a newly saved model stayed
  invisible until an app restart. `store.saveSettings` now returns the normalized settings
  (encrypting only the on-disk copy), `settings:save` relays it, and App.jsx adopts it.
  Tests 87 → 89. Note this only affected the picker: sessions keep their own provider/model,
  and Settings sets the default for NEW sessions.
- **Friendly provider errors** (not a plan milestone — user request) — new pure
  `electron/agent/errors.js`. `ensureOk` relays the provider's raw body, so a TokenRa
  quota failure surfaced in the transcript as `HTTP 403 Forbidden: {"error":{"message":
  "用户额度不足…"}}`. friendlyError() now maps the common cases (insufficient credit,
  rejected key, rate limit, unknown model, 5xx, unreachable host) to actionable English
  and appends the provider's own message rather than hiding it. The one-off
  "does not support tools" branch that lived inline in loop.js moved here, and chat.js
  and team.js — which previously passed raw errors straight through — now use it too.
  Tests 78 → 87.
- **Home tile dashboard** (not a plan milestone — user request) — the no-session welcome
  screen (logo, one sentence, one button) is replaced by `src/components/Home.jsx`, a tile
  grid over REAL state: recent projects from the new pure `recentProjects()` helper (distinct
  cwds, case-insensitive, newest first, each carrying its newest session id so a tile resumes
  straight into it), an active-provider tile showing provider/model/endpoint with an
  ok|warn|bad status dot, and a new-session tile. Skeleton tiles cover the sessions load.
  Motion: staggered `tile-in` entrance driven by a per-element `--i` custom property, plus a
  hover lift — all behind `prefers-reduced-motion`. This REVERSES the v0.4.2 "no decorative
  animation" rule; see the amended motion policy in Gotchas. Tests 73 → 78.
- **Context rail** (three-pane layout; not a plan milestone — user request) — new
  `src/components/ContextRail.jsx`, a 312px right rail toggled from the chat header,
  giving Phase 1's Changes/Todo/Timeline features a home instead of each inventing a
  spot in the transcript. Changes and Timeline are derived views over the EXISTING
  `session.checkpoints` array — no new state, IPC, or schema. While the rail is open the
  header's undo chip is hidden (Restore lives on the newest Timeline turn). Todo renders
  an empty state until milestone 1.4 ships `todo_write`.
  **Invariant:** the rail must stay a read-only projection of session state; anything
  needing a backend belongs in its own milestone.
- **Sidebar sessions organization** (not a plan milestone — user request) — new pure
  `src/lib/sessions.js`. The flat list is grouped into local-midnight date buckets with
  sticky headers, each row gains a project-folder label (sessions from different
  workspaces were previously indistinguishable), the header gains a count chip, and a
  filter box (title OR path) appears at ≥6 sessions. List max-height 260px → 38vh.
  Tests 59 → 73.

### v0.4.2 — 2026-07-27 · Skeleton loaders, flattened visual chrome
New src/components/Skeleton.jsx (Skeleton, SkeletonLines) replaces every ad-hoc loading
affordance. Wired into: chat waiting for the first token (was three bouncing dots),
file-tree directory expansion (was a blank gap — no state at all), sessions list (was a
"No sessions yet" flash before the first load resolved), model-scan results (was a text
line). Placeholders reuse the real row metrics/grid so nothing shifts on arrival; shimmer
respects prefers-reduced-motion. Sidebar gained a `sessionsLoading` prop.
Visual de-cluttering: removed `--grad` (all 9 usages now flat `--accent`), the blurred
floating welcome orb + `@keyframes float`, gradient-clipped text on the logo and chat empty
state, the hover-lift on primary buttons, and the purple gradient user bubble. SparkIcon
(sparkle) → TerminalIcon. Emoji/glyph chrome removed from UI strings; served-model
verification now renders as a green/yellow `.model-dot` instead of ✓/⚠ prefixes (same
signal, tooltip unchanged in meaning). Empty-state and status copy rewritten out of
first-person assistant voice. No behavior, IPC, or schema changes; 45 tests still pass.

### v0.4.1 — 2026-07-07 · Local model scanner
electron/model-scan.js (pure node, tested): quickScan of known homes (Ollama manifests
read straight from disk incl. custom OLLAMA_MODELS dir, LM Studio old+new paths, GPT4All,
HF cache with per-repo size) + deepScan of all drives (.gguf/.safetensors ≥50MB, skip-list,
symlinks ignored, progress every 500 dirs, AbortSignal cancel). Ollama ':cloud' manifests
get format 'cloud' (no local weights). New Settings tab "Local models": quick/deep buttons,
live progress, cancel, results table (name/format/size/source/copyable path), "Set default"
for local Ollama entries, usage hints for non-Ollama finds (500-row render cap).
ollama:modelsPath IPC now reuses detectOllamaModelsPath. Tests 38→45. Verified live:
found qwythos (5.63GB) + 2 cloud stubs in E:\Ollama Models in 5ms.

### v0.4.0 — 2026-07-06 · OSS scaffolding + checkpoints/undo, profiles, auto-compaction, installer
- **Governance**: Apache-2.0 LICENSE, CONTRIBUTING.md, SECURITY.md, CODEOWNERS,
  issue/PR templates, dependabot, CI workflow (windows-latest: test+docs:check+build),
  branch protection on main (1 review + code owners + green CI). Repo still private.
- **Checkpoints/undo**: pre-edit snapshots per turn (session.checkpoints), undo button
  in header, chat:undoLastTurn IPC.
- **Provider profiles**: compatProfiles[] + activeCompatProfile; openaiCompat derived;
  Settings profile switcher (add/rename/delete); per-profile key encryption.
- **Auto-compaction**: at >85% context, older conversation summarized into one message
  (compact.js, safe user-boundary cut); compact_start/compact_end events + info items.
- **Packaging**: electron-builder NSIS config, `npm run dist` -> release/; renderer deps
  moved to devDependencies. Auto-update deferred until public releases exist.
- **Robustness**: 180s stream-stall guard in streamLines; friendly "model can't use
  tools" error mapping in loop.js.
- Tests 29→38 (compact + profiles + checkpoints normalization).
- Deferred to contributor milestones: MCP support, git awareness, auto-update,
  virtualized transcript, Playwright smoke tests.

### 2026-07-06 · Served-model verification (✓/⚠ on the model badge)
Providers yield {type:'meta', model} from response metadata; runners forward as
model_info; header badge shows ✓ when it matches the requested model, yellow ⚠ on
mismatch, full detail in tooltip. Motivated by models misidentifying themselves as
Claude — verified live: local qwythos claims "Claude Sonnet" while the wire reports
richardyoung/qwythos-9b-abliterated:latest.

### v0.3.1 — 2026-07-06 · Context meter, pull confirmation, live provider models
- **Context meter** (Claude Code style) in the chat header: usage events now carry
  `context` (that call's in+out tokens); session.lastContext persists it per tab;
  src/lib/context.js maps model→window size; live estimate adds streamText/4 while
  streaming. Green/yellow/red at 60/85%.
- **Pull confirmation**: Pull button now shows a yes/no panel with the resolved local
  download path (ollama:modelsPath: env → server.log → default) before downloading.
- **Live OpenAI-compatible model list**: compat:models fetches {baseUrl}/models with the
  stored key; ModelMenu + settings datalist show real provider models; current/default
  model always pinned. Fixes "connected model not in the list" (e.g. NVIDIA NIM).
- Audited external "Antigravity" edits (curated preset lists, model badge, datalists):
  kept, refreshed stale Anthropic model ids to current generation (claude-sonnet-5 etc.).

### 2026-07-06 · Model display improvements
- **Composer ModelMenu**: non-Ollama providers now show curated model suggestions
  (context-aware by baseUrl for OpenAI-compat, static list for Anthropic) instead of
  a blank list. "Suggested models" section header appears; free-text always available.
- **Chat header model badge**: new `.model-badge` chip shows the active model name
  with hover tooltip (provider + model). Positioned before the usage badge.
- **Settings datalists**: OpenAI-compatible and Anthropic model fields now have
  `<datalist>` suggestions matching PRESETS[].models / ANTHROPIC_MODELS.
- **Model pill tooltip**: Composer model button title shows full model name on hover.
- PRESETS in SettingsModal.jsx gained a `models` array per preset entry.
- New CSS: `.model-badge`, `.model-menu-section`.

### v0.3.0 — 2026-07-06 · Chat tab, attachments, safety hardening
- Per-session **Agent | Chat** tabs. Chat = electron/agent/chat.js (runChatTurn), tools:[],
  no permissions, separate session.chatMessages + session.chatUsage. Old sessions without
  these fields load via normalizeSession.
- **Attachments** (Chat tab): attachments.js reads files in MAIN (text direct; PDF=pdf-parse
  v2 PDFParse.getText; DOCX=mammoth). IPC chat:pickFiles/readFiles + webUtils.getPathForFile
  for drag/drop. Object {id,name,mime,size,text,truncated,error?}. Caps 1MB/file, 5MB/msg.
  expandChatContent() delimits them into the prompt; errors surfaced not swallowed.
- **Path containment**: resolveSafe on all path tools; '..' rejected in glob/grep patterns.
- **Scoped permissions**: allowRules[{tool,scope}] replace broad autoAllow (migrated).
  permissionScope + matchesAllowRule; PermissionModal buttons reworded.
- **Store hardening**: store-normalize.js (pure, tested), schemaVersion 2, atomic writes,
  *.corrupt quarantine, safeStorage-encrypted API keys (plaintext fallback + migrate-on-save).
- **Per-tab usage meters** in the chat header (agent vs chat token totals).
- **Quality**: vitest (28 tests: containment, perm scopes, expansion, normalization) via
  `npm test`; `npm run docs:check` (scripts/check-docs.js). E2E vs live Ollama PASS:
  path escapes blocked (read+write), Chat answered from an attached file (PINEAPPLE42),
  chatUsage tracked, assistant persisted to chatMessages.
- Deps added: pdf-parse, mammoth (runtime); vitest (dev).

### 2026-07-06 · Agent Team master switch
settings.teamEnabled (default true). Checked in three places — treat `!== false` as
enabled (older settings files lack the key): main.js chat:send (falls back to runTurn),
Composer (hides button + strips flag at submit), SettingsModal (checkbox gates size UI).

### v0.2.0 — 2026-07-06 · Agent Team
New electron/agent/team.js (runTeamTurn); PROVIDERS/CONFIG_KEYS exported from loop.js;
providers omit empty tools arrays; chat:send accepts {team}; settings.teamSize (2-10,
default 4); message gains optional team field; renderer: team_* events, TeamCard,
composer Team toggle, Behavior-tab size input, team styles. E2E PASS vs live Ollama
(2 members, parallel read-only investigation, synthesis streamed, persistence OK,
usage 9406in/13523out). Known small-model quirk: members may emit near-empty reports;
synthesis handles it. Improvement candidate: retry/nudge prompt for empty reports.

### 2026-07-06 · README rewritten for absolute beginners (no code changes)
README.md = beginner onboarding (assume zero agent/AI knowledge; keep jargon out or
define it). Technical/architecture content belongs in DOCUMENTATION.md + this file,
NOT the README. Keep this split when updating docs.
**Amended 2026-08-18:** the README now opens with a short "For engineers" overview
(badges + architecture + a table of non-obvious decisions) ABOVE the beginner guide,
because the repo is public and read by engineers evaluating it. That block is a summary
with links — full architecture still belongs in DOCUMENTATION.md, not the README. Keep
it brief and keep everything below it jargon-free.

### 2026-07-06 · E2E verified against live Ollama (no code changes)
Headless run of runTurn() with the real loop/tools/ollama modules, model
`richardyoung/qwythos-9b-abliterated:latest` (user's installed local model, confirmed
tool-capable), Ollama server 0.31.1: write_file with diff permission preview, allow,
read_file, streamed final text, usage {input:4121, output:223}. All chat:event types
observed in correct order. Gotchas above updated (:cloud subscription, tool-call ids).

### v0.1.0 — 2026-07-06 · Initial build
Full app as described above: Electron+React scaffold, 3 providers, 7-tool agent loop,
permission system with diff previews, sessions, file tree, settings with Ollama pull,
dark theme, CSP. Smoke-tested clean (Windows 11, Node 26, Electron via npm latest).
