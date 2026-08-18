import { useMemo, useState } from 'react'
import { XIcon, ClockIcon, ListIcon, DiffIcon } from './Icons.jsx'

// PROTOTYPE (branch prototype/three-pane). Changes and Timeline read the session's
// real checkpoint data; Todo is a layout stub until milestone 1.4 lands a backend.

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

// Shown only when the session has no checkpoints yet, so the layout can be judged
// before running a turn. Always rendered behind an explicit "sample" note.
const SAMPLE_FILES = [
  { path: 'electron/agent/shell.js', created: true, edits: 1, ts: 0 },
  { path: 'electron/agent/tools.js', created: false, edits: 4, ts: 0 },
  { path: 'electron/store-normalize.js', created: false, edits: 2, ts: 0 },
  { path: 'src/components/SettingsModal.jsx', created: false, edits: 1, ts: 0 },
  { path: 'tests/shell.test.js', created: true, edits: 1, ts: 0 },
]

const SAMPLE_TURNS = [
  { turn: 3, ts: Date.now() - 4 * 60_000, files: new Set(['electron/agent/tools.js', 'tests/shell.test.js']) },
  { turn: 2, ts: Date.now() - 21 * 60_000, files: new Set(['electron/agent/shell.js', 'electron/agent/tools.js', 'electron/store-normalize.js']) },
  { turn: 1, ts: Date.now() - 38 * 60_000, files: new Set(['src/components/SettingsModal.jsx']) },
]

const TODO_SAMPLE = [
  { text: 'Read the provider modules', status: 'done' },
  { text: 'Add streaming guard to util.js', status: 'done' },
  { text: 'Wire the retry path through loop.js', status: 'in_progress' },
  { text: 'Cover the stall case in tests', status: 'pending' },
  { text: 'Update CLAUDE.md and DOCUMENTATION.md', status: 'pending' },
]

export default function ContextRail({ session, canUndo, onUndo, onClose }) {
  const [panel, setPanel] = useState('changes')
  const checkpoints = session?.checkpoints || []
  const isSample = checkpoints.length === 0
  const files = useMemo(
    () => (isSample ? SAMPLE_FILES : changedFiles(checkpoints)),
    [checkpoints, isSample],
  )
  const turns = useMemo(
    () => (isSample ? SAMPLE_TURNS : turnGroups(checkpoints)),
    [checkpoints, isSample],
  )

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
            <div className="rail-empty">No files changed in this session yet.</div>
          ) : (
            <>
              <div className={`rail-note ${isSample ? 'stub' : ''}`}>
                {isSample
                  ? 'Sample data — this session has no edits yet. Real edits replace it automatically.'
                  : `${files.length} file${files.length === 1 ? '' : 's'} touched this session`}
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
          <>
            <div className="rail-note stub">Layout stub — the todo_write tool lands in milestone 1.4.</div>
            {TODO_SAMPLE.map((t, i) => (
              <div key={i} className={`rail-todo ${t.status}`}>
                <span className="rail-check" />
                <span>{t.text}</span>
              </div>
            ))}
          </>
        )}

        {panel === 'timeline' && (
          turns.length === 0 ? (
            <div className="rail-empty">Turns that edit files will appear here.</div>
          ) : (
            <>
              <div className={`rail-note ${isSample ? 'stub' : ''}`}>
                {isSample
                  ? 'Sample data — restoring a turn other than the newest arrives in milestone 1.5.'
                  : `${turns.length} turn${turns.length === 1 ? '' : 's'} with file edits · restoring a turn other than the newest arrives in milestone 1.5.`}
              </div>
              {turns.map((t, i) => (
                <div key={t.turn} className="rail-turn">
                  <div className="rail-turn-head">
                    <span className="rail-turn-time">{clockTime(t.ts)}</span>
                    <span className="rail-turn-files">{t.files.size} file{t.files.size === 1 ? '' : 's'}</span>
                    {i === 0 && (
                      <button className="btn subtle rail-restore" disabled={!canUndo} onClick={onUndo}>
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
