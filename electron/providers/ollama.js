import { streamLines, ensureOk, parseToolArgs, requireStreamEnd } from './util.js'

const host = (config) => (config.host || 'http://localhost:11434').replace(/\/+$/, '')

function toOllamaMessages(messages) {
  return messages.map((m) => {
    if (m.role === 'assistant') {
      const out = { role: 'assistant', content: m.content || '' }
      if (m.toolCalls?.length) {
        out.tool_calls = m.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.args } }))
      }
      return out
    }
    if (m.role === 'tool') return { role: 'tool', tool_name: m.toolName, content: m.content }
    return { role: 'user', content: m.content }
  })
}

// Yields { type:'text', text } | { type:'tool_calls', calls } | { type:'usage', input, output }
export async function* chat({ messages, tools, model, system, config, signal }) {
  const res = await fetch(`${host(config)}/api/chat`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: true,
      messages: [{ role: 'system', content: system }, ...toOllamaMessages(messages)],
      ...(tools?.length ? {
        tools: tools.map((t) => ({
          type: 'function',
          function: { name: t.name, description: t.description, parameters: t.parameters },
        })),
      } : {}),
      options: { num_ctx: config.numCtx || 16384 },
    }),
  })
  await ensureOk(res)

  const calls = []
  let served = null
  let complete = false
  for await (const line of streamLines(res)) {
    let data
    try { data = JSON.parse(line) } catch { throw new Error('Invalid Ollama stream frame. No pending tools were run.') }
    if (data.error) throw new Error(data.error)
    if (data.model && !served) {
      served = data.model
      yield { type: 'meta', model: served }
    }
    const msg = data.message
    if (msg?.content) yield { type: 'text', text: msg.content }
    for (const c of msg?.tool_calls || []) {
      const name = c.function?.name
      const args = parseToolArgs(c.function?.arguments, name, tools)
      calls.push({ id: `call_${calls.length}_${Date.now()}`, name, args })
    }
    if (data.done === true) {
      if (data.done_reason === 'length') throw new Error('Ollama reached its output limit. No pending tools were run.')
      complete = true
      yield { type: 'usage', input: data.prompt_eval_count || 0, output: data.eval_count || 0 }
    }
  }
  requireStreamEnd(complete, 'Ollama')
  if (calls.length) yield { type: 'tool_calls', calls }
}

export async function listModels(config) {
  const res = await fetch(`${host(config)}/api/tags`)
  await ensureOk(res)
  const data = await res.json()
  return (data.models || []).map((m) => ({ name: m.name, size: m.size }))
}

// Pull any model from the Ollama registry by name — not limited to installed ones.
export async function* pull(config, name) {
  const res = await fetch(`${host(config)}/api/pull`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: name, stream: true }),
  })
  await ensureOk(res)
  for await (const line of streamLines(res)) {
    let d
    try { d = JSON.parse(line) } catch { continue }
    if (d.error) throw new Error(d.error)
    yield { status: d.status, completed: d.completed, total: d.total }
  }
}
