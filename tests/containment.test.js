import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { resolveSafe } from '../electron/agent/tools.js'

const base = path.resolve('test-workspace')

describe('resolveSafe (workspace containment)', () => {
  it('resolves relative paths inside the workspace', () => {
    expect(resolveSafe(base, 'src/app.js')).toBe(path.join(base, 'src', 'app.js'))
  })

  it('allows the workspace root itself', () => {
    expect(resolveSafe(base, '.')).toBe(base)
    expect(resolveSafe(base, undefined)).toBe(base)
  })

  it('rejects relative escapes', () => {
    expect(() => resolveSafe(base, path.join('..', '..', 'secrets.txt'))).toThrow(/escapes the workspace/i)
    if (process.platform === 'win32') {
      expect(() => resolveSafe(base, '..\\..\\secrets.txt')).toThrow(/escapes the workspace/i)
    }
    expect(() => resolveSafe(base, '../outside.txt')).toThrow(/escapes the workspace/i)
    expect(() => resolveSafe(base, 'sub/../../outside.txt')).toThrow(/escapes the workspace/i)
  })

  it('allows absolute paths inside the workspace, case-insensitively', () => {
    const upper = path.join(base, 'SRC', 'APP.JS').toUpperCase()
    expect(resolveSafe(base, upper).toLowerCase()).toBe(path.join(base, 'src', 'app.js').toLowerCase())
  })

  it('rejects absolute paths outside the workspace', () => {
    expect(() => resolveSafe(base, path.resolve('somewhere-else', 'f.txt'))).toThrow(/escapes the workspace/i)
  })

  it('does not treat a sibling with the same prefix as inside', () => {
    expect(() => resolveSafe(base, `${base}-evil\\f.txt`)).toThrow(/escapes the workspace/i)
  })
})
