# Your own characters

The app draws its own characters in code. To replace them, draw a PNG with a transparent background for each one, with
the names and sizes below. A pack can hold any number of them. Characters that are not in the pack stay as they are.

**Add a pack:** put the PNGs in a folder and drop it on **Settings... > Character**, or drop the PNGs themselves. The
name of the folder becomes the name of the pack. The app copies the files to `packs` in its data directory, so you can delete
yours. Dropping a folder with the same name again replaces its files.

**While you draw:** a PNG in this folder, or in the `assets` folder of the app's data directory (which wins, and works with
an installed app), replaces the built-in character without a pack. Restart the app to see a change.

A PNG with the wrong size is refused. Rows run top to bottom, frames left to right. Leave unused cells empty. Your own
characters are used as they are, without seasonal outfits, and the countdown stands above the dev's head instead of on
the headband.

## `dev-sheet.png`: 256 x 240, cells 64 x 60

| Row | Animation | Frames |
| --- | --------- | ------ |
| 0   | idle      | 4      |
| 1   | windup    | 2      |
| 2   | crack     | 2      |
| 3   | recover   | 2      |

Feet stand on y = 57. The app draws the lash, or the other weapons, itself, starting at the hand. Put the end of the
whip handle at these cell positions: idle (42, 47), windup (45, 4), crack (61, 33),
recover (57, 43).

## `claude-sheet.png`: 224 x 312, cells 56 x 52

`codex-sheet.png`, `grok-sheet.png`, `antigravity-sheet.png`, `cursor-sheet.png`, `copilot-sheet.png`, `opencode-sheet.png`
and `other-sheet.png` (for your own scripts and tools) work the same way. In a pack, `bot-sheet.png` stands in for every agent without a PNG of its own. An agent with neither keeps
the built-in bot in its own colour.

| Row | Animation | Frames |
| --- | --------- | ------ |
| 0   | idle      | 4      |
| 1   | nap       | 2      |
| 2   | type      | 4      |
| 3   | panic     | 2      |
| 4   | cheer     | 2      |
| 5   | dizzy     | 2      |

The back edge of the desk is at y = 40. Anything below that (hands, feet) is drawn over the desk
and keyboard, which are not part of the sheet.
