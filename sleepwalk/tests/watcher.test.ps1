# Tests for hooks/watcher.ps1. Run on Windows, as yourself:
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\watcher.test.ps1
#
# Nothing here needs admin rights or changes a power setting. Each test runs
# the watcher with SLEEPWALK_FAKE set, so its readings (the lid setting, the
# battery, the heat, the lid itself) come from files in a temporary folder,
# and "sleep now" is written to a file. The faked watcher checks every 0.3 s
# and calls a heartbeat stale after 3 s.

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$script = Join-Path (Split-Path -Parent $here) 'hooks\watcher.ps1'
$root = Join-Path ([IO.Path]::GetTempPath()) ("sleepwalk-test-" + [Guid]::NewGuid().ToString('N'))
$utf8 = New-Object System.Text.UTF8Encoding($false)
$script:passed = 0
$script:failed = 0
$script:count = 0

function Check([string]$name, [bool]$isTrue) {
  if ($isTrue) {
    $script:passed++
    Write-Output "ok    $name"
  } else {
    $script:failed++
    Write-Output "FAIL  $name"
  }
}

function Put([string]$path, [string]$text) {
  [IO.File]::WriteAllText($path, $text, $utf8)
}

function Text-Of([string]$path) {
  if (Test-Path -LiteralPath $path) { return ([IO.File]::ReadAllText($path)).Trim() }
  return ''
}

# A fresh PC for one test: a heartbeat folder and a folder of fake readings.
function New-Pc([string]$lidaction, [string]$power = '80 0') {
  $script:count++
  $work = Join-Path $root "t$($script:count)"
  $dir = Join-Path $work 'beats'
  $fake = Join-Path $work 'fake'
  New-Item -ItemType Directory -Force -Path $dir, $fake | Out-Null
  if ($lidaction) { Put (Join-Path $fake 'lidaction') $lidaction }
  Put (Join-Path $fake 'power') $power
  Put (Join-Path $fake 'heat') '0'
  Put (Join-Path $fake 'lidstate') '1'
  $env:SLEEPWALK_FAKE = $fake
  return @{ dir = $dir; fake = $fake }
}

function Beat($pc, [int]$id) {
  Put (Join-Path $pc.dir "beat-$id") "0`n"
}

function Start-Watcher($pc, [long]$until, [int]$floor = 25, [string]$mode = 'hold') {
  $words = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', "`"$script`"", $mode, $until, $floor, "`"$($pc.dir)`"")
  return Start-Process -FilePath 'powershell.exe' -ArgumentList $words -WindowStyle Hidden -PassThru
}

