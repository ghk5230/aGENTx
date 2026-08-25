// Context-window size estimation for the live meter. Ollama is exact (we set
// num_ctx ourselves); cloud models use a substring lookup with a 128k fallback.
const KNOWN = [
  ['claude', 200_000],
  ['gpt-4.1', 1_047_576],
  ['gpt-4o', 128_000],
  ['o4', 200_000],
  ['nemotron', 131_072],
  ['deepseek', 128_000],
  ['llama-4', 1_000_000],
  ['llama', 131_072],
  ['qwen', 131_072],
  ['kimi', 262_144],
  ['mistral', 131_072],
  ['mixtral', 32_768],
  ['gemma', 128_000],
  ['gemini', 1_048_576],
]

export function contextWindowFor(session, settings) {
  if (session.provider === 'ollama') return settings?.ollama?.numCtx || 16384
  const model = (session.model || '').toLowerCase()
  for (const [key, size] of KNOWN) if (model.includes(key)) return size
  return 128_000
}

// Rough token count for providers that never report usage (many OpenAI-compatible
// gateways silently ignore stream_options.include_usage). ~4 chars per token is the
// usual English/code approximation — good enough for a meter, never billing.
const tokensForChars = (chars) => Math.max(0, Math.ceil(chars / 4))
export const estimateTokens = (text) => tokensForChars(String(text ?? '').length)

// Input side of an estimate: the system prompt plus every message actually sent.
// Attachment text is already folded into content by the time this is called.
export function estimateUsage(messages, system, replyText) {
  let chars = String(system ?? '').length
  for (const m of messages || []) {
    chars += String(m?.content ?? '').length
    for (const c of m?.toolCalls || []) {
      chars += String(c?.name ?? '').length + JSON.stringify(c?.args ?? {}).length
    }
  }
  return { input: tokensForChars(chars), output: estimateTokens(replyText) }
}

export const fmtK = (n) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M`
  : n >= 1000 ? `${Math.round(n / 1000)}k`
  : String(n)
