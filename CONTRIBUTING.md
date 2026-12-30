# Contributing

Bug reports, ideas and pull requests are welcome.

## Report a bug

[Open an issue](https://github.com/nguyenbinhanltv/whipcode/issues/new) and include:

- your system and its version, and the version of the app you installed, such as 0.2.0
- what you did, what you expected and what happened instead
- for a problem with hooks: which agent and version you use, and the line about hooks above **Quit** in the
  menu

Remove private paths, project names and tokens from anything you paste.

## Set up

You need [Node.js](https://nodejs.org) 22.12 or newer and [pnpm](https://pnpm.io/installation).

```bash
pnpm install
pnpm dev
```

Quit the installed app first, because only one copy runs at a time. Both use the same settings.

The [code map](README.md#code-map) in the README shows where things are.

## Before you open a pull request

Run the same checks as GitHub does on macOS, Windows and Linux:

```bash
pnpm build
pnpm test
pnpm smoke
```

Keep each pull request to one subject. If you change how something looks, add a screenshot or a short
recording.

## Rules of the project

- **Visual only.** The app never sends keystrokes, signals or `Ctrl+C` to another program.
- **Private.** Hook data stays on the computer, and only the fields the overlay needs are read. The app goes
  online only when the user asks it to check for updates, or turned on the weekly check.
- **Small.** No runtime dependencies. Art, icons and sounds are drawn and generated in code, so there are no
  audio files, and image files only for the installer icon and the documentation.
- **Light.** The overlay runs all day. Drawing slows down when nothing moves, so check the CPU use when you add
  something that moves.
- **Careful with other people's files.** Changes to an agent's settings keep everything that is not ours and
  leave a backup.

## Add another coding agent

1. Add its name to `AGENTS` in `src/shared/types.ts`. `pnpm typecheck` then lists the places that need an entry
   for it, such as its colours, its voice and where its hook file goes.
2. Add its hook file to `hooks/`, and send the hooks to `/hook/<agent>`.
   An agent that loads a program instead of hooks gets a `script`, as OpenCode does.
3. If its events or tools have new names, map them in `src/main/agent-hooks.ts` and add tests for them.
4. Add it to the tables in the README, and say whether you tried it in the real agent.

## Add or change a text

Texts are in `src/shared/languages/`, one file for each language, by their English text. `pnpm typecheck` refuses a text
that is not in all of them. The texts for speech bubbles come first, down to `Standup time!`, and should be short: 17
characters fit on every desk.

Spanish, French, German and Portuguese have not been checked by native speakers yet. If something sounds odd to you, a
pull request that only changes that text is very welcome.

## Add a language

1. Copy `src/shared/languages/es.ts`, translate it and keep blanks such as `{0}`.
2. Add it to `LANGUAGE_NAMES` and `TRANSLATIONS` in `src/shared/strings.ts`.
3. If the pixel font lacks a letter, draw it in `src/shared/letters.ts` or `src/renderer/font.ts`. `pnpm test` names the
   texts that are too long or cannot be drawn.

## Make a release

1. Change `version` in `package.json` and add a section to [`CHANGELOG.md`](CHANGELOG.md).
2. Push a tag with the same version, such as `v0.3.0`. GitHub builds the installers, adds them to the release
   and commits the new Homebrew and winget files to `main`, so pull before you go on.

## Licence

By contributing, you agree that your work is published under the [Apache License 2.0](LICENSE).
