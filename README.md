# claude-whipper

[![Build](https://github.com/nguyenbinhanltv/whipcode/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/nguyenbinhanltv/whipcode/actions/workflows/build.yml)
[![Latest release](https://img.shields.io/github/v/release/nguyenbinhanltv/whipcode)](https://github.com/nguyenbinhanltv/whipcode/releases/latest)
[![Apache 2.0 licence](https://img.shields.io/github/license/nguyenbinhanltv/whipcode)](LICENSE)

![A dev whips three robots at their desks. They type, count their tasks, ask a question and celebrate](docs/demo.gif)

A tiny pixel-art overlay for your desktop. At the left edge of the screen, a dev in a `DEADLINE`
headband with a very long whip. At the right edge, a bot typing for its life. They stand at the
bottom of the screen, stay out of the way of your clicks, and show what Claude Code, Codex, Grok Build,
Antigravity, the Agents Window, GitHub Copilot CLI and OpenCode are doing: which project, for how long, and whether one
is waiting for you.

**It is visual only.** Cracking the whip plays an animation and some sounds. The app never sends
`Ctrl+C`, keystrokes or signals to your terminal or any other program.

## Install it

**Mac, with [Homebrew](https://brew.sh):**

```bash
brew tap nguyenbinhanltv/whipcode https://github.com/nguyenbinhanltv/whipcode
```

```bash
brew trust --cask nguyenbinhanltv/whipcode/claude-whipper
```

```bash
brew install --cask claude-whipper
```

**Or** download the installer from the [latest release](https://github.com/nguyenbinhanltv/whipcode/releases/latest):

| System                  | File                                                                     |
| ----------------------- | ------------------------------------------------------------------------ |
| Mac with Apple silicon  | `mac-arm64.dmg`                                                          |
| Mac with an Intel chip  | `mac-x64.dmg`                                                            |
| Windows                 | `win-x64.exe`                                                            |
| Debian, Ubuntu          | `linux-amd64.deb`                                                        |
| Other Linux             | `linux-x86_64.AppImage`. Make it executable, then run it with `--ozone-platform=x11` |

The app is not signed with a paid developer certificate, so the system stops the first launch:

- **macOS:** drag the app to Applications (Homebrew has already done that) and open it once. When macOS refuses, go to **System Settings >
  Privacy & Security** and choose **Open Anyway**.
- **Windows:** choose **More info > Run anyway**.

A short guide opens on the first start. **Show the Guide...** in the menu brings it back.

**Linux is new, and nobody has used it on a real desktop yet.** GitHub installs the `.deb` on Ubuntu for every release and
checks that the app starts and hears hooks. The overlay needs X11, or XWayland on a Wayland desktop. On Wayland the
characters may not notice the mouse over other windows; the menu does everything they do. Opacity, hiding from screen
recordings, **Open at Login** and bringing an app to the front do not work on Linux.

Then pick **Connect Agents** in the menu bar or system tray, and turn on **Open at Login** there if you
like.

## Run it from source

You need [Node.js](https://nodejs.org) 22.12 or newer and [pnpm](https://pnpm.io/installation).
The commands are the same on macOS, Linux and Windows (PowerShell, cmd or Git Bash):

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
| `pnpm dist`      | Build an installer into `release/` (`.dmg`, `.exe`, or `.deb` and `.AppImage`) |

Run `pnpm dist` on the system you are building for.

## Use it

- **Whip:** press `Cmd+Shift+W` (macOS) or `Ctrl+Shift+W` (Windows, Linux) anywhere, or click a character.
  The shortcut is global, so other apps do not receive it while claude-whipper is running.
- **Combo:** keep whipping. The counter resets after 4 seconds; 5 in a row is `OVERCLOCKED!`, 10 call down a bolt of
  lightning, and every 25 bring a very big stamp.
- **Full force:** take hold of the dev, pull the mouse away as if you drew the whip back, and let go. Pulled back all the
  way, it counts twice.
- **To the beat:** with the music on, a small note hops next to the combo. Whip when it lights up, and the whip plays along.
- **Weapons:** the whip, a feather, a keyboard, a fish, a honeycomb slipper, a feather duster and a palm-leaf fan.
- **It hits back:** let a question wait for 10 minutes and the bot cracks a whip at you, once every 10 minutes at most.
  You can turn that off in the settings.
- **Coffee:** whip too much in a short time and the bot goes on strike. Right-click it, or use the cup in
  the toolbar, to make up. Otherwise it calms down after two minutes. A strike is only for show: your
  agents keep working.
- **Move, mute, settings or hide:** hover a character to show the toolbar. The gear opens the settings, also when a
  full-screen app hides the menu bar. Drag the dotted handle up or
  down, or onto another display. The position is remembered.
- **Several sessions at once:** up to three sessions get a bot and a desk of their own. Click a bot to whip
  that one; the shortcut picks the one that needs you most. When there are more sessions than desks, a small
  cabinet has one light for each session, which blinks when that session needs you.
- **Pin or mute a session:** hover a bot to see all sessions by name. The pin keeps a session at a desk until
  you close it. The crossed-out speaker silences it: no sounds, no reminders and no notifications.
- **Subagents:** each one is a small bot that runs errands around the desk of its session.
- **Tasks:** when Claude Code keeps a list of tasks, a flip chart shows how many are done.
- **Journal:** the menu shows how long agents worked on each project, today and in the last 7 days, and how long
  they waited for you. **Journal > Open Journal...** shows [more](#journal).
- **Who is who:** a session is called after its project. A second session in the same project is `shop 2`, a worktree
  shows its name on a tab of its own, and a session you named yourself keeps that name.
- **Background commands:** when Claude Code stops while a command it started goes on, the bot watches a pot on a stove. It
  celebrates when everything is done.
- **What it may do:** a sticker on the desk shows the permission mode: a blueprint for plan mode, a pencil when edits are
  accepted, a green arrow for auto mode, and a red light when it asks for nothing.
- **Out of usage:** the bot sleeps when the usage limit is reached, and wakes up when Claude Code goes on.
- **Who waits:** the menu bar shows how many sessions need you (on Windows, a badge on the tray icon), and the menu lists
  them, the most patient one first. Record a second shortcut in the settings to go straight to that one.
- **Questions you missed:** you hear a chime again after 1 and 5 minutes. While the overlay is hidden, you
  get a system notification instead.
- **Long and short turns:** you get a notification when a turn took 5 minutes or more. You can change the time. Answers
  that took a few seconds only get a small celebration.
- **While you were away:** when you unlock the screen or come back after 5 idle minutes, a sign says what you missed, such
  as `3 done, 1 waiting for 12m`.
- **An hour of silence:** **Quiet for an Hour** in the menu stops all sounds and notifications.
- **Projects:** in the settings window, give a project a colour, always keep it at a desk, mute it, or hide it. A hidden
  project is not shown, counted or noted down at all.
- **Go to the session (macOS and Windows):** click the speech bubble or a line in the list of sessions, and the app the
  session runs in comes to the front. On macOS it opens the app, not the exact window or tab. On Windows it picks the window
  with the project in its title, if there is one, and cannot pick a tab. It presses no keys.
- **Where they stand:** in **Look**, put the bots on the left, or let everyone stand close together. With more than one
  display, choose one there, or drag the handle.
- **Easier to see:** **Look > Bigger Text** doubles the text in the speech bubbles. **Show States as Shapes** adds a shape to
  each state, for everyone who cannot tell the colours apart: a play sign for work, a diamond for a question, a tick, a cross,
  and a pause sign for rest.
- **New sessions:** **New Claude Session in** in the menu opens an empty session in the folder of a project the app has
  heard of since it started, in the desktop app or in a terminal. Nothing is typed or sent for you.
- **Something stuck:** when a busy session has not reported in for 5 minutes, the bot takes out a stopwatch
  and tells you. Long commands can be fine, so it only tells you once.
- **Deadline:** choose **Deadline** in the menu, and the headband counts down. At the end an alarm rings, or you get
  a notification while the overlay is hidden.
- **Save the moment:** **Save the Last Seconds as GIF...** in the menu saves the last 6 seconds of the overlay, never
  the rest of your screen. Project names are readable in it, so look at it before you share it.
- **Context and limits:** see how full a Claude Code session is and how much of your limits is used. You have to
  [turn it on](#context-and-limits).
- **Coffee and pull requests:** with the same setting, a cup on the desk steams while Claude Code's prompt cache is warm, and
  has ice on it once the cache is cold. A sign next to the desk shows the pull request of the branch.
- **Any command:** [`whipper run pnpm test`](#any-command) gives a command a bot of its own.
- **Other computers:** a session on a server [over SSH](#sessions-on-other-computers) gets a desk too, with the name of the
  server on a tab.
- **Your own commands:** the settings window can [run a command of yours](#your-own-commands) when someone needs you, a turn
  is done or something failed.
- **The office cat:** it wanders around next to the desks, and sleeps on the keyboard of a bot that has nothing to do. Click it to
  stroke it.
- **Games:** neighbours with work to do throw paper planes at each other. When both are only watching background commands, they
  play table tennis.
- **Backgrounds:** a coffee shop, a server room or a beach behind the characters. Clicks still go through to whatever is
  underneath.
- **Music:** quiet chip music while an agent is working. It is off by default, made up as it plays, and silent with all the other
  sounds.
- **Levels:** a bot gets better with every turn it finishes in a project. A badge on its desk shows the level, from 2 to 10.
  **Stats** in the menu lists the projects, and can forget the levels.
- **Quests:** three small ones every day, in the menu. Finish all of them and your good days in a row add up. Skip a day and
  nothing bad happens.
- **Surprises:** now and then the printer jams, the lights go out, or there is a standup meeting. Click the thing next to the
  desks to end it, or wait. They stay away while a question is open, and you can turn them off.
- **Your own lines:** in the settings, write what you shout when you whip, what a bot answers, and what it says when it is done.
- **The calendar:** a desk lamp at night, hats around Christmas, áo dài for Tết, lanterns and rabbit ears for the Mid-Autumn
  Festival, and pumpkins for Halloween. Tell the settings window your birthday and there is cake. That date stays on
  your computer.

Choose **Settings...** in the menu bar (macOS) or system tray (Windows, Linux) to change everything in one window: record
shortcuts, choose a sound for each kind of news, try the weapons, connect agents, and dress the dev. There are four hairstyles, five hair colours and
five colours of clothes, or let the boss cat hold the whip. To add characters you drew yourself, drop their PNG files
on that window. [`assets/README.md`](assets/README.md) explains how to draw them. The app speaks English,
Vietnamese (tiếng Việt), Spanish (español), French (français), German (Deutsch) and Brazilian Portuguese (português), also in
the speech bubbles, and follows your system until you choose one. Native speakers have not
checked the last four yet, so [corrections](CONTRIBUTING.md#add-or-change-a-text) are welcome.

The menu itself has the most used settings:

| Menu            | What is in it                                                                      |
| --------------- | ---------------------------------------------------------------------------------- |
| Weapon          | See above                                                                          |
| Sound           | Volume, beep voices, typing sound and music (both off by default), quiet hours     |
| Look            | Size, opacity, number of desks, background, office cat, bigger text, shapes, sides, display, always on top, fewer flashes, full-screen apps, screen recording |
| New Claude Session in | The projects the app has heard of since it started, if Claude Code is installed |
| Deadline        | A countdown of 10, 25, 45 or 60 minutes. The settings window takes up to 240       |
| Save the Last Seconds as GIF... | See above                                                          |
| Reminders       | Open questions, and how long a silence may last                                    |
| Shortcut        | A few key combinations, or none                                                    |
| Connect Agents  | Adds, removes and checks the hooks, see below                                      |
| Quests of Today | Three small quests, and how far you are                                            |
| Stats           | Whips, coffees, levels and achievements, kept on this computer only                |
| Journal         | Time per project, the journal window, and a switch to turn the journal off         |
| Open at Login   | Only in the installed app                                                          |

If your system is set to reduce motion, the overlay does not flash or shake. **Look > Reduce Flashes and
Shaking** does the same without that setting. **Hide over Full-Screen Apps** exists on macOS only.

`Hide from Screen Recording` asks the system to leave the overlay out of screen sharing. Recent macOS
versions may ignore that, so check it before you count on it.

Empty areas of the overlay let clicks through to whatever is underneath.

### Journal

![The journal: a timeline of today, and how long agents worked on each day, project and tool, with sample data](docs/journal.png)

- **Today:** when agents worked on each project, and when they waited for you
- **The last 7, 14 or 30 days:** time per day, project and tool, as charts and as tables. The times of tools come from Claude
  Code. They leave out the time a tool waited for your permission
- **How fast you answer:** this week and the week before
- **Last working day:** what was done, as text to paste into a stand-up or a time sheet
- **Your week as a picture:** a pixel card to share. It leaves out the names of your projects unless you want them there
- **Export as CSV...:** one line for each day and project, for a spreadsheet

## Connect your coding agents

A bot has the colour and name plate of the agent it is acting out:

| Agent       | Colour | Goes into                           | Hook file                                                |
| ----------- | ------ | ----------------------------------- | -------------------------------------------------------- |
| Claude Code | Orange | `~/.claude/settings.json`           | [`claude-hooks-snippet.json`](claude-hooks-snippet.json), on Windows [`hooks/claude-windows.json`](hooks/claude-windows.json) |
| Codex       | Green  | `~/.codex/hooks.json`               | [`hooks/codex.json`](hooks/codex.json)                   |
| Grok Build  | Grey   | `~/.grok/hooks/claude-whipper.json` | [`hooks/grok.json`](hooks/grok.json)                     |
| Antigravity | Blue   | `~/.gemini/config/hooks.json`       | [`hooks/antigravity.json`](hooks/antigravity.json)       |
| Agents Window (Cursor) | Teal | `~/.cursor/hooks.json`     | [`hooks/cursor.json`](hooks/cursor.json), on Windows [`hooks/cursor-windows.json`](hooks/cursor-windows.json) |
| GitHub Copilot CLI | Pink | `~/.copilot/hooks/claude-whipper.json` | [`hooks/copilot.json`](hooks/copilot.json)     |
| OpenCode    | Yellow | `~/.config/opencode/plugins/claude-whipper.js` | [`hooks/opencode.plugin.js`](hooks/opencode.plugin.js) |

**From the menu:** choose **Connect Agents** and pick one. The app shows which file it will change, saves a
copy next to it, and adds its own entries without touching yours. Pick it again to remove them. A file that
is not valid JSON is left alone.

**By hand:** merge the hook file into the target. If you already have hooks for the same events, add these
entries to the existing lists instead of replacing them. On Windows, `~` is `%USERPROFILE%`.

**Nothing happens?** Choose **Connect Agents > Check the Connection...** It shows when each agent last reported in and
what is in the way. **Test** runs the hooks of an agent the way the agent does: a bot called `TEST` should come, work for a
moment and celebrate.

Every session is followed separately. A session keeps its desk while it is busy. If there are not enough
desks, the ones that need you come first, then the ones that are working; with a single desk, busy sessions
take turns. One without a desk still gets confetti in its agent's colour when it finishes. A question such as `Allow Bash?` stays until the tool you approved has finished, because
agents do not report the approval itself.

The hooks pass their hook data, which includes commands and file contents, to the overlay on your
machine. It reads only the names of the event, the tool, the working folder and the session, the ids of the session and its
tasks, the permission mode, how many commands run in the background, how long a tool ran, and status flags. If you turn on context and limits, it also reads those percentages and when they reset, how long the prompt cache stays warm, and the number of the pull request and what its reviewers say. For a session over SSH, it reads the name of that computer. The whole path of a folder stays in memory until you quit, for new sessions from the menu. It does not store or log the rest. The journal keeps folder names, tool names and times for 30 days,
in a file on your computer. The levels keep folder names and a number of turns, also only there, until you forget them. To notice that you are back, the app asks the system how long ago you last touched the keyboard or mouse, never what you
typed. On macOS and Windows the hooks also say which app the session runs
in, so that a click can bring it to the front. If the overlay is closed, the hooks do nothing.

The Claude Code and Codex files have been run with Claude Code 2.1.355 and Codex CLI 0.180 on macOS. The
files for Grok, Antigravity, the Agents Window, GitHub Copilot CLI and OpenCode follow their published formats but have not been
tried in those apps yet.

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
| `PermissionDenied`           | A stop sign and `Denied: Bash`, when auto mode refuses a command. Then carries on |
| `Notification`               | Waits when an MCP server, an agent in the background or a usage limit that is over needs you |
| `Stop`                       | Celebrates, with the time it took, or watches the pot       |
| `Interrupt`                  | Rests at once after you press Esc                           |
| `SubagentStop`, `SessionEnd` | Stops following that subagent or session                    |
| `TaskCreated`, `TaskCompleted` | Counts on the flip chart                                  |

`PermissionDenied` and `Interrupt` need Claude Code 2.1.335 or newer. Older versions say that they do not know them and
use the others.

The hooks run in the background (`"async": true`, except `SessionEnd`) with a 1-second limit and ignore
failures, so they do not slow Claude Code down or block it when the overlay is closed. Grok also runs the hooks in
`~/.claude/settings.json`; the check for `GROK_HOOK_EVENT` stops it from being shown as Claude.

On Windows, the menu adds [`hooks/claude-windows.json`](hooks/claude-windows.json) instead. There, Claude Code sends
its events to the overlay itself, so you do not need Git Bash. Only `SessionEnd` runs a command, in PowerShell.

#### As a plugin

The same hooks are also a plugin for Claude Code, which adds no hooks to your settings file:

```
/plugin install whipper --marketplace nguyenbinhanltv/whipcode
```

Use the plugin or the menu, not both. If you have both, the app counts every event once. The plugin needs `sh` and `curl`, so
use the menu on Windows. A plugin cannot add a status line, so it does not show context and limits by itself.

#### Context and limits

Turn on **Show context and limits** in the settings window. The speech bubble then shows how full the session's
context is, the list you see when you hover a bot also shows your 5-hour and weekly limits, and the bot tells you once at
80% and once at 95%.

Claude Code gives these numbers only to its [status line](https://code.claude.com/docs/en/statusline), so this works
for sessions in a terminal, not in the desktop app. Limits are there for Claude subscriptions, not for API keys.
The setting adds a status line that shows nothing and passes the numbers on.

Two more things on the desk come from there:

| What          | Meaning                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------- |
| Steaming cup  | The prompt cache is warm, so your next message is cheaper and faster. Less steam: less than a third of its time is left |
| `Coffee gets cold!` | A resting bot says so in the last minute                                              |
| Cup with ice  | The cache is cold                                                                           |
| `#123` on a sign | The pull request of the branch: a tick for approved, a cross for changes requested, dots for waiting, a dotted frame for a draft |

There can be only one status line. If you have your own, the app keeps it and changes nothing. To have both, add one
line to your script, after it has read its input into a variable, here `$input`:

```bash
curl -s -m 1 -o /dev/null -d "$input" http://127.0.0.1:4789/hook/claude/StatusLine || true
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

### Agents Window (Cursor)

It tells hooks what a tool did only after it is done, so the bot shows the last thing the agent did. It has no hook for
approvals and questions, so the bot cannot wait for you. It also runs the hooks of Claude Code, which the app ignores.

### GitHub Copilot CLI

The file has commands for macOS, Linux and Windows. Copilot refuses a tool when a hook fails, so these hooks always succeed.

### OpenCode

OpenCode has plugins instead of hooks. Ours is one file, for version 2 and for version 1 from 1.18.29. It sends the ids of
sessions, the folder and the names of tools. Restart OpenCode after you connect it.

### Any command

`whipper run` shows a bot while a command runs, and how it ended. Everything else stays as it was: input, output, `Ctrl+C`
and the exit code.

```bash
whipper run pnpm test
```

```bash
whipper run --name Deploy ./deploy.sh
```

Homebrew installs `whipper` together with the app. Otherwise, add its folder to your `PATH`:

- macOS: `/Applications/Claude Whipper.app/Contents/Resources/bin`
- Windows: `%LOCALAPPDATA%\Programs\claude-whipper\resources\bin`
- Linux, with the `.deb`: `/opt/Claude Whipper/resources/bin`

The overlay hears about the name of the command, the folder and the exit code, never about the arguments. If the overlay is
closed, the command runs all the same. `whipper say working "Uploading..." --name Backup` reports a single state from a
script.

### Sessions on other computers

A session on a server can report to the overlay on your own computer through SSH. Add this to `~/.ssh/config` on your own
computer, and connect again:

```
Host devbox
  RemoteForward 4789 127.0.0.1:4789
```

Then install [the plugin](#as-a-plugin) in Claude Code on the server, or put [`bin/whipper`](bin/whipper) there. The name of the server shows on
a dark tab. **Go to the session** and **New Claude Session in** are only for sessions on your own computer.

While you are connected, every user and program on that server can reach the port. All they can do is show things on your overlay,
which can also run [your own commands](#your-own-commands), so do this only on servers you trust.

### Your own commands

**Settings... > Commands** takes a command line for each kind of news: someone needs you, a turn is done, or something
failed. It runs on your computer, in your home folder, as if you had typed it. It does not run while it is quiet, or for
projects you muted or hid, and it is stopped after a minute. **Try** runs it with sample data. For example, on macOS:

```bash
say "$WHIPPER_PROJECT needs you"
```

| Variable          | Meaning                                                          |
| ----------------- | ---------------------------------------------------------------- |
| `WHIPPER_NEWS`    | `question`, `done` or `error`                                    |
| `WHIPPER_WHO`     | Such as `Claude Code`                                            |
| `WHIPPER_PROJECT` | The name of the project                                          |
| `WHIPPER_MACHINE` | The other computer, for a session over SSH                       |
| `WHIPPER_TEXT`    | Such as `Allow Bash?`                                            |
| `WHIPPER_SECONDS` | How long the turn took, when it is done                          |

On Windows, write `%WHIPPER_PROJECT%`. Characters that mean something to a shell are taken out of these values. Whatever your
command sends anywhere is up to you.

### Your own scripts and tools

Any program can have a bot of its own, for example a build, a deployment or another agent. The server listens on
`127.0.0.1` only and refuses requests that come from web pages.

```bash
curl http://127.0.0.1:4789/health
```

```bash
curl -d '{"name":"Deploy","project":"shop","state":"working","label":"Uploading..."}' http://127.0.0.1:4789/event
```

| Field      | Meaning                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| `state`    | `idle`, `working`, `done`, `error` or `whip`. The only field you have to send                 |
| `label`    | Text for the speech bubble, up to 20 characters. `Need input!` with `idle` asks for you       |
| `name`     | Who is reporting, up to 12 characters. `claude`, `codex`, `grok`, `antigravity`, `cursor`, `copilot` and `opencode` get the looks of that agent. Without a name it is Claude |
| `project`  | Name on the tab of the speech bubble, up to 20 characters                                     |
| `machine`  | The computer it runs on, up to 12 characters, if it is another one                             |
| `session`  | Any id, to tell apart several runs of the same program                                        |
| `activity` | `read` or `web`, for a magnifier or a globe instead of typing                                 |
| `tasks`    | Such as `{ "done": 2, "total": 5 }`, for the flip chart                                       |
| `end`      | `true` when the program is finished, so that its bot leaves                                   |

`done` and `error` clear by themselves after a few seconds.

`POST /hook/<tool>` takes the raw hook JSON of one of the agents above and always
answers `{}`. If the JSON does not name its event, add it: `/hook/antigravity/Stop`.

## Configure it

Settings live in `config.json`, created on first launch:

- macOS: `~/Library/Application Support/claude-whipper/config.json`
- Windows: `%APPDATA%\claude-whipper\config.json`
- Linux: `~/.config/claude-whipper/config.json`

**Settings...** in the menu covers all of it but the port, and has a button that opens the file. Quit the app before
you save changes to the file, because it writes the file too, then start it again. A value it does not understand counts as the default.

| Key               | Values                                                                                |
| ----------------- | ------------------------------------------------------------------------------------- |
| `port`            | The hook server's port. `CLAUDE_WHIPPER_PORT` wins over it.                           |
| `hotkey`          | An [Electron accelerator](https://www.electronjs.org/docs/latest/tutorial/keyboard-shortcuts), such as `CommandOrControl+Alt+K`, or `""` for none |
| `jumpHotkey`      | The same, for the shortcut to the session that has waited longest. `""` by default     |
| `quietHours`      | `{ "from": "22:00", "to": "07:00" }`, or `null`                                       |
| `language`        | `en`, `vi`, `es`, `fr`, `de`, `pt`, or `null` to follow the system                    |
| `opacity`         | 20 to 100                                                                             |
| `size`            | `small`, `medium` or `large`                                                          |
| `weapon`          | `whip`, `feather`, `keyboard`, `fish`, `slipper`, `duster` or `fan`                   |
| `backdrop`        | `none`, `cafe`, `servers` or `beach`                                                  |
| `birthday`        | Month and day, such as `"03-14"`, or `""`                                             |
| `lines`           | Your own words, such as `{ "shout": ["Faster!"], "answer": ["On it"], "done": ["Ta-da!"] }`. Up to 20 lines each, 20 characters long |
| `character`       | `dev` or `cat`                                                                        |
| `hair`            | `messy`, `short`, `long` or `bun`                                                     |
| `hairColor`       | `brown`, `black`, `blond`, `red` or `grey`, also for the fur of the cat               |
| `clothes`         | `blue`, `green`, `purple`, `black` or `pink`                                          |
| `pack`            | The name of a folder in `packs`, next to `config.json`, or `""` for the built-in characters |
| `volume`          | `low`, `medium` or `high`                                                             |
| `sounds`          | A sound for `question`, `done` and `error`: `doorbell`, `chime`, `low`, `harp`, `knock`, `bird` or `none` |
| `commands`        | [Command lines](#your-own-commands) for `question`, `done` and `error`, or `""` for none |
| `notifyAfter`     | Minutes a turn has to take for a notification when it is done, up to 240, or 0 for never |
| `projects`        | By name, such as `{ "shop": { "color": "teal", "mark": "pinned" } }`. Colours: `red`, `yellow`, `green`, `teal`, `blue`, `purple`, `pink`. Marks: `pinned`, `muted`, `hidden` |
| `silenceAfter`    | Minutes without news before the bot takes out its stopwatch, up to 120, or 0 for never |
| `desks`           | How many sessions may have a desk at once, 1 to 3                                     |
| `muted`, `voice`, `typing`, `alwaysOnTop`, `hideFromCapture`, `hideOverFullScreen`, `reduceMotion`, `remindQuestions`, `welcomeBack`, `journal`, `usage`, `officeCat`, `music`, `revenge`, `surprises`, `quests`, `swapped`, `close`, `bigText`, `stateSigns`, `checkUpdates` | `true` or `false` |

After changing the port, pick **Connect Agents** again so that your hooks use the new one. If the port is
taken, the overlay still runs and the menu says that hooks are off.

The app goes online only when you choose **Check for Updates...**, or once a week if you turn on **Tell me about new
versions** in the settings. Either way it asks GitHub for the latest version and sends nothing about you. It does not
download or install anything by itself.

To use your own characters, see [`assets/README.md`](assets/README.md).

## Code map

- `src/main/`: window, tray, hotkey, hook server and settings. `agent-hooks.ts` translates each agent's
  hooks, `hook-installer.ts` writes them, `page-window.ts` and `dialogs.ts` talk to you, `packs.ts` keeps your own
  characters, `connections.ts` and `hook-test.ts` check the hooks, `echoes.ts` drops news that came twice, `commands.ts` runs your
  commands, `folders.ts` starts new sessions, `host-apps.ts` brings an app to the front, `update-watch.ts` looks for new versions,
  `session-names.ts` tells sessions apart, `attention.ts` knows who waits and what you missed, `presence.ts` whether you
  are there, `countdown.ts`, `reminders.ts`, `journal.ts`, `quests.ts` and `stats.ts` do what their names say
- `src/preload/`: the only bridges between the two sides, one for each window
- `src/renderer/`: `scene.ts` (brings everything together), `agents.ts` (which session gets a desk), `desk.ts`
  (a bot and its desk), `whip.ts` (the whip and its curve), `stage.ts` (positions), `sprites.ts` (sprite sheets),
  `dev-art.ts`, `bot-art.ts`, `props.ts` and `bubble.ts` (art), `gauges.ts` (context and limits), `replay.ts` and
  `gif.ts` (the last seconds), `cat.ts` (the office cat), `play.ts` (games between desks), `finishers.ts` (the end of long combos),
  `surprises.ts`, `backdrops.ts`, `seasons.ts` (outfits), `temper.ts` (strikes), `particles.ts`, `audio.ts` (sounds),
  `music.ts`, `voice.ts` (beep voices), `chatter.ts` (who speaks when), `font.ts`, `app.ts` (startup), `mouse.ts`,
  `state-signs.ts` (shapes), `settings*.ts` (the settings window), `guide.ts` (the guide for new users), and `journal.ts`, `charts.ts` and `week-card.ts` (the journal window)
- `src/shared/`: `types.ts` (types and IPC channel names both sides use), `languages/` (every text in every language), `strings.ts`
  (picks the language), `projects.ts` (colours and rules), `levels.ts` and `letters.ts` (what the pixel font can draw)
- `bin/`: the `whipper` command
- `hooks/`, `claude-hooks-snippet.json`, `plugin/` and `.claude-plugin/`: what goes to the agents
- `Casks/` and `packaging/`: written by `scripts/packages.mjs` after each release

There are no runtime dependencies. All art, icons, sounds and music are generated in code.

## Contribute

Bug reports, ideas and pull requests are welcome. [`CONTRIBUTING.md`](CONTRIBUTING.md) explains how to set up
the project and what to check first, and [`CHANGELOG.md`](CHANGELOG.md) lists what changed in each version.

## Licence

[Apache License 2.0](LICENSE), © 2026 nguyenbinhanltv. You may use, change and share it, also commercially, as long as
you keep the licence text and the [NOTICE](NOTICE), and say which files you changed. Versions up to 0.13.1 were released
under the MIT licence.

This is an unofficial fan project. It is not made or endorsed by the companies behind Claude, Codex, Grok,
Antigravity, Cursor, GitHub Copilot or OpenCode, whose names belong to their owners.
