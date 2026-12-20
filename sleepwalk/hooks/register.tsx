import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren, Timer } from 'claude-code'

import type { LidHold, LidHolder, LidWork } from '../types'
import {
  BEAT_MS,
  HEAVY,
  HOT,
  IDLE_MS,
  PASSWORD_MS,
  STALE_MS,
  asksForPermission,
  battery,
  beatDir,
  beatPath,
  beatSession,
  beatText,
  chatLink,
  chatOf,
  chatsDir,
  duration,
  firstLine,
  isCancelled,
  isSleepStillOff,
  lastReason,
  limitOf,
  parseArgs,
  passwordArgv,
  refusal,
  restoreArgv,
  settingsOf,
  shortTitle,
  sleepDisabled,
  temperature,
  thermalLevel,
  watchers,
  words,
} from './facts'
import type { Battery, Settings, Watcher } from './facts'
import { BAND_W, DRAW_S, HOLD_S, ICON_PX, UNDRAW_S, banded, moonCleared, moonOff, moonRunning, moonUndraw } from './icons'
import { below, checkSoon, registerUpdate } from './update'
import { clockOf, findChatArgv, isAbsolute, isListed, openArgv, slashes, tasklistArgv, watcherArgv, winBeatDir, winChatsDirs, winFactsOf } from './win'
import type { Os } from './win'
import { WIPE_MS } from './words'
import type { Words } from './words'

// sleepwalk: keeps this session working with the lid shut.
//
// One password box starts a root watcher (hooks/watcher.sh). The watcher turns
// sleep off and is the one process that turns it back on: when every session's
// heartbeat stops, at the time limit, on low battery or heat, or on a signal.
// This module writes the heartbeat while the session works, draws the band
// while the Mac is kept awake, the footer's moon switch and /lid, and stops
// beating 2 minutes after the work ends.
//
// On Windows no password is needed: the watcher is hooks/watcher.ps1, started
// as the person, and what it writes in the heartbeat folder is how this
// module knows it runs. The rest is the same on both systems.

type Run = { exitCode: number; stdout: string; stderr: string }
type Facts = { isSleepOff: boolean | null; battery: Battery; watchers: Watcher[] }

const OFF: LidHold = {
  phase: 'off',
  startedAt: 0,
  endsAt: 0,
  endsAtText: '',
  isJoined: false,
  pid: '',
  beat: '',
}
const NO_WORK: LidWork = { isTurnRunning: false, pending: 0, lastWorkAt: 0 }
const BUSY = ['pending', 'running', 'waiting']

const hold = atom({ plugin: 'sleepwalk', key: 'hold' } as const, OFF)
const note = atom({ plugin: 'sleepwalk', key: 'note' } as const, null)
const work = atom({ plugin: 'sleepwalk', key: 'work' } as const, NO_WORK)
const reading = atom({ plugin: 'sleepwalk', key: 'reading' } as const, null)
const mode = atom({ plugin: 'sleepwalk', key: 'mode' } as const, '')
const isLeftOff = atom({ plugin: 'sleepwalk', key: 'isSleepLeftOff' } as const, false)
const isLeftoverHidden = atom({ plugin: 'sleepwalk', key: 'isLeftoverHidden' } as const, false)
const holder = atom({ plugin: 'sleepwalk', key: 'holder' } as const, null)

let timer: Timer | null = null
let isBeating = false
let lookTimer: Timer | null = null
let isLooking = false
/** The band's moon: when it first showed, and its source, kept so redraws never restart it. */
let moon: { shownAt: number; source: string } | null = null
/** The band's last row as it goes: the running moon under its undraw, until the undraw ends. */
let leaving: { under: string; undraw: string; isCleared: boolean } | null = null
/** The band row's phase and when it began, so its words wipe in once per phase. */
let shownPhase: { phase: string; since: number } | null = null
/** The system this session runs on, asked once per session start. */
let os: Os | null = null

/** Milliseconds: the words wipe in once the moon is three quarters grown; as the band goes, they wipe out here. */
const WORDS_IN_MS = DRAW_S * 750
const WORDS_OUT_MS = 1400
/** In the app, the password box opens once "Type your Mac password" has wiped in. */
const ASK_MS = WORDS_IN_MS + WIPE_MS + 200

async function run($: EngineInterface, argv: readonly string[], timeoutMs = 10_000): Promise<Run> {
  try {
    const done = await $.process.run(argv, { timeoutMs })

    return { exitCode: done.exitCode, stdout: done.stdout, stderr: done.stderr }
  } catch (error) {
    return { exitCode: -1, stdout: '', stderr: String(error) }
  }
}

async function osOf($: EngineInterface): Promise<Os> {
  if (os === null) {
    const info = await $.session.info().catch(() => null)
    os = info?.platform === 'windows' ? 'windows' : 'macos'
  }
  return os
}

/** The computer's name in the words a person reads. */
function named(host: Os): string {
  return host === 'windows' ? 'PC' : 'Mac'
}

async function pause($: EngineInterface, ms: number): Promise<void> {
  if ((await osOf($)) === 'windows') {
    await $.clock.sleep(ms)
    return
  }
  await run($, ['/bin/sleep', String(ms / 1000)])
}

/** The heartbeat folder, or null when the system does not name the person's own folder. */
async function dirOf($: EngineInterface): Promise<string | null> {
  if ((await osOf($)) === 'windows') {
    const local = await $.env.get('LOCALAPPDATA')
    return local && isAbsolute(slashes(local)) ? winBeatDir(local) : null
  }
  const home = await $.env.get('HOME')
  return home?.startsWith('/') ? beatDir(home) : null
}

