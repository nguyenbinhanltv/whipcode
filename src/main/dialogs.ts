import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, dialog, shell, type MessageBoxOptions } from 'electron';
import type { Text } from '../shared/strings';
import type { Agent } from '../shared/types';
import { TARGETS, type HookInstaller } from './hook-installer';
import { DOWNLOAD_PAGE, findUpdate } from './updates';

/** Says a text in the user's language. */
export type Say = (text: Text, ...values: readonly (string | number)[]) => string;

/** The overlay never takes focus, so a dialog has to bring the app forward itself. */
async function ask(options: MessageBoxOptions): Promise<number> {
  app.focus({ steal: true });
  const { response } = await dialog.showMessageBox({ title: 'Claude Whipper', ...options });
  return response;
}

/** Connects an agent, or disconnects one that is connected, after asking. */
export async function connectAgent(installer: HookInstaller, agent: Agent, say: Say): Promise<void> {
  const { name, script } = TARGETS[agent];
  const path = installer.path(agent);
  const connected = installer.status(agent) === 'on';
  const keeps = say('Everything else in the file stays, and a backup is saved next to it.');
  const change = connected
    ? say('This removes the hooks of Claude Whipper from {0}.', path)
    : say(
        'This adds hooks to {0}, so {1} can tell the overlay what it is doing. They pass their data to this app on your computer only.',
        path,
        name,
      );
  const plugin = connected
    ? say('This removes the plugin {0}.', path)
    : say('This adds the plugin {0}. It passes its data to this app on your computer only.', path);
  const answer = await ask({
    type: 'question',
    message: say(connected ? 'Disconnect {0}?' : 'Connect {0}?', name),
    detail: script ? plugin : `${change} ${keeps}`,
    buttons: [say(connected ? 'Disconnect' : 'Connect'), say('Cancel')],
    defaultId: 0,
    cancelId: 1,
  });
  if (answer !== 0) return;
  try {
    const backup = connected ? installer.uninstall(agent) : installer.install(agent);
    const next =
      agent === 'codex' && !connected
        ? say('Codex asks you to approve new hooks: run /hooks in Codex.')
        : say('Open {0} sessions may need a restart.', name);
    await ask({
      type: 'info',
      message: say(connected ? '{0} is disconnected.' : '{0} is connected.', name),
      detail: backup ? `${next}\n\n${say('Backup: {0}', backup)}` : next,
    });
  } catch (error) {
    await ask({
      type: 'error',
      message: say('Could not change {0}', path),
      detail: String(error),
    });
  }
}

/** Asks, then moves the folder of a pack to the trash. */
export async function removePack(folder: string, name: string, say: Say): Promise<boolean> {
  const answer = await ask({
    type: 'question',
    message: say('Remove the characters "{0}"?', name),
    detail: say('The folder goes to the trash.'),
    buttons: [say('Remove'), say('Cancel')],
    defaultId: 0,
    cancelId: 1,
  });
  if (answer !== 0) return false;
  await shell.trashItem(folder);
  return true;
}

/** Asks before the bots lose what they have earned. */
export async function forgetLevels(say: Say): Promise<boolean> {
  const answer = await ask({
    type: 'question',
    message: say('Forget the levels of all projects?'),
    detail: say('Every bot starts at level 1 again. This cannot be undone.'),
    buttons: [say('Forget'), say('Cancel')],
    defaultId: 1,
    cancelId: 1,
  });
  return answer === 0;
}

/** Lets the user choose where a file goes, and shows it there. */
async function saveFile(
  data: Uint8Array | string,
  { folder, name, failed }: { folder: 'pictures' | 'documents'; name: string; failed: string },
): Promise<void> {
  app.focus({ steal: true });
  const extension = name.slice(name.lastIndexOf('.') + 1);
  const { filePath } = await dialog.showSaveDialog({
    defaultPath: join(app.getPath(folder), name),
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (!filePath) return;
  try {
    await writeFile(filePath, data);
    shell.showItemInFolder(filePath);
  } catch (error) {
    await ask({ type: 'error', message: failed, detail: String(error) });
  }
}

const stamp = (length: number): string => new Date().toISOString().slice(0, length).replace(/[:T]/g, '-');

export async function saveReplay(gif: Uint8Array | null, say: Say): Promise<void> {
  if (!gif) {
    const detail = say('Show the overlay first and wait a moment.');
    await ask({ type: 'info', message: say('Nothing to save yet.'), detail });
    return;
  }
  const name = `claude-whipper-${stamp(19)}.gif`;
  await saveFile(gif, { folder: 'pictures', name, failed: say('Could not save the GIF.') });
}

export async function saveWeekCard(png: Uint8Array, say: Say): Promise<void> {
  const name = `claude-whipper-week-${stamp(10)}.png`;
  await saveFile(png, { folder: 'pictures', name, failed: say('Could not save the file.') });
}

export async function saveCsv(csv: string, say: Say): Promise<void> {
  const name = `claude-whipper-journal-${stamp(10)}.csv`;
  // Excel only takes a file for UTF-8 when it starts with this mark.
  await saveFile(`\ufeff${csv}`, { folder: 'documents', name, failed: say('Could not save the file.') });
}

export async function checkForUpdates(say: Say): Promise<void> {
  try {
    const version = await findUpdate();
    if (version === null) {
      await ask({ type: 'info', message: say('Version {0} is the latest.', app.getVersion()) });
      return;
    }
    const answer = await ask({
      type: 'info',
      message: say('Version {0} is available.', version),
      buttons: [say('Open Download Page'), say('Later')],
      defaultId: 0,
      cancelId: 1,
    });
    if (answer === 0) await shell.openExternal(DOWNLOAD_PAGE);
  } catch (error) {
    await ask({
      type: 'error',
      message: say('Could not check for updates.'),
      detail: String(error),
    });
  }
}
