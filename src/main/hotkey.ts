import { globalShortcut } from 'electron';

export const WHIP_ACCELERATOR = 'CommandOrControl+Shift+W';

/** Returns false when another app already owns the shortcut. */
export function registerWhipHotkey(onWhip: () => void): boolean {
  const ok = globalShortcut.register(WHIP_ACCELERATOR, onWhip);
  if (!ok) console.warn(`[hotkey] ${WHIP_ACCELERATOR} is taken by another app`);
  return ok;
}

export function unregisterHotkeys(): void {
  globalShortcut.unregisterAll();
}