/** The session's own process, which its heartbeat file is named after. */
async function pidOf($: EngineInterface): Promise<string> {
  if ((await osOf($)) === 'windows') {
    const env = await $.process.hookEnv().catch((): Record<string, string> => ({}))
    return (env.CLAUDE_PID ?? '').trim()
  }
  return (await run($, ['/bin/sh', '-c', 'echo $PPID'])).stdout.trim()
}

/** The Windows watcher script, a file of the mod's own. */
function winScript($: EngineInterface): string {
  return `${$.plugin.root}/hooks/watcher.ps1`
}

/** On Windows the watcher's folder says it all, so no command runs while its file is fresh. */
async function readWinFacts($: EngineInterface): Promise<Facts> {
  const none: Battery = { percent: null, isOnBattery: false }
  const dir = await dirOf($)
  if (dir === null) return { isSleepOff: null, battery: none, watchers: [] }

  const [entries, now] = await Promise.all([$.fs.list(dir).catch(() => []), $.clock.now()])
  const has = (name: string) => entries.some(entry => entry.name === name)
  const [watcherText, powerText] = await Promise.all([
    has('watcher') ? $.fs.read(`${dir}/watcher`).catch(() => '') : '',
    has('power') ? $.fs.read(`${dir}/power`).catch(() => '') : '',
  ])
  let found = winFactsOf({ entries, now, watcherText, powerText, dir, isAlive: false })
  // A file gone stale is a killed watcher, or one the PC's own sleep held up: ask Windows which.
  if (found.stalePid !== null) {
    const listed = await run($, tasklistArgv(found.stalePid))
    if (isListed(listed.stdout, found.stalePid)) found = winFactsOf({ entries, now, watcherText, powerText, dir, isAlive: true })
    else found = { ...found, stalePid: null, isLeftBehind: true }
  }
  // A killed watcher's files only cost a look at each later read: delete them.
  if (found.isLeftBehind && found.stalePid === null) {
    await $.fs.remove(`${dir}/watcher`).catch(() => undefined)
    if (has('power')) await $.fs.remove(`${dir}/power`).catch(() => undefined)
  }

  return {
    isSleepOff: found.watcher !== null || found.isLidChanged,
    battery: found.battery,
    watchers: found.watcher ? [found.watcher] : [],
  }
}

/** Windows: puts the lid setting back after a watcher that was killed. No password is needed. */
async function mend($: EngineInterface): Promise<void> {
  const dir = await dirOf($)
  if (dir !== null) await run($, watcherArgv(winScript($), 'mend', dir), 30_000)
}

async function readFacts($: EngineInterface): Promise<Facts> {
  if ((await osOf($)) === 'windows') return readWinFacts($)

  const [pmset, batt, ps] = await Promise.all([
    run($, ['/usr/bin/pmset', '-g']),
    run($, ['/usr/bin/pmset', '-g', 'batt']),
    run($, ['/bin/ps', '-axww', '-o', 'pid=,user=,args=']),
  ])

  return {
    isSleepOff: sleepDisabled(pmset.stdout),
    battery: battery(batt.stdout),
    watchers: watchers(ps.stdout),
  }
}

/** The watchers that read this person's heartbeat folder. */
function ownWatchers(facts: Facts, beat: string): Watcher[] {
  return facts.watchers.filter(w => beat.startsWith(`${w.dir}/`))
}

async function clockText($: EngineInterface, ms: number): Promise<string> {
  if ((await osOf($)) === 'windows') {
    const at = new Date(ms)
    return clockOf(at.getHours(), at.getMinutes())
  }

  const shown = await run($, ['/bin/date', '-r', String(Math.floor(ms / 1000)), '+%H:%M'])

  return shown.stdout.trim() || 'the time limit'
}

async function say($: EngineInterface, text: string, isWarning = false): Promise<void> {
  await update($, note, () => ({ text, isWarning }))
}

/** A line in the transcript for the person; the model never reads it. */
async function notice($: EngineInterface, text: string): Promise<void> {
  await $.session
    .append({ message: { type: 'system', content: [{ type: 'text', text: `sleepwalk: ${text}` }] } })
    .catch(() => undefined)
}

/** A line the model reads with its next request; the person does not see it as typed. */
async function tellModel($: EngineInterface, text: string): Promise<void> {
  await $.session
    .append({ message: { type: 'user', content: [{ type: 'text', text: `[sleepwalk] ${text}` }] } })
    .catch(() => undefined)
}

/** The heartbeat names this session, so other chats can say which chat keeps the Mac awake. */
async function writeBeat($: EngineInterface, path: string, now: number): Promise<void> {
  await $.fs.write(path, beatText(now, await $.session.id()))
}

async function removeBeat($: EngineInterface, path: string): Promise<void> {
  if (!path.includes('/sleepwalk/beat-')) return
  if ((await osOf($)) === 'windows') await $.fs.remove(path).catch(() => undefined)
  else await run($, ['/bin/rm', '-f', path])
}

/** Other sessions whose fresh heartbeat keeps the same hold going. */
async function others($: EngineInterface, h: LidHold): Promise<number> {
  const dir = h.beat.slice(0, h.beat.lastIndexOf('/'))
  const now = await $.clock.now()
  const entries = await $.fs.list(dir).catch(() => [])

  return entries.filter(
    entry =>
      /^beat-\d+$/.test(entry.name) && `${dir}/${entry.name}` !== h.beat && now - entry.mtimeMs <= STALE_MS,
  ).length
}

