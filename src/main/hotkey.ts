import { globalShortcut } from 'electron';
import { isSafeAccelerator } from '../shared/accelerator';

let current = '';

/** Replaces the shortcut. Returns false when it is invalid or another app already owns it. */
export function registerWhipHotkey(accelerator: string, onWhip: () => void): boolean {
  if (current) globalShortcut.unregister(current);
  current = '';
  if (!accelerator) return false;
  const ok = isSafeAccelerator(accelerator) && globalShortcut.register(accelerator, onWhip);
  if (ok) current = accelerator;
  else console.warn(`[hotkey] ${accelerator} is invalid or taken by another app`);
  return ok;
}

export function unregisterHotkeys(): void {
  globalShortcut.unregisterAll();
}
