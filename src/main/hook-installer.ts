import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import claudeHooks from '../../claude-hooks-snippet.json';
import antigravityHooks from '../../hooks/antigravity.json';
import claudeWindowsHooks from '../../hooks/claude-windows.json';
import codexHooks from '../../hooks/codex.json';
import copilotHooks from '../../hooks/copilot.json';
import cursorHooks from '../../hooks/cursor.json';
import cursorWindowsHooks from '../../hooks/cursor-windows.json';
import grokHooks from '../../hooks/grok.json';
import opencodePlugin from '../../hooks/opencode.plugin.js';
import type { Agent, HookStatus } from '../shared/types';
import { writeJson } from './json-file';
import { DEFAULT_PORT } from './store';

type Json = Record<string, unknown>;

interface Target {
  name: string;
  /** The agent's own folder; without it the agent is not installed. */
  home: string[];
  /** Overrides `home` when set, as in the agent itself. */
  homeVariable?: string;
  file: string[];
  hooks: Json;
  /** For Windows, where nothing guarantees that there is a shell with `curl` and `||`. */
  windowsHooks?: Json;
  /** A program for the agent to load, in a file that is all ours, instead of `hooks`. */
  script?: string;
}

/** What the plugin for OpenCode sends itself, for the test of the connection. */
const opencodeHooks: Json = {
  hooks: Object.fromEntries(
    ['UserPromptSubmit', 'PreToolUse', 'Stop'].map((event) => [
      event,
      [{ type: 'http', url: `http://127.0.0.1:${DEFAULT_PORT}/hook/opencode/${event}` }],
    ]),
  ),
};

export const TARGETS: Record<Agent, Target> = {
  claude: {
    name: 'Claude Code',
    home: ['.claude'],
    homeVariable: 'CLAUDE_CONFIG_DIR',
    file: ['settings.json'],
    hooks: claudeHooks,
    windowsHooks: claudeWindowsHooks,
  },
  codex: {
    name: 'Codex',
    home: ['.codex'],
    homeVariable: 'CODEX_HOME',
    file: ['hooks.json'],
    hooks: codexHooks,
  },
  grok: { name: 'Grok Build', home: ['.grok'], file: ['hooks', 'claude-whipper.json'], hooks: grokHooks },
  antigravity: {
    name: 'Antigravity',
    home: ['.gemini'],
    file: ['config', 'hooks.json'],
    hooks: antigravityHooks,
  },
  cursor: {
    name: 'Agents Window (Cursor)',
    home: ['.cursor'],
    file: ['hooks.json'],
    hooks: cursorHooks,
    windowsHooks: cursorWindowsHooks,
  },
  copilot: {
    name: 'GitHub Copilot CLI',
    home: ['.copilot'],
    homeVariable: 'COPILOT_HOME',
    file: ['hooks', 'claude-whipper.json'],
    hooks: copilotHooks,
  },
  opencode: {
    name: 'OpenCode',
    home: ['.config', 'opencode'],
    file: ['plugins', 'claude-whipper.js'],
    hooks: opencodeHooks,
    script: opencodePlugin,
  },
};

/** Where a hook may keep its command or address. Copilot has one for each shell. */
const COMMAND_KEYS = ['command', 'url', 'bash', 'powershell'] as const;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Adds, updates and removes our entries in the agents' hook files, and nothing else. */
export class HookInstaller {
  constructor(
    private readonly port: number,
    private readonly userHome = homedir(),
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly platform = process.platform,
    /** Whether Claude Code should report context and limits through its status line. */
    private readonly usage = (): boolean => false,
  ) {}

  /** Claude Code has room for one status line only, and that one is not ours. */
  get statusLineTaken(): boolean {
    try {
      const { statusLine } = this.read('claude').data;
      return statusLine !== undefined && !this.isOurs('claude', statusLine);
    } catch {
      return false;
    }
  }

  path(agent: Agent): string {
    return join(this.folder(agent), ...TARGETS[agent].file);
  }

  status(agent: Agent): HookStatus {
    if (!existsSync(this.folder(agent))) return 'missing';
    const script = this.script(agent);
    if (script !== null) return this.scriptStatus(agent, script);
    let current: Json;
    try {
      current = this.read(agent).data;
    } catch {
      return 'broken';
    }
    const rest = this.without(agent, current);
    if (isDeepStrictEqual(rest, current)) return 'off';
    return isDeepStrictEqual(this.merged(agent, rest), current) ? 'on' : 'outdated';
  }

  /** Whether the user has switched off all hooks of an agent, ours included. */
  disabled(agent: Agent): boolean {
    try {
      return agent === 'claude' && this.read(agent).data['disableAllHooks'] === true;
    } catch {
      return false;
    }
  }

