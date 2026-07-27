// Pure normalization for settings and sessions. No Electron imports — unit-testable.
import {
  DEFAULT_COMMAND_TIMEOUT_SEC, MIN_COMMAND_TIMEOUT_SEC, MAX_COMMAND_TIMEOUT_SEC,
} from './agent/shell.js'

export const SETTINGS_SCHEMA_VERSION = 2
export const SESSION_SCHEMA_VERSION = 2

export const DEFAULT_SETTINGS = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  defaultProvider: 'ollama',
  permissionMode: 'ask-edits', // 'ask-edits' | 'ask-commands' | 'auto'
  commandTimeoutSec: DEFAULT_COMMAND_TIMEOUT_SEC, // run_command kill deadline
  teamEnabled: true,
  teamSize: 4,
  ollama: { host: 'http://localhost:11434', model: '', numCtx: 16384 },
  openaiCompat: { baseUrl: 'https://openrouter.ai/api/v1', apiKey: '', model: '' },
  anthropic: { apiKey: '', model: 'claude-sonnet-5' },
}

const PROVIDERS = ['ollama', 'openai-compat', 'anthropic']
const PERMISSION_MODES = ['ask-edits', 'ask-commands', 'auto']

const num = (v, def) => (typeof v === 'number' && Number.isFinite(v) ? v : def)
const str = (v, def = '') => (typeof v === 'string' ? v : def)
const clamp = (v, min, max) => Math.min(Math.max(v, min), max)

export function normalizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const d = DEFAULT_SETTINGS

  // Named OpenAI-compatible profiles. Legacy settings (flat openaiCompat only)
  // are migrated into a single "Default" profile. settings.openaiCompat is then
  // ALWAYS derived from the active profile — the backend reads only openaiCompat,
  // so provider code never needs to know profiles exist.
  let compatProfiles = Array.isArray(r.compatProfiles)
    ? r.compatProfiles
        .filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && p.id)
        .map((p) => ({
          id: p.id,
          name: str(p.name, 'Unnamed') || 'Unnamed',
          baseUrl: str(p.baseUrl, d.openaiCompat.baseUrl) || d.openaiCompat.baseUrl,
          apiKey: str(p.apiKey),
          model: str(p.model),
        }))
    : []
  if (!compatProfiles.length) {
    compatProfiles = [{
      id: 'default',
      name: 'Default',
      baseUrl: str(r.openaiCompat?.baseUrl, d.openaiCompat.baseUrl) || d.openaiCompat.baseUrl,
      apiKey: str(r.openaiCompat?.apiKey),
      model: str(r.openaiCompat?.model),
    }]
  }
  const activeCompatProfile = compatProfiles.some((p) => p.id === r.activeCompatProfile)
    ? r.activeCompatProfile
    : compatProfiles[0].id
  const active = compatProfiles.find((p) => p.id === activeCompatProfile)

  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    defaultProvider: PROVIDERS.includes(r.defaultProvider) ? r.defaultProvider : d.defaultProvider,
    permissionMode: PERMISSION_MODES.includes(r.permissionMode) ? r.permissionMode : d.permissionMode,
    commandTimeoutSec: clamp(
      Math.round(num(r.commandTimeoutSec, d.commandTimeoutSec)),
      MIN_COMMAND_TIMEOUT_SEC, MAX_COMMAND_TIMEOUT_SEC,
    ),
    teamEnabled: r.teamEnabled !== false,
    teamSize: clamp(Math.round(num(r.teamSize, d.teamSize)), 2, 10),
    ollama: {
      host: str(r.ollama?.host, d.ollama.host) || d.ollama.host,
      model: str(r.ollama?.model),
      numCtx: clamp(Math.round(num(r.ollama?.numCtx, d.ollama.numCtx)), 1024, 1_048_576),
    },
    compatProfiles,
    activeCompatProfile,
    openaiCompat: { baseUrl: active.baseUrl, apiKey: active.apiKey, model: active.model },
    anthropic: {
      apiKey: str(r.anthropic?.apiKey),
      model: str(r.anthropic?.model, d.anthropic.model) || d.anthropic.model,
    },
  }
}

// Returns a normalized session, or null if raw is unusable (treated as corrupt).
// Migrates legacy autoAllow: ['tool'] arrays into scoped allowRules with scope '*'.
export function normalizeSession(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null
  const usage = (u) => ({ input: num(u?.input, 0), output: num(u?.output, 0) })

  const allowRules = Array.isArray(raw.allowRules)
    ? raw.allowRules.filter((x) => x && typeof x.tool === 'string' && typeof x.scope === 'string')
    : []
  if (Array.isArray(raw.autoAllow)) {
    for (const tool of raw.autoAllow) {
      if (typeof tool === 'string' && !allowRules.some((x) => x.tool === tool && x.scope === '*')) {
        allowRules.push({ tool, scope: '*' })
      }
    }
  }

  return {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id: raw.id,
    title: str(raw.title, 'Untitled') || 'Untitled',
    cwd: str(raw.cwd),
    provider: PROVIDERS.includes(raw.provider) ? raw.provider : 'ollama',
    model: str(raw.model),
    createdAt: num(raw.createdAt, Date.now()),
    updatedAt: num(raw.updatedAt, Date.now()),
    messages: Array.isArray(raw.messages) ? raw.messages : [],
    chatMessages: Array.isArray(raw.chatMessages) ? raw.chatMessages : [],
    usage: usage(raw.usage),
    chatUsage: usage(raw.chatUsage),
    lastContext: { agent: num(raw.lastContext?.agent, 0), chat: num(raw.lastContext?.chat, 0) },
    allowRules,
    checkpoints: Array.isArray(raw.checkpoints)
      ? raw.checkpoints.filter((c) => c && typeof c.path === 'string' && typeof c.turn === 'number'
          && (c.prev === null || typeof c.prev === 'string'))
      : [],
  }
}
