import { useEffect, useState } from 'react'
import { XIcon, DownloadIcon } from './Icons.jsx'
import { Skeleton } from './Skeleton.jsx'

// Placeholder rows in the real table grid, so results don't shift the layout on arrival.
const ScanSkeleton = ({ rows = 5 }) =>
  Array.from({ length: rows }, (_, i) => (
    <div key={i} className="scan-row">
      <Skeleton w={`${58 + ((i * 17) % 36)}%`} h={10} />
      <Skeleton w={36} h={10} />
      <Skeleton w={42} h={10} />
      <Skeleton w={54} h={10} />
      <Skeleton w={`${52 + ((i * 23) % 40)}%`} h={10} />
    </div>
  ))

const PRESETS = [
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', hint: 'Hundreds of open + frontier models, some free. Model e.g. deepseek/deepseek-chat-v3',
    models: ['deepseek/deepseek-chat-v3', 'google/gemini-2.5-pro-preview', 'anthropic/claude-sonnet-4', 'meta-llama/llama-4-maverick', 'qwen/qwen3-235b-a22b'] },
  { label: 'NVIDIA NIM', url: 'https://integrate.api.nvidia.com/v1', hint: 'Free API key at build.nvidia.com. Nemotron e.g. nvidia/llama-3.3-nemotron-super-49b-v1.5',
    models: ['nvidia/llama-3.3-nemotron-super-49b-v1.5', 'nvidia/llama-3.1-nemotron-ultra-253b-v1', 'deepseek/deepseek-r1', 'meta/llama-3.3-70b-instruct'] },
  { label: 'Groq', url: 'https://api.groq.com/openai/v1', hint: 'Very fast open models. Model e.g. llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'gemma2-9b-it', 'mixtral-8x7b-32768'] },
  { label: 'LM Studio (local)', url: 'http://localhost:1234/v1', hint: 'Local server — no key needed. Use the model id shown in LM Studio.',
    models: [] },
  { label: 'OpenAI', url: 'https://api.openai.com/v1', hint: 'Model e.g. gpt-4.1',
    models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4.1-nano', 'o4-mini', 'gpt-4o'] },
]

const ANTHROPIC_MODELS = [
  'claude-sonnet-5',
  'claude-opus-4-8',
  'claude-haiku-4-5-20251001',
]

export default function SettingsModal({ settings, ollamaModels, ollamaError, compatModels, onRefreshModels, onSave, onClose }) {
  const [tab, setTab] = useState('providers')
  const [s, setS] = useState(() => structuredClone(settings))
  const [pullName, setPullName] = useState('')
  const [pull, setPull] = useState(null) // { name, status, completed, total, error, done }
  const [pullConfirm, setPullConfirm] = useState(null) // { name, path }
  const [scan, setScan] = useState(null) // { running, progress, results, error, cancelled }
  const [copiedPath, setCopiedPath] = useState(null)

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
    const offScan = window.agentx.onModelScanProgress((p) => setScan((prev) => prev?.running ? { ...prev, progress: p } : prev))
    return () => { off(); offScan() }
  }, [])

  async function runScan(deep) {
    setScan({ running: deep ? 'deep' : 'quick', results: null })
    const r = deep ? await window.agentx.deepScanLocalModels() : await window.agentx.scanLocalModels()
    setScan({ results: r.results || [], error: r.error, cancelled: r.cancelled })
  }

  async function copyPath(p) {
    try { await navigator.clipboard.writeText(p) } catch {}
    setCopiedPath(p)
    setTimeout(() => setCopiedPath(null), 1500)
  }

  // Step 1: ask for confirmation, showing where the model will be stored on disk.
  async function requestPull() {
    const name = pullName.trim()
    if (!name) return
    const path = await window.agentx.getOllamaModelsPath()
    setPullConfirm({ name, path })
  }

  // Step 2: user said yes — actually download.
  async function startPull(name) {
    setPullConfirm(null)
    setPull({ name, status: 'starting…' })
    const r = await window.agentx.pullOllamaModel(name)
    if (r?.error) setPull({ name, error: r.error })
    else {
      setPull({ name, done: true })
      onRefreshModels()
    }
  }

  // OpenAI-compatible profiles: all fields edit the ACTIVE profile.
  const profiles = s.compatProfiles || []
  const activeProfile = profiles.find((p) => p.id === s.activeCompatProfile) || profiles[0]
  const setProfile = (field, value) => setS((prev) => ({
    ...prev,
    compatProfiles: prev.compatProfiles.map((p) => p.id === activeProfile.id ? { ...p, [field]: value } : p),
  }))
  const addProfile = () => setS((prev) => {
    const id = crypto.randomUUID()
    return {
      ...prev,
      compatProfiles: [...prev.compatProfiles, { id, name: 'New profile', baseUrl: 'https://openrouter.ai/api/v1', apiKey: '', model: '' }],
      activeCompatProfile: id,
    }
  })
  const deleteProfile = () => setS((prev) => {
    if (prev.compatProfiles.length <= 1) return prev
    const rest = prev.compatProfiles.filter((p) => p.id !== activeProfile.id)
    return { ...prev, compatProfiles: rest, activeCompatProfile: rest[0].id }
  })

  const preset = PRESETS.find((p) => p.url === activeProfile?.baseUrl)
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
          <button className={tab === 'local' ? 'active' : ''} onClick={() => setTab('local')}>Local models</button>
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
                      onKeyDown={(e) => e.key === 'Enter' && requestPull()} />
                    <button className="btn subtle" onClick={requestPull}><DownloadIcon size={14} /> Pull</button>
                  </div>
                  {pullConfirm && (
                    <div className="pull-confirm">
                      <div className="pull-confirm-q">
                        Download <b>{pullConfirm.name}</b> to this computer?
                      </div>
                      <div className="pull-confirm-path">
                        It will be stored in <code>{pullConfirm.path}</code>
                      </div>
                      <div className="pull-confirm-note">
                        Models are often several GB and stay on disk until you remove them
                        (<code>ollama rm {pullConfirm.name}</code>).
                      </div>
                      <div className="pull-confirm-actions">
                        <button className="btn ghost" onClick={() => setPullConfirm(null)}>No, cancel</button>
                        <button className="btn primary" onClick={() => startPull(pullConfirm.name)}>
                          <DownloadIcon size={14} /> Yes, download
                        </button>
                      </div>
                    </div>
                  )}
                  {pull && (
                    <div className="pull-progress">
                      {pull.error ? <span className="bad">{pull.error}</span>
                        : pull.done ? <span className="good">{pull.name} pulled</span>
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
                <div className="field-row">
                  <label>Profile
                    <select value={activeProfile?.id}
                      onChange={(e) => set('activeCompatProfile', e.target.value)}>
                      {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <label>Profile name
                    <input value={activeProfile?.name || ''} onChange={(e) => setProfile('name', e.target.value)} />
                  </label>
                  <button className="btn subtle" style={{ alignSelf: 'flex-end' }} onClick={addProfile}>＋ New</button>
                  <button className="btn ghost" style={{ alignSelf: 'flex-end' }} onClick={deleteProfile}
                    disabled={profiles.length <= 1} title={profiles.length <= 1 ? 'At least one profile is required' : 'Delete this profile'}>
                    Delete
                  </button>
                </div>
                <div className="prov-hint">
                  Keep separate profiles for NVIDIA NIM, OpenRouter, Groq, LM Studio… and switch
                  without retyping keys. The selected profile is what the app uses.
                </div>
                <label>Preset
                  <select value={preset ? preset.url : 'custom'}
                    onChange={(e) => { if (e.target.value !== 'custom') setProfile('baseUrl', e.target.value) }}>
                    {PRESETS.map((p) => <option key={p.url} value={p.url}>{p.label}</option>)}
                    <option value="custom">Custom…</option>
                  </select>
                </label>
                <label>Base URL<input value={activeProfile?.baseUrl || ''} onChange={(e) => setProfile('baseUrl', e.target.value)} /></label>
                <div className="field-row">
                  <label>API key<input type="password" value={activeProfile?.apiKey || ''} placeholder="sk-…"
                    onChange={(e) => setProfile('apiKey', e.target.value)} /></label>
                  <label>Default model
                    <input list="settings-compat-models" value={activeProfile?.model || ''} placeholder="model id…"
                      onChange={(e) => setProfile('model', e.target.value)} />
                    <datalist id="settings-compat-models">
                      {[...new Set([...(compatModels || []).map((m) => m.name), ...(preset?.models || [])])]
                        .map((m) => <option key={m} value={m} />)}
                    </datalist>
                  </label>
                </div>
                {preset && <div className="prov-hint">{preset.hint}</div>}
              </section>

              <section className="prov-card">
                <div className="prov-head"><h3>Anthropic <span className="prov-tag">cloud</span></h3></div>
                <div className="field-row">
                  <label>API key<input type="password" value={s.anthropic.apiKey} placeholder="sk-ant-…"
                    onChange={(e) => set('anthropic.apiKey', e.target.value)} /></label>
                  <label>Default model
                    <input list="settings-anthropic-models" value={s.anthropic.model} placeholder="claude-sonnet-5"
                      onChange={(e) => set('anthropic.model', e.target.value)} />
                    <datalist id="settings-anthropic-models">
                      {ANTHROPIC_MODELS.map((m) => <option key={m} value={m} />)}
                    </datalist>
                  </label>
                </div>
              </section>
            </>
          )}

          {tab === 'local' && (
            <section className="prov-card">
              <h3>Models on this computer</h3>
              <div className="prov-hint">
                <b>Quick scan</b> checks the usual homes — Ollama's store (even with Ollama stopped),
                LM Studio, GPT4All, the Hugging Face cache. <b>Deep scan</b> walks all drives for
                loose <code>.gguf</code>/<code>.safetensors</code> files over 50 MB; it takes a few
                minutes and can be cancelled.
              </div>
              <div className="field-row">
                <button className="btn subtle" disabled={!!scan?.running} onClick={() => runScan(false)}>
                  Quick scan
                </button>
                <button className="btn subtle" disabled={!!scan?.running} onClick={() => runScan(true)}>
                  Deep scan (all drives)
                </button>
                {scan?.running === 'deep' && (
                  <button className="btn ghost" onClick={() => window.agentx.cancelModelScan()}>Cancel</button>
                )}
              </div>

              {scan?.running && (
                <>
                  <div className="scan-status">
                    {scan.running === 'deep'
                      ? scan.progress
                        ? `${scan.progress.dirs.toLocaleString()} folders checked · ${scan.progress.found} found`
                        : 'Starting drive scan'
                      : 'Checking known model folders'}
                  </div>
                  <div className="scan-table"><ScanSkeleton /></div>
                </>
              )}
              {scan?.error && <span className="bad">{scan.error}</span>}
              {scan?.cancelled && <span className="prov-hint">Scan cancelled.</span>}

              {scan?.results && (
                <>
                  <div className="prov-hint">
                    <b>{scan.results.length}</b> model(s), {(scan.results.reduce((n, r) => n + r.size, 0) / 1e9).toFixed(1)} GB total.
                    Click a path to copy it.
                  </div>
                  <div className="scan-table">
                    {scan.results.slice(0, 500).map((r, i) => (
                      <div key={i} className="scan-row">
                        <span className="scan-name" title={r.name}>{r.name}</span>
                        <span className="scan-fmt">{r.format}</span>
                        <span className="scan-size">{(r.size / 1e9).toFixed(2)} GB</span>
                        <span className="scan-src">{r.source}</span>
                        <button className="scan-path" title={`Click to copy:\n${r.path}`} onClick={() => copyPath(r.path)}>
                          {copiedPath === r.path ? 'Copied' : r.path}
                        </button>
                        {r.source === 'Ollama' && !r.name.endsWith(':cloud') && (
                          <button className="btn subtle scan-use" title="Use as the default Ollama model"
                            onClick={() => set('ollama.model', r.name)}>
                            {s.ollama.model === r.name ? 'Default' : 'Set default'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {scan.results.some((r) => r.source !== 'Ollama') && (
                    <div className="prov-hint">
                      Using non-Ollama models: <code>.gguf</code> files can be served by LM Studio
                      (add it as an OpenAI-compatible profile) or imported into Ollama with
                      <code>ollama create</code>. Hugging Face cache entries need a
                      transformers-based runtime.
                    </div>
                  )}
                </>
              )}
            </section>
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
              <h3 style={{ marginTop: 18 }}>Commands</h3>
              <label>Command timeout (seconds)
                <input type="number" min="5" max="3600" value={s.commandTimeoutSec ?? 120}
                  onChange={(e) => set('commandTimeoutSec', Math.min(Math.max(Number(e.target.value) || 120, 5), 3600))} />
              </label>
              <div className="prov-hint">
                How long <code>run_command</code> may run before it is killed. Raise it for slow
                builds or test suites. The agent runs commands through PowerShell on Windows and
                your login shell on macOS/Linux; the exact shell is named in each approval prompt.
              </div>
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
