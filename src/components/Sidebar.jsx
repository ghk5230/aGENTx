import { useEffect, useMemo, useState } from 'react'
import { PlusIcon, GearIcon, FolderIcon, FileIcon, ChevronIcon, TrashIcon } from './Icons.jsx'
import { Skeleton } from './Skeleton.jsx'
import { groupSessions, filterSessions, folderName } from '../lib/sessions.js'

// Below this the list is short enough to scan; a filter box would just be chrome.
const FILTER_THRESHOLD = 6

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

const joinPath = (dir, name) => (dir.endsWith('\\') || dir.endsWith('/') ? dir + name : `${dir}\\${name}`)

// Staggered widths so a skeleton block reads as a file list, not a bar chart.
const TreeSkeleton = ({ depth, rows = 4 }) =>
  Array.from({ length: rows }, (_, i) => (
    <div key={i} className="tree-row tree-skel skel-row" style={{ paddingLeft: 10 + depth * 14 }}>
      <Skeleton w={13} h={13} radius={3} />
      <Skeleton w={`${45 + ((i * 23) % 35)}%`} h={9} />
    </div>
  ))

function FileTree({ cwd, onInsertPath }) {
  const [tree, setTree] = useState({})
  const [expanded, setExpanded] = useState({})
  const [loading, setLoading] = useState({})

  useEffect(() => {
    setTree({})
    setExpanded({})
    setLoading({})
    if (cwd) load(cwd)
  }, [cwd])

  async function load(dir) {
    setLoading((l) => ({ ...l, [dir]: true }))
    const entries = await window.agentx.listDir(dir)
    if (Array.isArray(entries)) setTree((t) => ({ ...t, [dir]: entries }))
    setLoading((l) => ({ ...l, [dir]: false }))
  }

  // Skeleton only on the first read of a directory; cached dirs re-render instantly.
  const renderChildren = (dir, depth) =>
    !tree[dir] && loading[dir] ? <TreeSkeleton depth={depth} /> : renderDir(dir, depth)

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
            {expanded[full] && renderChildren(full, depth + 1)}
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
  return <div className="file-tree">{renderChildren(cwd, 0)}</div>
}

const SessionSkeleton = ({ rows = 4 }) =>
  Array.from({ length: rows }, (_, i) => (
    <div key={i} className="session-skel">
      <Skeleton w={`${58 + ((i * 19) % 32)}%`} h={11} />
      <Skeleton w={28} h={8} />
    </div>
  ))

function SessionRow({ session: s, active, onSelect, onDelete }) {
  const folder = folderName(s.cwd)
  return (
    <div className={`session-row ${active ? 'active' : ''}`} onClick={() => onSelect(s.id)}>
      <div className="session-title" title={s.title}>{s.title}</div>
      <div className="session-meta">
        {folder && <span className="session-folder" title={s.cwd}><FolderIcon size={11} />{folder}</span>}
        <span className="session-time">{timeAgo(s.updatedAt)}</span>
        <button className="icon-btn danger" title="Delete session"
          onClick={(e) => { e.stopPropagation(); onDelete(s.id) }}>
          <TrashIcon size={12} />
        </button>
      </div>
    </div>
  )
}

export default function Sidebar({
  sessions, sessionsLoading, activeId, cwd,
  onSelect, onNew, onDelete, onOpenSettings, onInsertPath, permissionMode,
}) {
  const [query, setQuery] = useState('')
  const modeLabel = { 'ask-edits': 'Ask before edits & commands', 'ask-commands': 'Ask before commands', auto: 'Auto-approve (YOLO)' }[permissionMode] || ''

  const showFilter = sessions.length >= FILTER_THRESHOLD
  const groups = useMemo(
    () => groupSessions(showFilter ? filterSessions(sessions, query) : sessions),
    [sessions, query, showFilter],
  )
  const matched = groups.reduce((n, g) => n + g.sessions.length, 0)

  return (
    <aside className="sidebar">
      <div className="side-section">
        <div className="side-head">
          <span>Sessions</span>
          {sessions.length > 0 && <span className="side-count">{sessions.length}</span>}
          <button className="icon-btn" title="New session" onClick={onNew}><PlusIcon size={14} /></button>
        </div>
        {showFilter && (
          <input
            className="session-filter"
            placeholder="Filter by name or folder…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <div className="session-list">
          {sessionsLoading && <SessionSkeleton />}
          {!sessionsLoading && sessions.length === 0 && <div className="side-empty">No sessions yet</div>}
          {!sessionsLoading && sessions.length > 0 && matched === 0 && (
            <div className="side-empty">No sessions match “{query.trim()}”</div>
          )}
          {groups.map((g) => (
            <div key={g.label} className="session-group">
              <div className="session-group-head">{g.label}</div>
              {g.sessions.map((s) => (
                <SessionRow key={s.id} session={s} active={s.id === activeId}
                  onSelect={onSelect} onDelete={onDelete} />
              ))}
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
