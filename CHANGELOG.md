# Changelog

Versions follow [Semantic Versioning](https://semver.org).

## [0.13.1] - 2026-12-24

### Added

- A gear in the toolbar over the characters opens the settings, also when a full-screen app hides the menu bar

## [0.13.0] - 2026-12-24

### Added

- A short guide on the first start. **Show the Guide...** in the menu opens it again
- Spanish, French, German and Brazilian Portuguese
- Installers for Macs with an Intel chip and, new and hardly tried, for Linux
- On Windows, a click brings the app of a session to the front. Choose **Connect Agents** once more to update the hooks
- Put the bots on the left, let everyone stand close together, or choose a display
- Bigger text in the speech bubbles, and a shape for each state
- A message when there is a new version, off by default. It asks GitHub once a week

## [0.12.0] - 2026-12-24

### Added

- Three more agents: the Agents Window (Cursor), GitHub Copilot CLI and OpenCode
- The `whipper` command: `whipper run pnpm test` gives any command a bot of its own
- The hooks for Claude Code as a plugin
- Sessions on other computers over SSH, with the name of the computer on a tab
- Your own commands when someone needs you, a turn is done or something failed
- **New Claude Session in** in the menu, for the projects the app has heard of
- With **Show context and limits**, a cup of coffee that steams while the prompt cache is warm, and a sign with the pull request

### Changed

- The settings window says when Claude Code last reported in, also when the hooks come from the plugin

## [0.11.0] - 2026-12-24

### Added

- Bots gain levels: one for each project, with a badge on the desk
- Three small quests every day, and a count of your good days in a row
- Lightning for a combo of 10, and a big stamp for every 25
- Pull the whip back with the mouse and let go. At full force it counts twice
- Whip to the beat of the music
- Surprises: a paper jam, a power cut and a standup meeting. You can turn them off
- Your own lines for you and the bots
- Six achievements

### Changed

- Signs wait for each other instead of replacing the one that is up

## [0.10.0] - 2026-12-24

### Added

- The bot whips back when a question has waited for 10 minutes. You can turn it off
- Three weapons: a honeycomb slipper, a feather duster and a palm-leaf fan
- An office cat that wanders around, sleeps on idle keyboards and likes to be stroked
- Bots at neighbouring desks throw paper planes, or play table tennis while they wait for background commands
- Backgrounds: a coffee shop, a server room and a beach
- Outfits for the Mid-Autumn Festival and Halloween, and a cake on your birthday if you enter it
- Quiet chip music while agents work, off by default

### Fixed

- On macOS, a hidden overlay kept drawing in the background. Now it rests

## [0.9.0] - 2026-12-24

### Added

- A window for the journal, with a timeline of today and charts of the last 7, 14 or 30 days
- Time per tool, as Claude Code reports it
- How fast you answer, this week and the week before
- What was done on the last working day, as text to copy
- Your week as a picture to share, without the names of projects unless you want them
- Export of the journal as CSV

## [0.8.0] - 2026-12-24

### Added

- The number of sessions that need you next to the icon in the menu bar, or on the tray icon on Windows, and a list of
  them in the menu
- A shortcut to the session that has waited longest. Record it in the settings
- A notification when a turn took 5 minutes or more. You can change the time
- A sign that says what you missed while you were away
- **Quiet for an Hour** in the menu
- Rules for projects: a colour, always at a desk, muted or hidden
- Six sounds to choose from for questions, finished turns and errors

### Changed

- Turns of a few seconds get a small celebration
- A server that has been running in the background since an earlier turn no longer keeps the bot from celebrating

### Fixed

- Recording a shortcut in the settings stopped at once when the window had the focus

## [0.7.0] - 2026-12-24

### Added

- When Claude Code stops while its commands go on in the background, the bot watches a pot on a stove and celebrates
  only when they are done
- Worktrees show the project they belong to, with their own name on a second tab. The journal counts them as that project
- Several sessions in one project are numbered, such as `shop 2`, or go by the name you gave them
- A sticker on the desk for the permission mode: plan, accepted edits, auto or bypass
- A stop sign when auto mode refuses a command
- The bot sleeps when the usage limit is reached and wakes up when Claude Code goes on by itself
- **Connect Agents > Check the Connection...** shows when each agent last reported in and what is in the way, and
  tests its hooks

### Changed

- Two more hooks for Claude Code. Choose **Connect Agents** to update them

### Fixed

- After you press Esc, the bot rests at once instead of a minute later

## [0.6.0] - 2026-12-24

### Added

- **Deadline** in the menu: the headband counts down, and an alarm rings at the end
- Dress the dev: four hairstyles, hair colours and clothes. Or let the boss cat hold the whip
- Add characters you drew yourself: drop their PNG files on the settings window
- **Save the Last Seconds as GIF...** saves the last 6 seconds of the overlay
- How full the context of a Claude Code session is and how much of your limits is used, for sessions in a terminal.
  Turn it on in the settings window

## [0.5.0] - 2026-12-24

### Added

- **Settings...** opens a window with every setting, where you can record a shortcut and try the weapons
- Vietnamese: menu, dialogs, notifications and speech bubbles, with all accents in the pixel font. The app follows
  your system, or choose a language in the settings
- Scripts, builds and other agents can have a bot of their own through `POST /event`, with a name, project, session,
  tasks and activity
- Install with Homebrew on a Mac. Manifests for winget are ready in `packaging/winget`

### Changed

- On Windows, the Claude Code hooks no longer need Git Bash. Choose **Connect Agents** to update them
- Labels of your own events keep Vietnamese letters

## [0.4.0] - 2026-12-24

### Added

- Up to three desks, so that several sessions are on screen at once. Click a bot to whip that one
- Subagents are small bots that run errands around the desk
- A flip chart with how many of a session's tasks are done (Claude Code)
- Pin a session to a desk, or mute it, in the list you see when you hover a bot
- A journal of how long agents worked on each project and waited for you, kept on your computer only

### Changed

- Two more hooks for Claude Code. Choose **Connect Agents** to update them
- A subagent no longer counts as a session of its own

## [0.3.0] - 2026-12-24

### Added

- Questions say what they are about: `Allow Bash?`, `Approve the plan?`, `Question for you`
- Failed turns say why, with a picture: an empty battery for a usage limit, a padlock for sign-in and billing, a
  storm cloud for server errors. The first two stay until the session goes on
- A stopwatch and one reminder when a busy session has been silent for 5 minutes. You can change the time
- Click the speech bubble, a line in the session list or a notification to bring the session's app to the front
  (macOS)
- No flashes and shaking when the system asks for reduced motion, or when you choose so in the menu
- **Hide over Full-Screen Apps** in the menu (macOS)

### Changed

- The hooks now say which app a session runs in. Choose **Connect Agents** to update them

### Fixed

- After an API error, the bot went on working although the turn was over
- A session waiting for a long subagent was given up after 15 minutes

## [0.2.0] - 2026-12-24

The first version with an installer.

### Added

- The speech bubble names the project and times each turn
- One light per session next to the desk, and a list of all sessions when you hover the bot
- Reminders for open questions after 1 and 5 minutes, and a notification while the overlay is hidden
- `Reading...`, `Browsing...`, `Compacting...` and API errors, next to editing, running and thinking
- Feather, keyboard and fish as weapons
- Strikes after too much whipping, and coffee to end them
- Achievements and stats, kept on your computer only
- A desk lamp at night, and outfits for Christmas and Tết
- Sounds that move between the left and the right speaker
- Size, opacity, shortcut, quiet hours, open at login and hiding from screen recordings in the menu
- **Connect Agents** in the menu adds and removes the hooks, with a backup
- **Check for Updates...** in the menu
- MIT licence

### Changed

- The Claude Code hooks cover four more events. Choose **Connect Agents** to update them
- A shortcut in the settings file that would take over a key you type with is refused

### Fixed

- The macOS app has a complete signature. Before, macOS would have called a downloaded copy damaged

## 0.1.0 - 2026-12-24

Not published as a release.

### Added

- The overlay: a dev at the left edge of the screen, a bot at the right edge and a whip that reaches across
- A global shortcut, combos, a tray menu and a remembered position
- A local hook server that follows Claude Code, Codex, Grok Build and Antigravity, with one state per session
- Generated sounds and beep voices

[0.13.1]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.13.1
[0.13.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.13.0
[0.12.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.12.0
[0.11.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.11.0
[0.10.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.10.0
[0.9.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.9.0
[0.8.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.8.0
[0.7.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.7.0
[0.6.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.6.0
[0.5.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.5.0
[0.4.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.4.0
[0.3.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.3.0
[0.2.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.2.0
