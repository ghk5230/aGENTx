// Local model discovery. Pure Node (no electron imports) so it's unit-testable.
// quickScan: known model homes (Ollama store, LM Studio, GPT4All, HF cache) — fast,
// and works even when the Ollama server is not running (reads manifests from disk).
// deepScan: walk whole drives for loose .gguf/.safetensors files, with progress + abort.
import fs from 'node:fs/promises'
import fss from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export const MODEL_EXTS = new Set(['.gguf', '.safetensors'])
export const DEFAULT_MIN_SIZE = 50 * 1024 * 1024 // ignore files under 50 MB

const SKIP_DIR_NAMES = new Set([
  'windows', 'winsxs', '$recycle.bin', 'system volume information',
  'node_modules', '.git', 'temp', 'tmp', 'windowsapps',
])

export const shouldSkipDir = (name) => SKIP_DIR_NAMES.has(name.toLowerCase())

export const isModelFile = (name, size, minSize = DEFAULT_MIN_SIZE) =>
  MODEL_EXTS.has(path.extname(name).toLowerCase()) && size >= minSize

// Same detection order the pull-confirmation uses: env var -> the path the
// running server logged at startup -> stock default.
export async function detectOllamaModelsPath() {
  if (process.env.OLLAMA_MODELS) return process.env.OLLAMA_MODELS
  try {
    const log = await fs.readFile(path.join(process.env.LOCALAPPDATA || '', 'Ollama', 'server.log'), 'utf8')
    const m = [...log.matchAll(/OLLAMA_MODELS:(.*?) OLLAMA_[A-Z_]+:/g)].pop()
    const found = m?.[1]?.replace(/\\\\/g, '\\').trim()
    if (found) return found
  } catch {}
  return path.join(os.homedir(), '.ollama', 'models')
}

// Ollama stores models as content-addressed blobs; the human-readable names live
// in manifests/<registry>/<namespace>/<model>/<tag>. Parse those for names + sizes.
async function scanOllamaStore() {
  const base = await detectOllamaModelsPath()
  const manifestsRoot = path.join(base, 'manifests')
  const out = []
  let registries
  try { registries = await fs.readdir(manifestsRoot, { withFileTypes: true }) } catch { return out }
  for (const reg of registries.filter((d) => d.isDirectory())) {
    const stack = [path.join(manifestsRoot, reg.name)]
    while (stack.length) {
      const dir = stack.pop()
      let entries
      try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { continue }
      for (const e of entries) {
        const full = path.join(dir, e.name)
        if (e.isDirectory()) { stack.push(full); continue }
        try {
          const manifest = JSON.parse(await fs.readFile(full, 'utf8'))
          const size = (manifest.layers || []).reduce((n, l) => n + (l.size || 0), 0)
          // manifests/<registry>/<ns>/<model>/<tag>
          const rel = path.relative(manifestsRoot, full).split(path.sep)
          const [, ns, model, tag] = [reg.name, ...rel.slice(1)]
          const name = `${ns === 'library' ? '' : ns + '/'}${model}:${tag}`
          // ':cloud' models have a manifest but no local weights — label them honestly.
          const isCloud = tag === 'cloud'
          out.push({ name, path: base, size, format: isCloud ? 'cloud' : 'ollama', source: 'Ollama' })
        } catch {}
      }
    }
  }
  return out
}

async function scanTree(root, source, minSize) {
  const out = []
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()
    let entries
    try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) { stack.push(full); continue }
      try {
        const stat = await fs.stat(full)
        if (isModelFile(e.name, stat.size, minSize)) {
          out.push({ name: e.name, path: full, size: stat.size, format: path.extname(e.name).slice(1), source })
        }
      } catch {}
    }
  }
  return out
}

async function scanHuggingFaceCache() {
  const hub = path.join(os.homedir(), '.cache', 'huggingface', 'hub')
  const out = []
  let entries
  try { entries = await fs.readdir(hub, { withFileTypes: true }) } catch { return out }
  for (const e of entries.filter((d) => d.isDirectory() && d.name.startsWith('models--'))) {
    const full = path.join(hub, e.name)
    let size = 0
    const stack = [full]
    while (stack.length) {
      const dir = stack.pop()
      let inner
      try { inner = await fs.readdir(dir, { withFileTypes: true }) } catch { continue }
      for (const f of inner) {
        if (f.isSymbolicLink()) continue
        const p = path.join(dir, f.name)
        if (f.isDirectory()) stack.push(p)
        else { try { size += (await fs.stat(p)).size } catch {} }
      }
    }
    out.push({
      name: e.name.replace(/^models--/, '').replace(/--/g, '/'),
      path: full, size, format: 'hf-cache', source: 'Hugging Face cache',
    })
  }
  return out
}

export async function quickScan(minSize = DEFAULT_MIN_SIZE) {
  const home = os.homedir()
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  const [ollama, lmNew, lmOld, gpt4all, hf] = await Promise.all([
    scanOllamaStore(),
    scanTree(path.join(home, '.lmstudio', 'models'), 'LM Studio', minSize),
    scanTree(path.join(home, '.cache', 'lm-studio', 'models'), 'LM Studio', minSize),
    scanTree(path.join(local, 'nomic.ai', 'GPT4All'), 'GPT4All', minSize),
    scanHuggingFaceCache(),
  ])
  return dedupe([...ollama, ...lmNew, ...lmOld, ...gpt4all, ...hf])
}

function listDrives() {
  const drives = []
  for (let c = 65; c <= 90; c++) {
    const root = `${String.fromCharCode(c)}:\\`
    try { if (fss.existsSync(root)) drives.push(root) } catch {}
  }
  return drives.length ? drives : [os.homedir()]
}

// Walk entire drives looking for model files. Emits progress, honors abort.
export async function deepScan({ roots, minSize = DEFAULT_MIN_SIZE, onProgress, signal } = {}) {
  const stack = [...(roots?.length ? roots : listDrives())]
  const out = []
  let dirs = 0
  while (stack.length) {
    if (signal?.aborted) throw Object.assign(new Error('Scan cancelled'), { name: 'AbortError' })
    const dir = stack.pop()
    dirs++
    if (dirs % 500 === 0) onProgress?.({ dirs, found: out.length })
    let entries
    try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (!shouldSkipDir(e.name)) stack.push(full)
        continue
      }
      if (!MODEL_EXTS.has(path.extname(e.name).toLowerCase())) continue
      try {
        const stat = await fs.stat(full)
        if (isModelFile(e.name, stat.size, minSize)) {
          out.push({ name: e.name, path: full, size: stat.size, format: path.extname(e.name).slice(1), source: 'Found on disk' })
        }
      } catch {}
    }
  }
  onProgress?.({ dirs, found: out.length })
  return dedupe(out)
}

function dedupe(results) {
  const seen = new Set()
  return results
    .filter((r) => {
      const key = r.path.toLowerCase() + '|' + r.name.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => b.size - a.size)
}
