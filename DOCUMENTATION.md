# aGENTx — Project Documentation

> **Human edition.** The machine-readable companion is [CLAUDE.md](CLAUDE.md).
> The two are updated together, every time the project changes.
> View this file on GitHub or in VS Code (with Markdown preview) to see the diagrams rendered.

---

## 1. What is aGENTx?

aGENTx is a **desktop coding agent** for Windows — an app similar to Claude Code, but with a
graphical interface and the freedom to use **any model you want**:

- **Local models** through [Ollama](https://ollama.com) — free, private, offline.
- **Open cloud models** through any OpenAI-compatible API — NVIDIA NIM (Nemotron models),
  OpenRouter, Groq, LM Studio, OpenAI.
- **Claude models** through the Anthropic API.

You point it at a project folder, describe what you want in plain language, and the agent
reads your code, edits files, and runs commands — asking your permission (with a visual diff)
before it changes anything.

---

## 2. Feature map

```mermaid
mindmap
  root((aGENTx))
    Two modes per session
      Agent tab
        Tools and edits
        Permissions
        Team toggle
      Chat tab
        No tools no changes
        File attachments
        Separate history
    Providers
      Ollama local
        Installed model list
        Free-text model field
        Pull ANY registry model with progress bar
      OpenAI-compatible
        NVIDIA NIM — Nemotron
        OpenRouter
        Groq
        LM Studio local
        OpenAI
        Custom base URL
      Anthropic Claude
    Agent
      Streaming responses
      Tool loop up to 40 rounds
      7 tools
        read_file
        write_file
        edit_file
        list_dir
        glob
        grep
        run_command shell
      Cancellation
    Agent Team
      2 to 10 role-based agents
      Parallel read-only investigation
      Team-lead synthesis answer
      Expandable per-agent reports
    Safety
      Permission modes
        Ask edits and commands
        Ask commands only
        Auto YOLO
      Diff preview before writes
      Scoped always-allow
        Exact command
        Specific file path
      Workspace path containment
      Encrypted API keys at rest
      Corruption-safe storage
    Workspace
      Multiple sessions
      Per-session folder provider model
      File explorer tree
      Click file to insert path
    UI
      Dark theme with gradient accents
      Markdown plus syntax highlighting
      Collapsible tool cards
      Per-tab token usage meter
```

---

## 3. Quick start

```powershell
npm install      # once
npm start        # build the UI + launch the app
npm run dev      # development mode with hot reload
```

**First-time setup**

1. Start Ollama (tray app or `ollama serve`) if you want local models.
2. In the app, open **Settings** (bottom-left):
   - **Ollama** — choose or type a default model. Use the **Pull** box to download any model
     from [ollama.com/library](https://ollama.com/library) by name. A confirmation box shows
     the model name and the exact on-disk folder before any download starts.
   - **OpenAI-compatible** — pick a preset, paste your API key, type a model id.
   - **Anthropic** — paste your API key.
3. Click **Open a project folder** and start chatting.

> **Which local model?** Tool calling needs a capable model. Good picks:
> `qwen2.5-coder:14b`, `llama3.1`, `mistral-nemo`. Very small models fumble tool calls.

> **Nemotron and other models not "in Ollama"?** Those are served by NVIDIA, not Ollama.
> Settings → OpenAI-compatible → preset **NVIDIA NIM** → free key from
> [build.nvidia.com](https://build.nvidia.com) → model id like
> `nvidia/llama-3.3-nemotron-super-49b-v1.5`.

---

## 4. UI tour

```
┌───────────────────────────────────────────────────────────────┐
│ ⚡ aGENTx                    (title bar, drag to move)    ─ □ ×│
├──────────────┬────────────────────────────────────────────────┤
│ SESSIONS  +  │  Session title  [Agent|Chat]  [agent·12k] [📁] │
│  ▸ Fix bug   │ ┌────────────────────────────────────────────┐ │
│  ▸ Add tests │ │  You: add a dark mode toggle               │ │
│              │ │  ● read_file   src/App.jsx            ▸    │ │
│ FILES        │ │  ● edit_file   src/App.jsx            ▸    │ │
│  ▸ src/      │ │  Agent: Done — I added a toggle that…      │ │
│    App.jsx   │ └────────────────────────────────────────────┘ │
│    main.jsx  │ ┌────────────────────────────────────────────┐ │
│              │ │ Message the agent…                         │ │
│ ⚙ Settings   │ │ [Ollama ▾] [qwen2.5-coder:14b ▾] [Team] [➤]│ │
└──────────────┴─┴────────────────────────────────────────────┴─┘
```

- **Agent | Chat tabs** (top of the conversation) — switch the same session between the
  full coding agent and a plain chatbot. Each tab keeps its own history and token meter.
- **Sessions** — separate conversations; each remembers its folder, provider, model, and history.
- **Files** — live tree of the session folder; clicking a file inserts its path into your prompt.
- **Tool cards** — every agent action shows as a card: colored status dot
  (grey pending → yellow running → green done / red error), click to expand args and output.
- **Composer** — Enter sends, Shift+Enter for newline. Provider and model switch per session;
  click the model pill to search models or type any name. For cloud providers the list is
  fetched **live from your provider's API** (with your key), so every model you can actually
  use is listed. In the Chat tab the composer shows an **Attach** button and accepts
  drag-and-drop files.
- **Context meter** (header, next to the token badge) — a live bar showing how full the
  model's context window is, e.g. `9% · 12k/131k`. Updates in real time while a response
  streams; turns yellow at 60% and red at 85%, warning you the model is close to
  forgetting earlier parts of the conversation. Exact for Ollama (your Context length
  setting); best-effort estimate for cloud models.
- **Stop button** replaces Send while a turn is working.

### Agent vs Chat — which tab?

| | **Agent tab** | **Chat tab** |
|---|---|---|
| Can read/edit files & run commands | ✅ yes (with permission) | ❌ never |
| Asks permission before changes | ✅ | — (nothing to permit) |
| Team mode | ✅ | — |
| File attachments | — | ✅ attach text/code/PDF/DOCX |
| Good for | doing the work | asking questions, brainstorming, analyzing a document |
| History & tokens | its own | its own, kept separate |

Both tabs use whatever provider and model you've selected for the session.

---

## 5. How it works

### Architecture

```mermaid
flowchart LR
    subgraph Renderer["Renderer — React + Vite (sandboxed)"]
        UI[Chat · Sidebar · Composer · Modals]
    end
    subgraph Main["Electron main process — Node.js"]
        IPC[IPC handlers<br/>main.js]
        Loop[Agent loop<br/>agent/loop.js]
        Tools[Tools<br/>agent/tools.js]
        Store[Persistence<br/>store.js]
        Prov[Providers<br/>providers/*]
    end
    UI <-->|contextBridge preload.cjs| IPC
    IPC --> Loop
    Loop --> Prov
    Loop --> Tools
    IPC --> Store
    Prov -->|HTTP stream| Ollama[(Ollama<br/>localhost:11434)]
    Prov -->|HTTPS stream| Cloud[(NVIDIA NIM · OpenRouter<br/>Groq · LM Studio · OpenAI)]
    Prov -->|HTTPS stream| Anth[(Anthropic API)]
    Tools --> FS[(File system)]
    Tools --> PS[(Shell: pwsh / powershell / $SHELL)]
```

All network calls and file access happen in the **main process**. The renderer is fully
sandboxed (context isolation on, no Node access) and talks to main only through the
narrow API exposed by `preload.cjs`.

### One message, start to finish

```mermaid
sequenceDiagram
    actor U as You
    participant R as UI (renderer)
    participant M as Main process
    participant L as Agent loop
    participant P as Model API

    U->>R: type prompt, press Enter
    R->>M: chat:send
    M->>L: runTurn()
    loop until the model stops calling tools (max 40 rounds)
        L->>P: conversation + tool schemas (streaming)
        P-->>R: text chunks stream into the chat
        P->>L: tool call(s)
        alt mutating tool and mode says "ask"
            L-->>R: permission_request (with diff preview)
            R->>U: modal — Deny / Always allow / Allow once
            U->>R: decision
            R->>M: permission:respond
        end
        L->>L: execute tool (file op / command)
        L-->>R: tool_start → tool_end (status dots update)
    end
    L-->>R: turn_end (usage totals, session saved)
```

### Permission system

| Mode | File writes/edits | Shell commands |
|---|---|---|
| **Ask before edits & commands** (default) | 🔒 modal with color diff | 🔒 modal with command |
| **Ask only before commands** | ✅ automatic | 🔒 modal |
| **Auto-approve (YOLO)** | ✅ automatic | ✅ automatic |

Read-only tools (`read_file`, `list_dir`, `glob`, `grep`) never prompt.
"Always allow X this session" is remembered per session, per tool.

### Agent Team mode

Toggle **Team** in the composer and your next message is investigated by a whole team
instead of one agent. Each team member gets a distinct role so they reason from
genuinely different angles:

> Architect · Bug Hunter · Security Auditor · Performance Analyst · Simplicity Advocate ·
> Test Engineer · Edge-Case Analyst · DX Reviewer · Devil's Advocate · Pragmatic Shipper

(the first *N* are used; team size is 2–10, set in **Settings → Behavior**, default 4).
The whole feature has a master switch there too — **Enable Agent Team** — which hides
the Team button entirely when off.

```mermaid
flowchart LR
    Q[Your problem] --> A1[Architect 🔍]
    Q --> A2[Bug Hunter 🔍]
    Q --> A3[Security Auditor 🔍]
    Q --> AN[…up to 10 🔍]
    A1 --> R1[Report]
    A2 --> R2[Report]
    A3 --> R3[Report]
    AN --> RN[Report]
    R1 & R2 & R3 & RN --> L[Team lead<br/>synthesis]
    L --> ANS[One answer:<br/>consensus · disagreements · plan]
```

How it behaves:

- Members work **in parallel** (throttled: 2 at a time on Ollama, 4 on cloud) and may
  each use **read-only tools** to explore your project — they can never modify anything,
  so there are no permission popups during a team run.
- The live **team card** in the chat shows each member's status dot, how many lookups
  they did, and (when finished) their full report — click a member chip to read it.
- The **team lead's synthesized answer** streams in below the card: consensus,
  disagreements attributed by role, and a concrete recommendation.
- Only the synthesis enters the conversation history for future turns, so a big team
  doesn't eat your context window.

**Cost/time warning:** a team turn ≈ (team size + 1) model runs. On a local model that
means proportionally longer waits; on paid APIs, proportionally more tokens.
Verified example (local 9B model, team of 2): ~23k tokens vs ~4k for a solo turn.

---

## 6. The agent's tools

| Tool | What it does | Prompts? |
|---|---|---|
| `read_file` | Read a file with line numbers (offset/limit for big files) | never |
| `list_dir` | List a directory | never |
| `glob` | Find files by pattern, e.g. `src/**/*.ts` | never |
| `grep` | Regex search across file contents | never |
| `write_file` | Create/overwrite a file | mode-dependent, diff shown |
| `edit_file` | Exact-string replacement in a file | mode-dependent, diff shown |
| `run_command` | Run a shell command — PowerShell on Windows, your login shell on macOS/Linux (timeout configurable, default 120 s) | mode-dependent |

**Workspace containment:** every path tool is locked to your selected project folder.
A path that tries to escape it — `..\..\something`, or an absolute path outside the
folder — is refused with a clear error. The agent cannot read or write outside the
project you opened.

**Scoped "always allow":** when you click *Always allow* in a permission prompt, it's
remembered narrowly for that session — the **exact command** for `run_command`, or the
**specific file** for an edit. A different command or file still asks again.

---

## 6a. The Chat tab & file attachments

The Chat tab is a normal chatbot — no tools, no file changes, no commands, no permission
prompts. It's for questions, explanations, and analyzing documents you attach.

- **Attach files** with the paperclip button or by **dragging them onto the composer**.
- Supported: text and code files (`.txt .md .js .ts .py .json .csv .log .html .css …`),
  **PDF**, and **DOCX**. Their text is extracted and sent with your message.
- Each file shows a chip with its name, size, and status; remove one before sending with ✕.
- Limits: **1 MB of text per file**, **5 MB total per message**. Over the limit is clearly
  marked as *truncated* both in the UI and in what the model receives.
- Unsupported/binary files (images, executables, …) show a **failed** chip with the reason
  rather than being silently dropped.

> Attachments live only in the Chat history, kept separate from the Agent transcript.
> Want the assistant to actually change a file it discussed? Switch to the Agent tab.

---

## 7. Where your data lives

| Data | Location |
|---|---|
| Settings (incl. API keys) | `%APPDATA%\agentx\agentx-data\settings.json` |
| Sessions & history | `%APPDATA%\agentx\agentx-data\sessions\*.json` |

> Wondering where your **models** live, or what's eating your disk? **Settings →
> Local models → Quick scan** lists every model on the machine with its exact path
> and size — even models Ollama has forgotten to mention.

**API keys are encrypted at rest** using the OS keychain (Windows DPAPI via Electron
safeStorage) when available, and sent only to the provider you configured. If the OS
can't provide encryption, keys fall back to plain text and this is noted. Settings and
sessions are written atomically (temp file + rename), and a session file that ever gets
corrupted is set aside as `*.corrupt` rather than crashing the app.

---

## 8. Troubleshooting

### Offline provider smoke test (Windows)

Use a throwaway folder and an already installed tool-capable Ollama model; no model
download or cloud API key is required for this check.

1. Start Ollama, select the installed local model and Ask permissions in aGENTx,
   and create a new session rooted in the throwaway folder. Turn Wi-Fi off.
2. Create `fixture.txt` with a unique marker. Ask the agent to read that file and
   repeat the marker. Check that it really shows a read tool call, not a guessed answer.
3. Ask the agent to write a small Python file containing indentation and a final newline.
   Confirm the file does not exist before approval; deny once, then try again and
   approve. Verify the file contents, then restore the last turn from the timeline.
4. Stop the local server during a fresh read request and check that the turn reports
   an error without running pending tools. Restart the server before retrying.
5. Optional: if Ollama 0.40.26 is installed, compare the same read-only prompt and
   model using its experimental `ollama run -x <installed-model>` in the same test
   folder, choosing Ask rather than automatic review or unrestricted permissions.
   This isolates provider/model capability from the aGENTx adapter.

The automated tests use synthetic responses, not an actual Windows model or installer.
For a release, also run the Windows CI checks and manually test the packaged app,
including launch, the sandboxed preload/IPC bridge, permissions and undo.


| Symptom | Fix |
|---|---|
| "not reachable" next to Ollama in Settings | Start Ollama (`ollama serve` or the tray app) |
| Model gives text but never uses tools | The model doesn't support tool calling — try `qwen2.5-coder` or `llama3.1` |
| HTTP 401 from cloud provider | Wrong/missing API key in Settings |
| HTTP 404 on model | Model id typo — check the provider's model list |
| Agent stops with "Stopped after 40 rounds" | Task is very long; just say "continue" |
| Ollama replies are truncated/confused | Raise **Context length** in Settings (needs RAM/VRAM) |
| "this model requires a subscription" | Ollama models with a `:cloud` suffix run on Ollama's servers and need a paid Ollama account. Use a local model instead, or reach cloud models via the OpenAI-compatible provider (OpenRouter, NVIDIA NIM…) |
| Team turn feels very slow | Normal on local models — it's team-size + 1 full model runs. Lower the team size, or use a fast cloud provider (Groq, NIM) for team turns |
| The model says it's "Claude" or "ChatGPT" when it isn't | Normal — models absorb other AIs' names from training data and misreport their identity. Trust the **model badge** in the header instead: ✓ means the server's response metadata confirmed the model you selected actually answered; a yellow ⚠ means the server reported a different one |
| Attached PDF/DOCX shows "failed" | Scanned/image-only PDFs have no extractable text; password-protected files can't be read. Try copying the text into a `.txt` |
| Attachment chip says "truncated" | The file exceeded 1 MB of text; the model got the first 1 MB. Split the file or ask about a specific part |
| Tool error "Path escapes the workspace" | Working as intended — the agent may only touch files inside the folder you opened. Open the other folder as its own session |

---

## 9. Contributing & roadmap

aGENTx is preparing to open its source. See [CONTRIBUTING.md](CONTRIBUTING.md) for the
rules (short version: issue before big PRs, all CI gates green, docs updated with every
change — `npm run docs:check` enforces it). Security reports: [SECURITY.md](SECURITY.md).

**Open milestones — great places to contribute:**

- **MCP (Model Context Protocol) support** — plug external tool servers into the agent
- **Git awareness** — diff-vs-HEAD view, commit-per-turn, revert integration
- **Auto-update** — electron-updater wiring once public GitHub releases exist
- **Virtualized transcript** — smooth performance on very long sessions
- **Playwright smoke tests** — UI-level tests in CI
- Cost estimates in currency for paid APIs
- Multiple parallel agent runs with a queue view

**Already shipped from the original roadmap:** Windows installer (`npm run dist`),
checkpoints/undo for agent edits, provider profiles, auto-compaction.

---

## 10. Changelog

Keep newest entries on top. Every change to the app gets an entry here **and** in
[CLAUDE.md](CLAUDE.md) / [AGENTS.md](AGENTS.md) § Changelog.

### 2026-07-06 · Model display improvements
- **Model suggestions in the composer**: switching to Anthropic or any OpenAI-compatible
  provider now shows a curated list of common models (context-aware — e.g. NIM models
  when using NVIDIA NIM, Groq models when using Groq). Free-text entry is always available.
- **Model badge in the chat header**: you can now see the active model name at a glance
  in every session, with a tooltip showing the full provider and model id.
- **Settings model fields**: OpenAI-compatible and Anthropic "Default model" fields now
  offer autocomplete suggestions matching the selected preset.
- **Tooltip on model pill**: hovering the model button in the composer shows the full
  model name (useful for long ids that get truncated).

### 2026-07-06 · Served-model verification badge
- The model badge in the header now shows **✓** when the provider's response metadata
  confirms your selected model actually served the reply, or a yellow **⚠** if the server
  reported a different model. Hover for details. Added because language models routinely
  *claim* to be Claude/ChatGPT regardless of what they really are — verified live with a
  local model doing exactly that.

### v0.4.2 — 2026-07-27 · Skeleton loaders, flattened visual chrome
- **Skeleton loaders** everywhere the app waits on something: the reply area while the
  model composes its first words, folders in the file tree while their contents are read,
  the sessions list at startup, and the local-model scan results. Each placeholder is
  shaped like the content it stands in for, so the layout doesn't jump when data lands.
  Two spots that previously showed *nothing at all* (expanding a folder) or the wrong
  thing ("No sessions yet" flashing before sessions loaded) are now honest about loading.
  The shimmer is disabled automatically if your system is set to reduce motion.
- **Calmer visuals**: gradients replaced with a single flat accent colour, the floating
  blurred orb removed from the welcome screen, the sparkle app icon replaced with a
  terminal glyph, and decorative hover-lifts dropped.
- **Plainer wording**: emoji and arrow glyphs (✓/✗/⚠/↩/↻) removed from labels and status
  text. Model verification still shows at a glance — it's now a small green dot when the
  server confirms your model, yellow when it reports a different one.
- No change to how the agent behaves; only how it looks and what it says.

### Unreleased — working towards v1.0
- **Dependency and stream hardening (2026-12-25).** Electron 45.8.2, Vite 8.1.7
  (Rolldown 1.1.8) and Axios 1.23.0 under wait-on; the development server binds
  localhost. Incomplete or malformed provider streams now show an error rather
  than passing partial tool calls to the agent. Tool arguments must be JSON objects
  containing required keys, and code indentation, tabs, newlines and Unicode
  are preserved. Added synthetic checks for local read-only tool round trips,
  parallel tool calls, denied writes and checkpoints.
- **Commands now run in the right shell for your OS.** aGENTx previously assumed Windows
  PowerShell. It now uses PowerShell 7 (`pwsh`) when installed and Windows PowerShell
  otherwise, and on macOS/Linux it uses your login shell (falling back to `/bin/bash`).
  The shell it will use is named in the approval prompt, and each command's result starts
  with a line like `[pwsh] exit 0`.
- **The command timeout is configurable.** Settings → Behavior → Commands sets how long a
  command may run before it is stopped (default 120 seconds, anywhere from 5 seconds to an
  hour). Raise it if you run long builds or test suites.
- **Token usage now always shows, in both tabs.** Some providers never report how many
  tokens a request used, which left the token count and the context meter empty. aGENTx now
  falls back to an estimate based on text length, shown with a `~` prefix (for example
  `chat · ~1,240 tok`) so you can tell an approximation from a real count. Hover it for the
  explanation.
- **You can attach files in the Agent tab now.** The paperclip and drag-and-drop used to
  work only in Chat. Attach a spec, a log or an error dump and ask the agent to act on it —
  the file content goes to the model, while your message stays readable in the transcript.
- **Chat no longer needs a project folder.** The home screen has a **Just chat** tile that
  starts a conversation immediately. The Agent tab stays locked in those sessions until you
  attach a folder with the **Choose a folder** button in the header — Agent needs a
  workspace to read and write inside, Chat does not.
- **Fixed: searching the model list no longer hides matching models.** The search box
  matches word by word instead of requiring an exact run of characters, so typing
  `nemotron ultra` (or just `550`) finds `nvidia/nemotron-3-ultra-550b-a55b` — previously
  the hyphenated `3-` in the middle of the name made it disappear from the results.
- **Fixed: a model saved in Settings now appears in the model picker immediately.**
  Previously you had to restart the app before a newly saved OpenAI-compatible model showed
  up in the composer's model list. Note that Settings sets the default for *new* sessions —
  an existing session keeps the model it was created with until you change it from the
  composer's model pill.
- **Clearer errors when a provider refuses.** Failures used to appear as a raw HTTP
  status and whatever the server sent back — sometimes JSON, sometimes not in English.
  aGENTx now explains the common ones in plain terms: the account is out of credit, the
  API key was rejected, the key is being rate-limited, the model id is unknown, the
  provider is down, or the host is unreachable. The provider's original message is still
  shown underneath, so nothing is hidden.
- **New home screen.** Opening aGENTx without a session now shows a dashboard of tiles
  instead of a single button: your **recent projects** (click one to jump straight back
  into its latest session), a tile showing which **provider and model** are active with a
  green/amber/red status dot, and a tile to start a new session. Tiles fade in as the app
  loads and lift slightly under the cursor — if your system is set to reduce motion, the
  animation is skipped and the layout is unchanged.
- **New context panel on the right.** A rail beside the conversation with three tabs.
  **Changes** lists every file the agent created or edited this session, newest first,
  marked `new` or `mod`. **Timeline** shows each turn that touched files, with the files
  it touched — the newest turn has a **Restore** button, which is the same undo that used
  to live in the header. **Todo** is a placeholder for task tracking in a later update.
  Toggle the whole rail with the panel button in the top-right of the conversation header.
- **The sessions list is organized.** Sessions are grouped under **Today**, **Yesterday**,
  **Previous 7 days**, **Previous 30 days** and **Older**, with the headings staying put as
  you scroll. Every session now shows which **project folder** it belongs to, so sessions
  from different projects are no longer indistinguishable. The header shows a total count,
  and once you have six or more sessions a filter box appears that searches both session
  names and folder paths.

### v0.4.1 — 2026-07-07 · Local model scanner
- New **Settings → Local models** tab finds every AI model stored on your PC and shows
  its size, origin, and full path (click to copy).
- **Quick scan** (instant): Ollama's store — read directly from disk, so it works even
  when Ollama isn't running — plus LM Studio, GPT4All, and the Hugging Face cache.
- **Deep scan**: walks all drives for loose `.gguf`/`.safetensors` files over 50 MB,
  with live progress and a cancel button.
- One-click **Set default** for any local Ollama model; `:cloud` entries are labeled
  (they live on Ollama's servers, not your disk); hints explain how to use GGUF files
  found outside Ollama.

### v0.4.0 — 2026-07-06 · Open-source scaffolding, undo, profiles, auto-compaction, installer
- **Undo for agent edits**: every file the agent writes/edits is snapshotted first; an
  "↩ Undo last edits" button in the header restores everything the last turn touched.
- **Provider profiles**: save separate OpenAI-compatible configs (NVIDIA NIM, OpenRouter,
  Groq…) and switch in Settings without retyping keys. Keys encrypted per profile.
- **Auto-compaction**: when the context meter passes 85%, older conversation is
  automatically summarized into one message so the agent keeps its memory of the work.
- **Windows installer**: `npm run dist` produces a double-click `aGENTx Setup.exe`.
- **Project governance**: Apache-2.0 license, contribution guide, security policy,
  CI on every change, protected main branch, issue/PR templates.
- Robustness: stalled provider streams now error after 3 minutes instead of hanging;
  friendly message when a model can't do tool calls.

### v0.3.1 — 2026-07-06 · Context meter, pull confirmation, live provider models
- **Live context-window meter** in the header (Claude Code style): percent + bar +
  `used/window` tokens, updating in real time during streaming; yellow at 60%, red at 85%.
  Tracked separately for Agent and Chat tabs and restored when you reopen a session.
- **Pull confirmation**: downloading an Ollama model now asks yes/no first and shows the
  local folder it will be stored in (auto-detected — e.g. a custom `OLLAMA_MODELS` path).
- **Real model lists for cloud providers**: the model picker and Settings now fetch the
  live list from your OpenAI-compatible provider (NVIDIA NIM, OpenRouter, Groq…) using
  your API key — the model you're connected to always appears, with a ↻ refresh button.
- Absorbed and polished externally-made UI tweaks (model badge in header, curated
  suggestions); updated Claude model ids to the current generation.

### v0.3.0 — 2026-07-06 · Chat tab, file attachments & safety hardening
- **Agent | Chat tabs** per session. Chat is a plain chatbot: no tools, no file changes,
  no permissions, its own history and token meter.
- **File attachments** in Chat: paperclip + drag-and-drop; text/code files, PDF, and DOCX;
  1 MB/file and 5 MB/message caps with clear truncation and error chips.
- **Workspace containment**: path tools can no longer read or write outside the open folder.
- **Scoped "always allow"**: remembered per exact command / per file instead of per tool.
- **Encrypted API keys at rest** (OS keychain), atomic saves, corrupt-file quarantine.
- **Per-tab usage meters**; model picker replaced with a searchable popup (the old dropdown
  was unreliable in Electron).
- Added automated tests (`npm test`) and a docs-drift check (`npm run docs:check`).

### 2026-07-06 · Agent Team master switch
- New **Enable Agent Team** checkbox in Settings → Behavior (on by default). When off,
  the Team button is hidden and the backend ignores team requests.

### v0.2.0 — 2026-07-06 · Agent Team
- New **Team** toggle in the composer: 2–10 role-based agents (Architect, Bug Hunter,
  Security Auditor…) investigate your message in parallel with read-only tools, then a
  team lead streams a synthesized answer (consensus / disagreements / plan).
- Live team card UI with per-agent status, lookup counts, and expandable reports;
  reports persist with the session.
- Team size setting in Settings → Behavior (default 4, max 10) with cost warning.
- Verified E2E on local Ollama (team of 2 found a seeded bug; ~23k tokens).

### 2026-07-06 · README rewritten as a beginner guide
- README.md is now a from-scratch tutorial for people who have never used an AI agent:
  plain-language glossary, Node/Ollama install steps, model-picking table by RAM,
  first-conversation walkthrough, permission popups explained, privacy notes.
- Developer/architecture content lives here and in CLAUDE.md only.

### 2026-07-06 · End-to-end verified against live Ollama
- Full agent turn tested with `richardyoung/qwythos-9b-abliterated` (local, tool-capable):
  write_file → permission diff → approval → read_file → final answer. All green.
- Documented: `:cloud` Ollama models require an Ollama subscription.

### v0.1.0 — 2026-07-06 · Initial build
- Electron + React (Vite) desktop app with custom dark theme, hidden title bar.
- Agent loop with 7 tools, streaming, cancellation, 40-round cap.
- Providers: Ollama (list/pull/free-text models), OpenAI-compatible
  (NVIDIA NIM / OpenRouter / Groq / LM Studio / OpenAI presets), Anthropic.
- Permission system: 3 modes, diff previews, per-session always-allow.
- Sessions with persistence, file explorer, token usage badge, Settings UI
  with Ollama pull progress.
- CSP added to index.html; smoke-tested clean on Windows 11.
