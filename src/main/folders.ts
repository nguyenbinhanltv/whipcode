import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { OverlayEvent } from '../shared/types';

/** As many as fit in a menu. */
const MAX_FOLDERS = 10;

/** The bundle id of the Claude app, which has links of its own. */
const CLAUDE_APP = 'com.anthropic.claudefordesktop';

const inClaudeApp = (hostApp = ''): boolean => hostApp === CLAUDE_APP || hostApp.includes('|claude-desktop|');

const LINKS = {
  app: { scheme: 'claude://', url: (folder: string) => `claude://code/new?folder=${folder}` },
  terminal: { scheme: 'claude-cli://', url: (folder: string) => `claude-cli://open?cwd=${folder}` },
} as const;
type Place = keyof typeof LINKS;

interface Known {
  folder: string;
  /** Where the last session in it ran. */
  place: Place;
}

const isFolder = (path: string): boolean => {
  try {
    return isAbsolute(path) && statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** Remembers where your projects are, until the app quits, to start new sessions in them. */
export class Folders {
  /** By project, the one seen last at the end. */
  private readonly known = new Map<string, Known>();

  constructor(
    private readonly open: (url: string) => void,
    /** Whether the system knows an app for links that start like this. */
    private readonly handles: (scheme: string) => boolean,
  ) {}

  /** `hostApp` is what the hook says about the app its session runs in. */
  remember({ project, folder, machine }: OverlayEvent, hostApp?: string): void {
    // A folder on another computer is none of ours.
    if (!project || !folder || machine) return;
    this.known.delete(project);
    this.known.set(project, { folder, place: inClaudeApp(hostApp) ? 'app' : 'terminal' });
    const oldest = this.known.keys().next().value;
    if (this.known.size > MAX_FOLDERS && oldest !== undefined) this.known.delete(oldest);
  }

  forget(project: string): void {
    this.known.delete(project);
  }

  /** Whether Claude can be asked for a new session at all. */
  get available(): boolean {
    return this.handles(LINKS.app.scheme) || this.handles(LINKS.terminal.scheme);
  }

  /** The one you worked on last comes first. */
  get projects(): string[] {
    return [...this.known.keys()].reverse();
  }

  /** Opens an empty session. Nothing is typed or sent for you. */
  start(project: string): boolean {
    const known = this.known.get(project);
    if (!known || !isFolder(known.folder)) return false;
    const other = known.place === 'app' ? 'terminal' : 'app';
    const place = [known.place, other as Place].find((one) => this.handles(LINKS[one].scheme));
    if (!place) return false;
    this.open(LINKS[place].url(encodeURIComponent(known.folder)));
    return true;
  }
}
