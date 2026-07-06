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

export const fmtK = (n) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M`
  : n >= 1000 ? `${Math.round(n / 1000)}k`
  : String(n)
