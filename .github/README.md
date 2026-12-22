<div align="center">

<a href="https://adamalshoomary.github.io/sleepwalk/#gh-light-mode-only"><picture><source media="(prefers-reduced-motion: reduce)" srcset="/.github/readme/still.png"><img src="/.github/readme/logo.webp" alt="sleepwalk. The name is a bed: someone sleeps on the low letters, between the two tall ones, and a shut laptop on the s keeps glowing. The sleeper sits up with both arms out, still asleep, then lies down again." width="838"></picture></a><a href="https://adamalshoomary.github.io/sleepwalk/#gh-dark-mode-only"><picture><source media="(prefers-reduced-motion: reduce)" srcset="/.github/readme/still-dark.png"><img src="/.github/readme/logo-dark.webp" alt="sleepwalk. The name is a bed: someone sleeps on the low letters, between the two tall ones, and a shut laptop on the s keeps glowing. The sleeper sits up with both arms out, still asleep, then lies down again." width="838"></picture></a>

**Shut your laptop. Claude keeps working.**

<a href="https://adamalshoomary.github.io/sleepwalk/"><img src="/.github/readme/install-button.svg" alt="Install sleepwalk" height="44"></a>

<a href="/.github/docs/demo.mp4"><img src="/.github/docs/demo.gif" alt="A Claude chat starts a long job: clone the requests library, run its tests and fix what fails. A click on the moon in the footer brings up a row that says Awake until 15:51. The lid shuts, and the same job keeps running in the Claude app on a phone. When the lid opens, the tests pass and the Mac is still awake."></a>

</div>

Click the moon under the prompt, then shut the lid. Sleep comes back on by itself after 2 hours, or sooner if you stop it. [Watch it with sound](/.github/docs/demo.mp4).

While sleepwalk is on, the screen may not lock. Anyone who opens the lid can find the laptop unlocked. Never run a shut laptop in a bag, on a bed or under a blanket. Keep it on a hard surface.

### Install

Paste this into Claude Code, on macOS or Windows:

```
Install the sleepwalk mod from https://github.com/adamalshoomary/sleepwalk.
```

### Use

| Do this | When |
|---|---|
| Click the moon **☾** under the prompt | before you shut the lid |
| Click **Stop** | to turn sleep back on early |
| `/lid on 30` | to set a limit of 30 minutes |
| `/lid status` | to see the time left and the battery |

A Mac asks for your password once. Windows asks for nothing. In a new chat, the moon shows after your first message.

### More

<details>
<summary>Before you shut the lid</summary>

Switch the chat to Auto or Bypass permissions, or turn on Remote Control and answer from your phone. A question nobody answers stops the work.

While one chat keeps the laptop awake, your other chats show **Awake:** and that chat's name, with an **Open** button that takes you to it. A second chat that turns sleepwalk on joins the first.

</details>

<details>
<summary>When sleep comes back on</summary>

At the first of these:

- After 2 hours, or the limit you set, from 5 to 720 minutes. Sleep stays off while Claude waits for your next message.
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
<summary>Another way to install</summary>

In the desktop app: click **+** next to the prompt box, then **Plugins**, then **Add marketplace**. Type `adamalshoomary/sleepwalk`, then click **Add plugin**.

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
