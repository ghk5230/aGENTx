import { useMemo } from 'react'
import { FolderIcon, PlusIcon, GearIcon, TerminalIcon, ClockIcon, MessageIcon } from './Icons.jsx'
import { Skeleton } from './Skeleton.jsx'
import { recentProjects } from '../lib/sessions.js'

// Home screen: a tile dashboard built from real session and provider state.
// Tiles stagger in via --i; all motion is disabled under prefers-reduced-motion
// (see styles.css) so the layout is identical, just static.

const PROVIDER_LABEL = {
  ollama: 'Ollama',
  'openai-compat': 'OpenAI-compatible',
  anthropic: 'Anthropic',
}

const relTime = (ts) => {
  if (!ts) return ''
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

const hostOf = (url) => {
  try { return new URL(url).host } catch { return url || '' }
}

function activeModel(settings) {
  if (!settings) return ''
  if (settings.defaultProvider === 'ollama') return settings.ollama?.model || ''
  if (settings.defaultProvider === 'anthropic') return settings.anthropic?.model || ''
  return settings.openaiCompat?.model || ''
}

export default function Home({
  sessions, sessionsLoading, settings, ollamaError, onNew, onNewChat, onSelect, onOpenSettings,
}) {
  const projects = useMemo(() => recentProjects(sessions, 6), [sessions])
  const provider = settings?.defaultProvider
  const model = activeModel(settings)
  const usingOllama = provider === 'ollama'
  const endpoint = provider === 'openai-compat' ? hostOf(settings?.openaiCompat?.baseUrl) : ''

  let statusTone = 'ok'
  let statusText = 'Ready'
  if (!model) { statusTone = 'warn'; statusText = 'No model set' }
  else if (usingOllama && ollamaError) { statusTone = 'bad'; statusText = 'Ollama not reachable' }

  return (
    <div className="home">
      <header className="home-head" style={{ '--i': 0 }}>
        <h1>aGENT<span className="logo-x">x</span></h1>
        <p>A coding agent that runs on your machine — local models through Ollama, or any cloud model with an API key.</p>
      </header>

      <div className="tiles">
        <button className="tile tile-primary" style={{ '--i': 1 }} onClick={onNew}>
          <span className="tile-icon"><PlusIcon size={18} /></span>
          <span className="tile-title">Start a new session</span>
          <span className="tile-sub">Pick a project folder and describe what you want done.</span>
          <span className="tile-cue"><FolderIcon size={13} /> Choose folder</span>
        </button>

        <button className="tile" style={{ '--i': 2 }} onClick={onNewChat}>
          <span className="tile-icon"><MessageIcon size={18} /></span>
          <span className="tile-title">Just chat</span>
          <span className="tile-sub">Ask questions or analyse files. No project folder needed.</span>
          <span className="tile-cue">Start chatting</span>
        </button>

        <button className="tile tile-status" style={{ '--i': 3 }} onClick={onOpenSettings}>
          <span className="tile-icon"><TerminalIcon size={18} /></span>
          <span className="tile-label">Active provider</span>
          <span className="tile-value">{PROVIDER_LABEL[provider] || '—'}</span>
          <span className="tile-model" title={model}>{model || 'no model configured'}</span>
          {endpoint && <span className="tile-endpoint">{endpoint}</span>}
          <span className={`tile-status-dot ${statusTone}`}>{statusText}</span>
        </button>

        {sessionsLoading && [0, 1, 2].map((i) => (
          <div key={i} className="tile tile-skel" style={{ '--i': 4 + i }}>
            <Skeleton w={30} h={30} radius={9} />
            <Skeleton w="62%" h={12} />
            <Skeleton w="40%" h={9} />
          </div>
        ))}

        {!sessionsLoading && projects.map((p, i) => (
          <button
            key={p.cwd}
            className="tile tile-project"
            style={{ '--i': 4 + i }}
            title={p.cwd}
            onClick={() => onSelect(p.lastSessionId)}
          >
            <span className="tile-icon"><FolderIcon size={18} /></span>
            <span className="tile-title">{p.name}</span>
            <span className="tile-path">{p.cwd}</span>
            <span className="tile-meta">
              <span>{p.count} session{p.count === 1 ? '' : 's'}</span>
              <span className="tile-time"><ClockIcon size={11} /> {relTime(p.updatedAt)}</span>
            </span>
          </button>
        ))}

        {!sessionsLoading && projects.length === 0 && (
          <div className="tile tile-empty" style={{ '--i': 4 }}>
            <span className="tile-sub">
              Projects you open will appear here so you can jump back into them.
            </span>
          </div>
        )}
      </div>

      <button className="home-settings" style={{ '--i': 9 }} onClick={onOpenSettings}>
        <GearIcon size={14} /> Configure providers and permissions
      </button>
    </div>
  )
}
