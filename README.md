# claude-whipper

A tiny pixel-art overlay for your desktop. On the left, a dev in a `DEADLINE` headband with a
whip. On the right, a Claude bot typing for its life. It sits in the bottom-right corner, stays out
of the way of your clicks, and can follow what Claude Code is doing.

**It is visual only.** Cracking the whip plays an animation and a sound. The app never sends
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
| `pnpm smoke`     | Launch the build with a throwaway profile and check that it works     |
| `pnpm dist`      | Build an installer into `release/` (`.dmg` on macOS, `.exe` on Windows) |

Run `pnpm dist` on the system you are building for. The installers are not code-signed, so the
first launch needs approval: on macOS, **System Settings > Privacy & Security > Open Anyway**; on
Windows, **More info > Run anyway**.

## Use it

- **Whip:** press `Cmd+Shift+W` (macOS) or `Ctrl+Shift+W` (Windows) anywhere, or click a character.
  The shortcut is global, so other apps do not receive it while claude-whipper is running.
- **Combo:** keep whipping. The counter resets after 4 seconds; 5 in a row is `OVERCLOCKED!`.
- **Move, mute or hide:** hover a character to show the toolbar, and drag the dotted handle to move
  the overlay. The position is remembered.
- **Everything else** is in the menu bar (macOS) or system tray (Windows): show or hide, whip, mute,
  always on top, reset position, quit.

Empty areas of the overlay let clicks through to whatever is underneath.

## Connect Claude Code

Merge the `hooks` block from [`claude-hooks-snippet.json`](claude-hooks-snippet.json) into
`~/.claude/settings.json` (`%USERPROFILE%\.claude\settings.json` on Windows). If you already have
hooks for the same events, add these entries to the existing lists instead of replacing them.

| Hook                 | Overlay                                                       |
| -------------------- | ------------------------------------------------------------- |
| `PreToolUse`         | Types: `Editing...`, `Running...` or `Thinking...`, by tool    |
| `PostToolUse`        | Types: `Thinking...`                                          |
| `PostToolUseFailure` | Smokes for a few seconds, then carries on                     |
| `Stop`               | Celebrates                                                    |
| `Notification`       | Waits with `Need input!` when Claude needs you, else rests    |

The hooks run in the background (`"async": true`) with a 1-second limit and ignore failures, so
they do not slow Claude Code down or block it when the overlay is closed.

On Windows these commands need Git Bash, which Claude Code uses when Git for Windows is installed.
Without it, use this form for each `command`, changing the JSON to match:

```powershell
try { Invoke-RestMethod -Method Post -Uri http://127.0.0.1:4789/event -Body '{"state":"done"}' -TimeoutSec 1 | Out-Null } catch {}
```

### HTTP API

The server listens on `127.0.0.1` only and refuses requests that come from web pages.

```bash
curl http://127.0.0.1:4789/health
```

```bash
curl -d '{"state":"working","label":"Refactoring..."}' http://127.0.0.1:4789/event
```

`state` is `idle`, `working`, `done`, `error` or `whip`. `label` is optional text for the speech
bubble, cut to 20 characters. `done` and `error` clear by themselves after a few seconds.

## Configure it

Settings live in `config.json`, created on first launch:

- macOS: `~/Library/Application Support/claude-whipper/config.json`
- Windows: `%APPDATA%\claude-whipper\config.json`

To change the port, edit `port` there and restart, or set `CLAUDE_WHIPPER_PORT`, which wins. Change
the URLs in your hooks to match. If the port is taken, the overlay still runs and the tray menu says
that hooks are off.

To use your own characters, see [`assets/README.md`](assets/README.md).

## Code map

- `src/main/`: window, tray, hotkey, hook server, settings
- `src/preload/`: the only bridge between the two sides
- `src/renderer/`: `scene.ts` (state machine and drawing), `sprites.ts`, `particles.ts`, `audio.ts`,
  `font.ts`, and `app.ts` (startup, mouse handling)
- `src/shared/types.ts`: the types and IPC channel names both sides use

There are no runtime dependencies. All art, icons and sounds are generated in code.
