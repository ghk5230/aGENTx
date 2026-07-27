import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import fg from 'fast-glob'
import { getShell, spawnArgsFor, clampTimeoutSec, DEFAULT_COMMAND_TIMEOUT_SEC } from './shell.js'

// Resolved once per process: which shell run_command drives on this machine.
export const ACTIVE_SHELL = getShell()

const MAX_OUTPUT = 60_000
const GLOB_IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/__pycache__/**']

export const TOOL_DEFS = [
  {
    name: 'read_file',
    description: 'Read a text file and return its contents with line numbers. Use offset/limit for large files. Paths must stay inside the working directory.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path, absolute or relative to the working directory' },
        offset: { type: 'integer', description: '1-based line number to start reading from' },
        limit: { type: 'integer', description: 'Maximum number of lines to return (default 2000)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Create or overwrite a file with the given content. Parent directories are created automatically.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path to write' },
        content: { type: 'string', description: 'Full file content' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file',
    description: 'Replace an exact string in a file. old_string must match the file exactly (including whitespace) and be unique, unless replace_all is true.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path to edit' },
        old_string: { type: 'string', description: 'Exact text to find' },
        new_string: { type: 'string', description: 'Text to replace it with' },
        replace_all: { type: 'boolean', description: 'Replace every occurrence (default false)' },
      },
      required: ['path', 'old_string', 'new_string'],
    },
  },
  {
    name: 'list_dir',
    description: 'List the entries of a directory. Directories end with a slash.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory path (defaults to the working directory)' },
      },
      required: [],
    },
  },
  {
    name: 'glob',
    description: 'Find files matching a glob pattern, e.g. "src/**/*.ts". Returns paths relative to the working directory.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Glob pattern' },
        path: { type: 'string', description: 'Directory to search in (defaults to the working directory)' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'grep',
    description: 'Search file contents line by line with a JavaScript regular expression. Returns "file:line: text" matches.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regular expression to search for' },
        glob: { type: 'string', description: 'Glob to filter files, e.g. "**/*.js" (default all files)' },
        path: { type: 'string', description: 'Directory to search in (defaults to the working directory)' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'run_command',
    description: `Run a ${ACTIVE_SHELL.shellName} command in the working directory and return its combined output. Use ${ACTIVE_SHELL.shellName} syntax.`,
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: `The ${ACTIVE_SHELL.shellName} command to run` },
      },
      required: ['command'],
    },
  },
]

export const TOOL_NAMES = new Set(TOOL_DEFS.map((t) => t.name))
export const READ_ONLY_TOOLS = new Set(['read_file', 'list_dir', 'glob', 'grep'])

// Resolve a tool path and require it to stay inside the workspace (session.cwd).
// Absolute paths are allowed only when they land inside the workspace.
// Comparison is case-insensitive (Windows filesystems are case-insensitive).
export function resolveSafe(cwd, p) {
  const base = path.resolve(cwd || '.')
  const target = path.resolve(base, p || '.')
  const basePrefix = (base.endsWith(path.sep) ? base : base + path.sep).toLowerCase()
  if (!(target + path.sep).toLowerCase().startsWith(basePrefix)) {
    throw new Error(`Path escapes the workspace: "${p}" resolves outside ${base}. Only paths inside the working directory are allowed.`)
  }
  return target
}

// Glob patterns are resolved by fast-glob relative to cwd and can escape via '..'.
function assertPatternInside(pattern) {
  if (typeof pattern === 'string' && pattern.split(/[\\/]/).includes('..')) {
    throw new Error(`Pattern must not contain "..": ${pattern}`)
  }
}

// The scope recorded by "always allow" rules: exact command for run_command,
// resolved lowercase path for file mutations, '*' otherwise.
export function permissionScope(name, args, cwd) {
  if (name === 'run_command') return args.command || ''
  if (name === 'write_file' || name === 'edit_file') {
    try { return resolveSafe(cwd, args.path).toLowerCase() } catch { return String(args.path || '').toLowerCase() }
  }
  return '*'
}

export function matchesAllowRule(rules, name, args, cwd) {
  if (!Array.isArray(rules) || !rules.length) return false
  const scope = permissionScope(name, args, cwd)
  return rules.some((r) => r.tool === name && (r.scope === '*' || r.scope === scope))
}

const resolve = resolveSafe

const truncate = (s, max = MAX_OUTPUT) =>
  s.length > max ? s.slice(0, max) + `\n... [truncated, ${s.length} chars total]` : s

export async function executeTool(name, args, cwd, signal, opts = {}) {
  switch (name) {
    case 'read_file': return readFile(args, cwd)
    case 'write_file': return writeFile(args, cwd)
    case 'edit_file': return editFile(args, cwd)
    case 'list_dir': return listDir(args, cwd)
    case 'glob': return globTool(args, cwd)
    case 'grep': return grepTool(args, cwd)
    case 'run_command': return runCommand(args, cwd, signal, opts.commandTimeoutSec)
    default: return { ok: false, output: `Unknown tool: ${name}` }
  }
}

async function readFile({ path: p, offset, limit }, cwd) {
  const file = resolve(cwd, p)
  const raw = await fs.readFile(file, 'utf8')
  const lines = raw.split('\n')
  const start = Math.max((offset || 1) - 1, 0)
  const count = Math.min(limit || 2000, 5000)
  const slice = lines.slice(start, start + count)
  const numbered = slice
    .map((l, i) => `${String(start + i + 1).padStart(5)}| ${l.length > 2000 ? l.slice(0, 2000) + '…' : l}`)
    .join('\n')
  const note = start + count < lines.length
    ? `\n... [file has ${lines.length} lines, showing ${start + 1}-${start + slice.length}]`
    : ''
  return { ok: true, output: truncate(numbered + note) }
}

