import { useEffect, useRef, useState } from 'react'
import { SendIcon, StopIcon, UsersIcon, ChevronIcon, PaperclipIcon, XIcon } from './Icons.jsx'
import { filterModels } from '../lib/models.js'

const PROVIDER_LABELS = { ollama: 'Ollama', 'openai-compat': 'OpenAI-compatible', anthropic: 'Anthropic' }
const MAX_TOTAL_ATTACH_TEXT = 5 * 1024 * 1024 // 5 MB extracted text per message

const fmtSize = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`)

// Curated model suggestions per provider context. Never a locked dropdown — free-text always available.
const ANTHROPIC_MODELS = [
  'claude-sonnet-5',
  'claude-opus-4-8',
  'claude-haiku-4-5-20251001',
]

// OpenAI-compatible suggestions keyed by baseUrl substring for context-awareness.
const OPENAI_COMPAT_PRESETS = [
  { match: 'openrouter.ai',           models: ['deepseek/deepseek-chat-v3', 'google/gemini-2.5-pro-preview', 'anthropic/claude-sonnet-4', 'meta-llama/llama-4-maverick', 'qwen/qwen3-235b-a22b'] },
  { match: 'integrate.api.nvidia.com', models: ['nvidia/llama-3.3-nemotron-super-49b-v1.5', 'nvidia/llama-3.1-nemotron-ultra-253b-v1', 'deepseek/deepseek-r1', 'meta/llama-3.3-70b-instruct'] },
  { match: 'api.groq.com',            models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'gemma2-9b-it', 'mixtral-8x7b-32768'] },
  { match: 'api.openai.com',          models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4.1-nano', 'o4-mini', 'gpt-4o'] },
  { match: 'localhost',               models: [] }, // LM Studio — model names vary, free-text is best
]

function getModelSuggestions(provider, baseUrl) {
  if (provider === 'anthropic') return ANTHROPIC_MODELS
  if (provider === 'openai-compat' && baseUrl) {
    const preset = OPENAI_COMPAT_PRESETS.find((p) => baseUrl.includes(p.match))
    return preset?.models || []
  }
  return []
}

function ModelMenu({ session, settings, models, compatModels, onPick, onClose, onRefresh, onRefreshCompat }) {
  const [filter, setFilter] = useState('')
  const boxRef = useRef(null)

  useEffect(() => {
    const onDoc = (e) => { if (!boxRef.current?.contains(e.target)) onClose() }
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const isOllama = session.provider === 'ollama'
  const isCompat = session.provider === 'openai-compat'

  // Build the list: Ollama = installed models; OpenAI-compatible = LIVE list from
  // the provider's /models endpoint (curated fallback if that failed); Anthropic =
  // curated. The session's current model and the settings default are always shown.
  let base
  let sectionLabel = null
  if (isOllama) {
    base = models
  } else if (isCompat) {
    if (compatModels?.length) {
      base = compatModels
      sectionLabel = `${compatModels.length} models from your provider`
    } else {
      base = getModelSuggestions(session.provider, settings?.openaiCompat?.baseUrl || '').map((name) => ({ name }))
      sectionLabel = 'Suggested models'
    }
  } else {
    base = getModelSuggestions(session.provider, '').map((name) => ({ name }))
    sectionLabel = 'Suggested models'
  }
  const pinned = [session.model, isCompat ? settings?.openaiCompat?.model : session.provider === 'anthropic' ? settings?.anthropic?.model : null]
    .filter((n, i, arr) => n && arr.indexOf(n) === i && !base.some((m) => m.name === n))
    .map((name) => ({ name }))
  const list = filterModels([...pinned, ...base], filter).slice(0, 200)
  const custom = filter.trim()

  return (
    <div className="model-menu" ref={boxRef}>
      <input
        autoFocus
        className="model-menu-input"
        placeholder={isOllama ? 'Filter, or type any model name…' : 'Filter models, or type any model id…'}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && custom) onPick(custom) }}
      />
      <div className="model-menu-list">
        {sectionLabel && list.length > 0 && !filter && (
          <div className="model-menu-section">{sectionLabel}</div>
        )}
        {list.map((m) => (
          <button
            key={m.name}
            className={`model-menu-item ${m.name === session.model ? 'current' : ''}`}
            onClick={() => onPick(m.name)}
          >
            <span className="mm-name">{m.name}</span>
            {m.size ? <span className="mm-size">{(m.size / 1e9).toFixed(1)} GB</span> : null}
            {m.name === session.model && <span className="mm-check">✓</span>}
          </button>
        ))}
        {isOllama && !list.length && !custom && (
          <div className="model-menu-empty">No installed Ollama models found — pull one in Settings, or type a name above.</div>
        )}
        {!isOllama && !list.length && !custom && (
          <div className="model-menu-empty">Type a model id above — you can use any model your provider supports.</div>
        )}
        {custom && custom !== session.model && (
          <button className="model-menu-item" onClick={() => onPick(custom)}>
            <span className="mm-name">Use "{custom}"</span>
          </button>
        )}
      </div>
      {isOllama && (
        <button className="model-menu-refresh" onClick={onRefresh}>Refresh installed models</button>
      )}
      {isCompat && (
        <button className="model-menu-refresh" onClick={onRefreshCompat}>Refresh from provider</button>
      )}
    </div>
  )
}

export default function Composer({
  session, settings, ollamaModels, compatModels, mode = 'agent', running,
  onSend, onStop, onUpdateSession, onRefreshModels, onRefreshCompat, insert,
}) {
  const [text, setText] = useState('')
  const [team, setTeam] = useState(false)
  const [modelMenu, setModelMenu] = useState(false)
  const [attachments, setAttachments] = useState([])
  const [dragOver, setDragOver] = useState(false)
  const taRef = useRef(null)
  const isChat = mode === 'chat'

  // Enforce the 5 MB per-message extracted-text cap at attach time.
  function addFiles(results) {
    setAttachments((prev) => {
      let total = prev.reduce((n, a) => n + (a.text?.length || 0), 0)
      const next = [...prev]
      for (const r of results || []) {
        if (!r) continue
        if (!r.error && total + (r.text?.length || 0) > MAX_TOTAL_ATTACH_TEXT) {
          next.push({ ...r, text: '', truncated: false, error: 'message attachment limit (5 MB of text) exceeded' })
        } else {
          if (!r.error) total += r.text?.length || 0
          next.push(r)
        }
      }
      return next
    })
  }

  async function pickFiles() {
    addFiles(await window.agentx.pickChatFiles())
  }

  async function onDrop(e) {
    e.preventDefault()
    setDragOver(false)
    const paths = [...e.dataTransfer.files]
      .map((f) => { try { return window.agentx.getPathForFile(f) } catch { return null } })
      .filter(Boolean)
    if (paths.length) addFiles(await window.agentx.readChatFiles(paths))
  }

  // File clicked in the sidebar tree — append its path to the prompt.
  useEffect(() => {
    if (!insert) return
    setText((t) => (t ? `${t.trimEnd()} ${insert.text} ` : `${insert.text} `))
    taRef.current?.focus()
  }, [insert])

  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 220) + 'px'
  }, [text])

  function submit() {
    const t = text.trim()
    if (running) return
    if (isChat) {
      if (!t && !attachments.length) return
      setText('')
      const atts = attachments
      setAttachments([])
      onSend(t, { mode: 'chat', ...(atts.length ? { attachments: atts } : {}) })
      return
    }
    if (!t && !attachments.length) return
    setText('')
    const atts = attachments
    setAttachments([])
    onSend(t, {
      ...(team && settings.teamEnabled !== false ? { team: true } : {}),
      ...(atts.length ? { attachments: atts } : {}),
    })
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  function changeProvider(provider) {
    const defaults = {
      ollama: settings.ollama.model,
      'openai-compat': settings.openaiCompat.model,
      anthropic: settings.anthropic.model,
    }
    onUpdateSession({ provider, model: defaults[provider] || '' })
  }

  return (
    <div className="composer">
      <div
        className={`composer-box ${dragOver ? 'drag-over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        {attachments.length > 0 && (
          <div className="att-row composer-atts">
            {attachments.map((a, i) => (
              <span key={a.id || i} className={`att-chip ${a.error ? 'error' : ''}`} title={a.error || a.name}>
                {a.name} <em>{fmtSize(a.size)}</em>
                {a.truncated && <em className="att-flag">truncated</em>}
                {a.error && <em className="att-flag bad">{a.error}</em>}
                <button className="att-remove" title="Remove"
                  onClick={() => setAttachments((prev) => prev.filter((_, j) => j !== i))}>
                  <XIcon size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={taRef}
          value={text}
          rows={1}
          placeholder={isChat
            ? 'Chat — ask anything, attach files with the clip or drag & drop…'
            : 'Message the agent — attach files with the clip or drag & drop…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="composer-bar">
          <select
            className="pill"
            value={session.provider}
            title="Provider"
            onChange={(e) => changeProvider(e.target.value)}
          >
            {Object.entries(PROVIDER_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <div className="model-wrap">
            <button
              className={`pill model-btn ${modelMenu ? 'open' : ''}`}
              title={session.model ? `Model: ${session.model}` : 'Choose model — pick a suggested one or type any name'}
              onClick={() => setModelMenu(!modelMenu)}
            >
              <span className="model-btn-label">{session.model || 'choose model…'}</span>
              <ChevronIcon size={11} open={modelMenu} />
            </button>
            {modelMenu && (
              <ModelMenu
                session={session}
                settings={settings}
                models={ollamaModels}
                compatModels={compatModels}
                onPick={(m) => { onUpdateSession({ model: m }); setModelMenu(false) }}
                onClose={() => setModelMenu(false)}
                onRefresh={onRefreshModels}
                onRefreshCompat={onRefreshCompat}
              />
            )}
          </div>
          <button className="pill att-btn" title="Attach files (text, code, PDF, DOCX)" onClick={pickFiles}>
            <PaperclipIcon size={13} /> Attach
          </button>
          {!isChat && settings.teamEnabled !== false && (
            <button
              className={`pill team-toggle ${team ? 'on' : ''}`}
              title={`Agent Team: ${settings.teamSize || 4} agents investigate your next message from different angles (read-only), then a team lead synthesizes one answer. Uses ~${settings.teamSize || 4}× more tokens. Size: Settings → Behavior.`}
              onClick={() => setTeam(!team)}
            >
              <UsersIcon size={13} /> Team{team ? ` ×${Math.min(Math.max(settings.teamSize || 4, 2), 10)}` : ''}
            </button>
          )}
          <div className="spacer" />
          {running ? (
            <button className="send-btn stop" title="Stop" onClick={onStop}><StopIcon size={16} /></button>
          ) : (
            <button className="send-btn" title="Send" disabled={!text.trim() && !attachments.length} onClick={submit}><SendIcon size={15} /></button>
          )}
        </div>
      </div>
    </div>
  )
}
