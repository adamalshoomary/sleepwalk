import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { WordsProps } from '../hooks/words'
import { clockOf, findChatArgv, isAbsolute, isListed, watcherArgv, winBeatDir, winChatsDirs, winFactsOf, winPower, winWatcher } from '../hooks/win'

// Nothing sits beneath the plugin in a test: the hooks below stand for Windows
// and the engine. `fakePc` answers the mod's commands from a small model of a
// PC and of the watcher (hooks/watcher.ps1), so each test sets the state,
// acts, and reads what the mod did.

const LOCAL = 'C:\\Users\\test\\AppData\\Local'
const DIR = 'C:/Users/test/AppData/Local/sleepwalk'
const CHATS = 'C:/Users/test/AppData/Local/Claude-Data/claude_abc/claude-code-sessions'
const ROOT = 'C:\\Users\\test\\.claude\\plugins\\sleepwalk'
const SCRIPT = `${ROOT}/hooks/watcher.ps1`
const PID = '4242'
const WATCHER_PID = 777
const SID = '11111111-2222-3333-4444-555555555555'
const OTHER_SID = '66666666-7777-8888-9999-000000000000'
const BEAT = `${DIR}/beat-${PID}`
const T0 = 1_800_000_000_000
/** The clock time two hours after T0, as this machine's own time zone shows it. */
const ENDS = clockOf(new Date(T0 + 7_200_000).getHours(), new Date(T0 + 7_200_000).getMinutes())

type Pc = {
  /** A laptop has a lid setting, which the watcher changes and keeps in the `lid` file. */
  isLaptop: boolean
  /** True while the watcher's process runs. */
  isWatching: boolean
  /** True when the watcher touches its file; false stands for a PC that slept, or a killed watcher. */
  isTouching: boolean
  /** How long PowerShell takes to start the hold, in ms. */
  startMs: number
  /** When a started watcher begins to hold; null when none is starting. */
  startsAt: number | null
  starting: { until: number; floor: number } | null
  /** What the watcher logs when it will not hold, such as `battery at 20%`. */
  refuses: string | null
  /** The error PowerShell prints when Windows blocks the script; '' when it runs. */
  blocked: string
  power: string
  files: Map<string, number>
  texts: Map<string, string>
  calls: string[][]
  status: string | undefined
  toasts: string[]
  lines: string[]
}

function newPc(): Pc {
  return {
    isLaptop: false,
    isWatching: false,
    isTouching: true,
    startMs: 1_500,
    startsAt: null,
    starting: null,
    refuses: null,
    blocked: '',
    power: '- 0',
    files: new Map(),
    texts: new Map(),
    calls: [],
    status: undefined,
    toasts: [],
    lines: [],
  }
}

function put(pc: Pc, name: string, text: string, at: number): void {
  pc.files.set(`${DIR}/${name}`, at)
  pc.texts.set(`${DIR}/${name}`, text)
}

function drop(pc: Pc, name: string): void {
  pc.files.delete(`${DIR}/${name}`)
  pc.texts.delete(`${DIR}/${name}`)
}

function log(pc: Pc, line: string, now: number): void {
  put(pc, 'log', `${pc.texts.get(`${DIR}/log`) ?? ''}sleepwalk: ${line}\n`, now)
}

/** The watcher's life, run whenever the mod looks at the folder. */
function watcherStep(pc: Pc, now: number): void {
  if (pc.startsAt !== null && pc.starting !== null && now >= pc.startsAt) {
    const { until, floor } = pc.starting
    pc.startsAt = null
    pc.starting = null
    put(pc, 'log', '', now)
    if (pc.refuses !== null) {
      log(pc, `sleep on: ${pc.refuses}`, now)
      return
    }
    if (pc.isLaptop) put(pc, 'lid', 'abc 1 1', now)
    put(pc, 'watcher', `${WATCHER_PID} ${until} ${floor}`, now)
    put(pc, 'power', pc.power, now)
    log(pc, `sleep off until ${until}`, now)
    pc.isWatching = true
  }
  if (!pc.isWatching || !pc.isTouching) return

  const beats = [...pc.files.keys()].filter(path => /\/beat-\d+$/.test(path))
  if (beats.length === 0) {
    pc.isWatching = false
    drop(pc, 'lid')
    drop(pc, 'watcher')
    drop(pc, 'power')
    log(pc, 'sleep on: turned off', now)
    return
  }
  pc.files.set(`${DIR}/watcher`, now)
}

