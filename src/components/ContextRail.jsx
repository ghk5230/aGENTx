import { useMemo, useState } from 'react'
import { XIcon, ClockIcon, ListIcon, DiffIcon } from './Icons.jsx'

// Right-hand context rail. Changes and Timeline read the session's checkpoint
// records (the same data that powers undo). Todo is an empty shell until the
// todo_write tool lands — see docs/UPGRADE_PLAN.md milestone 1.4.

const PANELS = [
  { id: 'changes', label: 'Changes', Icon: DiffIcon },
  { id: 'todo', label: 'Todo', Icon: ListIcon },
  { id: 'timeline', label: 'Timeline', Icon: ClockIcon },
]

const relPath = (p, cwd) => {
  if (!p) return ''
  if (cwd && p.toLowerCase().startsWith(cwd.toLowerCase())) {
    return p.slice(cwd.length).replace(/^[\\/]/, '')
  }
  return p
}

const clockTime = (ts) =>
  new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

// One row per file, newest touch first. A file counts as created when its FIRST
// snapshot had no previous content.
function changedFiles(checkpoints) {
  const byPath = new Map()
  for (const c of checkpoints || []) {
    if (!byPath.has(c.path)) byPath.set(c.path, { path: c.path, created: c.prev === null, edits: 0, ts: c.ts })
    const entry = byPath.get(c.path)
    entry.edits += 1
    entry.ts = Math.max(entry.ts, c.ts)
  }
  return [...byPath.values()].sort((a, b) => b.ts - a.ts)
}

// Checkpoints grouped into the turn that produced them, newest turn first.
function turnGroups(checkpoints) {
  const byTurn = new Map()
  for (const c of checkpoints || []) {
    if (!byTurn.has(c.turn)) byTurn.set(c.turn, { turn: c.turn, ts: c.ts, files: new Set() })
    const t = byTurn.get(c.turn)
    t.files.add(c.path)
    t.ts = Math.min(t.ts, c.ts)
  }
  return [...byTurn.values()].sort((a, b) => b.turn - a.turn)
}

export default function ContextRail({ session, canUndo, onUndo, onClose }) {
  const [panel, setPanel] = useState('changes')
  const checkpoints = session?.checkpoints || []
  const files = useMemo(() => changedFiles(checkpoints), [checkpoints])
  const turns = useMemo(() => turnGroups(checkpoints), [checkpoints])

  return (
    <aside className="rail">
      <div className="rail-head">
        <div className="rail-tabs" role="tablist">
          {PANELS.map(({ id, label, Icon }) => (
            <button key={id} className={`rail-tab ${panel === id ? 'active' : ''}`}
              onClick={() => setPanel(id)} title={label}>
              <Icon size={13} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <button className="icon-btn" title="Hide panel" onClick={onClose}><XIcon size={13} /></button>
      </div>

      <div className="rail-body">
        {panel === 'changes' && (
          files.length === 0 ? (
            <div className="rail-empty">
              Files the agent creates or edits in this session are listed here, newest first.
            </div>
          ) : (
            <>
              <div className="rail-note">
                {files.length} file{files.length === 1 ? '' : 's'} touched this session
              </div>
              {files.map((f) => (
                <div key={f.path} className="rail-file" title={f.path}>
                  <span className={`rail-badge ${f.created ? 'new' : ''}`}>{f.created ? 'new' : 'mod'}</span>
                  <span className="rail-file-path">{relPath(f.path, session?.cwd)}</span>
                  {f.edits > 1 && <span className="rail-file-count">{f.edits}</span>}
                </div>
              ))}
            </>
          )
        )}

        {panel === 'todo' && (
          <div className="rail-empty">
            Task lists for multi-step work will appear here. The agent cannot maintain one
            yet — see milestone 1.4 in the upgrade plan.
          </div>
        )}

        {panel === 'timeline' && (
          turns.length === 0 ? (
            <div className="rail-empty">
              Each turn that edits files is recorded here, so you can see what changed and
              step back.
            </div>
          ) : (
            <>
              <div className="rail-note">
                {turns.length} turn{turns.length === 1 ? '' : 's'} with file edits · only the
                newest can be restored today
              </div>
              {turns.map((t, i) => (
                <div key={t.turn} className="rail-turn">
                  <div className="rail-turn-head">
                    <span className="rail-turn-time">{clockTime(t.ts)}</span>
                    <span className="rail-turn-files">{t.files.size} file{t.files.size === 1 ? '' : 's'}</span>
                    {i === 0 && (
                      <button className="btn subtle rail-restore" disabled={!canUndo} onClick={onUndo}
                        title="Restore every file this turn's edits touched to its previous content">
                        Restore
                      </button>
                    )}
                  </div>
                  <div className="rail-turn-list">
                    {[...t.files].slice(0, 4).map((p) => (
                      <div key={p} className="rail-turn-file" title={p}>{relPath(p, session?.cwd)}</div>
                    ))}
                    {t.files.size > 4 && <div className="rail-turn-file more">+{t.files.size - 4} more</div>}
                  </div>
                </div>
              ))}
            </>
          )
        )}
      </div>
    </aside>
  )
}
