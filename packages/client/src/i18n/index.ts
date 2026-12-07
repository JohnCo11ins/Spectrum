import en from './en.json';
import fr from './fr.json';
import de from './de.json';
import es from './es.json';

/**
 * Localisation (Sprint 9). Every string a player reads in the new front end, tutorial, Arena,
 * quick chat, settings and announcer goes through `t(key, vars)`; `en.json` is the source
 * table and CI checks every other table has exactly its keys and placeholders
 * (test/i18n.test.ts). `xx` is a pseudo-locale (accented and 40% longer) for spotting text
 * that is hard-coded or overflows its box.
 */
export type StringKey = keyof typeof en;
export const LOCALES = ['en', 'fr', 'de', 'es', 'xx'] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  xx: 'Pseudo (test)',
};

const TABLES: Record<Exclude<Locale, 'xx'>, Record<string, string>> = { en, fr, de, es };

const ACCENT: Record<string, string> = {
  a: 'á',
  e: 'é',
  i: 'í',
  o: 'ö',
  u: 'ü',
  c: 'ç',
  n: 'ñ',
  A: 'Å',
  E: 'É',
  O: 'Ø',
  U: 'Ü',
};

/** Pseudo-localise: accent the letters (not the placeholders) and pad by 40%. */
export function pseudo(s: string): string {
  const out = s.replace(/\{\w+\}|./g, (m) => (m.length > 1 ? m : (ACCENT[m] ?? m)));
  return `[${out}${'·'.repeat(Math.ceil(s.length * 0.4))}]`;
}

let current: Locale = 'en';

export function setLocale(l: string): Locale {
  current = (LOCALES as readonly string[]).includes(l) ? (l as Locale) : 'en';
  document.documentElement.lang = current === 'xx' ? 'en' : current;
  return current;
}

export function locale(): Locale {
  return current;
}

/** The browser's language, if we have a table for it. */
export function browserLocale(): Locale {
  const l = (navigator.language || 'en').slice(0, 2);
  return (LOCALES as readonly string[]).includes(l) ? (l as Locale) : 'en';
}

/** A string in the current language, with `{name}` placeholders filled in. */
export function t(key: StringKey, vars: Record<string, string | number> = {}): string {
  const raw =
    current === 'xx' ? pseudo(en[key]) : (TABLES[current][key] ?? en[key] ?? (key as string));
  return raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export const STRING_TABLES = TABLES;