function fakePc(on: On, pc: Pc, clock: { now: () => number }): void {
  const out = (stdout: string, exitCode = 0, stderr = '') => ({
    value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false },
  })

  on('session.info', () => ({ value: { transcriptPath: '', platform: 'windows' as const } }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: PID } }))
  on('process.run', (_, e) => {
    const argv = [...e.argv]
    pc.calls.push(argv)
    const [cmd] = argv

    if (cmd === 'powershell.exe') {
      const at = argv.indexOf('-File')
      const [script, mode, until, floor, dir] = argv.slice(at + 1)
      if (!script?.endsWith('/hooks/watcher.ps1') || dir !== DIR) return out('', 2, 'bad arguments')
      if (pc.blocked) return out('', 1, pc.blocked)
      if (mode === 'mend') {
        drop(pc, 'lid')
        return out('')
      }
      pc.starting = { until: Number(until), floor: Number(floor) }
      pc.startsAt = clock.now() + pc.startMs
      return out('')
    }
    if (cmd === 'tasklist.exe') {
      return out(pc.isWatching ? `"powershell.exe","${WATCHER_PID}","Console","1","80,000 K"\n` : 'INFO: No tasks are running which match the specified criteria.\n')
    }
    if (cmd === 'findstr.exe') {
      const wanted = (argv[3] ?? '').slice(3)
      const found = [...pc.texts].filter(([path, text]) => path.startsWith(`${CHATS}/`) && text.includes(wanted))
      return out(found.map(([path]) => `${path}\r\n`).join(''), found.length ? 0 : 1)
    }
    if (cmd === 'rundll32.exe') return out('')

    return out('', 127, `not faked: ${cmd}`)
  })
  // The tests run on a Mac, whose engine reads `C:/...` as a path under its own folder.
  const real = (path: string) => (path.includes('C:/') ? path.slice(path.indexOf('C:/')) : path)
  on('fs.write', (_, e) => {
    pc.files.set(real(e.path), clock.now())
    pc.texts.set(real(e.path), e.text)
    return { value: undefined }
  })
  on('fs.read', (_, e) => {
    watcherStep(pc, clock.now())
    return { value: pc.texts.get(real(e.path)) ?? '' }
  })
  on('fs.remove', (_, e) => {
    pc.files.delete(real(e.path))
    pc.texts.delete(real(e.path))
    watcherStep(pc, clock.now())
    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    watcherStep(pc, clock.now())
    const dir = real(e.path)
    // The Store build's own folder, which the mod finds by listing.
    if (dir === 'C:/Users/test/AppData/Local/Claude-Data') {
      return {
        value: [
          { name: 'claude_abc', kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false },
          { name: 'README.txt', kind: 'file' as const, size: 9, mtimeMs: 0, isLink: false },
        ],
      }
    }
    return {
      value: [...pc.files]
        .filter(([path]) => path.startsWith(`${dir}/`))
        .map(([path, mtimeMs]) => ({ name: path.slice(dir.length + 1), kind: 'file' as const, size: 14, mtimeMs, isLink: false })),
    }
  })
  on('session.id', () => ({ value: SID }))
  on('session.surfaces', () => ({ value: ['desktop' as const] }))
  on('agent.list', () => ({ value: [] }))
  on('command.register', () => ({ value: { command: 'lid' } }))
  on('ui.status', (_, e) => {
    pc.status = e.text
    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    pc.toasts.push(e.text)
    return { value: undefined }
  })
  on('session.append', (_, e, next) => {
    const content = e.message.content as unknown
    pc.lines.push(Array.isArray(content) ? content.map(part => (part as { text?: string }).text ?? '').join('') : String(content))
    return next(e)
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('classic.Stop', () => ({}))
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.SessionStart', () => ({}))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return e.component === 'SessionMode' ? <Text>{(e.props as { modes: string[] }).modes.join(' & ')}</Text> : <Text>engine</Text>
  })
  // A mod on Windows is not told CLAUDE_CODE_EXECPATH, so the tests leave it out.
  mock.env(on, { LOCALAPPDATA: LOCAL, APPDATA: 'C:\\Users\\test\\AppData\\Roaming' })
}

const BAND = {
  plugin: 'sleepwalk',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const FOOTER = { plugin: 'sleepwalk', component: 'SessionMode', props: { modes: [] } } as const
const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } } as const
/** Long enough for PowerShell to start the hold and for the mod to see it. */
const STARTED_MS = 3_000

async function lid($: Engine, args: string): Promise<string> {
  const done = await $.command.run({ command: 'lid', args, ...RUN })
  return done.text ?? ''
}