async function writeFile({ path: p, content }, cwd) {
  const file = resolve(cwd, p)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, content ?? '', 'utf8')
  return { ok: true, output: `Wrote ${Buffer.byteLength(content ?? '')} bytes to ${file}` }
}

async function editFile({ path: p, old_string, new_string, replace_all }, cwd) {
  const file = resolve(cwd, p)
  const raw = await fs.readFile(file, 'utf8')
  const count = raw.split(old_string).length - 1
  if (count === 0) return { ok: false, output: 'old_string not found in file. Read the file again and match the text exactly.' }
  if (count > 1 && !replace_all) {
    return { ok: false, output: `old_string occurs ${count} times. Provide more surrounding context to make it unique, or set replace_all.` }
  }
  const updated = replace_all ? raw.split(old_string).join(new_string) : raw.replace(old_string, new_string)
  await fs.writeFile(file, updated, 'utf8')
  return { ok: true, output: `Replaced ${replace_all ? count : 1} occurrence(s) in ${file}` }
}

async function listDir({ path: p }, cwd) {
  const dir = resolve(cwd, p)
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const lines = entries
    .sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name))
    .slice(0, 500)
    .map((e) => (e.isDirectory() ? e.name + '/' : e.name))
  return { ok: true, output: lines.join('\n') || '(empty directory)' }
}

async function globTool({ pattern, path: p }, cwd) {
  const base = resolve(cwd, p)
  assertPatternInside(pattern)
  const matches = await fg(pattern, { cwd: base, ignore: GLOB_IGNORE, onlyFiles: true, dot: false, suppressErrors: true })
  return { ok: true, output: matches.slice(0, 500).join('\n') || 'No files matched.' }
}

async function grepTool({ pattern, glob: g, path: p }, cwd) {
  let re
  try { re = new RegExp(pattern) } catch (err) { return { ok: false, output: `Invalid regex: ${err.message}` } }
  const base = resolve(cwd, p)
  assertPatternInside(g)
  const files = await fg(g || '**/*', { cwd: base, ignore: GLOB_IGNORE, onlyFiles: true, dot: false, suppressErrors: true })
  const matches = []
  for (const rel of files.slice(0, 3000)) {
    if (matches.length >= 200) break
    const full = path.join(base, rel)
    let raw
    try {
      const stat = await fs.stat(full)
      if (stat.size > 1_500_000) continue
      raw = await fs.readFile(full, 'utf8')
    } catch { continue }
    if (raw.includes('\0')) continue // binary
    const lines = raw.split('\n')
    for (let i = 0; i < lines.length && matches.length < 200; i++) {
      if (re.test(lines[i])) matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 300)}`)
    }
  }
  return { ok: true, output: truncate(matches.join('\n')) || 'No matches found.' }
}

function runCommand({ command }, cwd, signal, timeoutSec) {
  const shell = ACTIVE_SHELL
  const secs = clampTimeoutSec(timeoutSec ?? DEFAULT_COMMAND_TIMEOUT_SEC)
  return new Promise((resolvePromise) => {
    const child = spawn(shell.cmd, spawnArgsFor(shell, command), { cwd, windowsHide: true })
    let out = ''
    const collect = (chunk) => { if (out.length < 200_000) out += chunk.toString() }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)

    let timedOut = false
    const kill = () => { try { child.kill('SIGTERM') } catch {} }
    const timer = setTimeout(() => { timedOut = true; kill() }, secs * 1000)
    signal?.addEventListener('abort', kill, { once: true })

    child.on('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', kill)
      // code is null when the process was killed rather than exiting on its own.
      const status = timedOut ? `timed out after ${secs}s`
        : code === null ? 'cancelled'
        : `exit ${code}`
      const header = `[${shell.shellName}] ${status}`
      resolvePromise({ ok: code === 0, output: `${header}\n${truncate(out.trim() || '(no output)')}` })
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolvePromise({ ok: false, output: `Failed to start ${shell.cmd}: ${err.message}` })
    })
  })
}

// Builds the preview shown in the permission dialog before a mutating tool runs.
export async function buildPermissionPreview(name, args, cwd) {
  const cap = (s) => (s && s.length > 100_000 ? s.slice(0, 100_000) : s || '')
  if (name === 'run_command') return { kind: 'command', command: args.command, shell: ACTIVE_SHELL.shellName }
  if (name === 'write_file') {
    let file
    try { file = resolve(cwd, args.path) } catch (err) { return { kind: 'text', text: `Blocked: ${err.message}` } }
    let oldText = ''
    try { oldText = await fs.readFile(file, 'utf8') } catch {}
    return { kind: 'diff', path: args.path, oldText: cap(oldText), newText: cap(args.content) }
  }
  if (name === 'edit_file') {
    let file
    try { file = resolve(cwd, args.path) } catch (err) { return { kind: 'text', text: `Blocked: ${err.message}` } }
    try {
      const raw = await fs.readFile(file, 'utf8')
      const updated = args.replace_all
        ? raw.split(args.old_string).join(args.new_string)
        : raw.replace(args.old_string, args.new_string)
      return { kind: 'diff', path: args.path, oldText: cap(raw), newText: cap(updated) }
    } catch (err) {
      return { kind: 'text', text: `Cannot preview edit: ${err.message}` }
    }
  }
  return { kind: 'text', text: JSON.stringify(args, null, 2) }
}
