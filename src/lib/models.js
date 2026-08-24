// Model-list filtering. PURE (no DOM) — unit-tested.
//
// A plain substring match fails on real model ids: filtering "nemotron-ultra" misses
// "nvidia/nemotron-3-ultra-550b-a55b" because of the "3-" in the middle, while matching
// the visually similar "llama-3.1-nemotron-ultra-253b". Splitting the query into tokens
// and requiring each one to appear anywhere makes vendor naming irrelevant.

const tokenize = (s) => String(s ?? '').toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean)

export function matchesModelQuery(name, query) {
  const tokens = tokenize(query)
  if (!tokens.length) return true
  const hay = String(name ?? '').toLowerCase()
  return tokens.every((t) => hay.includes(t))
}

export function filterModels(models, query) {
  const tokens = tokenize(query)
  if (!tokens.length) return models || []
  return (models || []).filter((m) => matchesModelQuery(m?.name, query))
}
