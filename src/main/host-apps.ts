import { execFile } from 'node:child_process';
import type { OverlayEvent } from '../shared/types';
import { RecentMap } from './recent';

type Session = Pick<OverlayEvent, 'agent' | 'session' | 'project'>;

/** Brings an app to the front. `app` is what `appFrom` returned. */
export type OpenApp = (app: string, project: string) => void;

const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{2,120}$/;

/** The programs behind an editor or terminal on Windows. The first one that has a window counts. */
const EDITORS = 'Code;Cursor;Windsurf;Antigravity;Code - Insiders;VSCodium';
const JETBRAINS = 'idea64;pycharm64;webstorm64;phpstorm64;goland64;rider64;clion64;rubymine64;rustrover64;studio64';
const TERMINALS: Record<string, string> = {
  vscode: EDITORS,
  wezterm: 'wezterm-gui',
  hyper: 'Hyper',
  mintty: 'mintty',
  tabby: 'Tabby',
  warpterminal: 'Warp',
};

/** What the hooks say on Windows: `TERM_PROGRAM|TERMINAL_EMULATOR|CLAUDE_CODE_ENTRYPOINT|WT_SESSION`. */
function windowsApp(header: string): string | null {
  const [terminal = '', emulator = '', entry = '', tab = ''] = header.split('|');
  if (entry === 'claude-desktop') return 'claude';
  const known = TERMINALS[terminal.toLowerCase()];
  if (known) return known;
  if (entry === 'claude-vscode') return EDITORS;
  if (emulator.startsWith('JetBrains')) return JETBRAINS;
  // Everything started from Windows Terminal has this, also an editor, so it comes last.
  return /^[0-9a-f-]{36}$/i.test(tab) ? 'WindowsTerminal' : null;
}

/** Which app a session runs in, from what its hook says, or null when that cannot be known. */
export function appFrom(header: unknown, agent: OverlayEvent['agent'], platform: NodeJS.Platform): string | null {
  if (platform === 'win32') {
    if (agent === 'cursor') return 'Cursor';
    return typeof header === 'string' ? windowsApp(header) : null;
  }
  if (platform !== 'darwin') return null;
  return typeof header === 'string' && BUNDLE_ID.test(header) ? header : null;
}

/**
 * Finds the window of a program, if possible the one with the project in its title, and brings it
 * to the front. It presses no keys: Windows lets a program do this when it shares its input with
 * the one in front. If that fails, the button in the taskbar flashes. Prints the title.
 */
export const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace Whipper -Name Windows -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr window);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, IntPtr process);
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint from, uint to, bool attach);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
'@
$all = @(foreach ($name in $env:WHIPPER_APPS -split ';') {
  Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
})
if ($all.Count -eq 0) { exit 1 }
$project = $env:WHIPPER_PROJECT
$best = $all | Where-Object { $project -and $_.MainWindowTitle.ToLower().Contains($project.ToLower()) } | Select-Object -First 1
if (-not $best) { $best = $all[0] }
$window = $best.MainWindowHandle
if ([Whipper.Windows]::IsIconic($window)) { [void][Whipper.Windows]::ShowWindow($window, 9) }
if (-not [Whipper.Windows]::SetForegroundWindow($window) -or [Whipper.Windows]::GetForegroundWindow() -ne $window) {
  $here = [Whipper.Windows]::GetCurrentThreadId()
  $front = [Whipper.Windows]::GetWindowThreadProcessId([Whipper.Windows]::GetForegroundWindow(), [IntPtr]::Zero)
  [void][Whipper.Windows]::AttachThreadInput($here, $front, $true)
  [void][Whipper.Windows]::BringWindowToTop($window)
  [void][Whipper.Windows]::SetForegroundWindow($window)
  [void][Whipper.Windows]::AttachThreadInput($here, $front, $false)
}
$best.MainWindowTitle
`;

/** Runs the script above. The names travel in variables, so nothing in them can run. */
export function showWindow(apps: string, project: string, done: (error: Error | null, title: string) => void): void {
  const env = { ...process.env, WHIPPER_APPS: apps, WHIPPER_PROJECT: project };
  const args = ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_SCRIPT];
  execFile('powershell.exe', args, { env, windowsHide: true, timeout: 15_000 }, (error, title) =>
    done(error, title.trim()),
  );
}

const openApp: OpenApp = (app, project) => {
  const warn = (error: Error | null): void => {
    if (error) console.warn('[open]', error.message);
  };
  if (process.platform === 'win32') showWindow(app, project, warn);
  else execFile('/usr/bin/open', ['-b', app], warn);
};

/** Remembers which app each session runs in, so a click can bring that app to the front. */
export class HostApps {
  private readonly apps = new RecentMap<{ app: string; project: string }>();

  constructor(
    private readonly open: OpenApp = openApp,
    private readonly platform = process.platform,
  ) {}

  /** `header` is what the hook says about the app. */
  remember({ agent, session, project = '' }: Session, header: unknown): void {
    const app = appFrom(header, agent, this.platform);
    if (app !== null) this.apps.set(`${agent}/${session}`, { app, project });
  }

  has({ agent, session }: Session): boolean {
    return this.apps.has(`${agent}/${session}`);
  }

  /** Returns whether there was an app to open. */
  show({ agent, session }: Session): boolean {
    const known = this.apps.get(`${agent}/${session}`);
    if (known === undefined) return false;
    this.open(known.app, known.project);
    return true;
  }
}
