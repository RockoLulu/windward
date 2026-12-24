/** Names of strangers: plain text of a sensible length, without the crudest insults and without advertising. */

/** Never part of a decent name, wherever they stand in it. */
const ANYWHERE = ['fuck', 'nigger', 'nigga', 'faggot', 'cocksuck', 'dickhead', 'asshole', 'arsehole', 'bastard', 'whore', 'bitch', 'pussy', 'penis', 'vagina', 'blowjob', 'wichser', 'wixer', 'hurens', 'arschloch', 'arschgeig', 'arschfick', 'fotze', 'schlampe', 'missgeburt', 'schwuchtel', 'spasti', 'kanake', 'scheiss', 'hitler', 'heilhit', 'siegheil', 'waffenss', 'kkk', 'rapist', 'retard', 'porno', 'judensau', 'holocaust', 'motherf'];
/** Only as a word of their own: Cassandra, Ignazio, Marsch and Hancock are welcome. */
const WORDS = ['ass', 'arse', 'arsch', 'cock', 'cum', 'cunt', 'slut', 'shit', 'tits', 'fag', 'rape', 'sex', 'sexy', 'porn', 'hure', 'nutte', 'sau', 'drecksau', 'ficken', 'fick', 'ficker', 'mongo', 'spast', 'schwanz', 'pimmel', 'titten', 'pedo', 'paedo', 'anal', 'wank', 'wanker', 'twat', 'prick', 'juden', 'nazi', 'nazis', 'neger', 'kike', 'spic', 'chink', 'admin', 'windward'];
const LINK = /https?|www\b|:\/\/|\bt\.me\b|discord|telegram|onlyfans|[a-z0-9-]\s*(?:\.|\(dot\)|\bpunkt\b|\bdot\b)\s*(?:com|net|org|de|ru|io|gg|tv|me|xyz|info|shop|site|link|ly|co|app|dev|biz|to|cc|at|ch|eu|uk|fr|nl|cn)\b/i;
const LOOKS: Record<string, string> = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't', '+': 't', '8': 'b', '€': 'e', 'ß': 'ss', 'æ': 'ae', 'ø': 'o', 'ł': 'l', 'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'х': 'x', 'у': 'y', 'і': 'i' };
/** Letters as somebody reads them: accents, digits for letters and Cyrillic lookalikes undone. */
const plain = (s: string) => [...s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')].map((c) => LOOKS[c] ?? c).join('');
const once = (s: string) => s.replace(/(.)\1+/g, '$1');

export function decent(name: string): boolean {
  if (LINK.test(name) || /\d{6,}/.test(name)) return false;
  const p = plain(name), tight = p.replace(/[^a-z]/g, ''), words = p.split(/[^a-z]+/).filter(Boolean), short = /(.)\1\1/.test(tight) ? once(tight) : '';
  if (ANYWHERE.some((w) => tight.includes(w) || short.includes(once(w)))) return false;
  // Single letters set apart are read together: "f i c k".
  if (words.length > 2 && words.every((w) => w.length === 1)) words.push(tight);
  return !words.some((w) => WORDS.includes(w) || (/(.)\1\1/.test(w) && WORDS.some((q) => once(q) === once(w))));
}
/** What is shown for a stranger: at most 16 letters, no control or direction characters, no stacks of accents. */
export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return 'Sailor';
  const s = [...v.slice(0, 200).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/(\p{M})\p{M}+/gu, '$1').replace(/[<>&"`\\{}[\]]/g, '').replace(/\s+/gu, ' ').trim()].slice(0, 16).join('').trim();
  return /[\p{L}\p{N}]/u.test(s) && decent(s) ? s : 'Sailor';
}
