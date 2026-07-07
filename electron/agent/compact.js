// Pure helpers for automatic context compaction. No electron imports — unit-tested.

// Find a safe cut point: the largest user-message index that keeps at least
// `keepLast` messages intact. Cutting at a user message guarantees we never
// split an assistant/tool-result group (tool messages always follow their
// assistant message and precede the next user message).
export function pickCompactionCut(messages, keepLast = 6) {
  const maxCut = messages.length - keepLast
  for (let i = maxCut; i > 0; i--) {
    if (messages[i]?.role === 'user') return i
  }
  return 0
}

export function summaryRequest(messages) {
  const transcript = messages.map((m) => {
    if (m.role === 'tool') return `[tool ${m.toolName} result]: ${String(m.content).slice(0, 400)}`
    const calls = m.toolCalls?.length ? ` [called: ${m.toolCalls.map((c) => c.name).join(', ')}]` : ''
    return `${m.role}: ${String(m.content || '').slice(0, 1500)}${calls}`
  }).join('\n\n')
  return `Summarize this coding-agent conversation so work can continue seamlessly with the summary as the only memory of it. Capture: the user's goals, key decisions, files created/modified (paths!), important code facts discovered, current state, and any unfinished work. Be dense and specific — under 500 words. Output only the summary.\n\n---\n${transcript}`
}

export const compactedMessage = (summary) => ({
  role: 'user',
  content: `[Automatic context compaction — the earlier conversation was summarized to free context space. Treat this as accurate history:]\n\n${summary}`,
})
