import { useEffect, useState } from 'react'
import { PlusIcon, GearIcon, FolderIcon, FileIcon, ChevronIcon, TrashIcon } from './Icons.jsx'

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

const joinPath = (dir, name) => (dir.endsWith('\\') || dir.endsWith('/') ? dir + name : `${dir}\\${name}`)

function FileTree({ cwd, onInsertPath }) {
  const [tree, setTree] = useState({})
  const [expanded, setExpanded] = useState({})

  useEffect(() => {
    setTree({})
    setExpanded({})
    if (cwd) load(cwd)
  }, [cwd])

  async function load(dir) {
    const entries = await window.agentx.listDir(dir)
    if (Array.isArray(entries)) setTree((t) => ({ ...t, [dir]: entries }))
  }

  function toggle(dir) {
    setExpanded((e) => ({ ...e, [dir]: !e[dir] }))
    if (!tree[dir]) load(dir)
  }

  const renderDir = (dir, depth) =>
    (tree[dir] || []).slice(0, 200).map((e) => {
      const full = joinPath(dir, e.name)
      const pad = { paddingLeft: 10 + depth * 14 }
      if (e.dir) {
        return (
          <div key={full}>
            <button className="tree-row" style={pad} onClick={() => toggle(full)}>
              <ChevronIcon size={12} open={!!expanded[full]} />
              <FolderIcon size={13} className="tree-folder" />
              <span>{e.name}</span>
            </button>
            {expanded[full] && renderDir(full, depth + 1)}
          </div>
        )
      }
      const rel = full.startsWith(cwd) ? full.slice(cwd.length).replace(/^[\\/]/, '') : full
      return (
        <button key={full} className="tree-row file" style={pad} title={`Insert ${rel} into the prompt`}
          onClick={() => onInsertPath(rel)}>
          <span className="tree-spacer" />
          <FileIcon size={13} className="tree-file" />
          <span>{e.name}</span>
        </button>
      )
    })

  if (!cwd) return null
  return <div className="file-tree">{renderDir(cwd, 0)}</div>
}

export default function Sidebar({
  sessions, activeId, cwd,
  onSelect, onNew, onDelete, onOpenSettings, onInsertPath, permissionMode,
}) {
  const modeLabel = { 'ask-edits': 'Ask before edits & commands', 'ask-commands': 'Ask before commands', auto: 'Auto-approve (YOLO)' }[permissionMode] || ''
  return (
    <aside className="sidebar">
      <div className="side-section">
        <div className="side-head">
          <span>Sessions</span>
          <button className="icon-btn" title="New session" onClick={onNew}><PlusIcon size={14} /></button>
        </div>
        <div className="session-list">
          {sessions.length === 0 && <div className="side-empty">No sessions yet</div>}
          {sessions.map((s) => (
            <div key={s.id} className={`session-row ${s.id === activeId ? 'active' : ''}`} onClick={() => onSelect(s.id)}>
              <div className="session-title">{s.title}</div>
              <div className="session-meta">
                <span>{timeAgo(s.updatedAt)}</span>
                <button className="icon-btn danger" title="Delete session"
                  onClick={(e) => { e.stopPropagation(); onDelete(s.id) }}>
                  <TrashIcon size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {cwd && (
        <div className="side-section grow">
          <div className="side-head"><span>Files</span></div>
          <FileTree cwd={cwd} onInsertPath={onInsertPath} />
        </div>
      )}

      <div className="side-footer">
        <button className="side-settings" onClick={onOpenSettings}>
          <GearIcon size={15} />
          <div>
            <div>Settings</div>
            <div className="side-mode">{modeLabel}</div>
          </div>
        </button>
      </div>
    </aside>
  )
}