/** While this chat is off: the other chat whose fresh heartbeat keeps the Mac awake, if any. */
async function lookForHolder($: EngineInterface): Promise<void> {
  if (isLooking) return
  isLooking = true
  try {
    const found = (await read($, hold)).phase === 'off' ? await findHolder($) : null
    const shown = await read($, holder)
    if (found?.title !== shown?.title || found?.localId !== shown?.localId) await update($, holder, () => found)
  } catch {
    // The session ended mid-look; the next session looks again.
  } finally {
    isLooking = false
  }
}

async function findHolder($: EngineInterface): Promise<LidHolder | null> {
  const dir = await dirOf($)
  if (dir === null) return null

  const now = await $.clock.now()
  const fresh = (await $.fs.list(dir).catch(() => []))
    .filter(entry => /^beat-\d+$/.test(entry.name) && now - entry.mtimeMs <= STALE_MS)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
  const newest = fresh[0]
  if (newest === undefined) return null
  // A heartbeat without a watcher is a password box still open, or a crash.
  if (ownWatchers(await readFacts($), `${dir}/${newest.name}`).length === 0) return null

  for (const entry of fresh) {
    const id = beatSession(await $.fs.read(`${dir}/${entry.name}`).catch(() => ''))
    if (id === null) continue
    const chat = await chatFor($, id)
    if (chat) return chat
  }
  return { title: '', localId: '' }
}

/** The desktop app's chat for a transcript id, from the app's own file for it. */
async function chatFor($: EngineInterface, sessionId: string): Promise<LidHolder | null> {
  const wanted = `"cliSessionId":"${sessionId}"`
  const isWindows = (await osOf($)) === 'windows'
  let path: string | undefined
  if (isWindows) {
    const [local, roaming] = await Promise.all([$.env.get('LOCALAPPDATA'), $.env.get('APPDATA')])
    const data = `${slashes(local ?? '').replace(/\/+$/, '')}/Claude-Data`
    const dataNames = (await $.fs.list(data).catch(() => [])).filter(entry => entry.kind === 'dir').map(entry => entry.name)
    for (const chats of winChatsDirs({ local: local ?? '', roaming: roaming ?? '', dataNames })) {
      path = (await run($, findChatArgv(chats, sessionId))).stdout.split('\n')[0]?.trim()
      if (path) break
    }
  } else {
    const home = await $.env.get('HOME')
    if (!home?.startsWith('/')) return null
    const found = await run($, ['/usr/bin/grep', '-rlF', '--include=local_*.json', wanted, chatsDir(home)])
    path = found.stdout.split('\n')[0]?.trim()
  }
  if (!path) return null

  const text = await $.fs.read(path).catch(() => '')
  // findstr matches the bare id anywhere in the file; grep already matched the whole pair.
  return isWindows && !text.includes(wanted) ? null : chatOf(text)
}

/** The watcher's own reason from the system log, since the hold began. */
async function reasonSince($: EngineInterface, startedAt: number): Promise<{ reason: string | null; isStillOff: boolean }> {
  if ((await osOf($)) === 'windows') {
    // The Windows watcher keeps its own log, emptied when a hold starts.
    const dir = await dirOf($)
    const log = dir === null ? '' : await $.fs.read(`${dir}/log`).catch(() => '')
    return { reason: lastReason(log), isStillOff: isSleepStillOff(log) }
  }

  const minutes = Math.ceil(((await $.clock.now()) - startedAt) / 60_000) + 1
  const shown = await run(
    $,
    [
      '/usr/bin/log',
      'show',
      '--style',
      'compact',
      '--last',
      `${Math.min(Math.max(minutes, 2), 1440)}m`,
      '--predicate',
      'process == "logger" AND eventMessage BEGINSWITH "sleepwalk:"',
    ],
    30_000,
  )

  return { reason: lastReason(shown.stdout), isStillOff: isSleepStillOff(shown.stdout) }
}

async function checkLeftover($: EngineInterface): Promise<void> {
  let facts = await readFacts($)
  if ((await osOf($)) === 'windows' && facts.isSleepOff === true && facts.watchers.length === 0) {
    await mend($)
    facts = await readFacts($)
  }
  const isLeft = facts.isSleepOff === true && facts.watchers.length === 0
  if (isLeft !== (await read($, isLeftOff))) await update($, isLeftOff, () => isLeft)
  if (facts.watchers.length === 0) await removeStaleBeats($)
}

/** With no watcher running, a stale heartbeat file only marks a crash: delete it. */
async function removeStaleBeats($: EngineInterface): Promise<void> {
  const dir = await dirOf($)
  if (dir === null) return

  const now = await $.clock.now()
  const entries = await $.fs.list(dir).catch(() => [])
  for (const entry of entries) {
    if (/^beat-\d+$/.test(entry.name) && now - entry.mtimeMs > STALE_MS) await removeBeat($, `${dir}/${entry.name}`)
  }
}

function statusLine(h: LidHold, percent: number | null): string {
  return `awake until ${h.endsAtText}${percent === null ? '' : `, battery ${percent}%`}`
}

