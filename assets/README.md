# Custom sprite sheets

The app draws its own characters, so this folder can stay empty. To replace one, add a PNG
with a transparent background here, or in the `assets` folder of the app's data directory (which
wins, and works with an installed app). Then restart the app.

A sheet with the wrong size is ignored and the built-in art is used. Rows run top to bottom,
frames left to right; leave unused cells empty. Your own sheets are used as they are, without seasonal
outfits.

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

`codex-sheet.png`, `grok-sheet.png` and `antigravity-sheet.png` work the same way. Each agent without a
sheet keeps the built-in bot in its own colour.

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