async function bandText(ui: { findAll: (q: { type: string }) => Promise<{ text: string; props: object }[]> }): Promise<string> {
  const texts = (await ui.findAll({ type: 'Text' })).map(found => found.text)
  const words = (await ui.findAll({ type: 'Client' })).flatMap(found =>
    ((found.props as { props?: WordsProps }).props?.parts ?? []).map(part => part.text),
  )
  return [...texts, ...words].join(' | ')
}

/** Every command the mod ran that only a Mac has. */
function macCalls(pc: Pc): string[][] {
  return pc.calls.filter(call => (call[0] ?? '').startsWith('/'))
}

async function start($: Engine, on: On, pc: Pc) {
  const clock = mock.clock(on, { now: T0 })
  fakePc(on, pc, clock)
  await $.session.start({ cwd: 'C:\\work', surface: 'desktop', isInteractive: true })
  return clock
}

describe('what Windows and the watcher write', () => {
  test('paths, the watcher file and the power file read right', async () => {
    expect(winBeatDir(LOCAL)).toBe(DIR)
    expect(isAbsolute('C:/Users/a')).toBe(true)
    expect(isAbsolute('/Users/a')).toBe(true)
    expect(isAbsolute('Users/a')).toBe(false)
    expect(winChatsDirs({ local: LOCAL, roaming: 'C:\\Users\\test\\AppData\\Roaming', dataNames: ['claude_abc'] })).toEqual([
      CHATS,
      'C:/Users/test/AppData/Roaming/Claude/claude-code-sessions',
    ])
    expect(winChatsDirs({ local: LOCAL, roaming: '', dataNames: [] })).toEqual([])
    expect(winWatcher('777 1800007200 25', DIR)).toEqual({ pid: 777, until: 1800007200, floor: 25, hot: 0, heavy: 0, dir: DIR })
    expect(winWatcher('777 soon 25', DIR)).toBeNull()
    expect(winPower('80 1')).toEqual({ percent: 80, isOnBattery: true })
    expect(winPower('- 0')).toEqual({ percent: null, isOnBattery: false })
    expect(clockOf(9, 5)).toBe('09:05')
    expect(isListed('"powershell.exe","777","Console","1","80,000 K"\n', 777)).toBe(true)
    expect(isListed('INFO: No tasks are running which match the specified criteria.\n', 777)).toBe(false)
  })

  test('a fresh watcher file is a running watcher; a stale one asks Windows first', async () => {
    const input = { now: T0, watcherText: '777 1800007200 25', powerText: '64 1', dir: DIR, isAlive: false }
    const fresh = winFactsOf({ ...input, entries: [{ name: 'watcher', mtimeMs: T0 - 5_000 }] })
    expect(fresh.watcher?.pid).toBe(777)
    expect(fresh.battery).toEqual({ percent: 64, isOnBattery: true })
    expect(fresh.stalePid).toBeNull()

    const stale = winFactsOf({ ...input, entries: [{ name: 'watcher', mtimeMs: T0 - 60_000 }, { name: 'lid', mtimeMs: T0 - 60_000 }] })
    expect(stale.watcher).toBeNull()
    expect(stale.stalePid).toBe(777)
    expect(stale.isLidChanged).toBe(true)

    const alive = winFactsOf({ ...input, isAlive: true, entries: [{ name: 'watcher', mtimeMs: T0 - 60_000 }] })
    expect(alive.watcher?.pid).toBe(777)
    expect(alive.stalePid).toBeNull()

    // Past the hold's own end, the file is a killed watcher's whatever Windows lists under its pid.
    const over = winFactsOf({ ...input, isAlive: true, watcherText: `777 ${T0 / 1000 - 600} 25`, entries: [{ name: 'watcher', mtimeMs: T0 - 5_000 }] })
    expect(over.watcher).toBeNull()
    expect(over.stalePid).toBeNull()
    expect(over.isLeftBehind).toBe(true)
  })

  test('the commands name the script, its mode and the folder, with no quote to spoil', async () => {
    expect(watcherArgv(SCRIPT, 'start', DIR, 1800007200.4, 25)).toEqual([
      'powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, 'start', '1800007200', '25', DIR,
    ])
    expect(watcherArgv(SCRIPT, 'mend', DIR).slice(-4)).toEqual(['mend', '0', '0', DIR])
    expect(findChatArgv(CHATS, SID)).toEqual(['findstr.exe', '/s', '/m', `/c:${SID}`, `${CHATS.replaceAll('/', '\\')}\\local_*.json`])
  })
})