async function turnOn($: EngineInterface, cfg: Settings): Promise<string> {
  const current = await read($, hold)
  if (current.phase === 'on') return `Sleepwalk mode is already on, until ${current.endsAtText}.`
  if (current.phase === 'asking') return 'The password box is already open.'
  if (current.phase === 'stopping') return 'Sleepwalk mode is turning off. Try again in a few seconds.'

  const host = await osOf($)
  const [pid, dir] = await Promise.all([pidOf($), dirOf($)])
  if (!/^\d+$/.test(pid) || dir === null) {
    const text = 'Stayed off: this session could not be found.'
    await say($, text, true)
    return text
  }

  let facts: Facts
  if (host === 'windows') {
    // No box to spare here: the watcher itself refuses a low battery or heat, and says so.
    facts = await readFacts($)
  } else {
    const [read, thermal, ioreg] = await Promise.all([
      readFacts($),
      run($, ['/usr/bin/notifyutil', '-g', 'com.apple.system.thermalpressurelevel']),
      run($, ['/usr/sbin/ioreg', '-r', '-n', 'AppleSmartBattery']),
    ])
    facts = read
    const refused = refusal({
      battery: facts.battery,
      floor: cfg.floor,
      level: thermalLevel(thermal.stdout),
      temp: temperature(ioreg.stdout),
    })
    if (refused) {
      await say($, `Stayed off. ${refused}`, true)
      return `Sleepwalk mode stays off. ${refused}`
    }
  }

  const beat = beatPath(dir, pid)
  const now = await $.clock.now()
  await writeBeat($, beat, now)
  await update($, note, () => null)

  const running = ownWatchers(facts, beat).find(w => w.until * 1000 > now + 60_000)
  if (running) {
    const endsAt = Math.min(running.until * 1000, now + cfg.limitMs)
    const endsAtText = await clockText($, endsAt)
    await update($, hold, () => ({ phase: 'on', startedAt: now, endsAt, endsAtText, isJoined: true, pid, beat }))
    await afterOn($, cfg)
    return `Joined the hold another session started. This ${named(host)} stays awake with the lid shut until ${endsAtText} at the latest.`
  }

  const endsAt = now + cfg.limitMs
  const endsAtText = await clockText($, endsAt)
  await update($, hold, () => ({ phase: 'asking', startedAt: now, endsAt, endsAtText, isJoined: false, pid, beat }))
  // Keep the heartbeat fresh while the password box is open, so the watcher
  // finds it fresh however long the person takes to type.
  startBeating($, cfg)
  if (host === 'windows') {
    $.clock.after(1, () => void startWatcher($, cfg))
    return `Starting. This PC stays awake with the lid shut until ${endsAtText} at the latest.`
  }
  // The terminal draws the words at once, so the box need not wait there.
  const isMoving = (await $.session.surfaces()).some(surface => surface !== 'terminal')
  $.clock.after(isMoving ? ASK_MS : 1, () => void askPassword($, cfg))

  return 'A password box is opening. Type your Mac password to keep this Mac awake with the lid shut.'
}

async function askPassword($: EngineInterface, cfg: Settings): Promise<void> {
  const asked = await read($, hold)
  if (asked.phase !== 'asking') return

  const script = await $.fs.read(`${$.plugin.root}/hooks/watcher.sh`).catch(() => '')
  if (!script.startsWith('# sleepwalk root watcher')) {
    await stayOff($, asked, 'Sleepwalk mode stays off: the watcher script is missing.', true)
    return
  }

  const dir = asked.beat.slice(0, asked.beat.lastIndexOf('/'))
  const args = [String(Math.floor(asked.endsAt / 1000)), String(cfg.floor), String(HOT), String(HEAVY), dir]
  const prompt = `sleepwalk wants to turn off sleep until ${asked.endsAtText}, so this Claude session keeps working with the lid shut. Sleep comes back on when the work ends.`
  const done = await run($, passwordArgv(prompt, script, args), PASSWORD_MS)

  if (done.exitCode !== 0) {
    const text = isCancelled(done.stderr)
      ? 'Sleepwalk mode stays off: the password box was cancelled.'
      : `Sleepwalk mode stays off: ${firstLine(done.stderr) || 'the password box failed'}.`
    await stayOff($, asked, text, !isCancelled(done.stderr))
    return
  }

  await confirmOn($, asked, cfg, 10)
}

/** Windows: starts the watcher as the person. No password is asked. */
async function startWatcher($: EngineInterface, cfg: Settings): Promise<void> {
  const asked = await read($, hold)
  if (asked.phase !== 'asking') return

  const dir = asked.beat.slice(0, asked.beat.lastIndexOf('/'))
  // The last hold's log still says why that one ended: empty it, so the wait
  // below reads only what this hold's watcher writes.
  await $.fs.write(`${dir}/log`, '').catch(() => undefined)
  const done = await run($, watcherArgv(winScript($), 'start', dir, asked.endsAt / 1000, cfg.floor), 60_000)
  if (done.exitCode !== 0) {
    await stayOff($, asked, `Sleepwalk mode stays off: ${firstLine(done.stderr) || 'Windows did not start the watcher'}.`, true)
    return
  }

  // PowerShell takes a few seconds to start and to load what it holds sleep with.
  await confirmOn($, asked, cfg, 40)
}

/** Waits half a second at a time for the watcher to hold, then shows the hold, or says why there is none. */
async function confirmOn($: EngineInterface, asked: LidHold, cfg: Settings, tries: number): Promise<void> {
  for (let tried = 0; tried < tries; tried++) {
    const facts = await readFacts($)
    if (facts.isSleepOff === true && ownWatchers(facts, asked.beat).length > 0) {
      const now = await read($, hold)
      // Turned off while the box was open: the watcher finds no heartbeat and ends itself.
      if (now.phase !== 'asking') return
      await update($, hold, (h): LidHold => ({ ...h, phase: 'on' }))
      await update($, isLeftOff, () => false)
      await afterOn($, cfg)
      return
    }
    // On Windows the watcher logs why it would not hold, and that ends the wait.
    if ((await osOf($)) === 'windows' && (await reasonSince($, asked.startedAt)).reason !== null) break
    await pause($, 500)
  }

  const { reason } = await reasonSince($, asked.startedAt)
  await stayOff($, asked, `Sleepwalk mode did not start${reason ? `: ${words(reason)}` : ''}.`, true)
  await checkLeftover($)
}

