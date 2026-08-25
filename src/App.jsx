import { useCallback, useEffect, useRef, useState } from 'react'
import Sidebar from './components/Sidebar.jsx'
import Chat from './components/Chat.jsx'
import Composer from './components/Composer.jsx'
import PermissionModal from './components/PermissionModal.jsx'
import SettingsModal from './components/SettingsModal.jsx'
import ContextRail from './components/ContextRail.jsx'
import Home from './components/Home.jsx'
import { TerminalIcon } from './components/Icons.jsx'

function itemsFromMessages(messages) {
  const items = []
  const toolResults = new Map()
  for (const m of messages) if (m.role === 'tool') toolResults.set(m.toolCallId, m.content)
  for (const m of messages) {
    if (m.role === 'user') items.push({ kind: 'user', text: m.content, attachments: m.attachments })
    else if (m.role === 'assistant') {
      if (m.team) {
        items.push({
          kind: 'team',
          members: m.team.members.map((r, i) => ({
            agentId: `stored_${i}`, role: r.role, status: 'done', report: r.report, tools: 0,
          })),
        })
      }
      if (m.content) items.push({ kind: 'assistant', text: m.content })
      for (const c of m.toolCalls || []) {
        const output = toolResults.get(c.id)
        items.push({
          kind: 'tool', callId: c.id, name: c.name, args: c.args,
          status: output !== undefined ? 'done' : 'pending',
          output: output !== undefined ? String(output).slice(0, 4000) : undefined,
        })
      }
    }
  }
  return items
}

function chatItemsFromMessages(chatMessages) {
  return (chatMessages || []).map((m) =>
    m.role === 'user'
      ? { kind: 'user', text: m.content, attachments: m.attachments }
      : { kind: 'assistant', text: m.content },
  )
}

