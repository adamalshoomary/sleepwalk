# sleepwalk

Shut your laptop and Claude keeps working. sleepwalk is a mod for the Claude Code desktop app, on macOS and Windows. One click keeps the laptop awake with its lid shut. Sleep comes back on by itself after 2 hours, or sooner if you stop it.

![Off: a small moon button in the footer under the prompt. On: a row above the prompt that says "Awake until 21:10, 2 h left, battery 59%", with a Stop button.](docs/band.png)

## Use it

Send a first message in a new chat. A moon **☾** then shows in the footer, beside the model name.

| Do this | When |
|---|---|
| Click the moon **☾** | before you shut the lid |
| Click **Stop**, or type `/lid off` | to turn sleep back on early |
| `/lid on 30` | to set a limit of 30 minutes |
| `/lid status` | to see the time left and the battery |

Three ways people use it:

1. Ask Claude to run a long test suite and fix what fails. Click the moon, shut the lid and leave.
2. Type `/lid on 45` before a 45-minute trip, so sleep comes back on when you arrive.
3. Turn on Remote Control, click the moon and shut the lid. Answer Claude from your phone.

A Mac asks for your password each time you turn sleepwalk on. Windows asks for nothing.

## Stay safe

- The screen may not lock while sleepwalk is on. Anyone who opens the lid can find the laptop unlocked.
- Never run a shut laptop in a bag, on a bed or under a blanket. Keep it on a hard surface.

## When sleep comes back on

Sleep comes back on at the first of these:

- The time limit: 2 hours, or your own from 5 to 720 minutes.
- 25% charge on battery power, or your own floor from 5 to 95%.
- The laptop gets hot.
- You click **Stop**, type `/lid off`, or the chat ends.

## What it runs and changes

Nothing here runs until you click the moon or type `/lid on`, except the checks marked "at chat start".

- **macOS, as administrator.** The system password box starts `hooks/watcher.sh`. It runs `pmset -a disablesleep 1` and `caffeinate`, then `pmset -a disablesleep 0` when the hold ends. sleepwalk never sees your password.
- **Windows, as you.** PowerShell runs `hooks/watcher.ps1` hidden, with `-ExecutionPolicy Bypass` for that one script. It asks Windows to stay awake and sets "When I close the lid" to "Do nothing". It puts your own setting back when the hold ends.
- **Heartbeat files.** Each chat that uses sleepwalk writes one small file every 15 seconds, in `~/Library/Caches/sleepwalk` or `%LOCALAPPDATA%\sleepwalk`. The helper turns sleep back on when the files stop.
- **At chat start, and every 15 seconds.** sleepwalk looks for another chat that keeps the laptop awake, and for sleep left off by a crash. When it finds another chat, it reads that chat's name from the desktop app's own files, to show "Awake: <chat name>".
- **A note to Claude.** When a hold starts or ends, sleepwalk adds one line to the chat that tells Claude so.

Nothing stays installed after a hold. sleepwalk does not change Claude's permission settings.

## Privacy

sleepwalk collects nothing and sends nothing about you or your work. A copy installed from GitHub reads one version file from `raw.githubusercontent.com` once a day. A copy from Anthropic's plugin directory does not. See [PRIVACY.md](PRIVACY.md).

## If something goes wrong

- **"Sleep is still off" shows.** Click **Turn it back on**. On a Mac you can also run `sudo pmset -a disablesleep 0` in Terminal.
- **No moon.** Send the chat a first message.
- **The work stopped.** Claude was waiting for an answer. Use Auto mode, or answer from your phone with Remote Control.
- **The password box or the helper is blocked.** Your organisation's policy can do this. sleepwalk then stays off.
- **A macOS update broke it.** `disablesleep` is a setting that Apple does not document.

Report a problem at [github.com/adamalshoomary/sleepwalk/issues](https://github.com/adamalshoomary/sleepwalk/issues).

MIT licence. See [LICENSE](LICENSE).
