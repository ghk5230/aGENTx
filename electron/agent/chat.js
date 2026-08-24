// Chat tab runner: a plain streaming chatbot turn. No tools, no file writes,
// no shell, no permissions. History lives in session.chatMessages, separate
// from the agent transcript. Usage accumulates in session.chatUsage.
import { PROVIDERS, CONFIG_KEYS } from './loop.js'
import { friendlyError } from './errors.js'

const chatSystem = (session) => `You are aGENTx Chat, a helpful general and coding assistant inside the aGENTx desktop app.
The user's current project folder is ${session.cwd} (for context only).
You have NO tools in this mode: you cannot read or modify files on disk, browse, or run commands. You CAN analyze the contents of files the user attaches to their messages.
If the user asks you to change files or run something, tell them to switch to the Agent tab.
Be clear and concise; use markdown and code blocks where helpful.`

const fmtSize = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

// Expands a stored chat message into plain text for providers: the user's text
// followed by clearly delimited attachment sections. Exported for tests.
export function expandChatContent(m) {
  if (!m.attachments?.length) return m.content
  const parts = [m.content || '(no message text)', '', 'Attached files:']
  for (const a of m.attachments) {
    parts.push('', `===== FILE: ${a.name} (${a.mime}, ${fmtSize(a.size || 0)}) =====`)
    if (a.error) parts.push(`[file could not be read: ${a.error}]`)
    else parts.push(a.text || '(empty file)')
    if (a.truncated) parts.push(`[NOTE: file content truncated at 1 MB — the text above is incomplete]`)
    parts.push(`===== END FILE: ${a.name} =====`)
  }
  return parts.join('\n')
}

export async function runChatTurn(ctx) {
  const { session, settings, emit, signal, save } = ctx
  const provider = PROVIDERS[session.provider]
  if (!provider || !session.model) {
    emit({ type: 'error', message: !provider ? `Unknown provider: ${session.provider}` : 'No model selected. Pick a model from the selector below the composer.' })
    emit({ type: 'turn_end' })
    return
  }
  const config = settings[CONFIG_KEYS[session.provider]]

  emit({ type: 'turn_start' })
  try {
    const messages = session.chatMessages.map((m) =>
      m.role === 'user'
        ? { role: 'user', content: expandChatContent(m) }
        : { role: 'assistant', content: m.content },
    )
    let text = ''
    const gen = provider.chat({
      messages,
      tools: [],
      model: session.model,
      system: chatSystem(session),
      config,
      signal,
    })
    for await (const ev of gen) {
      if (ev.type === 'text') {
        text += ev.text
        emit({ type: 'text_delta', text: ev.text })
      } else if (ev.type === 'meta') {
        emit({ type: 'model_info', model: ev.model })
      } else if (ev.type === 'usage') {
        session.chatUsage.input += ev.input
        session.chatUsage.output += ev.output
        const context = ev.input + ev.output
        session.lastContext = { ...(session.lastContext || {}), chat: context }
        emit({ type: 'usage', usage: session.chatUsage, context })
      }
    }
    const message = { role: 'assistant', content: text }
    session.chatMessages.push(message)
    emit({ type: 'assistant_message', message })
  } catch (err) {
    if (err?.name === 'AbortError' || signal.aborted) {
      emit({ type: 'error', message: 'Cancelled.', cancelled: true })
    } else {
      emit({ type: 'error', message: friendlyError(err, { model: session.model, provider: session.provider }) })
    }
  } finally {
    session.updatedAt = Date.now()
    save()
    emit({ type: 'turn_end' })
  }
}
