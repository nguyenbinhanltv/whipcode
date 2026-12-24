import { join } from 'node:path';
import { BrowserWindow, app } from 'electron';

interface Page<T> {
  /** The name of its files, such as `settings` for `settings.html`. */
  name: string;
  /** The name of its preload, when it uses that of another page. */
  preload?: string;
  width: number;
  height: number;
  payload(): T;
  /** Where its preload listens for a new payload, and for a section to show. */
  channels: { payload: string; show: string };
}

/** An ordinary window with one page. Exists only while it is open. */
export class PageWindow<T> {
  private win: BrowserWindow | null = null;

  constructor(private readonly page: Page<T>) {}

  get payload(): T {
    return this.page.payload();
  }

  /** `section` is the id of a heading to start at. */
  open(section = ''): void {
    app.focus({ steal: true });
    if (this.win) {
      this.win.show();
      if (section) this.win.webContents.send(this.page.channels.show, section);
      return;
    }
    const { name, preload = name, width, height } = this.page;
    this.win = new BrowserWindow({
      width,
      height,
      minWidth: 480,
      minHeight: 360,
      show: false,
      maximizable: false,
      fullscreenable: false,
      title: 'Claude Whipper',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, `../preload/${preload}.js`),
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
    void win.loadFile(join(__dirname, `../renderer/${name}.html`), { hash: section });
  }

  /** Whether a message comes from this window. */
  owns(contentsId: number): boolean {
    return this.win?.webContents.id === contentsId;
  }

  refresh(): void {
    this.win?.webContents.send(this.page.channels.payload, this.payload);
  }
}
