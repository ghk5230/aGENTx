import { useEffect, useMemo, useRef, useState } from 'react'
import { renderMarkdown } from '../lib/markdown.js'
import { contextWindowFor, fmtK } from '../lib/context.js'
import { ChevronIcon, FolderIcon, UsersIcon, PanelIcon } from './Icons.jsx'
import { SkeletonLines } from './Skeleton.jsx'

function Markdown({ text }) {
  const html = useMemo(() => renderMarkdown(text), [text])
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />
}

function summarizeArgs(name, args = {}) {
  switch (name) {
    case 'read_file':
    case 'write_file':
    case 'edit_file': return args.path || ''
    case 'list_dir': return args.path || '.'
    case 'glob': return args.pattern || ''
    case 'grep': return args.pattern || ''
    case 'run_command': return (args.command || '').slice(0, 80)
    default: return ''
  }
}

function ToolCard({ item }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={`tool-card ${item.status}`}>
      <button className="tool-head" onClick={() => setOpen(!open)}>
        <span className={`status-dot ${item.status}`} />
        <span className="tool-name">{item.name}</span>
        <span className="tool-summary">{summarizeArgs(item.name, item.args)}</span>
        <ChevronIcon size={13} open={open} />
      </button>
      {open && (
        <div className="tool-body">
          <pre className="tool-args">{JSON.stringify(item.args, null, 2)}</pre>
          {item.output != null && <pre className="tool-output">{item.output}</pre>}
        </div>
      )}
    </div>
  )
}

function TeamCard({ item }) {
  const [openIdx, setOpenIdx] = useState(null)
  const finished = item.members.filter((m) => m.status === 'done' || m.status === 'error').length
  const open = openIdx != null ? item.members[openIdx] : null
  return (
    <div className="team-card">
      <div className="team-head">
        <UsersIcon size={14} />
        <span className="team-title">Agent Team</span>
        <span className="team-progress">
          {finished}/{item.members.length} reports
          {item.synthesizing ? ' · team lead is synthesizing…' : ''}
        </span>
      </div>
      <div className="team-grid">
        {item.members.map((m, i) => (
          <button
            key={m.agentId || i}
            className={`team-member ${m.status} ${openIdx === i ? 'open' : ''}`}
            disabled={!m.report}
            title={m.report ? 'Show report' : 'No report yet'}
            onClick={() => setOpenIdx(openIdx === i ? null : i)}
          >
            <span className={`status-dot ${m.status}`} />
            <span className="team-role">{m.role}</span>
            {m.tools > 0 && <span className="team-tools">{m.tools} lookups</span>}
          </button>
        ))}
      </div>
      {open?.report && (
        <div className="team-report">
          <div className="team-report-title">{open.role}’s report</div>
          <Markdown text={open.report} />
        </div>
      )}
    </div>
  )
}

