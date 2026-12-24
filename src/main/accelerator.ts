const MODIFIER = '(?:CommandOrControl|CmdOrCtrl|Command|Cmd|Control|Ctrl|Alt|Option|Super|Meta)';
const KEY = '(?:[A-Z0-9]|F(?:[1-9]|1\\d|2[0-4])|Space|Tab|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert|Delete)';
const COMBINATION = new RegExp(`^(?:Shift\\+)?${MODIFIER}\\+(?:(?:${MODIFIER}|Shift)\\+)*${KEY}$`, 'i');
const FUNCTION_KEY = /^F(?:[1-9]|1\d|2[0-4])$/i;

/**
 * Whether a shortcut is safe to take over everywhere. Electron skips words it does not know, so a
 * typo like `Comand+W` would otherwise claim the plain W key in every app.
 */
export function isSafeAccelerator(accelerator: string): boolean {
  return COMBINATION.test(accelerator) || FUNCTION_KEY.test(accelerator);
}
