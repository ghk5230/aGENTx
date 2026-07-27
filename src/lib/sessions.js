// Pure helpers for the sessions sidebar. No DOM, no electron — unit-tested.

const DAY = 86_400_000

// Local-time midnight, so buckets flip at the user's midnight rather than 24h windows.
const startOfDay = (ts) => {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export const BUCKET_ORDER = ['Today', 'Yesterday', 'Previous 7 days', 'Previous 30 days', 'Older']

export function bucketFor(updatedAt, now = Date.now()) {
  const today = startOfDay(now)
  if (updatedAt >= today) return 'Today'
  if (updatedAt >= today - DAY) return 'Yesterday'
  if (updatedAt >= today - 6 * DAY) return 'Previous 7 days'
  if (updatedAt >= today - 29 * DAY) return 'Previous 30 days'
  return 'Older'
}

// Newest first within each bucket; empty buckets are omitted entirely.
export function groupSessions(sessions, now = Date.now()) {
  const buckets = new Map()
  for (const s of [...(sessions || [])].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))) {
    const label = bucketFor(s.updatedAt || 0, now)
    if (!buckets.has(label)) buckets.set(label, [])
    buckets.get(label).push(s)
  }
  return BUCKET_ORDER.filter((l) => buckets.has(l)).map((label) => ({ label, sessions: buckets.get(label) }))
}

// Matches the title or any part of the project path, so "aGENTx" finds every
// session opened in that folder regardless of what the session was titled.
export function filterSessions(sessions, query) {
  const q = (query || '').trim().toLowerCase()
  if (!q) return sessions || []
  return (sessions || []).filter((s) =>
    (s.title || '').toLowerCase().includes(q) || (s.cwd || '').toLowerCase().includes(q))
}

// Last path segment of a working directory, for the per-row project label.
export function folderName(cwd) {
  if (!cwd) return ''
  const trimmed = String(cwd).replace(/[\\/]+$/, '')
  const parts = trimmed.split(/[\\/]/)
  return parts[parts.length - 1] || trimmed
}
