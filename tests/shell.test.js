import { describe, it, expect } from 'vitest'
import {
  getShell, spawnArgsFor, clampTimeoutSec, onPath,
  DEFAULT_COMMAND_TIMEOUT_SEC, MIN_COMMAND_TIMEOUT_SEC, MAX_COMMAND_TIMEOUT_SEC,
} from '../electron/agent/shell.js'

// platform/env/exists are injected, so these run identically on any host OS.
const win = (hasPwsh) => getShell({ platform: 'win32', env: {}, exists: () => hasPwsh })

describe('getShell on Windows', () => {
  it('prefers pwsh when it is on PATH', () => {
    const s = win(true)
    expect(s).toMatchObject({ shellName: 'pwsh', cmd: 'pwsh' })
    expect(s.args).toContain('-Command')
    expect(s.args).toContain('-NonInteractive')
  })

  it('falls back to Windows PowerShell when pwsh is absent', () => {
    expect(win(false)).toMatchObject({ shellName: 'powershell', cmd: 'powershell.exe' })
  })

  it('always passes -NoProfile so user profiles cannot alter behaviour', () => {
    for (const s of [win(true), win(false)]) expect(s.args).toContain('-NoProfile')
  })
})

describe('getShell on POSIX', () => {
  it('uses $SHELL when set', () => {
    const s = getShell({ platform: 'linux', env: { SHELL: '/usr/bin/zsh' } })
    expect(s).toMatchObject({ shellName: 'zsh', cmd: '/usr/bin/zsh', args: ['-c'] })
  })

  it('falls back to /bin/bash when $SHELL is missing or blank', () => {
    for (const env of [{}, { SHELL: '   ' }]) {
      expect(getShell({ platform: 'linux', env })).toMatchObject({ shellName: 'bash', cmd: '/bin/bash' })
    }
  })

  it('works the same on darwin', () => {
    const s = getShell({ platform: 'darwin', env: { SHELL: '/bin/zsh' } })
    expect(s).toMatchObject({ shellName: 'zsh', cmd: '/bin/zsh', args: ['-c'] })
  })
})

describe('spawnArgsFor', () => {
  it('puts the command last on every platform', () => {
    const cmd = 'echo hello'
    for (const shell of [win(true), win(false), getShell({ platform: 'linux', env: {} })]) {
      const argv = spawnArgsFor(shell, cmd)
      expect(argv.at(-1)).toBe(cmd)
      expect(argv.slice(0, -1)).toEqual(shell.args)
    }
  })

  it('does not mutate the shell descriptor', () => {
    const shell = getShell({ platform: 'linux', env: {} })
    spawnArgsFor(shell, 'ls')
    expect(shell.args).toEqual(['-c'])
  })
})

describe('onPath', () => {
  it('reports false when PATH is empty', () => {
    expect(onPath('pwsh', {}, 'win32')).toBe(false)
  })

  it('finds a real executable directory entry', () => {
    // node's own directory is on PATH in any environment running these tests
    const dir = process.execPath.replace(/[\\/][^\\/]+$/, '')
    expect(onPath('node', { PATH: dir, PATHEXT: '.EXE' }, process.platform)).toBe(true)
    expect(onPath('definitely-not-a-real-binary', { PATH: dir, PATHEXT: '.EXE' }, process.platform)).toBe(false)
  })
})

describe('clampTimeoutSec', () => {
  it('keeps sane values and rounds', () => {
    expect(clampTimeoutSec(300)).toBe(300)
    expect(clampTimeoutSec(30.6)).toBe(31)
  })

  it('clamps out-of-range values to the bounds', () => {
    expect(clampTimeoutSec(0)).toBe(MIN_COMMAND_TIMEOUT_SEC)
    expect(clampTimeoutSec(-5)).toBe(MIN_COMMAND_TIMEOUT_SEC)
    expect(clampTimeoutSec(99_999)).toBe(MAX_COMMAND_TIMEOUT_SEC)
  })

  it('falls back to the default for junk input', () => {
    for (const bad of [undefined, null, 'abc', NaN, {}]) {
      expect(clampTimeoutSec(bad)).toBe(DEFAULT_COMMAND_TIMEOUT_SEC)
    }
  })
})