describe('the mode in a session on Windows', () => {
  test('/lid on starts the watcher with no password box, then holds and shows it', async ($, on) => {
    const pc = newPc()
    const clock = await start($, on, pc)

    expect(await lid($, 'on')).toBe(`Starting. This PC stays awake with the lid shut until ${ENDS} at the latest.`)
    expect(pc.files.has(BEAT)).toBe(true)
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await bandText(band)).toContain('Keeping this PC awake...')
    await clock.advance(STARTED_MS)

    const started = pc.calls.filter(call => call[0] === 'powershell.exe')
    expect(started).toHaveLength(1)
    expect(started[0]?.slice(-4)).toEqual(['start', String((T0 + 7_200_000) / 1000), '25', DIR])
    expect(macCalls(pc)).toEqual([])
    expect(pc.isWatching).toBe(true)
    expect(pc.status).toBe(`awake until ${ENDS}`)
    expect(pc.toasts).toContain(`Awake until ${ENDS}.`)
    expect(await bandText(band)).toContain(`Awake until ${ENDS} | 2 h left`)
    expect(await bandText(band)).not.toContain('password')
    await band.unmount()

    const footer = await $.ui.mount({ ...FOOTER, surface: 'desktop' })
    expect(await bandText(footer)).toContain('sleepwalking')
    await footer.unmount()
    expect(pc.lines.join('\n')).toContain('The PC stays awake with its lid shut')
  })

  test('on a laptop the band and the status line show the battery', async ($, on) => {
    const pc = newPc()
    pc.isLaptop = true
    pc.power = '80 1'
    const clock = await start($, on, pc)
    await lid($, 'on')
    await clock.advance(STARTED_MS + 15_000)

    expect(pc.status).toBe(`awake until ${ENDS}, battery 80%`)
    expect(await lid($, 'status')).toContain('Battery: 80%, on battery.')
  })

  test('Stop removes the heartbeat, the watcher puts the lid setting back, and the chat says so', async ($, on) => {
    const pc = newPc()
    pc.isLaptop = true
    const clock = await start($, on, pc)
    await lid($, 'on')
    await clock.advance(STARTED_MS)
    expect(pc.files.has(`${DIR}/lid`)).toBe(true)

    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    await clock.advance(2_500)
    const stopped = band.press({ key: 'off' })
    await clock.advance(5_000)
    await stopped
    expect(pc.files.has(BEAT)).toBe(false)
    expect(pc.files.has(`${DIR}/lid`)).toBe(false)
    expect(pc.isWatching).toBe(false)
    expect(pc.status).toBeUndefined()
    expect(pc.lines).toContain('sleepwalk: sleep is back on: the mode was turned off.')
    expect(macCalls(pc)).toEqual([])
    await band.unmount()
  })

  test('a second hold starts after the first one ended, whatever the first one logged', async ($, on) => {
    const pc = newPc()
    const clock = await start($, on, pc)
    await lid($, 'on')
    await clock.advance(STARTED_MS)
    const stopped = lid($, 'off')
    await clock.advance(5_000)
    await stopped
    expect(pc.isWatching).toBe(false)
    expect(pc.texts.get(`${DIR}/log`)).toContain('sleep on: turned off')

    await lid($, 'on')
    await clock.advance(STARTED_MS)
    expect(pc.isWatching).toBe(true)
    expect(pc.files.has(BEAT)).toBe(true)
    expect(pc.status).toBe(`awake until ${ENDS}`)
  })

  test('a watcher that will not hold says why: a low battery', async ($, on) => {
    const pc = newPc()
    pc.refuses = 'battery at 20%'
    const clock = await start($, on, pc)
    await lid($, 'on')
    await clock.advance(STARTED_MS)

    expect(pc.isWatching).toBe(false)
    expect(pc.files.has(BEAT)).toBe(false)
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await bandText(band)).toContain('Sleepwalk mode did not start: the battery fell to 20%.')
    await band.unmount()
  })

  test('when Windows blocks the script, the mode stays off and shows the first line of the error', async ($, on) => {
    const pc = newPc()
    pc.blocked = 'File watcher.ps1 cannot be loaded because running scripts is disabled on this system.\nmore'
    const clock = await start($, on, pc)
    await lid($, 'on')
    await clock.advance(STARTED_MS)

    expect(pc.files.has(BEAT)).toBe(false)
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await bandText(band)).toContain('Sleepwalk mode stays off: File watcher.ps1 cannot be loaded because running scripts is disabled on this system..')
    await band.unmount()
  })

  test('the hold stays on with no work, until the time limit', async ($, on) => {
    const pc = newPc()
    const clock = await start($, on, pc)
    await lid($, 'on')
    await clock.advance(STARTED_MS)
    await clock.advance(60 * 60_000)
    expect(pc.isWatching).toBe(true)

    await clock.advance(61 * 60_000)
    expect(pc.isWatching).toBe(false)
    expect(pc.lines).toContain('sleepwalk: Sleep back on: the time limit passed.')
    expect(macCalls(pc)).toEqual([])
  })

  test('a killed watcher ends the hold, and the mod puts the lid setting back itself', async ($, on) => {
    const pc = newPc()
    pc.isLaptop = true
    const clock = await start($, on, pc)
    await $.turn.start({ text: 'job', turnId: 't1' })
    await lid($, 'on')
    await clock.advance(STARTED_MS)

    pc.isWatching = false
    await clock.advance(60_000)

    expect(pc.calls).toContainEqual(['tasklist.exe', '/FI', `PID eq ${WATCHER_PID}`, '/FI', 'IMAGENAME eq powershell.exe', '/FO', 'CSV', '/NH'])
    expect(pc.calls.filter(call => call.includes('mend'))).toHaveLength(1)
    expect(pc.files.has(`${DIR}/lid`)).toBe(false)
    expect(pc.files.has(`${DIR}/watcher`)).toBe(false)
    expect(pc.files.has(`${DIR}/power`)).toBe(false)
    expect(pc.lines).toContain('sleepwalk: sleep is back on: the watcher stopped.')
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await bandText(band)).not.toContain('Sleep is still off')
    await band.unmount()
  })

  test('a watcher the PC held up for a minute still holds', async ($, on) => {
    const pc = newPc()
    const clock = await start($, on, pc)
    await $.turn.start({ text: 'job', turnId: 't1' })
    await lid($, 'on')
    await clock.advance(STARTED_MS)

    pc.isTouching = false
    await clock.advance(60_000)

    expect(pc.calls.some(call => call[0] === 'tasklist.exe')).toBe(true)
    expect(pc.status).toBe(`awake until ${ENDS}`)
    const footer = await $.ui.mount({ ...FOOTER, surface: 'desktop' })
    expect(await bandText(footer)).toContain('sleepwalking')
    await footer.unmount()
  })

  test('a lid setting left changed is put back at the session start, with nothing to press', async ($, on) => {
    const pc = newPc()
    put(pc, 'lid', 'abc 1 1', T0 - 600_000)
    await start($, on, pc)

    expect(pc.calls.filter(call => call.includes('mend'))).toHaveLength(1)
    expect(pc.files.has(`${DIR}/lid`)).toBe(false)
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await bandText(band)).toBe('engine')
    await band.unmount()
  })

  test('a second session joins a running hold', async ($, on) => {
    const pc = newPc()
    pc.isWatching = true
    put(pc, 'watcher', `${WATCHER_PID} ${T0 / 1000 + 3600} 25`, T0)
    put(pc, 'power', '- 0', T0)
    put(pc, 'beat-900', `${T0}\n${OTHER_SID}\n`, T0)
    await start($, on, pc)

    expect(await lid($, 'on')).toContain('Joined the hold another session started. This PC stays awake')
    expect(pc.calls.filter(call => call[0] === 'powershell.exe')).toHaveLength(0)
  })

  test('another chat that keeps the PC awake is named, and Open opens it', async ($, on) => {
    const pc = newPc()
    pc.isWatching = true
    put(pc, 'watcher', `${WATCHER_PID} ${T0 / 1000 + 3600} 25`, T0)
    put(pc, 'beat-900', `${T0}\n${OTHER_SID}\n`, T0)
    pc.texts.set(`${CHATS}/a/b/local_abc-123.json`, JSON.stringify({ sessionId: 'local_abc-123', cliSessionId: OTHER_SID, title: 'Mods Q30: Windows' }))
    await start($, on, pc)

    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await bandText(band)).toContain('Awake: Mods Q30: Windows')
    await band.press({ key: 'open' })
    expect(pc.calls).toContainEqual(['rundll32.exe', 'url.dll,FileProtocolHandler', 'claude://code/continue?session=local_abc-123'])
    await band.unmount()
  })

  test('the session ending removes the heartbeat', async ($, on) => {
    const pc = newPc()
    const clock = await start($, on, pc)
    await lid($, 'on')
    await clock.advance(STARTED_MS)
    await $.session.end({ reason: 'prompt_input_exit', sessionId: SID, resume: { id: SID } })

    expect(pc.files.has(BEAT)).toBe(false)
    expect(pc.isWatching).toBe(false)
  })
})
