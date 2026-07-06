// Pure normalization for settings and sessions. No Electron imports — unit-testable.

export const SETTINGS_SCHEMA_VERSION = 2
export const SESSION_SCHEMA_VERSION = 2

export const DEFAULT_SETTINGS = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  defaultProvider: 'ollama',
  permissionMode: 'ask-edits', // 'ask-edits' | 'ask-commands' | 'auto'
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
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    defaultProvider: PROVIDERS.includes(r.defaultProvider) ? r.defaultProvider : d.defaultProvider,
    permissionMode: PERMISSION_MODES.includes(r.permissionMode) ? r.permissionMode : d.permissionMode,
    teamEnabled: r.teamEnabled !== false,
    teamSize: clamp(Math.round(num(r.teamSize, d.teamSize)), 2, 10),
    ollama: {
      host: str(r.ollama?.host, d.ollama.host) || d.ollama.host,
      model: str(r.ollama?.model),
      numCtx: clamp(Math.round(num(r.ollama?.numCtx, d.ollama.numCtx)), 1024, 1_048_576),
    },
    openaiCompat: {
      baseUrl: str(r.openaiCompat?.baseUrl, d.openaiCompat.baseUrl) || d.openaiCompat.baseUrl,
      apiKey: str(r.openaiCompat?.apiKey),
      model: str(r.openaiCompat?.model),
    },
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
  }
}