async function stayOff($: EngineInterface, h: LidHold, text: string, isWarning = false): Promise<void> {
  await removeBeat($, h.beat)
  await update($, hold, () => OFF)
  await say($, text, isWarning)
}

async function afterOn($: EngineInterface, cfg: Settings): Promise<void> {
  const h = await read($, hold)
  await update($, work, w => ({ ...w, lastWorkAt: h.startedAt }))
  startBeating($, cfg)
  $.ui.status(statusLine(h, null))
  const host = await osOf($)
  $.ui.toast(host === 'windows' ? `Awake until ${h.endsAtText}.` : `Awake until ${h.endsAtText}. The screen stays unlocked.`)
  if (asksForPermission(await read($, mode)) !== false) {
    $.ui.toast('Prompts wait for you. Answer from your phone with Remote Control.')
  }
  await tellModel(
    $,
    host === 'windows'
      ? `Sleepwalk mode is on until ${h.endsAtText}. The PC stays awake with its lid shut, so tools keep working. The person may be away: a question or a permission prompt waits until they answer, perhaps from their phone through Remote Control.`
      : `Sleepwalk mode is on until ${h.endsAtText}. The Mac stays awake and unlocked with its lid shut, so every tool keeps working, computer use and desktop screenshots included. The person may be away: a question or a permission prompt waits until they answer, perhaps from their phone through Remote Control.`,
  )
}

function startBeating($: EngineInterface, cfg: Settings): void {
  timer?.cancel()
  timer = $.clock.every(BEAT_MS, () => void heartbeat($, cfg))
  void heartbeat($, cfg)
}

function stopBeating(): void {
  timer?.cancel()
  timer = null
}

async function heartbeat($: EngineInterface, cfg: Settings): Promise<void> {
  if (isBeating) return
  isBeating = true
  try {
    const h = await read($, hold)
    const now = await $.clock.now()
    if (h.phase === 'asking') {
      await writeBeat($, h.beat, now)
      return
    }
    if (h.phase !== 'on') {
      stopBeating()
      return
    }

    await writeBeat($, h.beat, now)
    const facts = await readFacts($)
    if (ownWatchers(facts, h.beat).length === 0) {
      await ended($, h, cfg, facts)
      return
    }
    if (now >= h.endsAt) {
      await turnOff($, cfg, 'time limit')
      return
    }

    const w = await read($, work)
    const agents = await $.agent.list().catch(() => [])
    const isBusy = w.isTurnRunning || w.pending > 0 || agents.some(agent => BUSY.includes(agent.status))
    if (isBusy) {
      await update($, work, x => ({ ...x, lastWorkAt: now }))
    } else if (now - Math.max(w.lastWorkAt, h.startedAt) >= IDLE_MS) {
      await turnOff($, cfg, 'work ended')
      return
    }

    const count = await others($, h)
    await update($, reading, () => ({ battery: facts.battery.percent, isOnBattery: facts.battery.isOnBattery, others: count }))
    $.ui.status(statusLine(h, facts.battery.percent))
  } catch {
    // The session ended mid-beat; the watcher sees the heartbeat stop.
  } finally {
    isBeating = false
  }
}

/** The watcher ended the hold by itself: a guardrail, a signal, or a crash. */
async function ended($: EngineInterface, h: LidHold, cfg: Settings, seen: Facts): Promise<void> {
  stopBeating()
  await removeBeat($, h.beat)
  await update($, hold, () => OFF)
  $.ui.status(undefined)

  const host = await osOf($)
  let facts = seen
  let { reason, isStillOff } = await reasonSince($, h.startedAt)
  if (host === 'windows' && (facts.isSleepOff === true || isStillOff)) {
    // A killed watcher left the lid setting changed: put it back, with no password to ask for.
    await mend($)
    facts = await readFacts($)
    isStillOff = facts.isSleepOff === true
  }
  const why = reason ? words(reason) : 'the watcher stopped'
  if (facts.isSleepOff === true || isStillOff) {
    await update($, isLeftOff, () => true)
    await update($, isLeftoverHidden, () => false)
    await say($, `Ended (${why}), but sleep is still off.`, true)
    await notice($, `the hold ended (${why}), but sleep is still off on this ${named(host)}.`)
  } else if (facts.isSleepOff === null) {
    await say($, `Ended (${why}). Check with /lid status.`, true)
    await notice($, `the hold ended (${why}); ${host === 'windows' ? 'Windows' : 'pmset'} did not answer, so sleep was not checked.`)
  } else {
    await say($, `Sleep back on: ${why}.`)
    await notice($, `sleep is back on: ${why}.`)
  }
  $.ui.toast(`Sleep back on: ${why}.`)
  await tellModel($, `Sleepwalk mode is off. Shutting the lid sleeps the ${named(host)} again.`)
}

