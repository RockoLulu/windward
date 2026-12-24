import { expect, it } from 'vitest';
import { de } from '../src/ui/de.ts';
import { initLang, ordinal, t } from '../src/ui/lang.ts';
import { cleanProfile } from '../src/game/profile.ts';
import { collect, holes } from './texts.ts';

const { keys } = collect();

it('has a German text for every text that goes through t', () => {
  expect(keys.size).toBeGreaterThan(500);
  expect([...keys.keys()].filter((k) => !(k in de))).toEqual([]);
});
it('has no German text without an English one', () => { expect(Object.keys(de).filter((k) => !keys.has(k))).toEqual([]); });
it('keeps the inserted values the same in both languages', () => { expect(Object.entries(de).filter(([k, v]) => holes(k).join() !== holes(v).join()).map(([k]) => k)).toEqual([]); });
it('leaves English as written and fills in values and plurals', () => {
  initLang('en'); expect(t('{n} {n#race|races}', { n: 1 })).toBe('1 race'); expect(t('{n} {n#race|races}', { n: 2 })).toBe('2 races'); expect(ordinal(2)).toBe('2nd');
  initLang('de'); expect(t('Rename')).toBe('Umbenennen'); expect(t('Not in the table')).toBe('Not in the table'); expect(t('{boat}, {n} {n#place|places} free', { boat: 'Swan', n: 2 })).toBe('Swan, 2 Plätze frei'); expect(ordinal(2)).toBe('2.');
  initLang('en');
});
it('reads old profiles without a language', () => {
  expect(cleanProfile({}).settings.lang).toBeNull(); expect(cleanProfile({ settings: { lang: 'de' } }).settings.lang).toBe('de'); expect(cleanProfile({ settings: { lang: 'fr' } }).settings.lang).toBeNull();
});
