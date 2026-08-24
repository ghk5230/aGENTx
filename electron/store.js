import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { normalizeSettings, normalizeSession, SESSION_SCHEMA_VERSION } from './store-normalize.js'

const dataDir = () => path.join(app.getPath('userData'), 'agentx-data')
const sessionsDir = () => path.join(dataDir(), 'sessions')
const settingsPath = () => path.join(dataDir(), 'settings.json')

function ensureDirs() {
  fs.mkdirSync(sessionsDir(), { recursive: true })
}

// Write temp file then rename so a crash mid-write can't corrupt the original.
function atomicWrite(file, data) {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, file)
}

function backupCorrupt(file) {
  try { fs.renameSync(file, `${file}.corrupt`) } catch {}
}

// ---- API key encryption (Electron safeStorage / Windows DPAPI) ----
// Encrypted values are stored as 'enc:v1:<base64>'. Plaintext values from older
// settings files still load fine and get encrypted on the next save.
const ENC_PREFIX = 'enc:v1:'

function encryptionAvailable() {
  try { return safeStorage.isEncryptionAvailable() } catch { return false }
}

function encryptKey(value) {
  if (!value || value.startsWith(ENC_PREFIX) || !encryptionAvailable()) return value
  try { return ENC_PREFIX + safeStorage.encryptString(value).toString('base64') } catch { return value }
}

function decryptKey(value) {
  if (typeof value !== 'string' || !value.startsWith(ENC_PREFIX)) return value || ''
  try { return safeStorage.decryptString(Buffer.from(value.slice(ENC_PREFIX.length), 'base64')) } catch { return '' }
}

// ---- settings ----
export function loadSettings() {
  let raw = {}
  try { raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) } catch {}
  // Decrypt keys BEFORE normalizing (normalize derives openaiCompat from the active profile).
  if (raw.openaiCompat) raw.openaiCompat.apiKey = decryptKey(raw.openaiCompat.apiKey)
  if (raw.anthropic) raw.anthropic.apiKey = decryptKey(raw.anthropic.apiKey)
  if (Array.isArray(raw.compatProfiles)) {
    for (const p of raw.compatProfiles) if (p) p.apiKey = decryptKey(p.apiKey)
  }
  return normalizeSettings(raw)
}

// Returns the NORMALIZED settings (plaintext keys) so the renderer can adopt them
// instead of keeping the raw object it sent. That matters because normalizeSettings
// re-derives openaiCompat from the active profile — a renderer that keeps its own
// copy would still hold the pre-edit model. Keys are encrypted only in the on-disk
// copy; the in-memory settings the app uses stay plaintext.
export function saveSettings(settings) {
  ensureDirs()
  const normalized = normalizeSettings(settings)
  const onDisk = {
    ...normalized,
    openaiCompat: { ...normalized.openaiCompat, apiKey: encryptKey(normalized.openaiCompat.apiKey) },
    anthropic: { ...normalized.anthropic, apiKey: encryptKey(normalized.anthropic.apiKey) },
    compatProfiles: normalized.compatProfiles.map((p) => ({ ...p, apiKey: encryptKey(p.apiKey) })),
  }
  atomicWrite(settingsPath(), JSON.stringify(onDisk, null, 2))
  return normalized
}

// ---- sessions ----
const sessionFile = (id) => path.join(sessionsDir(), `${id}.json`)

export function createSession({ cwd }) {
  ensureDirs()
  const settings = loadSettings()
  const provider = settings.defaultProvider
  const model =
    provider === 'ollama' ? settings.ollama.model :
    provider === 'anthropic' ? settings.anthropic.model :
    settings.openaiCompat.model
  const session = {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id: crypto.randomUUID(),
    title: 'New session',
    cwd,
    provider,
    model,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [],
    chatMessages: [],
    usage: { input: 0, output: 0 },
    chatUsage: { input: 0, output: 0 },
    lastContext: { agent: 0, chat: 0 },
    allowRules: [],
    checkpoints: [],
  }
  saveSession(session)
  return session
}

export function saveSession(session) {
  ensureDirs()
  atomicWrite(sessionFile(session.id), JSON.stringify(session))
}

export function loadSession(id) {
  const file = sessionFile(id)
  let raw
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') backupCorrupt(file)
    return null
  }
  const s = normalizeSession(raw)
  if (!s) backupCorrupt(file)
  return s
}

export function deleteSession(id) {
  try { fs.unlinkSync(sessionFile(id)) } catch {}
}

export function listSessions() {
  ensureDirs()
  const out = []
  for (const f of fs.readdirSync(sessionsDir())) {
    if (!f.endsWith('.json')) continue
    const file = path.join(sessionsDir(), f)
    let s = null
    try {
      s = normalizeSession(JSON.parse(fs.readFileSync(file, 'utf8')))
    } catch {}
    if (!s) { backupCorrupt(file); continue }
    out.push({
      id: s.id, title: s.title, cwd: s.cwd, provider: s.provider,
      model: s.model, updatedAt: s.updatedAt, messageCount: s.messages.length,
    })
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt)
}
