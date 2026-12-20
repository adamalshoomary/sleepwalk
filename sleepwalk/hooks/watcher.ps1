# sleepwalk watcher for Windows: one hold, then it exits.
#
# It runs as the person, with no admin prompt, hidden. It asks Windows to stay
# awake, sets "when I close the lid" to "do nothing" on a laptop, and it alone
# puts that setting back. The awake request ends with this process, whatever
# ends it. Nothing is installed, and nothing stays after it exits.
#
# Arguments: <mode> <until> <floor> <dir>
#   mode   start  starts the hold as a process of its own, and returns at once
#          hold   is that process: it holds until an end rule is met
#          mend   puts the lid setting back after a watcher that was killed
#   until  end of the hold, in seconds since the epoch
#   floor  battery floor in per cent, checked on battery power only
#   dir    folder of heartbeat files, one per session, named beat-<pid>
#
# Files it keeps in <dir>:
#   watcher  "<pid> <until> <floor>", touched on every check while it holds
#   power    "<per cent or -> <1 on battery, else 0>", the last reading
#   lid      "<scheme> <ac> <dc>", the lid setting as found, until it is back
#   log      one line for each start and each end of this hold
#
# The hold ends when the time limit passes, when no session holds a fresh
# heartbeat (every session turned the mode off, ended or crashed), when the
# battery is under the floor, or when Windows slows the PC down for heat. If
# the lid is shut then, the watcher sleeps the PC, because Windows does not
# sleep a PC whose lid was already shut when the setting came back.
#
# With SLEEPWALK_FAKE set to a folder, the tests stand in for Windows: the
# readings come from files there, and no power setting is touched.

param([string]$Mode, [string]$Until, [string]$Floor, [string]$Dir)

$ErrorActionPreference = 'Stop'
$fake = $env:SLEEPWALK_FAKE
$stale = 90
$tickMs = 5000
if ($fake) {
  $stale = 3
  $tickMs = 300
}
$SUB = '4f971e89-eebd-4455-a8de-9e59040e7347'
$LID = '5ca83367-6e45-459f-a27b-476b1d01c936'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$script:isDone = $false
$script:request = [IntPtr]::Zero
$script:lidWindow = $null

function Path-Of([string]$name) {
  return [IO.Path]::Combine($Dir, $name)
}

function Note([string]$text) {
  [IO.File]::AppendAllText((Path-Of 'log'), "sleepwalk: $text`n", $utf8)
}

