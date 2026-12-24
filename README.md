# claude-whipper

A tiny pixel-art overlay for your desktop. At the left edge of the screen, a dev in a `DEADLINE`
headband with a very long whip. At the right edge, a bot typing for its life. They stand at the
bottom of the screen, stay out of the way of your clicks, and can follow what Claude Code, Codex, Grok Build and Antigravity are doing.

**It is visual only.** Cracking the whip plays an animation and some sounds. The app never sends
`Ctrl+C`, keystrokes or signals to your terminal or any other program.

## Run it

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

Run `pnpm dist` on the system you are building for. The installers are not code-signed, so the
first launch needs approval: on macOS, **System Settings > Privacy & Security > Open Anyway**; on
Windows, **More info > Run anyway**.

## Use it

- **Whip:** press `Cmd+Shift+W` (macOS) or `Ctrl+Shift+W` (Windows) anywhere, or click a character.
  The shortcut is global, so other apps do not receive it while claude-whipper is running.
- **Combo:** keep whipping. The counter resets after 4 seconds; 5 in a row is `OVERCLOCKED!`.
- **Move, mute or hide:** hover a character to show the toolbar. Drag the dotted handle up or
  down, or onto another display. The position is remembered.
- **Sound:** the characters talk in beeps when you whip, when an agent finishes and when one needs
  you. Lines keep a few seconds apart, and sessions that finish together share one. The tray menu has
  the volume, `Beep Voices`, and `Typing Sound` (off by default). Muting or hiding silences everything.
- **Everything else** is in the menu bar (macOS) or system tray (Windows): show or hide, whip, sound,
  always on top, reset position, quit.

Empty areas of the overlay let clicks through to whatever is underneath.

## Connect your coding agents

There is one bot. It changes colour and name plate to match the agent it is acting out:

| Agent       | Colour | Hook file                                                    | Goes into                          |
| ----------- | ------ | ------------------------------------------------------------ | ---------------------------------- |
| Claude Code | Orange | [`claude-hooks-snippet.json`](claude-hooks-snippet.json)     | `~/.claude/settings.json`          |
| Codex       | Green  | [`hooks/codex.json`](hooks/codex.json)                       | `~/.codex/hooks.json`              |
| Grok Build  | Grey   | [`hooks/grok.json`](hooks/grok.json)                         | `~/.grok/hooks/claude-whipper.json` |
| Antigravity | Blue   | [`hooks/antigravity.json`](hooks/antigravity.json)           | `~/.gemini/config/hooks.json`      |

On Windows, `~` is `%USERPROFILE%`. If the target file already exists, merge the entries instead of
replacing it.

Every session is followed separately, and so are Claude Code's subagents. The bot shows whichever needs
you first, then whichever is working; two busy sessions take turns. One that finishes meanwhile gets
confetti in its agent's colour. `Need input!` stays until the tool you approved has finished, because
agents do not report the approval itself.

The hooks pass their hook data, which includes commands and file contents, to the overlay on your
machine. It reads only the event name, tool name, session id and error flags, and does not store or log
the rest. If the overlay is closed, the hooks do nothing.

The Claude Code and Codex files have been run with Claude Code 2.1.355 and Codex CLI 0.180 on macOS. The
Grok and Antigravity files follow their published hook formats but have not been tried in those apps yet.

### Claude Code

Merge the `hooks` block from [`claude-hooks-snippet.json`](claude-hooks-snippet.json) into
`~/.claude/settings.json` (`%USERPROFILE%\.claude\settings.json` on Windows). If you already have
hooks for the same events, add these entries to the existing lists instead of replacing them.

If you installed the hooks from an earlier version, which called `/event`, replace them: those cannot
tell sessions apart.

| Hook                         | Overlay                                                     |
| ---------------------------- | ----------------------------------------------------------- |
| `PreToolUse`                 | Types: `Editing...`, `Running...` or `Thinking...`, by tool |
| `PostToolUse`                | Types: `Thinking...`                                        |
| `PostToolUseFailure`         | Smokes for a few seconds, then carries on                   |
| `PermissionRequest`          | Waits with `Need input!`                                    |
| `Notification`               | Waits with `Need input!` for an MCP question, else rests    |
| `Stop`                       | Celebrates                                                  |
| `SubagentStop`, `SessionEnd` | Stops following that subagent or session                    |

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
so `Need input!` only appears when the agent asks you a question.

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

To change the port, edit `port` there and restart, or set `CLAUDE_WHIPPER_PORT`, which wins. Change
the URLs in your hooks to match. If the port is taken, the overlay still runs and the tray menu says
that hooks are off.

To use your own characters, see [`assets/README.md`](assets/README.md).

## Code map

- `src/main/`: window, tray, hotkey, hook server, settings; `agent-hooks.ts` translates each agent's hooks
- `src/preload/`: the only bridge between the two sides
- `src/renderer/`: `scene.ts` (state and drawing), `agents.ts` (which agent to show), `sprites.ts`,
  `particles.ts`, `audio.ts` (sounds), `voice.ts` (beep voices), `chatter.ts` (who speaks when),
  `font.ts`, and `app.ts` (startup, mouse handling)
- `src/shared/types.ts`: the types and IPC channel names both sides use

There are no runtime dependencies. All art, icons and sounds are generated in code.
