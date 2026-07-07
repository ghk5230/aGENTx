# Security Policy

aGENTx executes shell commands and edits files **by design**, gated behind a user permission
system. Security reports are taken seriously.

## Reporting a vulnerability

Please use **GitHub's private vulnerability reporting** (Security tab → Report a
vulnerability) rather than a public issue. You'll get a response within a week.

## What counts as a vulnerability here

- Escaping the workspace path containment (`resolveSafe`) via any tool
- Executing file writes or commands **without** a permission prompt in `ask` modes
- Bypassing scoped allow-rules (e.g., a rule for one command authorizing another)
- API key exposure: keys leaving the machine anywhere except the configured provider,
  appearing in logs, or being readable by the sandboxed renderer
- Renderer sandbox escapes (the renderer must never gain Node/filesystem access)
- Prompt-injection chains that cause tool execution the user never approved

## What is *not* a vulnerability

- The model producing wrong or harmful *text* (that's the model, not the app)
- Actions the user explicitly approved in a permission prompt or in YOLO mode
- Attacks requiring an already-compromised machine

## Design notes for reviewers

- All provider calls, file I/O, and shell execution happen in the Electron main process.
- The renderer is sandboxed: `contextIsolation: true`, no Node integration, narrow
  `contextBridge` API defined in `electron/preload.cjs`.
- Path tools resolve through `resolveSafe` (case-insensitive containment under the session
  workspace); glob/grep patterns reject `..`.
- API keys are encrypted at rest via Electron `safeStorage` (DPAPI on Windows) when available.
