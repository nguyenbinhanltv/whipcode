# Changelog

Versions follow [Semantic Versioning](https://semver.org).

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

[0.2.0]: https://github.com/nguyenbinhanltv/whipcode/releases/tag/v0.2.0
