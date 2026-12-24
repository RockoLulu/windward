import { parseAst } from 'rolldown/parseAst';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Every English text that goes through `t(...)` or `txt(...)` in src, with the files it stands in. */
export function collect(root = 'src'): { keys: Map<string, string[]>; dynamic: string[] } {
  const keys = new Map<string, string[]>(), dynamic: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.ts') && !/\/(de|lang)\.ts$/.test(p)) scan(p); } };
  const scan = (file: string) => {
    const code = readFileSync(file, 'utf8'); if (!/lang\.ts'/.test(code)) return;
    const body = parseAst(code, { lang: 'ts' }).body as any[], names = new Set<string>();
    for (const n of body) if (n.type === 'ImportDeclaration' && /\/lang\.ts$/.test(n.source.value)) for (const s of n.specifiers) if (['t', 'txt', 'L'].includes(s.imported?.name)) names.add(s.local.name);
    const visit = (n: any) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(visit); return; }
      if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && names.has(n.callee.name)) {
        const a = n.arguments[0], line = code.slice(0, n.start).split('\n').length;
        const text = a?.type === 'Literal' && typeof a.value === 'string' ? a.value : a?.type === 'TemplateLiteral' && !a.expressions.length ? a.quasis[0].value.cooked : null;
        if (text === null) dynamic.push(`${file}:${line}`); else keys.set(text, [...(keys.get(text) ?? []), `${file}:${line}`]);
      }
      for (const k of Object.keys(n)) if (k !== 'type' && k !== 'start' && k !== 'end') visit(n[k]);
    };
    visit(body);
  };
  walk(root); return { keys, dynamic };
}
/** `{name}` and `{n#one|many}` as the names they take. */
export const holes = (s: string) => [...s.matchAll(/\{(\w+)(?:#[^|}]*\|[^}]*)?\}/g)].map((m) => m[0].replace(/#.*\}/, '#}')).sort();
