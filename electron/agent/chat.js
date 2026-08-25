// Chat tab runner: a plain streaming chatbot turn. No tools, no file writes,
// no shell, no permissions. History lives in session.chatMessages, separate
// from the agent transcript. Usage accumulates in session.chatUsage.
import { PROVIDERS, CONFIG_KEYS } from './loop.js'
import { friendlyError } from './errors.js'
import { expandChatContent } from './prompt.js'
import { estimateUsage } from '../../src/lib/context.js'

export { expandChatContent }

const chatSystem = (session) => `You are aGENTx Chat, a helpful general and coding assistant inside the aGENTx desktop app.
${session.cwd ? `The user's current project folder is ${session.cwd} (for context only).` : 'No project folder is open — this is a standalone chat.'}
You have NO tools in this mode: you cannot read or modify files on disk, browse, or run commands. You CAN analyze the contents of files the user attaches to their messages.
If the user asks you to change files or run something, tell them to switch to the Agent tab.
Be clear and concise; use markdown and code blocks where helpful.`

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
    let reportedUsage = false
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
        reportedUsage = true
        session.chatUsage.input += ev.input
        session.chatUsage.output += ev.output
        const context = ev.input + ev.output
        session.lastContext = { ...(session.lastContext || {}), chat: context }
        emit({ type: 'usage', usage: session.chatUsage, context })
      }
    }
    // Many OpenAI-compatible gateways ignore stream_options.include_usage, leaving the
    // meter blank. Fall back to a character-based estimate so usage is always visible.
    if (!reportedUsage) {
      const est = estimateUsage(messages, chatSystem(session), text)
      session.chatUsage.input += est.input
      session.chatUsage.output += est.output
      const context = est.input + est.output
      session.lastContext = { ...(session.lastContext || {}), chat: context }
      emit({ type: 'usage', usage: session.chatUsage, context, estimated: true })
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
