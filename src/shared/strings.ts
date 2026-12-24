import { FRENCH } from './languages/fr';
import { GERMAN } from './languages/de';
import { PORTUGUESE } from './languages/pt';
import { SPANISH } from './languages/es';
import { VIETNAMESE, type Text } from './languages/vi';

export type { Text } from './languages/vi';

/** By the name each language has for itself. */
export const LANGUAGE_NAMES = {
  en: 'English',
  vi: 'Tiếng Việt',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  pt: 'Português',
} as const;
export type Language = keyof typeof LANGUAGE_NAMES;
export const LANGUAGES = Object.keys(LANGUAGE_NAMES) as Language[];

/** English is the text itself. */
export const TRANSLATIONS: Record<Exclude<Language, 'en'>, Record<Text, string>> = {
  vi: VIETNAMESE,
  es: SPANISH,
  fr: FRENCH,
  de: GERMAN,
  pt: PORTUGUESE,
};

/** The language for a locale such as `pt-BR`. */
export const languageOf = (locale: string): Language =>
  LANGUAGES.find((language) => locale.toLowerCase().split(/[-_]/)[0] === language) ?? 'en';

/** A text in the user's language. */
export function say(language: Language, text: Text, ...values: readonly (string | number)[]): string {
  const template: string = language === 'en' ? text : TRANSLATIONS[language][text];
  return template.replace(/\{(\d)\}/g, (_, i: string) => String(values[Number(i)] ?? ''));
}

/** `17:05`: short enough for the overlay in every language. */
export const timeOfDay = (time: number): string =>
  new Date(time).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** The label of an event. Our own labels are translated, those of other programs are not. */
export function sayLabel(language: Language, label: string): string {
  if (Object.hasOwn(VIETNAMESE, label)) return say(language, label as Text);
  const [, tool] = /^Allow (.+)\?$/.exec(label) ?? [];
  if (tool !== undefined) return say(language, 'Allow {0}?', tool);
  const [, denied] = /^Denied: (.+)$/.exec(label) ?? [];
  if (denied !== undefined) return say(language, 'Denied: {0}', denied);
  const [, code] = /^Exit code (\d+)$/.exec(label) ?? [];
  return code === undefined ? label : say(language, 'Exit code {0}', code);
}

/** `1m 20s`, for times where half a minute makes a difference. */
export function exactTime(language: Language, seconds: number): string {
  if (seconds < 60 || seconds >= 600) return roughTime(language, seconds);
  return say(language, '{0}m {1}s', Math.floor(seconds / 60), Math.floor(seconds % 60));
}

/** `42s`, `4m`, `1h 5m`. */
export function roughTime(language: Language, seconds: number): string {
  if (seconds < 60) return say(language, '{0}s', Math.floor(seconds));
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return say(language, '{0}m', minutes);
  return say(language, '{0}h {1}m', Math.floor(minutes / 60), minutes % 60);
}
