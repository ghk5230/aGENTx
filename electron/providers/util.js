// Shared streaming helpers for provider HTTP responses.

// Yields complete text lines from a fetch response body (NDJSON or SSE).
// Guards against silently stalled streams: if no bytes arrive for idleMs,
// the turn fails with a clear error instead of hanging forever.
export async function* streamLines(res, idleMs = 180_000) {
  const decoder = new TextDecoder()
  let buf = ''
  const it = res.body[Symbol.asyncIterator]()
  while (true) {
    let timer
    const chunk = await Promise.race([
      it.next(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Stream stalled — no data received for ${idleMs / 1000}s. Check the provider/server and try again.`)), idleMs)
      }),
    ]).finally(() => clearTimeout(timer))
    if (chunk.done) break
    buf += decoder.decode(chunk.value, { stream: true })
    let idx
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '')
      buf = buf.slice(idx + 1)
      if (line) yield line
    }
  }
  if (buf.trim()) yield buf.trim()
}

export async function ensureOk(res) {
  if (!res.ok) {
    let body = ''
    try { body = await res.text() } catch {}
    throw new Error(`HTTP ${res.status} ${res.statusText}: ${body.slice(0, 600)}`)
  }
}

// Decode only complete JSON objects; never silently replace malformed tool arguments
// with {} (a write with missing content could otherwise become an empty file).
// A completed, argument-free call may omit its JSON only if the declared tool
// permits that. String values, including whitespace and escapes, stay untouched.
export function parseToolArgs(raw, name, tools) {
  const schema = tools?.find((tool) => tool.name === name)?.parameters
  if (typeof name !== 'string' || !name) throw new Error('Incomplete tool call: missing tool name.')
  let args = raw
  if (typeof raw === 'string') {
    if (!raw.trim() && schema && !schema.required?.length) args = {}
    else {
      try { args = JSON.parse(raw) }
      catch { throw new Error(`Invalid JSON arguments for tool "${name}". No pending tools were run.`) }
    }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error(`Invalid arguments for tool "${name}": expected a JSON object. No pending tools were run.`)
  }
  for (const key of schema?.required || []) {
    if (!Object.hasOwn(args, key) || args[key] == null) {
      throw new Error(`Incomplete arguments for tool "${name}": missing "${key}". No pending tools were run.`)
    }
  }
  return args
}

export function requireStreamEnd(complete, provider) {
  if (!complete) throw new Error(`${provider} stream ended before completion. No pending tools were run. Retry the turn.`)
}
