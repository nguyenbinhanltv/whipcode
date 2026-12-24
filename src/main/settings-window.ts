import { join } from 'node:path';
import { BrowserWindow, app } from 'electron';
import { IPC, type SettingsPayload } from '../shared/types';

/** An ordinary window with everything there is to choose. Exists only while it is open. */
export class SettingsWindow {
  private win: BrowserWindow | null = null;

  constructor(readonly payload: () => SettingsPayload) {}

  /** `section` is the id of a heading to start at. */
  open(section = ''): void {
    app.focus({ steal: true });
    if (this.win) {
      this.win.show();
      if (section) this.win.webContents.send(IPC.settingsShow, section);
      return;
    }
    this.win = new BrowserWindow({
      width: 620,
      height: 720,
      minWidth: 480,
      minHeight: 360,
      show: false,
      maximizable: false,
      fullscreenable: false,
      title: 'Claude Whipper',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/settings.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    const { win } = this;
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => {
      this.win = null;
    });
    void win.loadFile(join(__dirname, '../renderer/settings.html'), { hash: section });
  }

  /** Whether a message comes from this window. */
  owns(contentsId: number): boolean {
    return this.win?.webContents.id === contentsId;
  }

  refresh(): void {
    this.win?.webContents.send(IPC.settingsPayload, this.payload());
  }
}
