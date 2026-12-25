// OpenAI-compatible chat completions — works with OpenRouter, NVIDIA NIM,
// Groq, LM Studio, OpenAI itself, and any server speaking the same protocol.
import { streamLines, ensureOk, parseToolArgs, requireStreamEnd } from './util.js'

// GET {baseUrl}/models — supported by OpenRouter, NVIDIA NIM, Groq, LM Studio, OpenAI.
export async function listModels(config) {
  const res = await fetch(`${config.baseUrl.replace(/\/+$/, '')}/models`, {
    headers: config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {},
    signal: AbortSignal.timeout(10_000),
  })
  await ensureOk(res)
  const data = await res.json()
  const raw = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : []
  return raw
    .map((m) => ({ name: m.id || m.name }))
    .filter((m) => typeof m.name === 'string' && m.name)
    .sort((a, b) => a.name.localeCompare(b.name))
}

function toOpenAIMessages(messages, system) {
  const out = [{ role: 'system', content: system }]
  for (const m of messages) {
    if (m.role === 'assistant') {
      const msg = { role: 'assistant', content: m.content || '' }
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: JSON.stringify(c.args) },
        }))
      }
      out.push(msg)
    } else if (m.role === 'tool') {
      out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content })
    } else {
      out.push({ role: 'user', content: m.content })
    }
  }
  return out
}

export async function* chat({ messages, tools, model, system, config, signal }) {
  const res = await fetch(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      stream: true,
      stream_options: { include_usage: true },
      messages: toOpenAIMessages(messages, system),
      ...(tools?.length ? {
        tools: tools.map((t) => ({
          type: 'function',
          function: { name: t.name, description: t.description, parameters: t.parameters },
        })),
      } : {}),
    }),
  })
  await ensureOk(res)

  const pending = new Map() // tool call index -> { id, name, argsText }
  let usage = null
  let served = null
  let complete = false
  let reason = null
  for await (const line of streamLines(res)) {
    if (!line.startsWith('data:')) continue
    const payload = line.slice(5).trim()
    if (payload === '[DONE]') { complete = true; break }
    if (!payload) continue
    let data
    try { data = JSON.parse(payload) } catch { throw new Error('Invalid OpenAI-compatible stream frame. No pending tools were run.') }
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
    if (data.model && !served) {
      served = data.model
      yield { type: 'meta', model: served } // which model the server ACTUALLY used
    }
    if (data.usage) usage = { input: data.usage.prompt_tokens || 0, output: data.usage.completion_tokens || 0 }
    const choice = data.choices?.[0]
    if (choice?.finish_reason) {
      reason = choice.finish_reason
      complete = true
      if (reason === 'length' || reason === 'content_filter') {
        throw new Error(`Provider stopped the stream (${reason}). No pending tools were run.`)
      }
    }
    const delta = choice?.delta
    if (!delta) continue
    if (delta.content) yield { type: 'text', text: delta.content }
    for (const tc of delta.tool_calls || []) {
      const idx = tc.index ?? 0
      const slot = pending.get(idx) || { id: tc.id || `call_${idx}_${Date.now()}`, name: '', argsText: '' }
      if (tc.id) slot.id = tc.id
      if (tc.function?.name) slot.name += tc.function.name
      if (tc.function?.arguments) slot.argsText += tc.function.arguments
      pending.set(idx, slot)
    }
  }

  requireStreamEnd(complete, 'OpenAI-compatible')
  if (pending.size) {
    if (reason && !['tool_calls', 'function_call', 'stop'].includes(reason)) {
      throw new Error(`Incomplete tool call (finish reason: ${reason}). No pending tools were run.`)
    }
    const calls = [...pending.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, s]) => {
        return { id: s.id, name: s.name, args: parseToolArgs(s.argsText, s.name, tools) }
      })
    if (new Set(calls.map((call) => call.id)).size !== calls.length) {
      throw new Error('Duplicate tool call IDs. No pending tools were run.')
    }
    yield { type: 'tool_calls', calls }
  }
  if (usage) yield { type: 'usage', ...usage }
}