function Now-S {
  return [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
}

function Fake-Read([string]$name) {
  $path = [IO.Path]::Combine($fake, $name)
  if (Test-Path -LiteralPath $path) { return ([IO.File]::ReadAllText($path)).Trim() }
  return ''
}

# The lid setting of the active power scheme: scheme, then the action on mains
# and on battery (0 is "do nothing"). $null on a PC with no lid.
function Lid-Read {
  if ($fake) {
    $parts = (Fake-Read 'lidaction') -split '\s+'
    if ($parts.Count -ne 2) { return $null }
    return @{ scheme = 'fake'; ac = [int]$parts[0]; dc = [int]$parts[1] }
  }
  $active = (& powercfg.exe /getactivescheme 2>$null) -join ' '
  if ($active -notmatch '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') { return $null }
  $scheme = $Matches[1]
  $shown = (& powercfg.exe /q $scheme $SUB $LID 2>$null) -join "`n"
  if ($LASTEXITCODE -ne 0) { return $null }
  # The two current values are the only 0x numbers; the words around them
  # change with the language of Windows.
  $found = [regex]::Matches($shown, '0x([0-9a-fA-F]{8})')
  if ($found.Count -ne 2) { return $null }
  return @{
    scheme = $scheme
    ac     = [Convert]::ToInt32($found[0].Groups[1].Value, 16)
    dc     = [Convert]::ToInt32($found[1].Groups[1].Value, 16)
  }
}

function Lid-Write([string]$scheme, [int]$ac, [int]$dc) {
  if ($fake) {
    [IO.File]::WriteAllText([IO.Path]::Combine($fake, 'lidaction'), "$ac $dc", $utf8)
    return
  }
  & powercfg.exe /setacvalueindex $scheme $SUB $LID $ac 2>$null | Out-Null
  & powercfg.exe /setdcvalueindex $scheme $SUB $LID $dc 2>$null | Out-Null
  # A value takes effect once its scheme is made active again. Leave a scheme
  # the person has since switched away from as it is.
  $active = (& powercfg.exe /getactivescheme 2>$null) -join ' '
  if ($active -match [regex]::Escape($scheme)) { & powercfg.exe /setactive $scheme 2>$null | Out-Null }
}

# Puts the lid setting back from the `lid` file. True when it is back, or when
# there was nothing to put back.
function Lid-Restore {
  $path = Path-Of 'lid'
  if (-not (Test-Path -LiteralPath $path)) { return $true }
  $parts = ([IO.File]::ReadAllText($path)).Trim() -split '\s+'
  if ($parts.Count -ne 3 -or $parts[1] -notmatch '^\d+$' -or $parts[2] -notmatch '^\d+$') {
    Remove-Item -LiteralPath $path -Force
    return $true
  }
  $scheme = $parts[0]
  $ac = [int]$parts[1]
  $dc = [int]$parts[2]
  for ($tries = 0; $tries -lt 5; $tries++) {
    Lid-Write $scheme $ac $dc
    $now = Lid-Read
    # A scheme the person switched away from cannot be read back: trust the write.
    if ($null -eq $now -or $now.scheme -ne $scheme -or ($now.ac -eq $ac -and $now.dc -eq $dc)) {
      Remove-Item -LiteralPath $path -Force
      return $true
    }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

# Charge in per cent ($null with no battery), and whether the PC runs on it.
function Power-Read {
  if ($fake) {
    $parts = (Fake-Read 'power') -split '\s+'
    if ($parts.Count -ne 2) { return @{ percent = $null; isOnBattery = $false } }
    $percent = $null
    if ($parts[0] -match '^\d+$') { $percent = [int]$parts[0] }
    return @{ percent = $percent; isOnBattery = ($parts[1] -eq '1') }
  }
  $status = [System.Windows.Forms.SystemInformation]::PowerStatus
  $none = ([int]$status.BatteryChargeStatus -band 128) -ne 0
  $share = [double]$status.BatteryLifePercent
  $percent = $null
  if (-not $none -and $share -ge 0 -and $share -le 1) { $percent = [int][Math]::Round($share * 100) }
  return @{ percent = $percent; isOnBattery = ([string]$status.PowerLineStatus -eq 'Offline') }
}

# True when Windows holds the processor back because the PC is hot.
function Heat-Read {
  if ($fake) { return (Fake-Read 'heat') -eq '1' }
  try {
    $zones = Get-CimInstance -ClassName Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction Stop
    foreach ($zone in $zones) {
      if ($null -ne $zone.PercentPassiveLimit -and [int]$zone.PercentPassiveLimit -lt 100) { return $true }
    }
  } catch {
    # This PC reports no thermal zone: the rule is skipped.
  }
  return $false
}

# 0 when the lid is shut, 1 when open, -1 when Windows has not said.
function Lid-State {
  if ($fake) {
    $shown = Fake-Read 'lidstate'
    if ($shown -match '^-?\d+$') { return [int]$shown }
    return -1
  }
  if ($null -eq $script:lidWindow) { return -1 }
  [System.Windows.Forms.Application]::DoEvents()
  return $script:lidWindow.State
}

function Sleep-Now([bool]$isHibernate) {
  if ($fake) {
    [IO.File]::AppendAllText([IO.Path]::Combine($fake, 'calls'), "suspend $isHibernate`n", $utf8)
    return
  }
  [void][SwPower]::SetSuspendState($isHibernate, $false, $false)
}

function Load-Windows {
  if ($fake) { return }
  $source = @'
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
public static class SwPower {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct REASON_CONTEXT { public uint Version; public uint Flags; [MarshalAs(UnmanagedType.LPWStr)] public string Reason; }
  [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr PowerCreateRequest(ref REASON_CONTEXT context);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool PowerSetRequest(IntPtr request, int type);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool PowerClearRequest(IntPtr request, int type);
  [DllImport("powrprof.dll", SetLastError = true)] public static extern bool SetSuspendState(bool hibernate, bool force, bool wakeDisabled);
  // Type 1 keeps the system awake; type 0 keeps the display on, so the
  // screen saver and its lock do not start.
  public static IntPtr Hold(string reason) {
    REASON_CONTEXT context = new REASON_CONTEXT();
    context.Version = 0;
    context.Flags = 1;
    context.Reason = reason;
    IntPtr request = PowerCreateRequest(ref context);
    if (request == IntPtr.Zero || request == new IntPtr(-1)) return IntPtr.Zero;
    bool system = PowerSetRequest(request, 1);
    bool display = PowerSetRequest(request, 0);
    return (system && display) ? request : IntPtr.Zero;
  }
}
public class SwLid : NativeWindow {
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr RegisterPowerSettingNotification(IntPtr window, ref Guid setting, int flags);
  public int State = -1;
  public SwLid() {
    CreateParams made = new CreateParams();
    made.Parent = new IntPtr(-3);
    CreateHandle(made);
    Guid lid = new Guid("BA3E0F4D-B817-4094-A2D1-D56379E6A0F3");
    RegisterPowerSettingNotification(Handle, ref lid, 0);
  }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x218 && m.WParam.ToInt32() == 0x8013) { State = Marshal.ReadInt32(m.LParam, 20); }
    base.WndProc(ref m);
  }
}
'@
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -TypeDefinition $source -ReferencedAssemblies System.Windows.Forms
}

# Ends the hold: the lid setting goes back, the reason is logged, and the PC
# sleeps if its lid is shut.
function Restore([string]$why) {
  if ($script:isDone) { return }
  $script:isDone = $true
  $saved = $null
  $path = Path-Of 'lid'
  if (Test-Path -LiteralPath $path) { $saved = ([IO.File]::ReadAllText($path)).Trim() -split '\s+' }
  $isBack = Lid-Restore
  if ($isBack) { Note "sleep on: $why" } else { Note "sleep still off after 5 tries: $why" }
  $lid = Lid-State
  $power = Power-Read
  Remove-Item -LiteralPath (Path-Of 'watcher') -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Path-Of 'power') -Force -ErrorAction SilentlyContinue
  if (-not $fake -and $script:request -ne [IntPtr]::Zero) {
    [void][SwPower]::PowerClearRequest($script:request, 1)
    [void][SwPower]::PowerClearRequest($script:request, 0)
  }
  # Do what the person's own lid setting would have done. A PC kept open on a
  # second screen has "do nothing" there, and stays awake.
  if ($isBack -and $lid -eq 0 -and $null -ne $saved -and $saved.Count -eq 3) {
    $action = [int]$saved[1]
    if ($power.isOnBattery) { $action = [int]$saved[2] }
    if ($action -ne 0) {
      Note 'lid shut: sleeping now'
      Sleep-Now ($action -eq 2)
    }
  }
}

function Hold {
  if ($Until -notmatch '^\d+$' -or $Floor -notmatch '^\d+$') { exit 2 }
  $untilS = [long]$Until
  $floorN = [int]$Floor
  [IO.File]::WriteAllText((Path-Of 'log'), '', $utf8)
  if ($untilS -le (Now-S)) {
    Note 'refused: the end time has passed'
    exit 2
  }

  try {
    Load-Windows
    if (-not $fake) {
      $script:request = [SwPower]::Hold('sleepwalk: Claude Code is working')
      if ($script:request -eq [IntPtr]::Zero) { throw 'Windows refused the awake request' }
      $script:lidWindow = New-Object SwLid
    }
  } catch {
    Note 'sleep on: could not turn sleep off'
    exit 1
  }

  try {
    $found = Lid-Read
    # A `lid` file already there holds the setting from before a killed watcher.
    if ($null -ne $found -and -not (Test-Path -LiteralPath (Path-Of 'lid')) -and ($found.ac -ne 0 -or $found.dc -ne 0)) {
      [IO.File]::WriteAllText((Path-Of 'lid'), "$($found.scheme) $($found.ac) $($found.dc)", $utf8)
    }
    if ($null -ne $found -and ($found.ac -ne 0 -or $found.dc -ne 0)) {
      Lid-Write $found.scheme 0 0
      $set = Lid-Read
      if ($null -eq $set -or $set.ac -ne 0 -or $set.dc -ne 0) {
        Restore 'could not turn sleep off'
        exit 1
      }
    }

    [IO.File]::WriteAllText((Path-Of 'watcher'), "$PID $untilS $floorN", $utf8)
    Note "sleep off until $untilS"

    $checks = 0
    while ($true) {
      $now = Now-S
      if ($now -ge $untilS) { Restore 'time limit'; break }

      $files = 0
      $alive = 0
      $fresh = 0
      foreach ($file in @(Get-ChildItem -LiteralPath $Dir -Filter 'beat-*' -File -ErrorAction SilentlyContinue)) {
        if ($file.Name -notmatch '^beat-(\d+)$') { continue }
        $files++
        if (-not (Get-Process -Id ([int]$Matches[1]) -ErrorAction SilentlyContinue)) { continue }
        $alive++
        if (([DateTime]::UtcNow - $file.LastWriteTimeUtc).TotalSeconds -le $stale) { $fresh++ }
      }
      if ($files -eq 0) { Restore 'turned off'; break }
      if ($alive -eq 0) { Restore 'the session ended'; break }
      if ($fresh -eq 0) { Restore "no heartbeat for $stale s"; break }

      $power = Power-Read
      if ($power.isOnBattery -and $null -ne $power.percent -and $power.percent -lt $floorN) {
        Restore "battery at $($power.percent)%"
        break
      }
      # Reading the heat takes Windows about 5 s, so it is read once a minute.
      if ($fake -or $checks % 12 -eq 0) {
        if (Heat-Read) { Restore 'Windows slowed the PC for heat'; break }
      }
      $checks++

      $shown = '-'
      if ($null -ne $power.percent) { $shown = [string]$power.percent }
      $onBattery = 0
      if ($power.isOnBattery) { $onBattery = 1 }
      [IO.File]::WriteAllText((Path-Of 'power'), "$shown $onBattery", $utf8)
      [IO.File]::SetLastWriteTimeUtc((Path-Of 'watcher'), [DateTime]::UtcNow)

      # Wait in short steps, so the lid's messages are read as they come.
      for ($waited = 0; $waited -lt $tickMs; $waited += 250) {
        if (-not $fake) { [System.Windows.Forms.Application]::DoEvents() }
        Start-Sleep -Milliseconds 250
      }
    }
  } finally {
    Restore 'the watcher stopped'
  }
}

if ($Mode -notin @('start', 'hold', 'mend')) { exit 2 }
if (-not $Dir -or -not (Test-Path -LiteralPath $Dir -PathType Container)) { exit 2 }

if ($Mode -eq 'mend') {
  # A watcher that still runs puts the setting back itself: leave it alone.
  $held = Path-Of 'watcher'
  if (Test-Path -LiteralPath $held) {
    $id = (([IO.File]::ReadAllText($held)).Trim() -split '\s+')[0]
    if ($id -match '^\d+$') {
      $running = Get-Process -Id ([int]$id) -ErrorAction SilentlyContinue
      if ($null -ne $running -and $running.ProcessName -eq 'powershell') { exit 0 }
    }
  }
  if (Lid-Restore) { exit 0 }
  exit 1
}

if ($Mode -eq 'start') {
  if ($Until -notmatch '^\d+$' -or $Floor -notmatch '^\d+$') { exit 2 }
  $self = $MyInvocation.MyCommand.Path
  $words = @(
    '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass',
    '-File', "`"$self`"", 'hold', $Until, $Floor, "`"$Dir`""
  )
  # Started hidden from the first moment, so no window shows. It outlives this
  # call and the session, so it can put the lid setting back after both.
  $made = Start-Process -FilePath 'powershell.exe' -ArgumentList $words -WindowStyle Hidden -PassThru
  if ($null -eq $made) { exit 3 }
  exit 0
}

Hold
