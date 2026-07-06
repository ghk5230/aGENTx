import { describe, it, expect } from 'vitest'
import { normalizeSettings, normalizeSession, DEFAULT_SETTINGS } from '../electron/store-normalize.js'

describe('normalizeSettings', () => {
  it('returns defaults for garbage input', () => {
    for (const raw of [null, undefined, 'nope', 42, []]) {
      const s = normalizeSettings(raw)
      expect(s.defaultProvider).toBe(DEFAULT_SETTINGS.defaultProvider)
      expect(s.permissionMode).toBe(DEFAULT_SETTINGS.permissionMode)
    }
  })

  it('clamps teamSize to 2-10 and numCtx to >= 1024', () => {
    expect(normalizeSettings({ teamSize: 99 }).teamSize).toBe(10)
    expect(normalizeSettings({ teamSize: 0 }).teamSize).toBe(2)
    expect(normalizeSettings({ teamSize: 'lots' }).teamSize).toBe(4)
    expect(normalizeSettings({ ollama: { numCtx: 12 } }).ollama.numCtx).toBe(1024)
    expect(normalizeSettings({ ollama: { numCtx: '16k' } }).ollama.numCtx).toBe(16384)
  })

  it('rejects invalid enum values', () => {
    expect(normalizeSettings({ permissionMode: 'yolo!!' }).permissionMode).toBe('ask-edits')
    expect(normalizeSettings({ defaultProvider: 'skynet' }).defaultProvider).toBe('ollama')
  })

  it('stamps the schema version', () => {
    expect(normalizeSettings({}).schemaVersion).toBe(2)
  })
})

describe('normalizeSession', () => {
  const minimal = { id: 'abc', cwd: 'E:\\proj' }

  it('returns null for unusable input', () => {
    expect(normalizeSession(null)).toBeNull()
    expect(normalizeSession({})).toBeNull()
    expect(normalizeSession({ id: 42 })).toBeNull()
  })

  it('fills defaults for old sessions missing new fields', () => {
    const s = normalizeSession(minimal)
    expect(s.messages).toEqual([])
    expect(s.chatMessages).toEqual([])
    expect(s.usage).toEqual({ input: 0, output: 0 })
    expect(s.chatUsage).toEqual({ input: 0, output: 0 })
    expect(s.allowRules).toEqual([])
    expect(s.schemaVersion).toBe(2)
  })

  it('migrates legacy autoAllow arrays into wildcard allowRules', () => {
    const s = normalizeSession({ ...minimal, autoAllow: ['run_command', 'write_file'] })
    expect(s.allowRules).toContainEqual({ tool: 'run_command', scope: '*' })
    expect(s.allowRules).toContainEqual({ tool: 'write_file', scope: '*' })
  })

  it('keeps existing scoped allowRules and drops malformed ones', () => {
    const s = normalizeSession({
      ...minimal,
      allowRules: [{ tool: 'run_command', scope: 'npm test' }, { tool: 42 }, 'junk'],
      autoAllow: ['run_command'],
    })
    expect(s.allowRules).toContainEqual({ tool: 'run_command', scope: 'npm test' })
    expect(s.allowRules).toContainEqual({ tool: 'run_command', scope: '*' })
    expect(s.allowRules).toHaveLength(2)
  })

  it('repairs corrupt usage values', () => {
    const s = normalizeSession({ ...minimal, usage: { input: 'many', output: 7 }, chatUsage: null })
    expect(s.usage).toEqual({ input: 0, output: 7 })
    expect(s.chatUsage).toEqual({ input: 0, output: 0 })
  })

  it('defaults and preserves lastContext for the context meter', () => {
    expect(normalizeSession(minimal).lastContext).toEqual({ agent: 0, chat: 0 })
    const s = normalizeSession({ ...minimal, lastContext: { agent: 12345, chat: 'bad' } })
    expect(s.lastContext).toEqual({ agent: 12345, chat: 0 })
  })
})
