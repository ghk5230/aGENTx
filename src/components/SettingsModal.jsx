import { useEffect, useState } from 'react'
import { XIcon, DownloadIcon } from './Icons.jsx'

const PRESETS = [
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', hint: 'Hundreds of open + frontier models, some free. Model e.g. deepseek/deepseek-chat-v3' },
  { label: 'NVIDIA NIM', url: 'https://integrate.api.nvidia.com/v1', hint: 'Free API key at build.nvidia.com. Nemotron e.g. nvidia/llama-3.3-nemotron-super-49b-v1.5' },
  { label: 'Groq', url: 'https://api.groq.com/openai/v1', hint: 'Very fast open models. Model e.g. llama-3.3-70b-versatile' },
  { label: 'LM Studio (local)', url: 'http://localhost:1234/v1', hint: 'Local server — no key needed. Use the model id shown in LM Studio.' },
  { label: 'OpenAI', url: 'https://api.openai.com/v1', hint: 'Model e.g. gpt-4.1' },
]

export default function SettingsModal({ settings, ollamaModels, ollamaError, onRefreshModels, onSave, onClose }) {
  const [tab, setTab] = useState('providers')
  const [s, setS] = useState(() => structuredClone(settings))
  const [pullName, setPullName] = useState('')
  const [pull, setPull] = useState(null) // { name, status, completed, total, error, done }

  const set = (path, value) => {
    setS((prev) => {
      const next = structuredClone(prev)
      const keys = path.split('.')
      let o = next
      while (keys.length > 1) o = o[keys.shift()]
      o[keys[0]] = value
      return next
    })
  }

  useEffect(() => {
    const off = window.agentx.onPullProgress((p) => setPull((prev) => ({ ...prev, ...p })))
    return off
  }, [])

  async function startPull() {
    const name = pullName.trim()
    if (!name) return
    setPull({ name, status: 'starting…' })
    const r = await window.agentx.pullOllamaModel(name)
    if (r?.error) setPull({ name, error: r.error })
    else {
      setPull({ name, done: true })
      onRefreshModels()
    }
  }

  const preset = PRESETS.find((p) => p.url === s.openaiCompat.baseUrl)
  const pct = pull?.total ? Math.round((pull.completed / pull.total) * 100) : null

  return (
    <div className="overlay">
      <div className="modal settings">
        <div className="modal-title">
          Settings
          <button className="icon-btn" onClick={onClose}><XIcon size={16} /></button>
        </div>
        <div className="tabs">
          <button className={tab === 'providers' ? 'active' : ''} onClick={() => setTab('providers')}>Providers</button>
          <button className={tab === 'behavior' ? 'active' : ''} onClick={() => setTab('behavior')}>Behavior</button>
        </div>

        <div className="modal-body settings-body">
          {tab === 'providers' && (
            <>
              <section className="prov-card">
                <div className="prov-head">
                  <h3>Ollama <span className="prov-tag local">local</span></h3>
                  <span className={`prov-status ${ollamaError ? 'bad' : 'good'}`}>
                    {ollamaError ? 'not reachable' : `${ollamaModels.length} models installed`}
                  </span>
                </div>
                <label>Host<input value={s.ollama.host} onChange={(e) => set('ollama.host', e.target.value)} /></label>
                <div className="field-row">
                  <label>Default model
                    <input list="settings-ollama-models" value={s.ollama.model} placeholder="e.g. qwen2.5-coder:14b"
                      onChange={(e) => set('ollama.model', e.target.value)} />
                    <datalist id="settings-ollama-models">
                      {ollamaModels.map((m) => <option key={m.name} value={m.name} />)}
                    </datalist>
                  </label>
                  <label>Context length
                    <input type="number" value={s.ollama.numCtx} onChange={(e) => set('ollama.numCtx', Number(e.target.value) || 16384)} />
                  </label>
                </div>
                <div className="pull-box">
                  <div className="pull-note">
                    Pull <b>any</b> model from the Ollama registry by name — you are not limited to the installed list.
                    Browse names at ollama.com/library (e.g. <code>qwen2.5-coder:14b</code>, <code>nemotron:latest</code>).
                  </div>
                  <div className="field-row">
                    <input placeholder="model name to pull…" value={pullName} onChange={(e) => setPullName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && startPull()} />
                    <button className="btn subtle" onClick={startPull}><DownloadIcon size={14} /> Pull</button>
                  </div>
                  {pull && (
                    <div className="pull-progress">
                      {pull.error ? <span className="bad">✗ {pull.error}</span>
                        : pull.done ? <span className="good">✓ {pull.name} pulled successfully</span>
                        : <>
                            <span>{pull.status}{pct != null ? ` — ${pct}%` : ''}</span>
                            {pct != null && <div className="bar"><div style={{ width: `${pct}%` }} /></div>}
                          </>}
                    </div>
                  )}
                </div>
              </section>

              <section className="prov-card">
                <div className="prov-head"><h3>OpenAI-compatible <span className="prov-tag">cloud / local</span></h3></div>
                <label>Preset
                  <select value={preset ? preset.url : 'custom'}
                    onChange={(e) => { if (e.target.value !== 'custom') set('openaiCompat.baseUrl', e.target.value) }}>
                    {PRESETS.map((p) => <option key={p.url} value={p.url}>{p.label}</option>)}
                    <option value="custom">Custom…</option>
                  </select>
                </label>
                <label>Base URL<input value={s.openaiCompat.baseUrl} onChange={(e) => set('openaiCompat.baseUrl', e.target.value)} /></label>
                <div className="field-row">
                  <label>API key<input type="password" value={s.openaiCompat.apiKey} placeholder="sk-…"
                    onChange={(e) => set('openaiCompat.apiKey', e.target.value)} /></label>
                  <label>Default model<input value={s.openaiCompat.model} placeholder="model id…"
                    onChange={(e) => set('openaiCompat.model', e.target.value)} /></label>
                </div>
                {preset && <div className="prov-hint">{preset.hint}</div>}
              </section>

              <section className="prov-card">
                <div className="prov-head"><h3>Anthropic <span className="prov-tag">cloud</span></h3></div>
                <div className="field-row">
                  <label>API key<input type="password" value={s.anthropic.apiKey} placeholder="sk-ant-…"
                    onChange={(e) => set('anthropic.apiKey', e.target.value)} /></label>
                  <label>Default model<input value={s.anthropic.model} placeholder="claude-sonnet-5"
                    onChange={(e) => set('anthropic.model', e.target.value)} /></label>
                </div>
              </section>
            </>
          )}

          {tab === 'behavior' && (
            <section className="prov-card">
              <h3>Permissions</h3>
              {[
                ['ask-edits', 'Ask before file edits and commands', 'Safest — every write, edit and command needs your approval.'],
                ['ask-commands', 'Ask only before commands', 'File edits are applied automatically; shell commands still need approval.'],
                ['auto', 'Auto-approve everything (YOLO)', 'The agent acts without asking. Use only in folders you can afford to break.'],
              ].map(([v, label, desc]) => (
                <label key={v} className="radio-row">
                  <input type="radio" name="perm" checked={s.permissionMode === v} onChange={() => set('permissionMode', v)} />
                  <div><div>{label}</div><div className="radio-desc">{desc}</div></div>
                </label>
              ))}
              <h3 style={{ marginTop: 18 }}>Default provider for new sessions</h3>
              <select value={s.defaultProvider} onChange={(e) => set('defaultProvider', e.target.value)}>
                <option value="ollama">Ollama</option>
                <option value="openai-compat">OpenAI-compatible</option>
                <option value="anthropic">Anthropic</option>
              </select>
              <h3 style={{ marginTop: 18 }}>Agent Team</h3>
              <label className="radio-row">
                <input type="checkbox" checked={s.teamEnabled !== false}
                  onChange={(e) => set('teamEnabled', e.target.checked)} />
                <div>
                  <div>Enable Agent Team</div>
                  <div className="radio-desc">Shows the Team toggle in the composer. Turn off to hide the feature entirely.</div>
                </div>
              </label>
              {s.teamEnabled !== false && (
                <>
                  <label>Team size (2–10 agents)
                    <input type="number" min="2" max="10" value={s.teamSize ?? 4}
                      onChange={(e) => set('teamSize', Math.min(Math.max(Number(e.target.value) || 4, 2), 10))} />
                  </label>
                  <div className="prov-hint">
                    Used when the <b>Team</b> toggle is on in the composer. Each agent takes a different
                    role (Architect, Bug Hunter, Security Auditor…) and investigates with read-only tools,
                    then a team lead merges the reports. Note: a team turn uses roughly team-size × the
                    tokens of a normal turn, and on local models it takes proportionally longer.
                  </div>
                </>
              )}
            </section>
          )}
        </div>

        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={() => onSave(s)}>Save</button>
        </div>
      </div>
    </div>
  )
}