async function turnOff($: EngineInterface, cfg: Settings, reason: string): Promise<string> {
  const h = await read($, hold)
  if (h.phase === 'off') return 'Sleepwalk mode is already off.'
  if (h.phase === 'stopping') return 'Sleepwalk mode is already turning off.'

  stopBeating()
  if (h.phase === 'asking') {
    await stayOff($, h, (await osOf($)) === 'windows' ? 'Stayed off.' : 'Stayed off. Typing the password now changes nothing.')
    return 'Sleepwalk mode stays off.'
  }

  await update($, hold, (x): LidHold => ({ ...x, phase: 'stopping' }))
  await removeBeat($, h.beat)
  const why = words(reason)

  let text: string
  if ((await others($, h)) > 0) {
    text = `Off here. Another session still keeps the ${named(await osOf($))} awake.`
  } else {
    let facts = await readFacts($)
    for (let tries = 0; tries < 12 && (facts.isSleepOff !== false || ownWatchers(facts, h.beat).length > 0); tries++) {
      await pause($, 1250)
      facts = await readFacts($)
    }
    if (facts.isSleepOff === false) {
      text = reason === 'turned off' ? '' : `Sleep back on: ${why}.`
    } else {
      await update($, isLeftOff, () => true)
      await update($, isLeftoverHidden, () => false)
      text = `Ended (${why}), but sleep is still off.`
    }
  }

  await update($, hold, () => OFF)
  if (text === '') await update($, note, () => null)
  else await say($, text, text.endsWith('sleep is still off.'))
  await notice($, text === '' ? `sleep is back on: ${why}.` : text)
  $.ui.status(undefined)
  await tellModel($, `Sleepwalk mode is off. Shutting the lid sleeps the ${named(await osOf($))} again.`)

  void lookForHolder($)

  return text === '' ? 'Sleep back on.' : text
}

async function restoreSleep($: EngineInterface): Promise<void> {
  if ((await osOf($)) === 'windows') {
    // checkLeftover puts the lid setting back itself on Windows.
    await checkLeftover($)
    if (await read($, isLeftOff)) {
      await say($, 'The lid setting is still changed. Set "When I close the lid" in Control Panel, under Power Options.', true)
      return
    }
    await say($, 'Sleep back on.')
    $.ui.toast('Sleep back on.')
    return
  }

  const done = await run(
    $,
    restoreArgv('sleepwalk wants to turn sleep back on. Sleep is off on this Mac, so a shut lid does not sleep it.'),
    PASSWORD_MS,
  )
  if (done.exitCode !== 0) {
    await say(
      $,
      isCancelled(done.stderr) ? 'Sleep is still off: the password box was cancelled.' : `Sleep is still off: ${firstLine(done.stderr)}.`,
      true,
    )
    return
  }
  await checkLeftover($)
  if (await read($, isLeftOff)) {
    await say($, 'Sleep is still off. Run `sudo pmset -a disablesleep 0` in Terminal.', true)
    return
  }
  await say($, 'Sleep back on.')
  $.ui.toast('Sleep back on.')
}

async function statusText($: EngineInterface, cfg: Settings): Promise<string> {
  const [h, w, m, facts] = await Promise.all([read($, hold), read($, work), read($, mode), readFacts($)])
  const now = await $.clock.now()
  const lines: string[] = []

  if (h.phase === 'on') {
    lines.push(`Sleepwalk mode: on until ${h.endsAtText}, ${duration(h.endsAt - now)} left.${h.isJoined ? ' This session joined a hold another session started.' : ''}`)
    const idle = now - Math.max(w.lastWorkAt, h.startedAt)
    lines.push(
      w.isTurnRunning || w.pending > 0
        ? 'Work: running. The hold ends 2 minutes after the work ends.'
        : `Work: none for ${duration(idle)}. The hold ends after 2 minutes with no work.`,
    )
  } else {
    lines.push(`Sleepwalk mode: ${h.phase === 'asking' ? 'waiting for the password' : h.phase === 'stopping' ? 'turning off' : 'off'}.`)
  }

  const host = await osOf($)
  const watching = facts.watchers.map(x => x.pid).join(', ')
  const sleep = facts.isSleepOff === true ? 'off' : facts.isSleepOff === false ? 'on' : 'unknown'
  lines.push(
    host === 'windows'
      ? `Sleep: ${sleep}.${watching ? ` Watcher running: pid ${watching}.` : ' No watcher is running.'}`
      : `Sleep: ${sleep} (pmset SleepDisabled ${facts.isSleepOff === true ? 1 : facts.isSleepOff === false ? 0 : '?'}).${watching ? ` Root watcher running: pid ${watching}.` : ' No root watcher is running.'}`,
  )
  const { percent, isOnBattery } = facts.battery
  // Windows reads the battery only while a watcher runs, and a desktop PC has none.
  if (host !== 'windows' || percent !== null) {
    lines.push(`Battery: ${percent === null ? 'unknown' : `${percent}%`}, ${isOnBattery ? 'on battery' : 'on the charger'}.`)
  }

  const asks = asksForPermission(m)
  lines.push(
    asks === true
      ? `Permission mode: ${m}. A prompt nobody answers stops the work. Answer from your phone with Remote Control, or use Auto or Bypass permissions.`
      : asks === false
        ? `Permission mode: ${m}. No prompt waits for a person.`
        : 'Permission mode: not known yet.',
  )
  lines.push(
    host === 'windows'
      ? `Limits: ${duration(cfg.limitMs)}, battery floor ${cfg.floor}% on battery, heat that makes Windows slow the PC down.`
      : `Limits: ${duration(cfg.limitMs)}, battery floor ${cfg.floor}% on battery, thermal pressure level ${HEAVY}, battery ${HOT / 100} °C.`,
  )

  return lines.join('\n')
}

