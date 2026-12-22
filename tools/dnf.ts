import { simulate } from './race.ts';
const [, , id, w, n, who, from, to] = process.argv;
const log = console.log; const out: string[] = [];
console.log = (s: string) => { const m = /(-?\d+) (ai\d)/.exec(s); if (m && m[2] === who && +m[1] >= +from && +m[1] <= +to) out.push(s); };
const r = simulate(id as never, w as never, 'national', +n, 2, +to + 70);
log(out.join('\n')); log(r);
