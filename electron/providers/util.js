// Shared streaming helpers for provider HTTP responses.

// Yields complete text lines from a fetch response body (NDJSON or SSE).
export async function* streamLines(res) {
  const decoder = new TextDecoder()
  let buf = ''
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true })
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