function Now-S {
  return [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
}

# Waits up to `seconds` for the test to hold; `touch` keeps a heartbeat fresh meanwhile.
function Wait-For([scriptblock]$test, [double]$seconds = 8, $pc = $null, [int]$touch = 0) {
  $end = [DateTime]::UtcNow.AddSeconds($seconds)
  while ([DateTime]::UtcNow -lt $end) {
    if ($touch -ne 0 -and (Test-Path -LiteralPath (Join-Path $pc.dir "beat-$touch"))) { Beat $pc $touch }
    if (& $test) { return $true }
    Start-Sleep -Milliseconds 150
  }
  return [bool](& $test)
}

function Log-Of($pc) {
  return Text-Of (Join-Path $pc.dir 'log')
}

function Holding($pc) {
  return (Test-Path -LiteralPath (Join-Path $pc.dir 'watcher')) -and ((Log-Of $pc) -match 'sleep off until')
}

function Dead-Pid {
  $gone = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'exit' -WindowStyle Hidden -PassThru
  $gone.WaitForExit()
  return $gone.Id
}

try {
  New-Item -ItemType Directory -Force -Path $root | Out-Null

  # Arguments
  $pc = New-Pc '1 1'
  $run = Start-Watcher $pc ((Now-S) + 60) 25 'dance'
  $run.WaitForExit()
  Check 'an unknown mode is refused' ($run.ExitCode -eq 2)

  $run = Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -PassThru -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$script`"", 'hold', ((Now-S) + 60), 25, "`"$(Join-Path $root 'nowhere')`"")
  $run.WaitForExit()
  Check 'a missing heartbeat folder is refused' ($run.ExitCode -eq 2)

  $run = Start-Watcher $pc ((Now-S) - 5)
  $run.WaitForExit()
  Check 'an end time that has passed is refused' ($run.ExitCode -eq 2 -and (Log-Of $pc) -match 'refused: the end time has passed')
  Check 'a refused hold leaves the lid setting alone' ((Text-Of (Join-Path $pc.fake 'lidaction')) -eq '1 1')

  # A hold on a laptop, then Stop
  $pc = New-Pc '1 2' '80 0'
  Beat $pc $PID
  $until = (Now-S) + 60
  $run = Start-Watcher $pc $until
  Check 'with a fresh heartbeat the watcher holds' (Wait-For { Holding $pc } 15 $pc $PID)
  Check 'its file names its pid, the end and the floor' ((Text-Of (Join-Path $pc.dir 'watcher')) -eq "$($run.Id) $until 25")
  Check 'the lid setting is "do nothing" during the hold' ((Text-Of (Join-Path $pc.fake 'lidaction')) -eq '0 0')
  Check 'the lid setting as found is kept in a file' ((Text-Of (Join-Path $pc.dir 'lid')) -eq 'fake 1 2')
  Check 'the last battery reading is written' (Wait-For { (Text-Of (Join-Path $pc.dir 'power')) -eq '80 0' } 5 $pc $PID)
  $first = (Get-Item -LiteralPath (Join-Path $pc.dir 'watcher')).LastWriteTimeUtc
  Check 'the watcher touches its file on every check' (Wait-For { (Get-Item -LiteralPath (Join-Path $pc.dir 'watcher')).LastWriteTimeUtc -gt $first } 5 $pc $PID)
  Remove-Item -LiteralPath (Join-Path $pc.dir "beat-$PID") -Force
  Check 'with the heartbeat removed the hold ends' (Wait-For { $run.HasExited } 8)
  Check 'the reason is "turned off"' ((Log-Of $pc) -match 'sleepwalk: sleep on: turned off')
  Check 'the lid setting is back as found' ((Text-Of (Join-Path $pc.fake 'lidaction')) -eq '1 2')
  Check 'the kept lid file is gone' (-not (Test-Path -LiteralPath (Join-Path $pc.dir 'lid')))
  Check 'the watcher file is gone' (-not (Test-Path -LiteralPath (Join-Path $pc.dir 'watcher')))
  Check 'with the lid open the PC is not slept' ((Text-Of (Join-Path $pc.fake 'calls')) -eq '')

  # The other end rules
  $pc = New-Pc '1 1'
  Beat $pc (Dead-Pid)
  $run = Start-Watcher $pc ((Now-S) + 60)
  Check 'a heartbeat whose session is gone ends the hold' ((Wait-For { $run.HasExited } 15) -and (Log-Of $pc) -match 'sleep on: the session ended')

  $pc = New-Pc '1 1'
  Beat $pc $PID
  $run = Start-Watcher $pc ((Now-S) + 60)
  Check 'a heartbeat left to go stale ends the hold' ((Wait-For { $run.HasExited } 20) -and (Log-Of $pc) -match 'sleep on: no heartbeat for 3 s')

  $pc = New-Pc '1 1'
  Beat $pc $PID
  $run = Start-Watcher $pc ((Now-S) + 6)
  Check 'the time limit ends the hold' ((Wait-For { $run.HasExited } 20 $pc $PID) -and (Log-Of $pc) -match 'sleep on: time limit')

  $pc = New-Pc '1 1' '20 1'
  Beat $pc $PID
  $run = Start-Watcher $pc ((Now-S) + 60)
  Check 'on battery under the floor the hold ends' ((Wait-For { $run.HasExited } 15 $pc $PID) -and (Log-Of $pc) -match 'sleep on: battery at 20%')
  Check 'and the lid setting is back' ((Text-Of (Join-Path $pc.fake 'lidaction')) -eq '1 1')

  $pc = New-Pc '1 1' '20 0'
  Beat $pc $PID
  $run = Start-Watcher $pc ((Now-S) + 60)
  Check 'on the charger a low battery does not end the hold' ((Wait-For { Holding $pc } 15 $pc $PID) -and -not (Wait-For { $run.HasExited } 2 $pc $PID))
  Put (Join-Path $pc.fake 'heat') '1'
  Check 'heat ends the hold' ((Wait-For { $run.HasExited } 8 $pc $PID) -and (Log-Of $pc) -match 'sleep on: Windows slowed the PC for heat')

  # The lid at the end of a hold
  $pc = New-Pc '1 2' '80 0'
  Beat $pc $PID
  $run = Start-Watcher $pc ((Now-S) + 60)
  [void](Wait-For { Holding $pc } 15 $pc $PID)
  Put (Join-Path $pc.fake 'lidstate') '0'
  Remove-Item -LiteralPath (Join-Path $pc.dir "beat-$PID") -Force
  [void](Wait-For { $run.HasExited } 8)
  Check 'lid shut on mains, setting "sleep": the PC is slept' ((Text-Of (Join-Path $pc.fake 'calls')) -eq 'suspend False')
  Check 'and the log says so' ((Log-Of $pc) -match 'lid shut: sleeping now')

  $pc = New-Pc '1 2' '80 1'
  Beat $pc $PID
  $run = Start-Watcher $pc ((Now-S) + 60)
  [void](Wait-For { Holding $pc } 15 $pc $PID)
  Put (Join-Path $pc.fake 'lidstate') '0'
  Remove-Item -LiteralPath (Join-Path $pc.dir "beat-$PID") -Force
  [void](Wait-For { $run.HasExited } 8)
  Check 'lid shut on battery, setting "hibernate": the PC is hibernated' ((Text-Of (Join-Path $pc.fake 'calls')) -eq 'suspend True')

  $pc = New-Pc '0 0'
  Beat $pc $PID
  $run = Start-Watcher $pc ((Now-S) + 60)
  Check 'a lid setting already "do nothing" still holds' (Wait-For { Holding $pc } 15 $pc $PID)
  Check 'and nothing is kept to put back' (-not (Test-Path -LiteralPath (Join-Path $pc.dir 'lid')))
  Put (Join-Path $pc.fake 'lidstate') '0'
  Remove-Item -LiteralPath (Join-Path $pc.dir "beat-$PID") -Force
  [void](Wait-For { $run.HasExited } 8)
  Check 'lid shut, setting "do nothing": the PC stays awake' ((Text-Of (Join-Path $pc.fake 'calls')) -eq '')

  # A desktop PC
  $pc = New-Pc '' '- 0'
  Put (Join-Path $pc.fake 'power') 'none'
  Beat $pc $PID
  $run = Start-Watcher $pc ((Now-S) + 60)
  Check 'a PC with no lid holds' (Wait-For { Holding $pc } 15 $pc $PID)
  Check 'and keeps no lid file' (-not (Test-Path -LiteralPath (Join-Path $pc.dir 'lid')))
  Check 'and writes "no battery"' (Wait-For { (Text-Of (Join-Path $pc.dir 'power')) -eq '- 0' } 5 $pc $PID)
  Remove-Item -LiteralPath (Join-Path $pc.dir "beat-$PID") -Force
  Check 'and ends when the heartbeat goes' ((Wait-For { $run.HasExited } 8) -and (Log-Of $pc) -match 'sleep on: turned off')

  # A killed watcher, and the mend
  $pc = New-Pc '1 1'
  Beat $pc $PID
  $run = Start-Watcher $pc ((Now-S) + 60)
  [void](Wait-For { Holding $pc } 15 $pc $PID)
  Stop-Process -Id $run.Id -Force
  $run.WaitForExit()
  Check 'a killed watcher leaves the lid setting changed and its file kept' (
    (Text-Of (Join-Path $pc.fake 'lidaction')) -eq '0 0' -and (Text-Of (Join-Path $pc.dir 'lid')) -eq 'fake 1 1')
  $run = Start-Watcher $pc ((Now-S) + 60)
  Check 'a new hold after it starts' (Wait-For { Holding $pc } 15 $pc $PID)
  Check 'and keeps the first lid file, the setting as first found' ((Text-Of (Join-Path $pc.dir 'lid')) -eq 'fake 1 1')
  Stop-Process -Id $run.Id -Force
  $run.WaitForExit()
  $mend = Start-Watcher $pc 0 0 'mend'
  $mend.WaitForExit()
  Check 'mend puts the lid setting back' ($mend.ExitCode -eq 0 -and (Text-Of (Join-Path $pc.fake 'lidaction')) -eq '1 1')
  Check 'and removes the kept file' (-not (Test-Path -LiteralPath (Join-Path $pc.dir 'lid')))
  $mend = Start-Watcher $pc 0 0 'mend'
  $mend.WaitForExit()
  Check 'mend with nothing to put back does nothing' ($mend.ExitCode -eq 0 -and (Text-Of (Join-Path $pc.fake 'lidaction')) -eq '1 1')

  # Start mode
  $pc = New-Pc '1 1'
  Beat $pc $PID
  $timer = [Diagnostics.Stopwatch]::StartNew()
  $start = Start-Watcher $pc ((Now-S) + 60) 25 'start'
  $start.WaitForExit()
  Check 'start returns at once' ($start.ExitCode -eq 0 -and $timer.ElapsedMilliseconds -lt 5000)
  Check 'and the hold it started runs on by itself' (Wait-For { Holding $pc } 15 $pc $PID)
  $held = [int]((Text-Of (Join-Path $pc.dir 'watcher')) -split ' ')[0]
  Check 'as a process of its own' ($held -ne $start.Id -and $null -ne (Get-Process -Id $held -ErrorAction SilentlyContinue))
  Remove-Item -LiteralPath (Join-Path $pc.dir "beat-$PID") -Force
  Check 'and ends when the heartbeat goes' (Wait-For { -not (Get-Process -Id $held -ErrorAction SilentlyContinue) } 8)
} finally {
  $env:SLEEPWALK_FAKE = $null
  Start-Sleep -Milliseconds 500
  Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Output ''
Write-Output "$($script:passed) passed, $($script:failed) failed"
if ($script:failed -gt 0) { exit 1 }
exit 0
