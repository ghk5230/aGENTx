# Contributing to aGENTx

Thanks for your interest! aGENTx aims to be **the approachable, local-first desktop coding
agent** — beginner-friendly UI, Ollama-first, any cloud model via your own keys. Contributions
that advance that vision are very welcome.

## Ground rules (please read — PRs that skip these will be closed)

1. **Open an issue before any large PR.** Bug fixes and small improvements can go straight
   to a PR; new features, refactors, or dependency changes need an issue discussion first.
2. **Keep PRs small and single-purpose.** One feature or fix per PR. Big mixed PRs will be
   asked to split.
3. **The docs contract is enforced by CI.** Any change to code or behavior must update
   `DOCUMENTATION.md` (human docs) **and** `CLAUDE.md` + `AGENTS.md` (LLM working context),
   each with a changelog entry. `npm run docs:check` must pass — it verifies this.
4. **All gates must be green** before requesting review:
   ```powershell
   npm test           # unit tests
   npm run docs:check # docs drift check
   npm run build      # renderer build
   ```
5. **No new dependencies without an issue first.** Every dep is attack surface and install
   weight for every user.
6. **Never touch the security core lightly.** `electron/agent/tools.js` (path containment,
   permission scopes), `electron/store.js` (key encryption), and `electron/preload.cjs`
   (IPC surface) require maintainer review — CODEOWNERS enforces this.
7. **AI-assisted contributions are welcome** — the repo carries CLAUDE.md/AGENTS.md context
   files for exactly that — but *you* are responsible for the result. Run the app, test your
   change manually, and say in the PR what you verified.

## Getting started

```powershell
npm install
npm run dev        # hot-reload development
npm start          # production-style run
```

Architecture overview: [DOCUMENTATION.md](DOCUMENTATION.md) § How it works.
Machine-readable map (file responsibilities, protocols, schemas, gotchas): [CLAUDE.md](CLAUDE.md).

## Project structure in one line each

- `electron/` — main process: agent loop, tools, providers, storage. **All privileged code lives here.**
- `src/` — sandboxed React renderer (no Node access).
- `tests/` — Vitest suites for pure helpers. New pure logic needs tests.
- `scripts/check-docs.js` — the docs drift gate.

## Good first contributions

Check issues labeled `good first issue`. Current open milestones:
- **MCP (Model Context Protocol) support** — plug external tool servers into the agent.
- **Git awareness** — diff-vs-HEAD view, commit-per-turn.
- **Auto-update** — electron-updater wiring once public releases exist.
- **Virtualized transcript** — performance for very long sessions.
- **Playwright smoke tests** — UI-level testing in CI.

## Code style

Match what's there: plain modern JS (ESM everywhere except `preload.cjs` — CJS on purpose),
no TypeScript, no linter config yet, 2-space indent, minimal comments explaining *why* not
*what*. Don't reformat code you aren't changing.

## Licensing

By contributing you agree your contributions are licensed under the repository's
[Apache-2.0 license](LICENSE).
