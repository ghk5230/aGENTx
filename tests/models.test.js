import { describe, it, expect } from 'vitest'
import { matchesModelQuery, filterModels } from '../src/lib/models.js'

// The real pair that exposed this: a substring filter for "nemotron-ultra" matched the
// 253b but not the 550b, because the latter reads "nemotron-3-ultra".
const ULTRA_550 = 'nvidia/nemotron-3-ultra-550b-a55b'
const ULTRA_253 = 'nvidia/llama-3.1-nemotron-ultra-253b-v1'

describe('matchesModelQuery', () => {
  it('matches across separators that break a plain substring search', () => {
    expect(ULTRA_550.includes('nemotron-ultra')).toBe(false) // why the old filter failed
    expect(matchesModelQuery(ULTRA_550, 'nemotron-ultra')).toBe(true)
    expect(matchesModelQuery(ULTRA_550, 'nemotron ultra')).toBe(true)
    expect(matchesModelQuery(ULTRA_550, 'ultra nemotron')).toBe(true)
  })

  it('still matches the other model, so filtering stays inclusive', () => {
    expect(matchesModelQuery(ULTRA_253, 'nemotron-ultra')).toBe(true)
  })

  it('matches on partial tokens like a size', () => {
    expect(matchesModelQuery(ULTRA_550, '550')).toBe(true)
    expect(matchesModelQuery(ULTRA_253, '550')).toBe(false)
  })

  it('requires every token to be present', () => {
    expect(matchesModelQuery(ULTRA_550, 'nemotron llama')).toBe(false)
    expect(matchesModelQuery(ULTRA_253, 'nemotron llama')).toBe(true)
  })

  it('keeps version dots usable', () => {
    expect(matchesModelQuery(ULTRA_253, '3.1')).toBe(true)
    expect(matchesModelQuery(ULTRA_550, '3.1')).toBe(false)
  })

  it('is case-insensitive and treats an empty query as match-all', () => {
    expect(matchesModelQuery(ULTRA_550, 'NEMOTRON')).toBe(true)
    for (const q of ['', '   ', '---', null, undefined]) {
      expect(matchesModelQuery(ULTRA_550, q)).toBe(true)
    }
  })

  it('does not crash on a missing name', () => {
    expect(matchesModelQuery(undefined, 'x')).toBe(false)
    expect(matchesModelQuery(null, '')).toBe(true)
  })
})

describe('filterModels', () => {
  const models = [{ name: ULTRA_550 }, { name: ULTRA_253 }, { name: 'meta/llama-3.3-70b-instruct' }]

  it('returns both nemotron models for the query that used to hide one', () => {
    expect(filterModels(models, 'nemotron-ultra').map((m) => m.name)).toEqual([ULTRA_550, ULTRA_253])
  })

  it('preserves input order and returns everything for an empty query', () => {
    expect(filterModels(models, '')).toHaveLength(3)
    expect(filterModels(models, 'llama').map((m) => m.name)).toEqual([ULTRA_253, 'meta/llama-3.3-70b-instruct'])
  })

  it('handles missing input', () => {
    expect(filterModels(undefined, 'x')).toEqual([])
    expect(filterModels([], 'x')).toEqual([])
  })
})
