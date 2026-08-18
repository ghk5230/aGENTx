# aGENTx — Your AI Coding Assistant

[![CI](https://github.com/ghk5230/aGENTx/actions/workflows/ci.yml/badge.svg)](https://github.com/ghk5230/aGENTx/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
![Electron](https://img.shields.io/badge/Electron-43-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)

**aGENTx is a Windows desktop app where you describe what you want in plain English,
and an AI does the coding work for you** — it reads your files, writes code, fixes bugs,
and runs commands, right on your computer. Before it changes anything, it shows you
exactly what it's about to do and asks for your permission.

You don't need to know how AI works to use it. This guide starts from zero.

---

## For engineers — a 30-second overview

A local-first coding agent built from scratch: Electron (ESM main process) + React 19 via
Vite, with a sandboxed renderer and every side effect gated behind an explicit approval.

**Architecture.** The renderer runs fully sandboxed (`contextIsolation`, no Node
integration) and reaches the system only through a narrow `contextBridge` IPC surface.
All file I/O, shell execution, and provider calls live in the Electron main process.

**One streaming contract, three provider families.** Ollama (NDJSON), OpenAI-compatible
(SSE), and Anthropic (SSE) are each an async generator yielding
`text` / `tool_calls` / `usage` / `meta`, so the agent loop is provider-agnostic and the
UI never learns which backend it is talking to.

**Things that turned out to matter:**

| | |
|---|---|
| Path containment | every filesystem tool resolves through one `resolveSafe` chokepoint; `..` escapes and absolute paths outside the workspace are rejected |
| Scoped permissions | "always allow" records `{tool, scope}` — an exact command, or a single file — never a blanket grant |
| Checkpoints + undo | files are snapshotted after approval and before execution, so a whole turn is reversible |
| Auto-compaction | at 85% of the context window the older conversation is summarized, cutting only at a user-message boundary so tool-call groups never split |
| Served-model verification | models routinely *claim* to be Claude; the badge reflects the id the server actually reported on the wire, not the model's self-report |
| Secrets at rest | API keys encrypted via Electron `safeStorage` (DPAPI on Windows), with a plaintext fallback and migrate-on-save |

**Testing.** 73 vitest tests over deliberately pure modules — containment, permission
scoping, compaction cuts, settings normalization, shell selection, model scanning. CI runs
tests, a docs-drift checker, and the build on every push and PR.

Deeper reading: [DOCUMENTATION.md](DOCUMENTATION.md) (architecture and diagrams) ·
[docs/UPGRADE_PLAN.md](docs/UPGRADE_PLAN.md) (roadmap to v1.0) ·
[CLAUDE.md](CLAUDE.md) (machine-readable working context)

---

## 1. What is an "AI coding agent"? (60-second explanation)

You've probably seen chatbots like ChatGPT that *answer questions* about code.
An **agent** goes one step further: it can actually **do things** —

- 📄 open and read the files in your project folder
- ✏️ create new files and edit existing ones
- ⚡ run commands (install packages, run tests, start programs)
- 🔁 look at the results and keep working until the job is done

Think of it as a junior developer sitting at your computer: you give instructions,
it does the work, and **it must ask you before touching anything** — you'll see a
popup showing the exact change, and you click *Allow* or *Deny*.

A few words you'll see in this app:

| Word | Plain meaning |
|---|---|
| **Model / LLM** | The "brain" — the AI program that reads and writes text. Different models have different skill levels. |
| **Local model** | A brain that runs entirely **on your PC**. Free, private, works offline. Needs a decent computer. |
| **Cloud model** | A brain running on someone else's servers. Often smarter, but needs internet and usually an **API key**. |
| **API key** | A password-like code that lets the app use a cloud model on your account. |
| **Token** | The unit AI text is measured in (~¾ of a word). Cloud providers charge per token; local models are free. |
| **Prompt** | The message you type telling the agent what you want. |

---

## 2. What you need before starting

### a) Node.js (the app runs on it)

1. Go to [nodejs.org](https://nodejs.org) and install the **LTS** version (click through with defaults).
2. Check it worked: open **PowerShell** (press `Win`, type "powershell", Enter) and run:
   ```powershell
   node --version
   ```
   Any version 20 or higher is fine.

### b) Ollama (for free local AI) — recommended

1. Download from [ollama.com/download](https://ollama.com/download) and install.
2. After installing, Ollama runs quietly in your system tray. That's all it needs to do.

*No Ollama, or a weak PC? Skip this — you can use a cloud model instead (step 5).*

---

## 3. Install and start aGENTx

Open PowerShell **in this folder** (in File Explorer, click the address bar,
type `powershell`, press Enter), then:

```powershell
npm install     # one time only — downloads the app's components (a few minutes)
npm start       # builds and opens the app
```

From then on, `npm start` is all you ever run.

---

## 4. Get yourself a model (the AI brain)

When the app opens, click **⚙ Settings** at the bottom-left.

**Easiest path — local & free:**

1. In the **Ollama** section, find the **Pull** box.
2. Type a model name and click **Pull**. A confirmation box first shows you exactly
   where on your disk the model will be stored and asks yes/no (they're several GB!),
   then it downloads with a progress bar (one time).
   Good first choices:

   | Your PC | Model to type | Download |
   |---|---|---|
   | 8 GB RAM | `llama3.2:3b` | ~2 GB |
   | 16 GB RAM | `qwen2.5-coder:7b` | ~4.7 GB |
   | 32 GB RAM / good GPU | `qwen2.5-coder:14b` | ~9 GB |

3. When it finishes, type that same name into **Default model**, and click **Save**.

> You can pull **any** model listed at [ollama.com/library](https://ollama.com/library) —
> you're never limited to a menu.

**Already have models on your PC?** Settings → **Local models** → *Quick scan* finds
everything already downloaded (Ollama, LM Studio, GPT4All, Hugging Face) with sizes and
exact folder paths — or run a *Deep scan* to search every drive. One click sets any
found Ollama model as your default.

**Alternative path — cloud (smarter, needs internet):**

1. In the **OpenAI-compatible** section, choose a preset:
   - **NVIDIA NIM** — free API key from [build.nvidia.com](https://build.nvidia.com); gives you big open models like Nemotron.
   - **OpenRouter** — key from [openrouter.ai](https://openrouter.ai); hundreds of models, some free.
2. Paste your API key, type a model id (each site shows its list), **Save**.
3. Or use the **Anthropic** section with an Anthropic API key for Claude models
   (excellent at coding, pay-per-use).

---

## 5. Your first conversation

1. On the welcome screen, click **Open a project folder**.
   *First time? Just make an empty folder like `C:\test-project` and pick it.*
2. Notice the two tabs at the top — **Agent** and **Chat**. Leave it on **Agent** for now
   (that's the one that can actually do work). At the bottom, check the provider
   (e.g. *Ollama*) and click the model pill to pick your model.
3. Type this and press **Enter**:

   > Create a Python script that asks for my name and greets me. Then show me how to run it.

4. Watch what happens:
   - The agent "thinks" and text streams in.
   - **Cards** appear showing each action (📄 reading, ✏️ writing…). Click a card to see details.
   - A **popup** appears before it creates the file — showing the exact content in green.
     Click **Allow once**.
5. That's it. You just used an AI agent.

**The two meters at the top right:** the **context meter** (bar + percentage) shows how
full the model's "working memory" is right now — when it creeps toward red, the model is
close to forgetting the start of the conversation, so consider a fresh session. The
**token counter** next to it is the running total you've used in this tab.

**Everyday examples of what to ask:**

- *"Explain what this project does"* (great first question on any real folder)
- *"Fix the error I get when I run `python main.py` — run it yourself to see it"*
- *"Add a dark mode toggle to my website"*
- *"Write tests for utils.py and run them"*

**Just want to chat or ask about a document? Use the Chat tab.**

Click the **Chat** tab at the top. This is an ordinary chatbot — it can't touch your files
or run anything, so it never interrupts with permission popups. Two things it's great for:

- **Asking questions** — "explain how JSON works", "what's a good name for this function?"
- **Analyzing files you attach** — click **Attach** (or drag a file onto the box) and ask
  about it: "summarize this PDF", "what's wrong with this error log?". It handles text and
  code files, PDFs, and Word (.docx) documents. Big files are trimmed (you'll see a
  "truncated" note); files it can't read (like images) show a clear "failed" tag.

The Chat tab keeps its own separate history, so casual questions don't clutter your Agent
work. When you want the assistant to *actually make a change* it suggested, switch back to
the Agent tab and ask there.

**Want a second opinion? Turn on the Team.**

Next to the model picker there's a **Team** button. Switch it on and your next question
goes to a whole team of AI agents (4 by default, up to 10 — change it in Settings →
Behavior). Each takes a different role — one hunts bugs, one checks security, one plays
devil's advocate — they investigate your project independently (reading only, never
changing anything), and a team lead combines their findings into one answer. You can
click each team member's chip to read their individual report. Great for big decisions
("should I restructure this?") or tricky bugs; overkill for small tasks — and note it
takes several times longer than a normal question. Don't want the button at all?
Turn the whole feature off in Settings → Behavior → "Enable Agent Team".

**Good habits:**

- One task per message. Small, clear asks beat huge vague ones.
- If it stops mid-way, just type *"continue"*.
- Wrong direction? Press the ⏹ **stop** button and rephrase.
- Start a **new session** (＋ in the sidebar) for each separate task — a fresh
  conversation keeps the agent focused.

---

## 6. The permission popups (your safety net)

The agent **cannot** silently change your computer. By default:

| The agent wants to… | What you see |
|---|---|
| Read files / search | Nothing — reading is always safe and automatic |
| Create or edit a file | Popup with the change shown in green (added) and red (removed) |
| Run a command | Popup showing the exact command |

Your choices in the popup:
- **Allow once** — just this action.
- **Always allow … this session** — stop asking about this type of action in this conversation.
- **Deny** — block it; the agent will ask you how to proceed.

**And if something still goes wrong:** the **↩ Undo last edits** button (top right)
restores every file the agent's most recent turn touched — including deleting files it
created. The agent's changes are never a one-way door.

You can relax or tighten this in **Settings → Behavior**. The "YOLO" mode (never ask)
is for folders you can afford to break.

---

## 7. When something goes wrong

| Problem | Fix |
|---|---|
| App doesn't start | Run `npm install` again, then `npm start` |
| "not reachable" next to Ollama in Settings | Ollama isn't running — launch it from the Start menu |
| Agent chats but never creates files | Your model can't use tools — pull `qwen2.5-coder:7b` and use that |
| "this model requires a subscription" | Models ending in `:cloud` need a paid Ollama account — use a local model or a cloud preset instead |
| Cloud model says 401 / unauthorized | API key is missing or wrong in Settings |
| The AI claims it's "Claude" or "ChatGPT" | Ignore it — models often copy other AIs' names from their training data. Look at the model name at the top instead: a **✓** there means the provider *confirmed* your chosen model wrote the answer |
| Replies are slow | Normal for local models on modest PCs — try a smaller model or a cloud provider |
| Answer got cut off / confused | In Settings → Ollama, raise **Context length** (needs more RAM) |

More detail: [DOCUMENTATION.md § Troubleshooting](DOCUMENTATION.md#8-troubleshooting).

---

## 8. Is my stuff private?

- **Local models (Ollama):** everything stays on your PC. Nothing is uploaded anywhere.
- **Cloud models:** your messages and the file contents the agent reads are sent to
  that provider (NVIDIA, OpenRouter, Anthropic…) to generate answers — same deal as
  any AI service.
- Your settings, API keys, and chat history are stored only on your PC, at
  `%APPDATA%\agentx\agentx-data\`.

---

## 9. Want to help build this?

Contributions are welcome — read [CONTRIBUTING.md](CONTRIBUTING.md) first (short version:
open an issue before big changes, keep PRs small, run `npm test` + `npm run docs:check`,
update the docs with your change). Good starter milestones are listed there, from MCP
support to UI tests. Security issues: see [SECURITY.md](SECURITY.md).

---

*Developers: `npm run dev` gives hot reload; `npm run dist` builds the Windows installer.
Architecture, protocols, and contribution recipes are in [DOCUMENTATION.md](DOCUMENTATION.md)
and [CLAUDE.md](CLAUDE.md).*
