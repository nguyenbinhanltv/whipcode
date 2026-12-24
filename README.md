# claude-whipper

[![Build](https://github.com/nguyenbinhanltv/whipcode/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/nguyenbinhanltv/whipcode/actions/workflows/build.yml)
[![Latest release](https://img.shields.io/github/v/release/nguyenbinhanltv/whipcode)](https://github.com/nguyenbinhanltv/whipcode/releases/latest)
[![MIT licence](https://img.shields.io/github/license/nguyenbinhanltv/whipcode)](LICENSE)

![A dev whips a robot, which types faster, asks a question and celebrates](docs/demo.gif)

A tiny pixel-art overlay for your desktop. At the left edge of the screen, a dev in a `DEADLINE`
headband with a very long whip. At the right edge, a bot typing for its life. They stand at the
bottom of the screen, stay out of the way of your clicks, and show what Claude Code, Codex, Grok Build
and Antigravity are doing: which project, for how long, and whether one is waiting for you.

**It is visual only.** Cracking the whip plays an animation and some sounds. The app never sends
`Ctrl+C`, keystrokes or signals to your terminal or any other program.

## Install it

Download the installer from the [latest release](https://github.com/nguyenbinhanltv/whipcode/releases/latest):
the `.dmg` for a Mac with Apple silicon, the `.exe` for Windows.

The app is not signed with a paid developer certificate, so the system stops the first launch:

- **macOS:** drag the app to Applications and open it once. When macOS refuses, go to **System Settings >
  Privacy & Security** and choose **Open Anyway**.
- **Windows:** choose **More info > Run anyway**.

Then pick **Connect Agents** in the menu bar or system tray, and turn on **Open at Login** there if you
like.

## Run it from source

You need [Node.js](https://nodejs.org) 22.12 or newer and [pnpm](https://pnpm.io/installation).
The commands are the same on macOS and Windows (PowerShell, cmd or Git Bash):

```bash
pnpm install
pnpm dev
```

The first `pnpm dev` also downloads Electron, so give it a minute. It rebuilds and restarts the
app whenever you change a file.

| Command          | What it does                                                          |
| ---------------- | --------------------------------------------------------------------- |
| `pnpm dev`       | Build, launch, and restart on changes                                 |
| `pnpm build`     | Type-check, then write a production build to `dist/`                  |
| `pnpm start`     | Launch the production build                                           |
| `pnpm test`      | Run the unit tests                                                    |
| `pnpm smoke`     | Launch the build with a throwaway profile and check that it works     |
| `pnpm dist`      | Build an installer into `release/` (`.dmg` on macOS, `.exe` on Windows) |

Run `pnpm dist` on the system you are building for.

## Use it

- **Whip:** press `Cmd+Shift+W` (macOS) or `Ctrl+Shift+W` (Windows) anywhere, or click a character.
  The shortcut is global, so other apps do not receive it while claude-whipper is running.
- **Combo:** keep whipping. The counter resets after 4 seconds; 5 in a row is `OVERCLOCKED!`.
- **Coffee:** whip too much in a short time and the bot goes on strike. Right-click it, or use the cup in
  the toolbar, to make up. Otherwise it calms down after two minutes. A strike is only for show: your
  agents keep working.
- **Move, mute or hide:** hover a character to show the toolbar. Drag the dotted handle up or
  down, or onto another display. The position is remembered.
- **Several sessions at once:** up to three sessions get a bot and a desk of their own. Click a bot to whip
  that one; the shortcut picks the one that needs you most. When there are more sessions than desks, a small
  cabinet has one light for each session, which blinks when that session needs you.
- **Pin or mute a session:** hover a bot to see all sessions by name. The pin keeps a session at a desk until
  you close it. The crossed-out speaker silences it: no sounds, no reminders and no notifications.
- **Subagents:** each one is a small bot that runs errands around the desk of its session.
- **Tasks:** when Claude Code keeps a list of tasks, a flip chart shows how many are done.
- **Journal:** the menu shows how long agents worked on each project, today and in the last 7 days, and how long
  they waited for you.
- **Questions you missed:** you hear a chime again after 1 and 5 minutes. While the overlay is hidden, you
  get a system notification instead.
- **Go to the session (macOS):** click the speech bubble or a line in the list of sessions, and the app the
  session runs in comes to the front. It opens the app, not the exact window or tab.
- **Something stuck:** when a busy session has not reported in for 5 minutes, the bot takes out a stopwatch
  and tells you. Long commands can be fine, so it only tells you once.
- **The calendar:** a desk lamp at night, hats around Christmas, and áo dài for Tết.

The menu bar (macOS) or system tray (Windows) has the rest:

| Menu            | What is in it                                                                      |
| --------------- | ---------------------------------------------------------------------------------- |
| Weapon          | Whip, feather, keyboard or fish                                                    |
| Sound           | Volume, beep voices, typing sound (off by default) and quiet hours                 |
| Look            | Size, opacity, number of desks, always on top, fewer flashes, full-screen apps, screen recording, position |
| Reminders       | Open questions, and how long a silence may last                                    |
| Shortcut        | Another key combination, or none                                                   |
| Connect Agents  | Adds or removes the hooks, see below                                               |
| Stats           | Whips, coffees and achievements, kept on this computer only                        |
| Journal         | Time per project, and a switch to turn the journal off                             |
| Open at Login   | Only in the installed app                                                          |

If your system is set to reduce motion, the overlay does not flash or shake. **Look > Reduce Flashes and
Shaking** does the same without that setting. **Hide over Full-Screen Apps** exists on macOS only.

`Hide from Screen Recording` asks the system to leave the overlay out of screen sharing. Recent macOS
versions may ignore that, so check it before you count on it.

Empty areas of the overlay let clicks through to whatever is underneath.

## Connect your coding agents

A bot has the colour and name plate of the agent it is acting out:

| Agent       | Colour | Goes into                           | Hook file                                                |
| ----------- | ------ | ----------------------------------- | -------------------------------------------------------- |
| Claude Code | Orange | `~/.claude/settings.json`           | [`claude-hooks-snippet.json`](claude-hooks-snippet.json) |
| Codex       | Green  | `~/.codex/hooks.json`               | [`hooks/codex.json`](hooks/codex.json)                   |
| Grok Build  | Grey   | `~/.grok/hooks/claude-whipper.json` | [`hooks/grok.json`](hooks/grok.json)                     |
| Antigravity | Blue   | `~/.gemini/config/hooks.json`       | [`hooks/antigravity.json`](hooks/antigravity.json)       |

**From the menu:** choose **Connect Agents** and pick one. The app shows which file it will change, saves a
copy next to it, and adds its own entries without touching yours. Pick it again to remove them. A file that
is not valid JSON is left alone.

**By hand:** merge the hook file into the target. If you already have hooks for the same events, add these
entries to the existing lists instead of replacing them. On Windows, `~` is `%USERPROFILE%`.

Every session is followed separately. A session keeps its desk while it is busy. If there are not enough
desks, the ones that need you come first, then the ones that are working; with a single desk, busy sessions
take turns. One without a desk still gets confetti in its agent's colour when it finishes. A question such as `Allow Bash?` stays until the tool you approved has finished, because
agents do not report the approval itself.

The hooks pass their hook data, which includes commands and file contents, to the overlay on your
machine. It reads only the names of the event, the tool and the working folder, the ids of the session and its
tasks, and status flags. It does not store or log the rest. The journal keeps folder names and times for 30 days,
in a file on your computer. On macOS the hooks also say which app the session runs
in, so that a click can bring it to the front. If the overlay is closed, the hooks do nothing.

The Claude Code and Codex files have been run with Claude Code 2.1.355 and Codex CLI 0.180 on macOS. The
Grok and Antigravity files follow their published hook formats but have not been tried in those apps yet.

### Claude Code

If the menu says `update...`, the hooks are from an earlier version or another port. Pick it to replace them.

| Hook                         | Overlay                                                     |
| ---------------------------- | ----------------------------------------------------------- |
| `UserPromptSubmit`           | Starts the clock: `Thinking...`                             |
| `PreToolUse`                 | `Editing...`, `Running...`, `Reading...` with a magnifier, `Browsing...` with a globe, or `Thinking...`, by tool |
| `PostToolUse`                | Types: `Thinking...`                                        |
| `PreCompact`, `PostCompact`  | `Compacting...`, then carries on                            |
| `PostToolUseFailure`         | Smokes for a few seconds, then carries on                   |
| `StopFailure`                | Smokes and says why: `Limit reached`, `Please sign in`, `Server error`... |
| `PermissionRequest`          | Waits with `Allow Bash?`, `Approve the plan?` or `Question for you` |
| `Notification`               | Waits with `Question for you` for an MCP question, else rests |
| `Stop`                       | Celebrates, with the time it took                           |
| `SubagentStop`, `SessionEnd` | Stops following that subagent or session                    |
| `TaskCreated`, `TaskCompleted` | Counts on the flip chart                                  |

The hooks run in the background (`"async": true`, except `SessionEnd`) with a 1-second limit and ignore
failures, so they do not slow Claude Code down or block it when the overlay is closed. Grok also runs the hooks in
`~/.claude/settings.json`; the check for `GROK_HOOK_EVENT` stops it from being shown as Claude.

On Windows these commands need Git Bash, which Claude Code uses when Git for Windows is installed.
Without it, use this for every `command` (not tried yet):

```powershell
try { Invoke-RestMethod -Method Post -Uri http://127.0.0.1:4789/hook/claude -Body ([Console]::In.ReadToEnd()) -TimeoutSec 1 | Out-Null } catch {}
```

### Codex

Codex skips new hooks until you approve them: run `/hooks` in the CLI, or open **Settings > Hooks** in the
desktop app. You have to approve them again if you edit the file.

Codex does not tell hooks whether a shell command failed, so only failed MCP tools show as errors.

### Grok Build

Nothing to approve for hooks in `~/.grok/hooks`. On Windows the commands need Git Bash or `cmd`.

### Antigravity

The same file covers the desktop app, the IDE and the CLI. Antigravity has no hook for approval prompts,
so the bot only waits for you when the agent asks you a question.

### HTTP API

The server listens on `127.0.0.1` only and refuses requests that come from web pages.

```bash
curl http://127.0.0.1:4789/health
```

```bash
curl -d '{"state":"working","label":"Refactoring..."}' http://127.0.0.1:4789/event
```

`state` is `idle`, `working`, `done`, `error` or `whip`. `label` is optional text for the speech
bubble, cut to 20 characters. `done` and `error` clear by themselves after a few seconds. These events
are shown as one extra Claude session.

`POST /hook/<tool>` takes the raw hook JSON of `claude`, `codex`, `grok` or `antigravity` and always
answers `{}`. If the JSON does not name its event, add it: `/hook/antigravity/Stop`.

## Configure it

Settings live in `config.json`, created on first launch:

- macOS: `~/Library/Application Support/claude-whipper/config.json`
- Windows: `%APPDATA%\claude-whipper\config.json`

**Edit Settings File...** in the menu opens it. Quit the app before you save your changes, because it
writes the file too, then start it again. A value it does not understand counts as the default.

| Key               | Values                                                                                |
| ----------------- | ------------------------------------------------------------------------------------- |
| `port`            | The hook server's port. `CLAUDE_WHIPPER_PORT` wins over it.                           |
| `hotkey`          | An [Electron accelerator](https://www.electronjs.org/docs/latest/tutorial/keyboard-shortcuts), such as `CommandOrControl+Alt+K`, or `""` for none |
| `quietHours`      | `{ "from": "22:00", "to": "07:00" }`, or `null`                                       |
| `opacity`         | 20 to 100                                                                             |
| `size`            | `small`, `medium` or `large`                                                          |
| `weapon`          | `whip`, `feather`, `keyboard` or `fish`                                               |
| `volume`          | `low`, `medium` or `high`                                                             |
| `silenceAfter`    | Minutes without news before the bot takes out its stopwatch, up to 120, or 0 for never |
| `desks`           | How many sessions may have a desk at once, 1 to 3                                     |
| `muted`, `voice`, `typing`, `alwaysOnTop`, `hideFromCapture`, `hideOverFullScreen`, `reduceMotion`, `remindQuestions`, `journal` | `true` or `false` |

After changing the port, pick **Connect Agents** again so that your hooks use the new one. If the port is
taken, the overlay still runs and the menu says that hooks are off.

The app goes online only when you choose **Check for Updates...**, which asks GitHub for the latest version.
It does not download or install anything by itself.

To use your own characters, see [`assets/README.md`](assets/README.md).

## Code map

- `src/main/`: window, tray, hotkey, hook server and settings. `agent-hooks.ts` translates each agent's
  hooks, `hook-installer.ts` writes them, `reminders.ts`, `journal.ts` and `stats.ts` do what their names say
- `src/preload/`: the only bridge between the two sides
- `src/renderer/`: `scene.ts` (brings everything together), `agents.ts` (which session gets a desk), `desk.ts`
  (a bot and its desk), `whip.ts` (the whip and its curve), `stage.ts` (positions), `bubble.ts`, `sprites.ts` and
  `props.ts` (art), `seasons.ts` (outfits), `temper.ts` (strikes), `particles.ts`, `audio.ts` (sounds),
  `voice.ts` (beep voices), `chatter.ts` (who speaks when), `font.ts`, and `app.ts` (startup, mouse handling)
- `src/shared/types.ts`: the types and IPC channel names both sides use

There are no runtime dependencies. All art, icons and sounds are generated in code.

## Contribute

Bug reports, ideas and pull requests are welcome. [`CONTRIBUTING.md`](CONTRIBUTING.md) explains how to set up
the project and what to check first, and [`CHANGELOG.md`](CHANGELOG.md) lists what changed in each version.

## Licence

[MIT](LICENSE), © 2026 nguyenbinhanltv. You may use, change and share it, also commercially, as long as you keep
the licence text.

This is an unofficial fan project. It is not made or endorsed by the companies behind Claude, Codex, Grok or
Antigravity, whose names belong to their owners.