const fmtSize = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`)

function AttachmentChips({ attachments }) {
  if (!attachments?.length) return null
  return (
    <div className="att-row">
      {attachments.map((a, i) => (
        <span key={a.id || i} className={`att-chip ${a.error ? 'error' : ''}`} title={a.error || a.name}>
          {a.name} <em>{fmtSize(a.size)}</em>
          {a.truncated && <em className="att-flag">truncated</em>}
          {a.error && <em className="att-flag bad">failed</em>}
        </span>
      ))}
    </div>
  )
}

// Claude Code-style context meter: fill bar + percent of the model's window.
function ContextMeter({ used, window: win, live, estimated }) {
  if (!used) return null
  const pct = Math.min(100, Math.round((used / win) * 100))
  const level = pct >= 85 ? 'hot' : pct >= 60 ? 'warm' : ''
  return (
    <span
      className={`ctx-badge ${level} ${live ? 'live' : ''}`}
      title={`Context window: ~${used.toLocaleString()} of ${win.toLocaleString()} tokens used (${pct}%)\n` +
        (estimated
          ? 'Token counts are estimated — this provider does not report them.'
          : 'Measured from the last request; the window size for cloud models is a best-effort estimate.')}
    >
      <span className="ctx-bar"><span style={{ width: `${pct}%` }} /></span>
      {pct}% · {fmtK(used)}/{fmtK(win)}
    </span>
  )
}

// Loose match: servers sometimes echo the id with different casing or suffixes.
const modelsMatch = (a, b) => {
  if (!a || !b) return true
  const x = a.toLowerCase(), y = b.toLowerCase()
  return x === y || x.includes(y) || y.includes(x)
}

export default function Chat({
  session, settings, tab, onTab, items, chatItems, streamText, turnMode,
  running, usage, chatUsage, agentCtx, chatCtx, servedModel,
  canUndo, onUndo, onChangeFolder, railOpen, onToggleRail, usageEstimated,
}) {
  const scrollRef = useRef(null)
  const stickToBottom = useRef(true)

  useEffect(() => {
    const el = scrollRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [items, chatItems, streamText, tab])

  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  const activeUsage = tab === 'chat' ? chatUsage : usage
  const tokens = activeUsage.input + activeUsage.output
  const isEstimate = !!usageEstimated?.[tab]
  const showStream = streamText && turnMode === tab
  const showThinking = running && !streamText && turnMode === tab
  const list = tab === 'chat' ? chatItems : items

  // Live context estimate: last request's tokens, plus ~chars/4 for text
  // currently streaming in (so the meter moves in real time mid-response).
  const ctxBase = tab === 'chat' ? chatCtx : agentCtx
  const ctxUsed = ctxBase + (showStream ? Math.round(streamText.length / 4) : 0)
  const ctxWindow = contextWindowFor(session, settings)

  return (
    <div className="chat">
      <header className="chat-header">
        <div className="chat-title">{session.title}</div>
        <div className="seg" role="tablist">
          <button
            className={tab === 'agent' ? 'active' : ''}
            disabled={!session.cwd}
            title={session.cwd ? 'Agent — reads and edits files, runs commands' : 'Choose a project folder to use Agent'}
            onClick={() => onTab('agent')}
          >Agent</button>
          <button className={tab === 'chat' ? 'active' : ''} onClick={() => onTab('chat')}>Chat</button>
        </div>
        <div className="chat-header-right">
          <span
            className={`model-badge ${servedModel && !modelsMatch(servedModel, session.model) ? 'mismatch' : ''}`}
            title={
              `Provider: ${session.provider}` +
              (session.model ? `\nRequested model: ${session.model}` : '') +
              (servedModel
                ? `\nServer reports it used: ${servedModel}` +
                  (modelsMatch(servedModel, session.model)
                    ? '\nVerified: the response metadata confirms this model served the request.'
                    : '\nMismatch: the server used a different model than requested.')
                : '\nNot yet verified — send a message to check.')
            }
          >
            {servedModel && (
              <span className={`model-dot ${modelsMatch(servedModel, session.model) ? 'ok' : 'warn'}`} />
            )}
            <span>{session.model || 'no model'}</span>
          </span>
          <ContextMeter used={ctxUsed} window={ctxWindow} live={running && turnMode === tab} estimated={isEstimate} />
          {tokens > 0 && (
            <span className="usage-badge" title={
              `${tab} total: ${activeUsage.input.toLocaleString()} in / ${activeUsage.output.toLocaleString()} out` +
              (isEstimate ? '\nEstimated — this provider does not report token counts, so these are approximated from text length.' : '')
            }>
              {tab} · {isEstimate ? '~' : ''}{tokens.toLocaleString()} tok
            </span>
          )}
          {tab === 'agent' && canUndo && !railOpen && (
            <button className="undo-chip" title="Restore every file the last turn's edits touched to its previous content"
              onClick={onUndo}>
              Undo last edits
            </button>
          )}
          <button className={`cwd-chip ${session.cwd ? '' : 'empty'}`}
            title={session.cwd ? 'Change working directory' : 'Choose a project folder to unlock Agent mode'}
            onClick={onChangeFolder}>
            <FolderIcon size={13} />
            <span>{session.cwd || 'Choose a folder'}</span>
          </button>
          <button className={`icon-btn rail-toggle ${railOpen ? 'on' : ''}`}
            title={railOpen ? 'Hide context panel' : 'Show context panel'} onClick={onToggleRail}>
            <PanelIcon size={14} />
          </button>
        </div>
      </header>

      <div className="messages" ref={scrollRef} onScroll={onScroll}>
        {list.length === 0 && !showStream && (
          tab === 'agent' ? (
            <div className="chat-empty">
              <div className="chat-empty-title">Agent</div>
              <div className="chat-empty-sub">
                Reads and edits files, runs commands, works until the task is done.
                Edits and commands need your approval first.
              </div>
            </div>
          ) : (
            <div className="chat-empty">
              <div className="chat-empty-title">Chat</div>
              <div className="chat-empty-sub">
                No tools and no file access. Attach files — button or drag and drop —
                to ask questions about them.
              </div>
            </div>
          )
        )}
        {list.map((item, i) => {
          if (item.kind === 'user') return (
            <div key={i} className="msg user">
              <AttachmentChips attachments={item.attachments} />
              {item.text && <Markdown text={item.text} />}
            </div>
          )
          if (item.kind === 'assistant') return <div key={i} className="msg assistant"><Markdown text={item.text} /></div>
          if (item.kind === 'tool') return <ToolCard key={item.callId || i} item={item} />
          if (item.kind === 'team') return <TeamCard key={i} item={item} />
          if (item.kind === 'error') return <div key={i} className="msg error-msg">{item.text}</div>
          if (item.kind === 'info') return <div key={i} className="msg info-msg">{item.text}</div>
          return null
        })}
        {showStream && (
          <div className="msg assistant streaming">
            <Markdown text={streamText} />
            <span className="caret" />
          </div>
        )}
        {showThinking && <SkeletonLines lines={3} className="msg-skeleton" />}
      </div>
    </div>
  )
}
