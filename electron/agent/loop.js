import os from 'node:os'
import fs from 'node:fs/promises'
import { TOOL_DEFS, TOOL_NAMES, READ_ONLY_TOOLS, executeTool, buildPermissionPreview, permissionScope, matchesAllowRule, resolveSafe, ACTIVE_SHELL } from './tools.js'
import { pickCompactionCut, summaryRequest, compactedMessage } from './compact.js'
import { friendlyError } from './errors.js'
import { expandChatContent } from './prompt.js'
import { contextWindowFor, estimateUsage } from '../../src/lib/context.js'
import * as ollama from '../providers/ollama.js'
import * as openaiCompat from '../providers/openai.js'
import * as anthropic from '../providers/anthropic.js'

export const PROVIDERS = { ollama, 'openai-compat': openaiCompat, anthropic }
export const CONFIG_KEYS = { ollama: 'ollama', 'openai-compat': 'openaiCompat', anthropic: 'anthropic' }
const MAX_ITERATIONS = 40
const OS_LABEL = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }

function systemPrompt(session) {
  return `You are aGENTx, an expert AI coding agent running inside a desktop app on the user's machine.

Environment:
- Working directory: ${session.cwd}
- OS: ${OS_LABEL[process.platform] || process.platform} ${os.release()} — run_command executes ${ACTIVE_SHELL.shellName}
- Date: ${new Date().toDateString()}

You accomplish tasks by calling tools. Guidelines:
- Explore before you change: read files and search before editing them.
- Prefer edit_file with a short, unique old_string for small changes; use write_file only for new files or full rewrites.
- Use run_command to run builds and tests to verify your work.
- Paths may be absolute or relative to the working directory.
- If a tool call fails, read the error and adjust — do not repeat the identical call.
- Be concise. When the task is done, briefly summarize what you changed.`
}

// User messages may carry attachments; providers only understand plain content, so
// file text is folded in here rather than being stored in the transcript.
export function providerMessages(messages) {
  return messages.map((m) => (m.role === 'user' && m.attachments?.length
    ? { ...m, content: expandChatContent(m), attachments: undefined }
    : m))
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
  const turnId = Date.now() // groups this turn's file checkpoints for undo
  try {
    await maybeCompact(ctx, provider, config)
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      let text = ''
      let toolCalls = []
      let reportedUsage = false
      const outbound = providerMessages(session.messages)
      const gen = provider.chat({
        messages: outbound,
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
          reportedUsage = true
          session.usage.input += ev.input
          session.usage.output += ev.output
          // Context = this call's prompt+completion tokens ≈ how full the window is.
          const context = ev.input + ev.output
          session.lastContext = { ...(session.lastContext || {}), agent: context }
          emit({ type: 'usage', usage: session.usage, context })
        }
      }
      // Same fallback as chat.js: a provider that never reports usage would otherwise
      // leave both the token badge and the context meter permanently empty.
      if (!reportedUsage) {
        const est = estimateUsage(outbound, systemPrompt(session), text)
        session.usage.input += est.input
        session.usage.output += est.output
        const context = est.input + est.output
        session.lastContext = { ...(session.lastContext || {}), agent: context }
        emit({ type: 'usage', usage: session.usage, context, estimated: true })
      }
      const assistantMsg = { role: 'assistant', content: text, toolCalls }
      session.messages.push(assistantMsg)
      emit({ type: 'assistant_message', message: assistantMsg })
      if (!toolCalls.length) break

      for (const call of toolCalls) {
        if (signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' })
        const result = await handleToolCall(call, ctx, turnId)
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
      emit({ type: 'error', message: friendlyError(err, { model: session.model, provider: session.provider }) })
    }
  } finally {
    session.updatedAt = Date.now()
    save()
    emit({ type: 'turn_end' })
  }
}

// Auto-compaction: when the last request filled >85% of the context window,
// summarize the older conversation into one message before continuing.
async function maybeCompact(ctx, provider, config) {
  const { session, settings, emit, signal, save } = ctx
  const win = contextWindowFor(session, settings)
  const used = session.lastContext?.agent || 0
  if (used < win * 0.85 || session.messages.length < 10) return

  const cut = pickCompactionCut(session.messages, 6)
  if (cut <= 0) return
  emit({ type: 'compact_start' })
  try {
    let summary = ''
    const gen = provider.chat({
      messages: [{ role: 'user', content: summaryRequest(session.messages.slice(0, cut)) }],
      tools: [],
      model: session.model,
      system: 'You are a precise summarizer of software work sessions.',
      config,
      signal,
    })
    for await (const ev of gen) {
      if (ev.type === 'text') summary += ev.text
      else if (ev.type === 'usage') {
        session.usage.input += ev.input
        session.usage.output += ev.output
        emit({ type: 'usage', usage: session.usage })
      }
    }
    if (!summary.trim()) throw new Error('empty summary')
    session.messages = [compactedMessage(summary.trim()), ...session.messages.slice(cut)]
    session.lastContext = { ...(session.lastContext || {}), agent: 0 }
    save()
    emit({ type: 'compact_end', dropped: cut })
  } catch (err) {
    if (err?.name === 'AbortError' || signal.aborted) throw err
    // Compaction is best-effort — a failure must never block the actual turn.
    emit({ type: 'compact_end', failed: true })
  }
}

const CHECKPOINT_MAX_ENTRIES = 100
const CHECKPOINT_MAX_FILE = 1024 * 1024 // don't snapshot files above 1MB

// Snapshot a file's current content before write_file/edit_file mutates it,
// so the whole turn can be undone. prev === null means "file didn't exist".
async function captureCheckpoint(session, call, turnId) {
  if (call.name !== 'write_file' && call.name !== 'edit_file') return
  try {
    const file = resolveSafe(session.cwd, call.args?.path)
    let prev = null
    try {
      const stat = await fs.stat(file)
      if (stat.size > CHECKPOINT_MAX_FILE) return // too big — skip silently
      prev = await fs.readFile(file, 'utf8')
    } catch {} // ENOENT -> new file, prev stays null
    session.checkpoints = [...(session.checkpoints || []), { ts: Date.now(), turn: turnId, path: file, prev }]
      .slice(-CHECKPOINT_MAX_ENTRIES)
  } catch {} // containment failure -> the tool itself will error; nothing to snapshot
}

async function handleToolCall(call, ctx, turnId) {
  const { session, settings, emit, signal } = ctx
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

  await captureCheckpoint(session, call, turnId)

  let result
  try {
    result = await executeTool(call.name, call.args || {}, session.cwd, signal, {
      commandTimeoutSec: settings.commandTimeoutSec,
    })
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
