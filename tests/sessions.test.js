import { describe, it, expect } from 'vitest'
import { bucketFor, groupSessions, filterSessions, folderName, recentProjects } from '../src/lib/sessions.js'

// Fixed local-time "now": 2026-07-28, 15:00. Buckets are local-midnight based,
// so every fixture is built relative to this same local day.
const NOW = new Date(2026, 6, 28, 15, 0, 0).getTime()
const at = (y, m, d, h = 12, min = 0) => new Date(y, m, d, h, min).getTime()

describe('bucketFor', () => {
  it('buckets by local calendar day, not rolling 24h windows', () => {
    expect(bucketFor(at(2026, 6, 28, 0, 1), NOW)).toBe('Today')     // just after midnight
    expect(bucketFor(at(2026, 6, 28, 14, 59), NOW)).toBe('Today')
    expect(bucketFor(at(2026, 6, 27, 23, 59), NOW)).toBe('Yesterday') // 15h ago, still yesterday
  })

  it('covers the wider ranges', () => {
    expect(bucketFor(at(2026, 6, 25), NOW)).toBe('Previous 7 days')
    expect(bucketFor(at(2026, 6, 22), NOW)).toBe('Previous 7 days')
    expect(bucketFor(at(2026, 6, 10), NOW)).toBe('Previous 30 days')
    expect(bucketFor(at(2026, 5, 1), NOW)).toBe('Older')
    expect(bucketFor(0, NOW)).toBe('Older')
  })
})

describe('groupSessions', () => {
  const sessions = [
    { id: 'old', updatedAt: at(2026, 4, 2) },
    { id: 'today-early', updatedAt: at(2026, 6, 28, 9) },
    { id: 'week', updatedAt: at(2026, 6, 24) },
    { id: 'today-late', updatedAt: at(2026, 6, 28, 14) },
    { id: 'yest', updatedAt: at(2026, 6, 27) },
  ]

  it('orders buckets and sorts newest first inside each', () => {
    const groups = groupSessions(sessions, NOW)
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday', 'Previous 7 days', 'Older'])
    expect(groups[0].sessions.map((s) => s.id)).toEqual(['today-late', 'today-early'])
  })

  it('omits empty buckets and never loses a session', () => {
    const groups = groupSessions(sessions, NOW)
    expect(groups.some((g) => g.label === 'Previous 30 days')).toBe(false)
    expect(groups.reduce((n, g) => n + g.sessions.length, 0)).toBe(sessions.length)
  })

  it('does not mutate the input array', () => {
    const input = [...sessions]
    groupSessions(input, NOW)
    expect(input.map((s) => s.id)).toEqual(sessions.map((s) => s.id))
  })

  it('handles empty and missing input', () => {
    expect(groupSessions([], NOW)).toEqual([])
    expect(groupSessions(undefined, NOW)).toEqual([])
  })

  it('treats a missing updatedAt as Older rather than crashing', () => {
    const groups = groupSessions([{ id: 'x' }], NOW)
    expect(groups).toEqual([{ label: 'Older', sessions: [{ id: 'x' }] }])
  })
})

describe('filterSessions', () => {
  const sessions = [
    { id: 'a', title: 'Fix login bug', cwd: 'E:\\Projects\\aGENTx' },
    { id: 'b', title: 'Write tests', cwd: '/home/me/website' },
    { id: 'c', title: 'Refactor', cwd: null },
  ]

  it('returns everything for an empty or whitespace query', () => {
    expect(filterSessions(sessions, '')).toHaveLength(3)
    expect(filterSessions(sessions, '   ')).toHaveLength(3)
  })

  it('matches the title case-insensitively', () => {
    expect(filterSessions(sessions, 'LOGIN').map((s) => s.id)).toEqual(['a'])
  })

  it('matches any part of the project path', () => {
    expect(filterSessions(sessions, 'agentx').map((s) => s.id)).toEqual(['a'])
    expect(filterSessions(sessions, 'home/me').map((s) => s.id)).toEqual(['b'])
  })

  it('survives missing fields and returns [] for no match', () => {
    expect(filterSessions(sessions, 'refactor').map((s) => s.id)).toEqual(['c'])
    expect(filterSessions(sessions, 'zzzz')).toEqual([])
  })
})

describe('recentProjects', () => {
  const sessions = [
    { id: 'a1', cwd: 'E:\\Projects\\aGENTx', updatedAt: at(2026, 6, 28, 9) },
    { id: 'a2', cwd: 'E:\\Projects\\aGENTx', updatedAt: at(2026, 6, 28, 14) },
    { id: 'b1', cwd: '/home/me/website', updatedAt: at(2026, 6, 27) },
    { id: 'c1', cwd: null, updatedAt: at(2026, 6, 26) },
  ]

  it('collapses sessions into distinct folders, newest first', () => {
    const out = recentProjects(sessions)
    expect(out.map((p) => p.name)).toEqual(['aGENTx', 'website'])
    expect(out[0].count).toBe(2)
  })

  it('points at the newest session in each folder', () => {
    expect(recentProjects(sessions)[0].lastSessionId).toBe('a2')
  })

  it('skips sessions with no working directory', () => {
    expect(recentProjects(sessions).some((p) => p.cwd == null)).toBe(false)
  })

  it('matches folders case-insensitively', () => {
    const out = recentProjects([
      { id: 'x', cwd: 'E:\\Projects\\aGENTx', updatedAt: 2 },
      { id: 'y', cwd: 'e:\\projects\\agentx', updatedAt: 1 },
    ])
    expect(out).toHaveLength(1)
    expect(out[0].count).toBe(2)
  })

  it('honours the limit and handles empty input', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, cwd: `/p/${i}`, updatedAt: i }))
    expect(recentProjects(many, 4)).toHaveLength(4)
    expect(recentProjects([], 4)).toEqual([])
    expect(recentProjects(undefined, 4)).toEqual([])
  })
})

describe('folderName', () => {
  it('takes the last segment of either path style', () => {
    expect(folderName('E:\\Projects\\aGENTx')).toBe('aGENTx')
    expect(folderName('/home/me/website')).toBe('website')
  })

  it('ignores trailing separators', () => {
    expect(folderName('E:\\Projects\\aGENTx\\')).toBe('aGENTx')
    expect(folderName('/home/me/website/')).toBe('website')
  })

  it('degrades gracefully', () => {
    expect(folderName('')).toBe('')
    expect(folderName(null)).toBe('')
    expect(folderName(undefined)).toBe('')
  })
})
