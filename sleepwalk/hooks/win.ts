// Windows: readers for what the watcher (hooks/watcher.ps1) writes, and the
// commands the mod runs there. Nothing here calls `$`, so the tests call
// these directly.

import type { Battery, Watcher } from './facts'

/** The system the mod runs on. Anything that is not Windows takes the Mac's road. */
export type Os = 'macos' | 'windows'

/** The watcher touches its file every 5 s; older than this, it is gone. */
export const WATCHER_FRESH_MS = 30_000

/** What the watcher's folder says: who holds, the last reading, a lid setting not yet put back. */
export type WinFacts = {
  watcher: Watcher | null
  battery: Battery
  isLidChanged: boolean
  /** The pid in a watcher file gone stale, for one look at whether it still runs; else null. */
  stalePid: number | null
  /** True when the watcher file is a killed watcher's, to be deleted. */
  isLeftBehind: boolean
}

/** A Windows path with forward slashes, which Windows reads as well. */
export function slashes(path: string): string {
  return path.replaceAll('\\', '/')
}

/** True for `/Users/a` and for `C:/Users/a`. */
export function isAbsolute(path: string): boolean {
  return /^(\/|[A-Za-z]:\/)/.test(path)
}

/** The heartbeat folder, from `%LOCALAPPDATA%`. */
export function winBeatDir(local: string): string {
  return `${slashes(local).replace(/\/+$/, '')}/sleepwalk`
}

/**
 * Where the desktop app may keep one file per Code chat, likeliest first.
 * The Store build keeps them in `%LOCALAPPDATA%/Claude-Data/<its own name>`,
 * so each folder found there (`dataNames`) is tried; an older install keeps
 * them under `%APPDATA%`. A mod is not told the app's own path.
 */
export function winChatsDirs(input: { local: string; roaming: string; dataNames: readonly string[] }): string[] {
  const local = slashes(input.local).replace(/\/+$/, '')
  const roaming = slashes(input.roaming).replace(/\/+$/, '')
  const found = isAbsolute(local) ? input.dataNames.map(name => `${local}/Claude-Data/${name}/claude-code-sessions`) : []

  return isAbsolute(roaming) ? [...found, `${roaming}/Claude/claude-code-sessions`] : found
}

/** The watcher's own file, `<pid> <until> <floor>`; null when it does not read. */
export function winWatcher(text: string, dir: string): Watcher | null {
  const found = /^\uFEFF?(\d+) (\d+) (\d+)\s*$/.exec(text)
  if (!found) return null

  return { pid: Number(found[1]), until: Number(found[2]), floor: Number(found[3]), hot: 0, heavy: 0, dir }
}

/** The watcher's last reading, `<per cent or -> <1 on battery, else 0>`. */
export function winPower(text: string): Battery {
  const found = /^\uFEFF?(\d+|-) ([01])\s*$/.exec(text)
  if (!found) return { percent: null, isOnBattery: false }

  return { percent: found[1] === '-' ? null : Number(found[1]), isOnBattery: found[2] === '1' }
}

/**
 * The folder's files, as `$.fs.list` gives them, read into facts. A watcher
 * file gone stale counts as a running watcher only when `isAlive` says that
 * Windows still lists its process.
 */
export function winFactsOf(input: {
  entries: readonly { name: string; mtimeMs: number }[]
  now: number
  watcherText: string
  powerText: string
  dir: string
  isAlive: boolean
}): WinFacts {
  const own = input.entries.find(entry => entry.name === 'watcher')
  const read = own === undefined ? null : winWatcher(input.watcherText, input.dir)
  // No hold outlives its own end, so a file past it is a killed watcher's,
  // even if Windows has since given its pid to another PowerShell.
  const isOver = read !== null && input.now > read.until * 1000 + WATCHER_FRESH_MS
  const isRecent = own !== undefined && input.now - own.mtimeMs <= WATCHER_FRESH_MS
  const isFresh = isRecent && !isOver
  const watcher = isFresh || (input.isAlive && !isOver) ? read : null

  return {
    watcher,
    battery: watcher ? winPower(input.powerText) : { percent: null, isOnBattery: false },
    isLidChanged: input.entries.some(entry => entry.name === 'lid'),
    stalePid: read !== null && !isFresh && !isOver && !input.isAlive ? read.pid : null,
    // A file just written may not be whole yet: leave a recent one alone.
    isLeftBehind: own !== undefined && watcher === null && (!isRecent || isOver),
  }
}

/** A clock time such as `09:05`. */
export function clockOf(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/** The call that lists a PowerShell process with this pid, if one runs. */
export function tasklistArgv(pid: number): string[] {
  return ['tasklist.exe', '/FI', `PID eq ${pid}`, '/FI', 'IMAGENAME eq powershell.exe', '/FO', 'CSV', '/NH']
}

/** True when `tasklistArgv`'s output names the process. The "no tasks" line changes with the language. */
export function isListed(stdout: string, pid: number): boolean {
  return stdout.toLowerCase().includes(`"powershell.exe","${pid}"`)
}

/** The call that runs the watcher script in one of its modes. */
export function watcherArgv(script: string, mode: 'start' | 'mend', dir: string, untilS = 0, floor = 0): string[] {
  return [
    'powershell.exe',
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    script,
    mode,
    String(Math.floor(untilS)),
    String(floor),
    dir,
  ]
}

/** The call that opens a `claude://` link in the desktop app. */
export function openArgv(link: string): string[] {
  return ['rundll32.exe', 'url.dll,FileProtocolHandler', link]
}

/** The call that names the chat files holding a transcript id. */
export function findChatArgv(chats: string, sessionId: string): string[] {
  return ['findstr.exe', '/s', '/m', `/c:${sessionId}`, `${chats.replaceAll('/', '\\')}\\local_*.json`]
}
