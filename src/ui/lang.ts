import { de } from './de.ts';

export type Lang = 'en' | 'de';
export const LANGS: [Lang, string][] = [['en', 'English'], ['de', 'Deutsch']];
type Values = Record<string, string | number>;

/** German when the browser asks for it, English otherwise. */
export const browserLang = (): Lang => { try { return /^de\b/i.test(navigator.languages?.[0] ?? navigator.language ?? '') ? 'de' : 'en'; } catch { return 'en'; } };
let cur: Lang = 'en';
const listeners: (() => void)[] = [];
export const lang = () => cur;
/** Called when the language changes; for things that were built once. */
export const onLang = (f: () => void) => { listeners.push(f); };

export function setLang(l: Lang) {
  if (l === cur) return; cur = l;
  try { document.documentElement.lang = l; } catch { /* no document */ }
  for (const f of listeners) f();
}
/** Same as `setLang` for the first time: also marks the page itself. */
export function initLang(l: Lang) { cur = l === 'en' ? 'de' : 'en'; setLang(l); }

/**
 * The English text is the key. `{name}` takes a value, `{n#one|many}` picks a form by the number `n`.
 * Whole sentences only: a word that goes into another one is looked up first and passed in as a value.
 */
export function t(text: string, v?: Values): string {
  const s = cur === 'de' ? de[text] ?? text : text;
  return v ? s.replace(/\{(\w+)(?:#([^|}]*)\|([^}]*))?\}/g, (m: string, k: string, one?: string, many?: string) => (k in v ? (one === undefined ? String(v[k]) : v[k] === 1 ? one : many!) : m)) : s;
}
/** 1st, 2nd .. or 1., 2. .. */
export const ordinal = (n: number) => (cur === 'de' ? `${n}.` : `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 || (n > 10 && n < 14) ? 0 : n % 10]}`);
/** A name inside a sentence: lower case in English, as it is, in German, where nouns keep their capital. */
export const low = (s: string) => (cur === 'en' ? s.toLowerCase() : s);
/** Decimal numbers the way the language writes them. */
export const fixed = (v: number, d = 1) => (cur === 'de' ? v.toFixed(d).replace('.', ',') : v.toFixed(d));
export const grouped = (n: number) => n.toLocaleString(cur);
/** Marks a text that is translated where it is shown, e.g. a name in a table: `t(spec.name)`. */
export const txt = (text: string) => text;
/** A text that follows the language on its own once it is in a page. */
export const L = (text: string, v?: Values) => () => t(text, v);
