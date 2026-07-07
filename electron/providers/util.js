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