  /** Returns the path of the backup, or null when there was no file to back up. */
  install(agent: Agent): string | null {
    const script = this.script(agent);
    if (script !== null) {
      const path = this.path(agent);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, script);
      return null;
    }
    const { data, raw } = this.read(agent);
    return this.write(agent, this.merged(agent, this.without(agent, data)), raw);
  }

  uninstall(agent: Agent): string | null {
    if (this.script(agent) !== null) {
      rmSync(this.path(agent));
      return null;
    }
    const { data, raw } = this.read(agent);
    return this.write(agent, this.without(agent, data), raw);
  }

  /** Our program with the port that is really in use, for agents that load one. */
  private script(agent: Agent): string | null {
    return TARGETS[agent].script?.replaceAll(`127.0.0.1:${DEFAULT_PORT}/`, `127.0.0.1:${this.port}/`) ?? null;
  }

  private scriptStatus(agent: Agent, script: string): HookStatus {
    const path = this.path(agent);
    if (!existsSync(path)) return 'off';
    const current = readFileSync(path, 'utf8');
    if (current === script) return 'on';
    // A file of the same name that is not ours stays as it is.
    return current.includes(`/hook/${agent}`) ? 'outdated' : 'broken';
  }

  private folder(agent: Agent): string {
    const { home, homeVariable } = TARGETS[agent];
    return (homeVariable && this.env[homeVariable]) || join(this.userHome, ...home);
  }

  /** Throws when the file exists but is not a JSON object. */
  private read(agent: Agent): { data: Json; raw: string | null } {
    const path = this.path(agent);
    if (!existsSync(path)) return { data: {}, raw: null };
    const raw = readFileSync(path, 'utf8');
    const data: unknown = raw.trim() === '' ? {} : JSON.parse(raw);
    if (!isObject(data)) throw new Error(`${path} does not hold a JSON object`);
    return { data, raw };
  }

  /** Our hook file with the port that is really in use. */
  hooks(agent: Agent): Json {
    const { hooks, windowsHooks } = TARGETS[agent];
    const windows = this.platform === 'win32';
    const text = JSON.stringify({
      ...((windows && windowsHooks) || hooks),
      ...(agent === 'claude' && this.usage() ? { statusLine: statusLine(windows) } : {}),
    });
    const adapted = text.replaceAll(`127.0.0.1:${DEFAULT_PORT}/`, `127.0.0.1:${this.port}/`);
    return JSON.parse(adapted) as Json;
  }

  private isOurs(agent: Agent, entry: unknown): boolean {
    const target = isObject(entry) ? COMMAND_KEYS.map((key) => entry[key]).find(Boolean) : undefined;
    if (typeof target !== 'string') return false;
    if (target.includes('/StatusLine')) {
      // The user may have built our address into a status line of their own.
      const plain = target.replace(/127\.0\.0\.1:\d+/, `127.0.0.1:${DEFAULT_PORT}`);
      return [true, false].some((windows) => statusLine(windows)['command'] === plain);
    }
    // `/event` was used before each agent had an address of its own.
    return (
      new RegExp(`//127\\.0\\.0\\.1:\\d+/hook/${agent}\\b`).test(target) ||
      [DEFAULT_PORT, this.port].some((port) => target.includes(`//127.0.0.1:${port}/event`))
    );
  }

  /** `data` without our commands, and without the groups, lists and sections that leaves empty. */
  private without(agent: Agent, data: Json): Json {
    const clean = (value: unknown): unknown => {
      if (Array.isArray(value)) {
        const kept = value.filter((entry) => !this.isOurs(agent, entry)).map(clean);
        return kept.filter((entry, i) => !(isEmptied(entry) && !isEmptied(value[i])));
      }
      if (!isObject(value)) return value;
      return Object.fromEntries(
        Object.entries(value)
          .filter(([, child]) => !this.isOurs(agent, child))
          .map(([key, child]) => [key, child, clean(child)] as const)
          .filter(([, before, after]) => !(isHollow(after) && !isHollow(before)))
          .map(([key, , after]) => [key, after]),
      );
    };
    return clean(data) as Json;
  }

  private merged(agent: Agent, data: Json): Json {
    const merge = (into: unknown, from: unknown): unknown => {
      if (Array.isArray(into) && Array.isArray(from)) return [...into, ...from];
      if (isObject(into) && isObject(from)) {
        const result = { ...into };
        for (const [key, value] of Object.entries(from)) {
          result[key] = key in into ? merge(into[key], value) : value;
        }
        return result;
      }
      return from;
    };
    const { statusLine: line, ...ours } = this.hooks(agent);
    // The user's own status line stays.
    const free = line !== undefined && !('statusLine' in data);
    return merge(data, free ? { ...ours, statusLine: line } : ours) as Json;
  }

  private write(agent: Agent, data: Json, raw: string | null): string | null {
    const path = this.path(agent);
    if (raw === null) {
      writeJson(path, data, 0o600);
      return null;
    }
    // Dotfile managers link these files, so write to where the link points.
    const real = realpathSync(path);
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const backup = join(dirname(path), `${TARGETS[agent].file.at(-1)}.backup-${stamp}`);
    copyFileSync(real, backup);
    writeJson(real, data, statSync(real).mode & 0o777, /^([ \t]+)"/m.exec(raw)?.[1] ?? 2);
    return backup;
  }
}

/** Passes on what Claude Code tells its status line, and shows nothing itself. */
const statusLine = (windows: boolean): Json => ({
  type: 'command',
  command: windows
    ? `curl.exe -s -m 1 -o NUL -d "@-" http://127.0.0.1:${DEFAULT_PORT}/hook/claude/StatusLine`
    : `curl -s -m 1 -o /dev/null -d @- http://127.0.0.1:${DEFAULT_PORT}/hook/claude/StatusLine || true`,
});

const isHollow = (value: unknown): boolean =>
  Array.isArray(value) ? value.length === 0 : isObject(value) && Object.keys(value).length === 0;

/** A matcher group whose list of commands is gone. */
const isEmptied = (value: unknown): boolean =>
  isObject(value) &&
  !COMMAND_KEYS.some((key) => key in value) &&
  !('hooks' in value && !isHollow(value['hooks']));
