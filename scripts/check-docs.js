// Lightweight docs drift check: run with `npm run docs:check`.
// Fails on missing required sections, changelog version drift between
// CLAUDE.md / DOCUMENTATION.md / AGENTS.md (if present), and tools that
// exist in code but are undocumented in CLAUDE.md.
import fs from 'node:fs'

const failures = []
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null)

const claude = read('CLAUDE.md')
const doc = read('DOCUMENTATION.md')
const agents = read('AGENTS.md') // optional; must stay synced when present

if (!claude) failures.push('CLAUDE.md is missing')
if (!doc) failures.push('DOCUMENTATION.md is missing')

if (claude) {
  for (const section of ['## File map', '## chat:event protocol', '## Data schemas', '## Changelog', '## Gotchas']) {
    if (!claude.includes(section)) failures.push(`CLAUDE.md is missing required section: "${section}"`)
  }
}
if (doc && !/##\s*(\d+\.\s*)?Changelog/.test(doc)) {
  failures.push('DOCUMENTATION.md is missing its Changelog section')
}

const versionsIn = (text) => new Set([...text.matchAll(/^### (v\d+\.\d+\.\d+)/gm)].map((m) => m[1]))
if (claude && doc) {
  const a = versionsIn(claude)
  const b = versionsIn(doc)
  for (const v of a) if (!b.has(v)) failures.push(`changelog drift: ${v} is in CLAUDE.md but not DOCUMENTATION.md`)
  for (const v of b) if (!a.has(v)) failures.push(`changelog drift: ${v} is in DOCUMENTATION.md but not CLAUDE.md`)
}
if (agents && claude) {
  const a = versionsIn(agents)
  for (const v of versionsIn(claude)) if (!a.has(v)) failures.push(`changelog drift: ${v} missing from AGENTS.md`)
}

// Every tool defined in code must be mentioned in CLAUDE.md.
const tools = read('electron/agent/tools.js')
if (tools && claude) {
  for (const m of tools.matchAll(/name: '([a-z_]+)'/g)) {
    if (!claude.includes(m[1])) failures.push(`tool "${m[1]}" exists in tools.js but is not documented in CLAUDE.md`)
  }
}

if (failures.length) {
  console.error('docs:check FAILED')
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log('docs:check OK')
