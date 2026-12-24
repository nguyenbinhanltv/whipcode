import { globalShortcut } from 'electron';
import { isSafeAccelerator } from '../shared/accelerator';
import type { Hotkey } from '../shared/types';

const current = new Map<Hotkey, string>();

/** Replaces a shortcut. Returns false when it is invalid or another app already owns it. */
export function registerHotkey(name: Hotkey, accelerator: string, onPress: () => void): boolean {
  const before = current.get(name);
  if (before) globalShortcut.unregister(before);
  current.delete(name);
  if (!accelerator) return false;
  const ok = isSafeAccelerator(accelerator) && globalShortcut.register(accelerator, onPress);
  if (ok) current.set(name, accelerator);
  else console.warn(`[hotkey] ${accelerator} is invalid or taken by another app`);
  return ok;
}

export function unregisterHotkeys(): void {
  globalShortcut.unregisterAll();
}