export const register: Register = (on, options) => {
  const cfg = settingsOf(options)
  registerUpdate(on)

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    os = null
    await osOf($)
    await $.command.register({
      name: 'lid',
      description: 'Keep this session working with the lid closed: on [minutes], off or status',
      argumentHint: 'on [minutes]|off|status',
    })

    // A reload starts the module over; $.state still holds the hold.
    const h = await read($, hold)
    if (h.phase === 'on') {
      const facts = await readFacts($)
      if (ownWatchers(facts, h.beat).length > 0) {
        startBeating($, cfg)
        $.ui.status(statusLine(h, facts.battery.percent))
      } else {
        await ended($, h, cfg, facts)
      }
    } else if (h.phase === 'asking' || h.phase === 'stopping') {
      // The reload cut the password box or the stop short.
      await stayOff($, h, 'Sleepwalk mode is off: the mod reloaded during the change. Turn it on again if you need it.')
    }

    await checkLeftover($)
    lookTimer?.cancel()
    lookTimer = $.clock.every(BEAT_MS, () => void lookForHolder($))
    void lookForHolder($)
    checkSoon($)
    return started
  })

  on('session.end', async ($, e, next) => {
    stopBeating()
    lookTimer?.cancel()
    lookTimer = null
    const h = await read($, hold)
    if (h.phase !== 'off') {
      await removeBeat($, h.beat)
      await update($, hold, () => OFF)
    }
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const now = await $.clock.now()
      await update($, work, w => ({ ...w, isTurnRunning: true, lastWorkAt: now }))
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const now = await $.clock.now()
      await update($, work, w => ({ ...w, isTurnRunning: false, lastWorkAt: now }))
    }
    return next(e)
  })

  // The stop reports work still in flight: background commands and agents,
  // and wake-ups the session has scheduled. Each one counts as work.
  on('classic.Stop', async ($, e, next) => {
    const pending = (e.background_tasks?.length ?? 0) + (e.session_crons?.length ?? 0)
    const now = await $.clock.now()
    await update($, work, w => ({ ...w, pending, lastWorkAt: now }))
    if (e.permission_mode) await update($, mode, () => e.permission_mode ?? '')
    return next(e)
  })

  on('classic.UserPromptSubmit', async ($, e, next) => {
    if (e.permission_mode) await update($, mode, () => e.permission_mode ?? '')
    return next(e)
  })

  on('classic.SessionStart', async ($, e, next) => {
    if (e.permission_mode) await update($, mode, () => e.permission_mode ?? '')
    return next(e)
  })

  on('command.run', { command: 'lid' }, async ($, e) => {
    const { word, minutes } = parseArgs(e.args)
    if (word === 'on') return { text: await turnOn($, minutes === null ? cfg : { ...cfg, limitMs: limitOf(minutes) }) }
    if (word === 'off') return { text: await turnOff($, cfg, 'turned off') }
    if (word === '' || word === 'status') return { text: await statusText($, cfg) }

    return { text: 'Use /lid on, /lid on <minutes>, /lid off or /lid status.' }
  })

  // The footer: a mode label while on, and while off the switch, a moon.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const [held, other] = await Promise.all([read($, hold), read($, holder)])
    if (held.phase === 'on') return next({ ...e, props: { ...e.props, modes: [...e.props.modes, 'sleepwalking'] } })
    if (held.phase !== 'off' || other !== null) return next(e)

    const { Box, Button } = $.ui.resolve(e)
    const rest = await next(e)
    return (
      <Box flexDirection="row" alignItems="center" gap="xs">
        {rest}
        <Button key="on" label="☾" plain onPress={() => turnOn($, cfg)} />
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const [held, said, r, m, isLeft, isHidden, other] = await Promise.all([
      read($, hold),
      read($, note),
      read($, reading),
      read($, mode),
      read($, isLeftOff),
      read($, isLeftoverHidden),
      read($, holder),
    ])
    const now = await $.clock.now()
    const host = await osOf($)
    const asks = asksForPermission(m)
    const els = $.ui.resolve(e)
    const { Box, Button, Text } = els
    const Svg = 'Svg' in els ? els.Svg : undefined
    // One row: an icon, a few words, the buttons.
    const row = (source: string, alt: string, key: string, ...parts: RenderChildren[]) => (
      <Box key={key} flexDirection="row" alignItems="center" gap="sm">
        {Svg && <Svg source={source} alt={alt} width={BAND_W} height={ICON_PX} isInteractive />}
        {parts}
      </Box>
    )
    // The moon's row. As the band goes, the undraw lies exactly over the running moon.
    const moonRow = (under: string, undraw: string | null, ...parts: RenderChildren[]) => (
      <Box key="hold" flexDirection="row" alignItems="center" gap="sm">
        {Svg && (
          <Box key="moon" position="relative">
            <Box key="running">
              <Svg source={under} alt="sleepwalk" width={BAND_W} height={ICON_PX} isInteractive />
            </Box>
            {undraw !== null && (
              <Box key="undraw" position="absolute" top={0} left={0}>
                <Svg source={undraw} alt="sleepwalk" width={BAND_W} height={ICON_PX} isInteractive />
              </Box>
            )}
          </Box>
        )}
        {parts}
      </Box>
    )
    const still = banded(moonOff)
    const Client = 'Client' in els ? els.Client : undefined
    /** The row's words: they wipe in once the moon has grown, and out as the band goes. */
    const wordsOf = (parts: Words[], isLeaving = false) => {
      const since = shownPhase?.since ?? now
      const inAtMs = isLeaving ? 0 : Math.max(0, (moon?.shownAt ?? now) + WORDS_IN_MS - since)
      const outAtMs = isLeaving && parts.every(part => part.tone !== 'warning') ? WORDS_OUT_MS : null
      if (Client === undefined) {
        return parts.map(part => (
          <Text dimColor={part.tone === 'dim'} color={part.tone === 'warning' ? 'yellow' : undefined}>
            {part.text}
          </Text>
        ))
      }
      return <Client key="words" module="./words.tsx" props={{ phase: shownPhase?.phase ?? '', parts, inAtMs, outAtMs }} />
    }
    /** Whether this phase's words are in, so its buttons may show. */
    const isSaid = () => {
      const since = shownPhase?.since ?? now
      return now >= Math.max(since, (moon?.shownAt ?? now) + WORDS_IN_MS) + WIPE_MS
    }

    const leftover =
      isLeft && !isHidden && held.phase === 'off'
        ? row(
            still,
            'sleepwalk',
            'leftover',
            <Text color="yellow">Sleep is still off</Text>,
            <Button key="restore" label="Turn it back on" variant="primary" onPress={() => restoreSleep($)} />,
            <Button key="leave" label="Leave it" onPress={() => update($, isLeftoverHidden, () => true)} />,
          )
        : null

    const rest = await next(e)

    if (held.phase === 'asking' || held.phase === 'stopping' || held.phase === 'on') {
      leaving = null
      if (moon === null) moon = { shownAt: now, source: moonRunning(0) }
      if (shownPhase?.phase !== held.phase) {
        shownPhase = { phase: held.phase, since: now }
        // Redraw once the words are in, to show the buttons after them.
        $.clock.after(Math.max(0, moon.shownAt + WORDS_IN_MS - now) + WIPE_MS, () => $.ui.invalidate('ui.render'))
      }
    } else if (moon !== null) {
      // Sleep came back on: the moon draws back into its dot, then the row goes.
      const gone = { under: moon.source, undraw: moonUndraw((now - moon.shownAt) / 1000), isCleared: false }
      leaving = gone
      moon = null
      shownPhase = { phase: 'leaving', since: now }
      $.clock.after(HOLD_S * 1000, () => {
        gone.isCleared = true
        $.ui.invalidate('ui.render')
      })
      $.clock.after((HOLD_S + UNDRAW_S) * 1000 + 150, () => {
        if (leaving === gone) leaving = null
        $.ui.invalidate('ui.render')
      })
    }

    if (held.phase === 'asking') {
      return below(Box, rest, moonRow(moon?.source ?? '', null, wordsOf([{ text: host === 'windows' ? 'Keeping this PC awake...' : 'Type your Mac password', tone: 'plain' }])))
    }

    if (held.phase === 'stopping') {
      return below(Box, rest, moonRow(moon?.source ?? '', null, wordsOf([{ text: 'Turning sleep back on...', tone: 'dim' }])))
    }

    if (held.phase === 'on') {
      const left = duration(held.endsAt - now)
      const charge = r === null || r.battery === null ? '' : `, battery ${r.battery}%`

      return below(Box, rest, [
        moonRow(
          moon?.source ?? '',
          null,
          wordsOf([
            { text: `Awake until ${held.endsAtText}`, tone: 'plain' },
            { text: `${left} left${charge}`, tone: 'dim' },
          ]),
          isSaid() ? <Button key="off" label="Stop" onPress={() => turnOff($, cfg, 'turned off')} /> : null,
        ),
        asks !== false ? (
          <Text key="asks" color="yellow">
            {asks === true ? `${m.charAt(0).toUpperCase()}${m.slice(1)} mode asks first. ` : ''}Prompts wait for you: answer by Remote Control, or use Auto mode.
          </Text>
        ) : null,
      ])
    }

    // Off. The band shows only what needs the person: the moon as it goes,
    // a warning, sleep left off, or another chat keeping the Mac awake.
    // The switch is the footer's moon; an ordinary outcome is a chat line.
    const warning =
      said?.isWarning === true
        ? [
            <Text color="yellow">{said.text}</Text>,
            <Button key="clear" label="OK" onPress={() => update($, note, () => null)} />,
          ]
        : []
    const goingRow =
      leaving !== null
        ? moonRow(
            leaving.isCleared ? moonCleared() : leaving.under,
            leaving.undraw,
            wordsOf([{ text: said?.text ?? 'Sleep back on.', tone: said?.isWarning === true ? 'warning' : 'dim' }], true),
          )
        : null
    // Another chat keeps the Mac awake: name it, and open it on a press.
    const otherRow = other
      ? row(
          still,
          'sleepwalk',
          'other',
          <Text>{other.title ? `Awake: ${shortTitle(other.title)}` : `Another chat keeps the ${named(host)} awake`}</Text>,
          other.localId ? (
            <Button
              key="open"
              label="Open"
              onPress={() => void run($, host === 'windows' ? openArgv(chatLink(other.localId)) : ['/usr/bin/open', chatLink(other.localId)])}
            />
          ) : null,
          ...(goingRow === null ? warning : []),
        )
      : null
    const warningRow = goingRow === null && otherRow === null && warning.length > 0 ? row(still, 'sleepwalk', 'warning', ...warning) : null
    const rows = [goingRow, leftover, otherRow, warningRow].filter(one => one !== null)
    return rows.length === 0 ? rest : below(Box, rest, rows)
  })
}