export default function App() {
  const [settings, setSettings] = useState(null)
  const [sessions, setSessions] = useState([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [session, setSession] = useState(null)
  const [tab, setTab] = useState('agent')
  const [items, setItems] = useState([])
  const [chatItems, setChatItems] = useState([])
  const [turnMode, setTurnMode] = useState('agent')
  const [streamText, setStreamText] = useState('')
  const [running, setRunning] = useState(false)
  const [permission, setPermission] = useState(null)
  const [usage, setUsage] = useState({ input: 0, output: 0 })
  const [chatUsage, setChatUsage] = useState({ input: 0, output: 0 })
  const [agentCtx, setAgentCtx] = useState(0)
  const [chatCtx, setChatCtx] = useState(0)
  // true when the provider never reported usage and we fell back to an estimate
  const [usageEstimated, setUsageEstimated] = useState({ agent: false, chat: false })
  const [servedModel, setServedModel] = useState(null) // model id the server last reported
  const [compatModels, setCompatModels] = useState([])
  const [showSettings, setShowSettings] = useState(false)
  const [railOpen, setRailOpen] = useState(true)
  const [insert, setInsert] = useState(null)
  const [ollamaModels, setOllamaModels] = useState([])
  const [ollamaError, setOllamaError] = useState(null)

  const activeIdRef = useRef(null)
  activeIdRef.current = session?.id ?? null
  const streamBuf = useRef('')
  const flushTimer = useRef(null)

  const refreshSessions = useCallback(async () => {
    setSessions(await window.agentx.listSessions())
    setSessionsLoading(false)
  }, [])

  const refreshOllamaModels = useCallback(async () => {
    const r = await window.agentx.listOllamaModels()
    if (r.models) { setOllamaModels(r.models); setOllamaError(null) }
    else { setOllamaModels([]); setOllamaError(r.error) }
  }, [])

  const refreshCompatModels = useCallback(async () => {
    const r = await window.agentx.listCompatModels()
    setCompatModels(r.models || [])
  }, [])

  useEffect(() => {
    window.agentx.getSettings().then(setSettings)
    refreshSessions()
    refreshOllamaModels()
    refreshCompatModels()
  }, [refreshSessions, refreshOllamaModels, refreshCompatModels])

  useEffect(() => {
    const flushStream = () => {
      if (flushTimer.current) { clearTimeout(flushTimer.current); flushTimer.current = null }
      if (streamBuf.current) {
        const chunk = streamBuf.current
        streamBuf.current = ''
        setStreamText((t) => t + chunk)
      }
    }
    const off = window.agentx.onChatEvent((ev) => {
      if (ev.sessionId !== activeIdRef.current) return
      const isChat = ev.mode === 'chat'
      switch (ev.type) {
        case 'turn_start':
          setRunning(true)
          setTurnMode(isChat ? 'chat' : 'agent')
          break
        case 'text_delta':
          streamBuf.current += ev.text
          if (!flushTimer.current) flushTimer.current = setTimeout(flushStream, 40)
          break
        case 'assistant_message':
          flushStream()
          setStreamText('')
          if (isChat) {
            setChatItems((its) => [...its, { kind: 'assistant', text: ev.message.content }])
            break
          }
          setItems((its) => {
            const next = [...its]
            if (ev.message.content) next.push({ kind: 'assistant', text: ev.message.content })
            for (const c of ev.message.toolCalls || []) {
              next.push({ kind: 'tool', callId: c.id, name: c.name, args: c.args, status: 'pending' })
            }
            return next
          })
          break
        case 'tool_start':
          setItems((its) => its.map((it) => it.callId === ev.callId ? { ...it, status: 'running', args: ev.args } : it))
          break
        case 'team_start':
          setItems((its) => [...its, {
            kind: 'team',
            live: true,
            members: ev.members.map((m) => ({ ...m, status: 'pending', tools: 0, report: '' })),
          }])
          break
        case 'team_agent_start':
        case 'team_agent_tool':
        case 'team_agent_end':
        case 'team_synthesis_start':
          setItems((its) => its.map((it) => {
            if (it.kind !== 'team' || !it.live) return it
            if (ev.type === 'team_synthesis_start') return { ...it, synthesizing: true }
            return {
              ...it,
              members: it.members.map((m) => {
                if (m.agentId !== ev.agentId) return m
                if (ev.type === 'team_agent_start') return { ...m, status: 'running' }
                if (ev.type === 'team_agent_tool') return { ...m, tools: m.tools + 1 }
                return { ...m, status: ev.ok ? 'done' : 'error', report: ev.report }
              }),
            }
          }))
          break
        case 'tool_end':
          setItems((its) => its.map((it) => it.callId === ev.callId
            ? { ...it, status: ev.ok ? 'done' : 'error', output: ev.output } : it))
          break
        case 'model_info':
          setServedModel(ev.model)
          break
        case 'compact_start':
          setItems((its) => [...its, { kind: 'info', text: 'Context nearly full — summarizing older messages.' }])
          break
        case 'compact_end':
          setItems((its) => [...its, {
            kind: 'info',
            text: ev.failed
              ? 'Compaction failed — continuing with the full history.'
              : `Compacted ${ev.dropped} older messages into one summary.`,
          }])
          break
        case 'permission_request':
          setPermission(ev)
          break
        case 'usage':
          if (isChat) {
            setChatUsage({ ...ev.usage })
            if (ev.context != null) setChatCtx(ev.context)
          } else {
            setUsage({ ...ev.usage })
            if (ev.context != null) setAgentCtx(ev.context)
          }
          setUsageEstimated((u) => ({ ...u, [isChat ? 'chat' : 'agent']: !!ev.estimated }))
          break
        case 'error':
          flushStream()
          setStreamText('')
          if (isChat) setChatItems((its) => [...its, { kind: 'error', text: ev.message }])
          else setItems((its) => [...its, { kind: 'error', text: ev.message }])
          break
        case 'turn_end':
          flushStream()
          setStreamText('')
          setRunning(false)
          setPermission(null)
          setItems((its) => its.map((it) => it.kind === 'team' && it.live ? { ...it, live: false, synthesizing: false } : it))
          refreshSessions()
          // Refresh session detail (checkpoints, lastContext) without touching live items.
          window.agentx.getSession(activeIdRef.current).then((s) => {
            if (s && s.id === activeIdRef.current) setSession(s)
          })
          break
      }
    })
    return off
  }, [refreshSessions])

  async function selectSession(id) {
    const s = await window.agentx.getSession(id)
    if (!s) return
    setSession(s)
    setItems(itemsFromMessages(s.messages))
    setChatItems(chatItemsFromMessages(s.chatMessages))
    setUsage(s.usage || { input: 0, output: 0 })
    setChatUsage(s.chatUsage || { input: 0, output: 0 })
    setAgentCtx(s.lastContext?.agent || 0)
    setChatCtx(s.lastContext?.chat || 0)
    setServedModel(null)
    setTab(s.cwd ? 'agent' : 'chat')
    setStreamText('')
    streamBuf.current = ''
    setRunning(false)
    setPermission(null)
  }

  async function newSession() {
    const folder = await window.agentx.pickFolder()
    if (!folder) return
    const s = await window.agentx.createSession({ cwd: folder })
    await refreshSessions()
    await selectSession(s.id)
  }

  // Chat needs no workspace, so it can start without picking a folder. The session
  // is created with an empty cwd; Agent stays locked until a folder is attached.
  async function newChatSession() {
    const s = await window.agentx.createSession({ cwd: '' })
    await refreshSessions()
    await selectSession(s.id)
  }

  async function deleteSession(id) {
    await window.agentx.deleteSession(id)
    if (id === session?.id) { setSession(null); setItems([]) }
    refreshSessions()
  }

  async function updateSession(patch) {
    if (!session) return
    const updated = await window.agentx.updateSession(session.id, patch)
    if (updated) { setSession(updated); refreshSessions() }
  }

  async function changeFolder() {
    const folder = await window.agentx.pickFolder()
    if (folder) updateSession({ cwd: folder })
  }

  async function send(text, opts) {
    if (!session || running) return
    const isChat = opts?.mode === 'chat'
    if (isChat) setChatItems((its) => [...its, { kind: 'user', text, attachments: opts.attachments }])
    else setItems((its) => [...its, { kind: 'user', text, attachments: opts.attachments }])
    setRunning(true)
    setTurnMode(isChat ? 'chat' : 'agent')
    const r = await window.agentx.sendMessage(session.id, text, opts)
    if (r?.error) {
      const errItem = { kind: 'error', text: r.error }
      if (isChat) setChatItems((its) => [...its, errItem])
      else setItems((its) => [...its, errItem])
      setRunning(false)
    }
    refreshSessions()
  }

  function stop() {
    if (session) window.agentx.cancelTurn(session.id)
    setPermission(null)
  }

  async function undoLastTurn() {
    if (!session || running) return
    const r = await window.agentx.undoLastTurn(session.id)
    if (r?.error) {
      setItems((its) => [...its, { kind: 'error', text: r.error }])
    } else {
      setItems((its) => [...its, { kind: 'info', text: `Reverted ${r.restored.length} file(s): ${r.restored.join(', ')}` }])
      const s = await window.agentx.getSession(session.id)
      if (s) setSession(s)
    }
  }

  async function respondPermission(result) {
    if (!permission) return
    await window.agentx.respondPermission(permission.permId, result)
    setPermission(null)
  }

  async function saveSettings(next) {
    // Adopt what main normalized — openaiCompat is DERIVED from the active profile,
    // so keeping `next` would leave the UI on the pre-edit model.
    const saved = await window.agentx.saveSettings(next)
    setSettings(saved && typeof saved === 'object' ? saved : next)
    setShowSettings(false)
    refreshOllamaModels()
    refreshCompatModels()
  }

  if (!settings) return null

  return (
    <div className="app">
      <div className="titlebar">
        <div className="logo"><TerminalIcon size={15} /> aGENT<span className="logo-x">x</span></div>
        {session && <div className="titlebar-session">{session.title}</div>}
      </div>
      <div className="body">
        <Sidebar
          sessions={sessions}
          sessionsLoading={sessionsLoading}
          activeId={session?.id}
          cwd={session?.cwd}
          permissionMode={settings.permissionMode}
          onSelect={selectSession}
          onNew={newSession}
          onDelete={deleteSession}
          onOpenSettings={() => setShowSettings(true)}
          onInsertPath={(p) => setInsert({ text: p, nonce: Date.now() })}
        />
        <main className="main">
          {session ? (
            <>
              <Chat
                session={session} settings={settings} tab={tab} onTab={setTab}
                items={items} chatItems={chatItems}
                streamText={streamText} turnMode={turnMode}
                running={running} usage={usage} chatUsage={chatUsage}
                agentCtx={agentCtx} chatCtx={chatCtx} servedModel={servedModel}
                usageEstimated={usageEstimated}
                canUndo={!running && (session.checkpoints?.length > 0)}
                onUndo={undoLastTurn}
                onChangeFolder={changeFolder}
                railOpen={railOpen}
                onToggleRail={() => setRailOpen((v) => !v)}
              />
              <Composer
                session={session} settings={settings} ollamaModels={ollamaModels}
                compatModels={compatModels}
                mode={tab} running={running} onSend={send} onStop={stop}
                onUpdateSession={updateSession} onRefreshModels={refreshOllamaModels}
                onRefreshCompat={refreshCompatModels}
                insert={insert}
              />
            </>
          ) : (
            <Home
              sessions={sessions}
              sessionsLoading={sessionsLoading}
              settings={settings}
              ollamaError={ollamaError}
              onNew={newSession}
              onNewChat={newChatSession}
              onSelect={selectSession}
              onOpenSettings={() => setShowSettings(true)}
            />
          )}
        </main>
        {session && railOpen && (
          <ContextRail
            session={session}
            canUndo={!running && (session.checkpoints?.length > 0)}
            onUndo={undoLastTurn}
            onClose={() => setRailOpen(false)}
          />
        )}
      </div>

      {permission && <PermissionModal request={permission} onRespond={respondPermission} />}
      {showSettings && (
        <SettingsModal
          settings={settings}
          ollamaModels={ollamaModels}
          ollamaError={ollamaError}
          compatModels={compatModels}
          onRefreshModels={refreshOllamaModels}
          onSave={saveSettings}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  )
}
