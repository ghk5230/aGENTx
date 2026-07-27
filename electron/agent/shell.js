// Shell selection for run_command. Pure Node (no electron imports) and fully
// injectable, so platform behaviour is unit-testable from any host OS.
//
// Windows: PowerShell 7+ (pwsh) when it's on PATH, else Windows PowerShell.
// POSIX:   the user's $SHELL, else /bin/bash.
// Both families take the command as the FINAL argv entry, so callers can always
// spawn with [...args, command] regardless of platform.
import { existsSync } from 'node:fs'
import path from 'node:path'

export const DEFAULT_COMMAND_TIMEOUT_SEC = 120
export const MIN_COMMAND_TIMEOUT_SEC = 5
export const MAX_COMMAND_TIMEOUT_SEC = 3600

const POWERSHELL_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command']

// Resolve an executable against PATH the way the OS would. Injectable so tests
// don't depend on what happens to be installed on the machine running them.
export function onPath(bin, env = process.env, platform = process.platform) {
  const raw = env.PATH || env.Path || ''
  if (!raw) return false
  const exts = platform === 'win32'
    ? (env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)
    : ['']
  return raw.split(path.delimiter).filter(Boolean).some((dir) =>
    exts.some((ext) => {
      try { return existsSync(path.join(dir, bin + ext)) } catch { return false }
    }))
}

export function getShell({ platform = process.platform, env = process.env, exists = onPath } = {}) {
  if (platform === 'win32') {
    const hasPwsh = exists('pwsh', env, platform)
    return {
      shellName: hasPwsh ? 'pwsh' : 'powershell',
      cmd: hasPwsh ? 'pwsh' : 'powershell.exe',
      args: POWERSHELL_ARGS,
    }
  }
  const configured = typeof env.SHELL === 'string' ? env.SHELL.trim() : ''
  const cmd = configured || '/bin/bash'
  return { shellName: path.basename(cmd), cmd, args: ['-c'] }
}

// argv for spawn(): the command always lands last.
export function spawnArgsFor(shell, command) {
  return [...shell.args, command]
}

// Only real numbers and numeric strings count; null/undefined/objects fall back to
// the default rather than coercing to 0 and clamping to the minimum.
export function clampTimeoutSec(value) {
  const n = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value)
    : NaN
  if (!Number.isFinite(n)) return DEFAULT_COMMAND_TIMEOUT_SEC
  return Math.min(Math.max(Math.round(n), MIN_COMMAND_TIMEOUT_SEC), MAX_COMMAND_TIMEOUT_SEC)
}
