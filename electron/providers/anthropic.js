import { streamLines, ensureOk, parseToolArgs, requireStreamEnd } from './util.js'

function toAnthropicMessages(messages) {
  const out = []
  for (const m of messages) {
    if (m.role === 'assistant') {
      const content = []
      if (m.content) content.push({ type: 'text', text: m.content })
      for (const c of m.toolCalls || []) {
        content.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args })
      }
      out.push({ role: 'assistant', content: content.length ? content : [{ type: 'text', text: '(empty)' }] })
    } else if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }
      const last = out[out.length - 1]
      // Consecutive tool results must share one user message.
      if (last?.role === 'user' && Array.isArray(last.content) && last.content[0]?.type === 'tool_result') {
        last.content.push(block)
      } else {
        out.push({ role: 'user', content: [block] })
      }
    } else {
      out.push({ role: 'user', content: m.content })
    }
  }
  return out
}

export async function* chat({ messages, tools, model, system, config, signal }) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': config.apiKey || '',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      system,
      max_tokens: 8192,
      stream: true,
      messages: toAnthropicMessages(messages),
      ...(tools?.length ? {
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
      } : {}),
    }),
  })
  await ensureOk(res)

  const usage = { input: 0, output: 0 }
  const blocks = new Map() // index -> { type, id, name, json }
  const calls = []
  let complete = false
  for await (const line of streamLines(res)) {
    if (!line.startsWith('data:')) continue
    const payload = line.slice(5).trim()
    if (!payload) continue
    let ev
    try { ev = JSON.parse(payload) } catch { throw new Error('Invalid Anthropic stream frame. No pending tools were run.') }
    switch (ev.type) {
      case 'message_start':
        usage.input += ev.message?.usage?.input_tokens || 0
        if (ev.message?.model) yield { type: 'meta', model: ev.message.model }
        break
      case 'content_block_start': {
        const b = ev.content_block
        blocks.set(ev.index, { type: b.type, id: b.id, name: b.name, json: '', input: b.input })
        break
      }
      case 'content_block_delta': {
        const d = ev.delta
        if (d.type === 'text_delta') yield { type: 'text', text: d.text }
        else if (d.type === 'input_json_delta') {
          const b = blocks.get(ev.index)
          if (b) b.json += d.partial_json
        }
        break
      }
      case 'content_block_stop': {
        const b = blocks.get(ev.index)
        if (b?.type === 'tool_use') {
          const args = parseToolArgs(b.json || b.input, b.name, tools)
          calls.push({ id: b.id, name: b.name, args })
        }
        blocks.delete(ev.index)
        break
      }
      case 'message_delta':
        usage.output = ev.usage?.output_tokens ?? usage.output
        if (['max_tokens', 'model_context_window_exceeded', 'refusal'].includes(ev.delta?.stop_reason)) {
          throw new Error(`Anthropic stopped the stream (${ev.delta.stop_reason}). No pending tools were run.`)
        }
        break
      case 'message_stop':
        complete = true
        break
      case 'error':
        throw new Error(ev.error?.message || 'Anthropic stream error')
    }
  }
  requireStreamEnd(complete && blocks.size === 0, 'Anthropic')
  if (calls.some((call) => !call.id) || new Set(calls.map((call) => call.id)).size !== calls.length) {
    throw new Error('Missing or duplicate tool call IDs. No pending tools were run.')
  }
  if (calls.length) yield { type: 'tool_calls', calls }
  yield { type: 'usage', ...usage }
}
