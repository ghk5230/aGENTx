import os from 'node:os'
import { TOOL_DEFS, TOOL_NAMES, READ_ONLY_TOOLS, executeTool, buildPermissionPreview, permissionScope, matchesAllowRule } from './tools.js'
import * as ollama from '../providers/ollama.js'
import * as openaiCompat from '../providers/openai.js'
import * as anthropic from '../providers/anthropic.js'

export const PROVIDERS = { ollama, 'openai-compat': openaiCompat, anthropic }
export const CONFIG_KEYS = { ollama: 'ollama', 'openai-compat': 'openaiCompat', anthropic: 'anthropic' }
const MAX_ITERATIONS = 40

function systemPrompt(session) {
  return `You are aGENTx, an expert AI coding agent running inside a desktop app on the user's machine.

Environment:
- Working directory: ${session.cwd}
- OS: Windows ${os.release()} — run_command executes PowerShell
- Date: ${new Date().toDateString()}

You accomplish tasks by calling tools. Guidelines:
- Explore before you change: read files and search before editing them.
- Prefer edit_file with a short, unique old_string for small changes; use write_file only for new files or full rewrites.
- Use run_command to run builds and tests to verify your work.
- Paths may be absolute or relative to the working directory.
- If a tool call fails, read the error and adjust — do not repeat the identical call.
- Be concise. When the task is done, briefly summarize what you changed.`
}

export async function runTurn(ctx) {
  const { session, settings, emit, signal, save } = ctx
  const provider = PROVIDERS[session.provider]
  if (!provider) {
    emit({ type: 'error', message: `Unknown provider: ${session.provider}` })
    emit({ type: 'turn_end' })
    return
  }
  if (!session.model) {
    emit({ type: 'error', message: 'No model selected. Pick a model from the selector below the composer.' })
    emit({ type: 'turn_end' })
    return
  }
  const config = settings[CONFIG_KEYS[session.provider]]
  emit({ type: 'turn_start' })
  try {
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      let text = ''
      let toolCalls = []
      const gen = provider.chat({
        messages: session.messages,
        tools: TOOL_DEFS,
        model: session.model,
        system: systemPrompt(session),
        config,
        signal,
      })
      for await (const ev of gen) {
        if (ev.type === 'text') {
          text += ev.text
          emit({ type: 'text_delta', text: ev.text })
        } else if (ev.type === 'tool_calls') {
          toolCalls = ev.calls.filter((c) => c.name)
        } else if (ev.type === 'meta') {
          emit({ type: 'model_info', model: ev.model })
        } else if (ev.type === 'usage') {
          session.usage.input += ev.input
          session.usage.output += ev.output
          // Context = this call's prompt+completion tokens ≈ how full the window is.
          const context = ev.input + ev.output
          session.lastContext = { ...(session.lastContext || {}), agent: context }
          emit({ type: 'usage', usage: session.usage, context })
        }
      }
      const assistantMsg = { role: 'assistant', content: text, toolCalls }
      session.messages.push(assistantMsg)
      emit({ type: 'assistant_message', message: assistantMsg })
      if (!toolCalls.length) break

      for (const call of toolCalls) {
        if (signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' })
        const result = await handleToolCall(call, ctx)
        session.messages.push({ role: 'tool', toolCallId: call.id, toolName: call.name, content: result.output })
      }
      save()
      if (i === MAX_ITERATIONS - 1) {
        emit({ type: 'error', message: `Stopped after ${MAX_ITERATIONS} rounds of tool calls. Send a message to continue.` })
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError' || signal.aborted) {
      emit({ type: 'error', message: 'Cancelled.', cancelled: true })
    } else {
      emit({ type: 'error', message: String(err?.message || err) })
    }
  } finally {
    session.updatedAt = Date.now()
    save()
    emit({ type: 'turn_end' })
  }
}

async function handleToolCall(call, ctx) {
  const { session, emit, signal } = ctx
  emit({ type: 'tool_start', callId: call.id, name: call.name, args: call.args })
  if (!TOOL_NAMES.has(call.name)) {
    const result = { ok: false, output: `Unknown tool: ${call.name}. Available tools: ${[...TOOL_NAMES].join(', ')}` }
    emit({ type: 'tool_end', callId: call.id, ok: false, output: result.output })
    return result
  }

  const decision = await checkPermission(call, ctx)
  if (decision === 'deny') {
    const result = { ok: false, output: 'The user denied permission for this action. Ask them how to proceed.' }
    emit({ type: 'tool_end', callId: call.id, ok: false, output: 'Denied by user' })
    return result
  }

  let result
  try {
    result = await executeTool(call.name, call.args || {}, session.cwd, signal)
  } catch (err) {
    result = { ok: false, output: `Error: ${err?.message || err}` }
  }
  emit({ type: 'tool_end', callId: call.id, ok: result.ok, output: result.output.slice(0, 4000) })
  return result
}

async function checkPermission(call, ctx) {
  const { session, settings, requestPermission } = ctx
  if (READ_ONLY_TOOLS.has(call.name)) return 'allow'
  const mode = settings.permissionMode
  const needsAsk = mode === 'auto' ? false : mode === 'ask-commands' ? call.name === 'run_command' : true
  if (!needsAsk) return 'allow'
  if (matchesAllowRule(session.allowRules, call.name, call.args || {}, session.cwd)) return 'allow'

  const preview = await buildPermissionPreview(call.name, call.args || {}, session.cwd)
  const result = await requestPermission({ callId: call.id, name: call.name, args: call.args, preview })
  if (result === 'allow-always') {
    // Scoped: exact command for run_command, exact file path for write/edit.
    session.allowRules = [
      ...(session.allowRules || []),
      { tool: call.name, scope: permissionScope(call.name, call.args || {}, session.cwd) },
    ]
    return 'allow'
  }
  return result === 'allow' ? 'allow' : 'deny'
}
