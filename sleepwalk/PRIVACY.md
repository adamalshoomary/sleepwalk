# sleepwalk privacy policy

Last changed 22 December 2026.

sleepwalk collects no personal data. Its author receives nothing from your computer.

## What it reads on your computer

- The battery, heat, lid and sleep state.
- The list of running processes, to find its own helper.
- The desktop app's chat files, only while another chat keeps the laptop awake. It searches them for that chat's id, then reads the one file that holds the id. It takes the chat's name and link from the file, to show them on your screen.

## What it stores on your computer

- One small heartbeat file for each chat that uses sleepwalk. It holds a time and the chat's session id. sleepwalk deletes the file when the hold ends, or at a later chat start after a crash.
- On Windows, the last hold's log, the battery reading and your own lid setting. The log stays until the next hold empties it.
- On a Mac, one line in the system log when a hold starts and one when it ends. macOS decides how long to keep them.
- In a copy installed from GitHub, the last version it found and the time it looked.

The files are in `~/Library/Caches/sleepwalk` on a Mac and `%LOCALAPPDATA%\sleepwalk` on Windows. You can delete that folder when no hold runs.

## What it sends

- A copy installed from GitHub asks `raw.githubusercontent.com` for sleepwalk's version file once a day. The request holds nothing about you or your work. GitHub sees your IP address, as it does for any download, and [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) covers it. Set `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` to turn the check off.
- A copy installed from Anthropic's plugin directory sends nothing.
- When a hold starts or ends, sleepwalk adds a line to your chat that says so. Claude reads it as part of the chat.

## Questions

Ask at [github.com/adamalshoomary/sleepwalk/issues](https://github.com/adamalshoomary/sleepwalk/issues).
