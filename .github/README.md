<div align="center">

# sleepwalk

**Shut your laptop. Claude keeps working.**

Sleep comes back on by itself when the work ends.

[![Release](https://img.shields.io/github/v/release/adamalshoomary/sleepwalk?label=release&color=4c3f91)](https://github.com/adamalshoomary/sleepwalk/releases/latest)
[![Licence](https://img.shields.io/badge/licence-MIT-718096)](/sleepwalk/LICENSE)

<a href="https://adamalshoomary.github.io/sleepwalk/"><img src="/sleepwalk/site/install-button.svg" alt="Install sleepwalk" height="44"></a>

</div>

![A Claude chat starts a long job: clone the requests library, run its tests and fix what fails. A click on Stay awake with lid shut turns the band's moon on. The lid shuts, and the chat keeps moving on a phone through Remote Control. When the lid opens, the tests pass and the band still says Awake until 15:25.](/sleepwalk/docs/demo.gif)

<p align="center"><sub><a href="/sleepwalk/docs/demo.mp4">Watch with sound</a></sub></p>

## Install

Paste this into Claude Code, on macOS or Windows:

```
Install the sleepwalk mod from https://github.com/adamalshoomary/sleepwalk.
```

<details>
<summary>Another way to install</summary>

In the desktop app: click **+** next to the prompt box, then **Plugins**, then **Add marketplace**. Type `adamalshoomary/sleepwalk`, then click **Add plugin**.

</details>

## Use

![Off: a small moon button in the footer under the prompt, beside the model name. On: a row above the prompt with a filled moon, "Awake until 21:10, 2 h left, battery 59%", and a Stop button.](/sleepwalk/docs/band.png)

| Do this | When |
|---|---|
| Click the moon **☾** under the prompt | before you shut the lid |
| Click **Stop** | to turn sleep back on early |
| `/lid on 30` | to set a limit of 30 minutes |
| `/lid status` | to see the time left and the battery |

A Mac asks for your password once. Windows asks for nothing. In a new chat, the moon shows after your first message.

> [!WARNING]
> While sleepwalk is on, the screen may not lock. Anyone who opens the lid can find the laptop unlocked.
> Never run a shut laptop in a bag, on a bed or under a blanket. Keep it on a hard surface.

<details>
<summary>Before you shut the lid</summary>

Switch the chat to Auto or Bypass permissions, or turn on Remote Control and answer from your phone. A question nobody answers stops the work.

While one chat keeps the laptop awake, your other chats show **Awake:** and that chat's name, with an **Open** button that takes you to it. A second chat that turns sleepwalk on joins the first.

</details>

<details>
<summary>When sleep comes back on</summary>

At the first of these:

- 2 minutes after the work ends. Background commands, agents and `/loop` wake-ups count as work.
- After 2 hours, or the limit you set, from 5 to 720 minutes.
- On battery, at 25% charge.
- When the laptop gets hot.
- When the chat ends, or you click **Stop** or type `/lid off`.

If the lid is shut at that moment, the laptop goes to sleep at once. The row goes, and a line in the chat says why sleep came back on.

</details>

<details>
<summary>Updates</summary>

Once a day, sleepwalk checks GitHub for a new version. When one is out, a line above the prompt shows **Update** and **Later**. Nothing installs until you click **Update**. The check sends nothing about you or your work.

</details>

<details>
<summary>Limits</summary>

- On a Mac, sleepwalk uses a macOS setting that Apple does not document. A macOS update could change it.
- If something kills sleepwalk's helper on a Mac, sleep stays off. The next chat finds it and shows **Turn it back on**. On Windows, the next chat puts the lid setting back by itself.
- An organisation's policy can block the password box on a Mac, or the helper script on Windows.

</details>

<details>
<summary>How it works</summary>

sleepwalk finds out by itself whether it runs on macOS or Windows.

1. On a Mac, the password box starts one helper that runs as the Mac's administrator. It turns sleep off with `pmset -a disablesleep 1` and keeps the display awake with `caffeinate`.
2. On Windows, the moon starts one hidden helper that runs as you, with no admin prompt. It asks Windows to stay awake, and it sets "When I close the lid" to "Do nothing" for as long as the hold lasts.
3. Every 15 seconds, each chat that uses sleepwalk tells the helper that it is still alive.
4. The helper turns sleep back on when no chat is alive, when a limit is reached, or when you click **Stop**. On Windows it puts your lid setting back as it found it.
5. Nothing stays installed. On a Mac the helper writes one line to the system log when it starts and one when it ends. On Windows it keeps those lines in `%LOCALAPPDATA%\sleepwalk\log`.

To check the mod, run these in the `sleepwalk` folder of this repository: `claude plugin test .` on either system, `sh tests/watcher.test.sh` on a Mac, and `powershell -ExecutionPolicy Bypass -File tests\watcher.test.ps1` on Windows. The watcher tests use fake readings and change nothing.

</details>

<details>
<summary>For agents</summary>

If a user asks you to install sleepwalk from this page:

1. Run `claude plugin install sleepwalk --marketplace adamalshoomary/sleepwalk`.
2. Tell the user to start a new chat in the desktop app.
3. Tell the user to send the new chat a first message, then click the moon in the footer under the prompt, beside the model name. On a Mac they then type their Mac password. Windows asks for nothing.
4. Never turn sleepwalk on for the user. The switch and the password are theirs.

</details>

MIT licence. See [LICENSE](/sleepwalk/LICENSE).
