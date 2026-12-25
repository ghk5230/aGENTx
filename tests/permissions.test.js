import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { permissionScope, matchesAllowRule } from '../electron/agent/tools.js'

const cwd = path.resolve('test-workspace')

describe('permissionScope', () => {
  it('is the exact command for run_command', () => {
    expect(permissionScope('run_command', { command: 'npm test' }, cwd)).toBe('npm test')
  })
  it('is the resolved lowercase path for file mutations', () => {
    expect(permissionScope('write_file', { path: path.join('SRC', 'App.js') }, cwd))
      .toBe(path.join(cwd, 'src', 'app.js').toLowerCase())
    if (process.platform === 'win32') {
      expect(permissionScope('write_file', { path: 'SRC\\App.js' }, cwd))
        .toBe(path.join(cwd, 'src', 'app.js').toLowerCase())
    }
  })
  it('is * for other tools', () => {
    expect(permissionScope('read_file', { path: 'x' }, cwd)).toBe('*')
  })
})

describe('matchesAllowRule', () => {
  it('matches an exact command and nothing else', () => {
    const rules = [{ tool: 'run_command', scope: 'npm test' }]
    expect(matchesAllowRule(rules, 'run_command', { command: 'npm test' }, cwd)).toBe(true)
    expect(matchesAllowRule(rules, 'run_command', { command: 'npm test --watch' }, cwd)).toBe(false)
  })

  it('matches file paths case-insensitively', () => {
    const rules = [{ tool: 'edit_file', scope: path.join(cwd, 'a.txt').toLowerCase() }]
    expect(matchesAllowRule(rules, 'edit_file', { path: 'A.TXT' }, cwd)).toBe(true)
    expect(matchesAllowRule(rules, 'edit_file', { path: 'b.txt' }, cwd)).toBe(false)
  })

  it('does not let a write_file rule allow edit_file', () => {
    const rules = [{ tool: 'write_file', scope: path.join(cwd, 'a.txt').toLowerCase() }]
    expect(matchesAllowRule(rules, 'edit_file', { path: 'a.txt' }, cwd)).toBe(false)
  })

  it('honors legacy wildcard rules migrated from autoAllow', () => {
    const rules = [{ tool: 'run_command', scope: '*' }]
    expect(matchesAllowRule(rules, 'run_command', { command: 'anything at all' }, cwd)).toBe(true)
  })

  it('is false for empty or missing rules', () => {
    expect(matchesAllowRule([], 'run_command', { command: 'x' }, cwd)).toBe(false)
    expect(matchesAllowRule(undefined, 'run_command', { command: 'x' }, cwd)).toBe(false)
  })
})
