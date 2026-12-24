import { LANGUAGES, LANGUAGE_NAMES, say as translate, type Language, type Text } from '../shared/strings';
import type { Agent, HookStatus, Preferences, SettingsApi, SettingsPayload } from '../shared/types';
import { checkbox, el, select } from './settings-kit';

type Flag = { [K in keyof Preferences]: Preferences[K] extends boolean ? K : never }[keyof Preferences];

const HOOK_LABELS: Record<HookStatus, Text> = {
  missing: 'not installed',
  off: 'Connect',
  on: 'Disconnect',
  outdated: 'Update',
  broken: 'settings file has an error',
};

/** Rows that both the settings and the guide for new users show. `current` returns what the app sent last. */
export function rowsFor(current: () => SettingsPayload, api: SettingsApi) {
  const say = (text: Text, ...values: (string | number)[]): string =>
    translate(current().language, text, ...values);

  const timeText = (time: number): string =>
    new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  /** A labelled control. The id also keeps the focus where it was when the page is redrawn. */
  function row(id: string, title: Text, control: HTMLElement, note?: Text): HTMLElement {
    control.id = id;
    const label = el('label', { htmlFor: id }, say(title));
    if (note) label.append(el('small', {}, say(note)));
    return el('div', { className: 'row' }, label, control);
  }

  const toggle = (key: Flag, title: Text, note?: Text): HTMLElement =>
    row(key, title, checkbox(current().values[key], (on) => api.change({ [key]: on })), note);

  const languageRow = (): HTMLElement =>
    row(
      'language',
      'Language',
      select<Language | 'system'>(
        [
          ['system', say('Same as the System')],
          ...LANGUAGES.map((one) => [one, LANGUAGE_NAMES[one]] as const),
        ],
        current().values.language ?? 'system',
        (language) => api.change({ language: language === 'system' ? null : language }),
      ),
    );

  /** Null when the system cannot open this copy at login. */
  function loginRow(): HTMLElement | null {
    const { openAtLogin } = current();
    if (openAtLogin === null) return null;
    return row('login', 'Open at Login', checkbox(openAtLogin, () => api.act('toggleOpenAtLogin')));
  }

  /** What is known about the connection to an agent, and what to do about it. */
  function connectionNote(agent: Agent): HTMLElement {
    const { heard, disabled, test } = current().hooks[agent];
    const note = (text: Text, ...values: string[]): HTMLElement => el('small', {}, say(text, ...values));
    const warning = (text: Text): HTMLElement => el('small', { className: 'warning' }, say(text));
    if (disabled) return warning('Its settings switch all hooks off: disableAllHooks.');
    if (test === 'running') return note('Testing...');
    if (test === 'lost') return warning('The test did not arrive. Something on this computer stops the hooks.');
    if (test === 'arrived') return note('The test has arrived. Watch the new bot.');
    if (heard !== null) {
      const time = timeText(heard);
      return note('Last news at {0}', time);
    }
    return agent === 'codex'
      ? note('No news yet. Codex skips new hooks until you approve them: run /hooks in Codex.')
      : note('No news yet. Sessions that were already open may need a restart.');
  }

  function agentRow(agent: Agent): HTMLElement {
    const { name, status, test } = current().hooks[agent];
    const label = el('div', { className: 'label' }, name);
    if (status === 'missing' || status === 'broken') {
      return el('div', { className: 'row' }, label, el('small', {}, say(HOOK_LABELS[status])));
    }
    // The plugin for Claude Code reports without any hooks in its settings.
    if (status === 'on' || current().hooks[agent].heard !== null) label.append(connectionNote(agent));
    const button = el(
      'button',
      { type: 'button', id: `connect-${agent}`, onclick: () => api.connect(agent) },
      say(HOOK_LABELS[status]),
    );
    const busy = test === 'running';
    const testing = { type: 'button', id: `test-${agent}`, disabled: busy, onclick: () => api.test(agent) } as const;
    const tests = status === 'on' ? [el('button', testing, say('Test'))] : [];
    return el('div', { className: 'row' }, label, ...tests, button);
  }

  return { say, row, toggle, agentRow, languageRow, loginRow, timeText };
}
