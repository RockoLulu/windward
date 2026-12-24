/**
 * Boils map extracts of the Schlei down to src/sim/schlei-data.ts.
 * node tools/bake/schlei.ts <folder with the Overpass answers as *.json, asked with "out tags geom" or "out body geom">
 * Map data © OpenStreetMap contributors, ODbL. So is the file this writes. Names in it are treated as plain text only.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

type P = [x: number, z: number]; interface El { type: string; id: number; lat?: number; lon?: number; tags?: Record<string, string>; geometry?: ({ lat: number; lon: number } | null)[]; members?: { role: string; ref: number; geometry?: ({ lat: number; lon: number } | null)[] }[] }
const dir = process.argv[2], all = new Map<string, El>();
for (const f of readdirSync(dir)) if (f.endsWith('.json')) for (const e of (JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as { elements: El[] }).elements) { const k = e.type + e.id, o = all.get(k); if (!o || (!o.members && !o.geometry)) all.set(k, e); }
const els = [...all.values()], HX = 19200, HZ = 12800, LAT = 54.585, LON = 9.8275;
/** Metres east and south of the middle of the chart. */
const xz = (p: { lat: number; lon: number }): P => [(p.lon - LON) * 64533, -(p.lat - LAT) * 111330];
const line = (g?: ({ lat: number; lon: number } | null)[]): P[] => (g ?? []).filter((p) => !!p).map((p) => xz(p!));
const middle = (l: P[]): P => { const x = l.map((p) => p[0]), z = l.map((p) => p[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...z) + Math.max(...z)) / 2]; };
const area = (l: P[]) => { let a = 0; for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
const inside = (p: P, m = 0) => Math.abs(p[0]) < HX - m && Math.abs(p[1]) < HZ - m;
/** Leave out points that lie within `e` metres of the line between their neighbours. */
function thin(l: P[], e: number): P[] {
  if (l.length < 3) return l; const keep = new Uint8Array(l.length); keep[0] = keep[l.length - 1] = 1; const todo = [[0, l.length - 1]]; const same = Math.hypot(l[0][0] - l.at(-1)![0], l[0][1] - l.at(-1)![1]) < 1; if (same) { const h = l.length >> 1; keep[h] = 1; todo[0] = [0, h]; todo.push([h, l.length - 1]); }
  while (todo.length) { const [a, b] = todo.pop()!, [ax, az] = l[a], ex = l[b][0] - ax, ez = l[b][1] - az, L = Math.hypot(ex, ez) || 1; let best = e, k = -1; for (let i = a + 1; i < b; i++) { const d = Math.abs((l[i][0] - ax) * ez - (l[i][1] - az) * ex) / L; if (d > best) { best = d; k = i; } } if (k > 0) { keep[k] = 1; todo.push([a, k], [k, b]); } }
  return l.filter((_, i) => keep[i]);
}
/** Join ways end to end into rings or chains. */
function join(ways: P[][]): P[][] {
  const left = ways.filter((w) => w.length > 1).map((w) => w.slice()), out: P[][] = [], near = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;
  while (left.length) { let c = left.pop()!; for (let hit = true; hit; ) { hit = false; for (let i = 0; i < left.length; i++) { const w = left[i], e = c.at(-1)!, s = c[0]; if (near(e, w[0])) c = c.concat(w.slice(1)); else if (near(e, w.at(-1)!)) c = c.concat(w.slice(0, -1).reverse()); else if (near(s, w.at(-1)!)) c = w.slice(0, -1).concat(c); else if (near(s, w[0])) c = w.slice(1).reverse().concat(c); else continue; left.splice(i, 1); hit = true; break; } } out.push(c); }
  return out;
}

// --- water: the open sea, the Schlei with its islands, the noors and ponds level with it
const by = (id: number) => all.get('relation' + id) ?? all.get('way' + id)!;
const coast = join(els.filter((e) => e.tags?.natural === 'coastline').map((e) => line(e.geometry))).sort((a, b) => b.length - a.length)[0]; if (coast[0][1] < coast.at(-1)![1]) coast.reverse();
// From the south end of the coast north, then back along a line far out at sea.
const sea: P[] = [...coast, [coast.at(-1)![0], -60000], [90000, -60000], [90000, 60000], [coast[0][0], 60000]];
const schlei = by(2340930).members!, rings = { sea: thin(sea, 2), water: [] as P[][], islands: [] as P[][] };
rings.water.push(...join(schlei.filter((m) => m.role === 'outer').map((m) => line(m.geometry))).map((r) => thin(r, 1.5))); rings.islands.push(...join(schlei.filter((m) => m.role === 'inner').map((m) => line(m.geometry))).filter((r) => area(r) > 900).map((r) => thin(r, 1.5)));
for (const id of [1329573, 2340932, 9849407]) for (const m of by(id).members!) if (m.role === 'outer') rings.water.push(thin(line(m.geometry), 2)); else rings.islands.push(thin(line(m.geometry), 2));
for (const e of els) { const l = line(e.geometry); if (e.type !== 'way' || e.tags?.natural !== 'water' || area(l) < 4000) continue; const n = e.tags.name ?? ''; if (/^(Haddebyer Noor|Wormshöfter Noor|Lindauer Noor|Schwansener See|Selker Noor|Holmer Noor|Grödersbyer Noor|Aassee|Hemmelmarker See)$/.test(n) || e.id === 220510493) rings.water.push(thin(l, 2)); else if (area(l) > 25000 && inside(middle(l))) console.log(e.id, 'left out', n.replace(/[^\p{L} ]/gu, ''), middle(l).map(Math.round), Math.round(area(l) / 1e4), 'ha'); }

// --- how far everything is from navigable water
const shore = [...coast, ...rings.water.flat()].filter((p) => inside(p, -2000)), cells = new Map<string, P[]>(); for (const p of shore) { const k = `${Math.floor(p[0] / 1000)},${Math.floor(p[1] / 1000)}`; cells.has(k) ? cells.get(k)!.push(p) : cells.set(k, [p]); }
const toShore = (p: P) => { let d = 1e9; const a = Math.floor(p[0] / 1000), b = Math.floor(p[1] / 1000); for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (const q of cells.get(`${a + i},${b + j}`) ?? []) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1])); return d; };
/** Polygons of a kind of ground, coarser the further inland they lie. */
const ground = (test: (t: Record<string, string>) => boolean, reach: number, least: number) => { const out: P[][] = []; for (const e of els) { if (!e.tags || !test(e.tags)) continue; const outer = e.members ? join(e.members.filter((m) => m.role === 'outer').map((m) => line(m.geometry))) : [line(e.geometry)]; for (const l of outer) { if (l.length < 4 || area(l) < least || !l.some((p) => inside(p))) continue; const d = Math.min(...l.filter((_, i) => i % 3 === 0).map(toShore)); if (d > reach) continue; const r = thin(l, d < 400 ? 5 : 11); if (r.length > 3) out.push(r); } } return out; };
const woods = ground((t) => t.landuse === 'forest' || t.natural === 'wood', 2600, 4000), towns = ground((t) => /^(residential|commercial|retail|industrial)$/.test(t.landuse ?? ''), 2600, 2500), marsh = ground((t) => t.natural === 'wetland', 700, 1200), sand = ground((t) => t.natural === 'beach', 400, 300);
const cliffs = els.filter((e) => e.type === 'way' && e.tags?.natural === 'cliff').map((e) => thin(line(e.geometry), 5)).filter((l) => l.some((p) => inside(p)) && toShore(middle(l)) < 500);
const farms = ground((t) => t.landuse === 'farmyard', 2200, 1500).map(middle);
// Hamlets and single farms stand where the map has no farmyard.
for (const e of els) if (e.type === 'node' && /^(hamlet|isolated_dwelling|farm)$/.test(e.tags?.place ?? '')) { const p = xz(e as { lat: number; lon: number }); if (inside(p) && toShore(p) < 2200 && farms.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 220)) farms.push(p); }

// --- what stands in the water
const piers: { l: P[]; kind: number }[] = []; for (const e of els) { const m = e.tags?.man_made; if (e.type !== 'way' || !/^(pier|breakwater|groyne)$/.test(m ?? '')) continue; const l = line(e.geometry); if (l.length < 2 || !inside(middle(l), 60) || toShore(middle(l)) > 900) continue; const shut = Math.hypot(l[0][0] - l.at(-1)![0], l[0][1] - l.at(-1)![1]) < 1; piers.push({ l: thin(l, 1), kind: (m === 'pier' ? 0 : m === 'breakwater' ? 1 : 2) + (shut && l.length > 3 ? 4 : 0) }); }
interface Mark { x: number; z: number; kind: string; name: string; light: string }
const marks: Mark[] = []; for (const e of els) {
  const t = e.tags ?? {}, k = t['seamark:type'] ?? ''; if (e.type !== 'node' || !/^(buoy|beacon)_(lateral|cardinal|safe_water|isolated_danger|special_purpose)$/.test(k)) continue; const p = xz(e as { lat: number; lon: number }); if (!inside(p, 100)) continue;
  const c = t[`seamark:${k}:category`] ?? '', col = t[`seamark:${k}:colour`] ?? '', kind = /lateral/.test(k) ? (/red/.test(col.split(';')[0]) ? 'red' : 'green') : /cardinal/.test(k) ? c : /safe/.test(k) ? 'safe' : /isolated/.test(k) ? 'danger' : 'special'; if (!kind || (kind === 'special' && toShore(p) > 5000)) continue;
  const n = (t['seamark:name'] ?? '').split('/')[0].match(/^[A-Z]?[a-z]? ?\d{1,3}$/)?.[0] ?? '', L = t['seamark:light:character'] ? `${t['seamark:light:character']} ${t['seamark:light:period'] ?? 0}`.replace(/[^\w. ]/g, '') : ''; marks.push({ x: p[0], z: p[1], kind: (k.startsWith('beacon') ? '|' : '') + kind, name: n, light: L });
}
const fair = (id: number) => line(by(id).geometry), way = [...fair(1205243479), ...fair(1205243476).reverse().slice(1)];

// --- streets become rows of houses near the water
interface House { x: number; z: number; a: number }
const houses: House[] = []; { const taken = new Map<string, P[]>(), key = (x: number, z: number) => `${Math.floor(x / 20)},${Math.floor(z / 20)}`, clear = (x: number, z: number, r: number) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const q of taken.get(key(x + i * 20, z + j * 20)) ?? []) if (Math.hypot(q[0] - x, q[1] - z) < r) return false; return true; }, take = (x: number, z: number) => { const k = key(x, z); taken.has(k) ? taken.get(k)!.push([x, z]) : taken.set(k, [[x, z]]); };
  const roads = els.filter((e) => e.type === 'way' && /^(residential|living_street|pedestrian|unclassified|secondary|tertiary)$/.test(e.tags?.highway ?? '')).map((e) => line(e.geometry)).filter((l) => l.length > 1 && inside(l[0]));
  for (const l of roads) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s < L; s += 4) take(a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L); }
  const built = new Uint8Array((HX * 2 * HZ * 2) / 625), W = (HX * 2) / 25; for (const t of towns) fill(t, (x, z) => { const i = Math.floor((x + HX) / 25), j = Math.floor((z + HZ) / 25); if (i >= 0 && j >= 0 && i < W && j < (HZ * 2) / 25) built[j * W + i] = 1; }, 25); const inTown = (x: number, z: number) => built[Math.floor((z + HZ) / 25) * W + Math.floor((x + HX) / 25)] === 1;
  for (const l of roads) { let run = 9; for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; for (; run < L; run += 21) for (const s of [-1, 1]) { const x = a[0] + ux * run - uz * s * 13, z = a[1] + uz * run + ux * s * 13; if (!inside([x, z], 50) || !inTown(x, z) || toShore([x, z]) > 850 || !clear(x, z, 10.5)) continue; houses.push({ x, z, a: Math.atan2(ux, -uz) }); take(x, z); } run -= L; } }
}
/** Scanline fill, for the masks of the bake only. */
function fill(l: P[], put: (x: number, z: number) => void, S: number) { const z0 = Math.min(...l.map((p) => p[1])), z1 = Math.max(...l.map((p) => p[1])); for (let j = Math.floor((z0 + HZ) / S); j <= (z1 + HZ) / S; j++) { const z = (j + 0.5) * S - HZ, cut: number[] = []; for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length]; if (a[1] > z !== b[1] > z) cut.push(a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0])); } cut.sort((a, b) => a - b); for (let k = 0; k + 1 < cut.length; k += 2) for (let x = (Math.floor((cut[k] + HX) / S) + 0.5) * S - HX; x < cut[k + 1]; x += S) put(x, z); } }

// --- turned boxes around the footprints of what people know the place by
const box = (id: number): number[] => {
  const e = by(id), l = e.members ? join(e.members.filter((m) => m.role === 'outer').map((m) => line(m.geometry))).sort((a, b) => area(b) - area(a))[0] : line(e.geometry); let best = [0, 0, 1e9, 0, 0];
  for (let d = 0; d < 180; d++) { const a = (d * Math.PI) / 180, ux = Math.sin(a), uz = -Math.cos(a); let p0 = 1e9, p1 = -1e9, q0 = 1e9, q1 = -1e9; for (const [x, z] of l) { const p = x * ux + z * uz, q = -x * uz + z * ux; p0 = Math.min(p0, p); p1 = Math.max(p1, p); q0 = Math.min(q0, q); q1 = Math.max(q1, q); } const A = (p1 - p0) * (q1 - q0); if (A < best[2] - 0.5) { const p = (p0 + p1) / 2, q = (q0 + q1) / 2; best = [p * ux - q * uz, p * uz + q * ux, A, d, 0]; best[4] = p1 - p0; best.push(q1 - q0); if (best.length > 6) best.splice(5, best.length - 6); } }
  let [x, z, , d, L, B] = best; if (B > L) { [L, B] = [B, L]; d = (d + 90) % 180; } return [x, z, d, L, B].map((v) => Math.round(v * 10) / 10);
};
const NAMED: Record<string, number> = { gottorf: 413350111, nydam: 72439888, globus: 111718313, wikingturm: 60840325, michaelis: 222493793, haddeby: 87290214, nicolaiKappeln: 160575779, amanda: 251795383, schifferkirche: 87816185, sieseby: 103787081, maasholm: 119803941, leuchtturm: 635453477, bienebek: 154877188, stubbe: 160575783, karby: 155327296, borenKirche: 87574676, brodersby: 153958007, ulsnis: 230384760, moeven: 5897908, karlsburg: 371757019, schoenhagen: 111547924, wasserturm: 264448092, holmKapelle: 220363003, anna: 226844566, lindauMuehle: 247067534, nicola: 217780619, grumby: 262749962, silo: 301449611, pamir: 36932759, passat: 345766602, lindaunisSued: 642507651, lindaunisNord: 1190277850, lindaunisTurm: 1431722789, kappelnBruecke1: 33858567, kappelnBruecke2: 33858687 };
const blocks = els.filter((e) => e.type === 'way' && Number(e.tags?.['building:levels']) >= 8 && e.tags?.building !== 'dormitory' && inside(middle(line(e.geometry)), 100) && ![60840325, 36932759, 345766602].includes(e.id)).map((e) => [...box(e.id), Number(e.tags!['building:levels'])]);
const turbines = els.filter((e) => e.type === 'node' && e.tags?.['generator:source'] === 'wind').map((e) => xz(e as { lat: number; lon: number })).filter((p) => inside(p, 200) && toShore(p) < 6000).map((p) => p.map(Math.round));
const ferry = (id: number) => { const l = fair(id); return [l[0], l.at(-1)!].flat().map((v) => Math.round(v * 10) / 10); };

// --- pack: polygons as differences in metres, seven bits a byte
const bytes: number[] = [], num = (v: number) => { let u = v < 0 ? -v * 2 - 1 : v * 2; while (u > 127) { bytes.push((u & 127) | 128); u = Math.floor(u / 128); } bytes.push(u); };
const lines = (ls: P[][], q = 1) => { num(ls.length); let px = 0, pz = 0; for (const l of ls) { num(l.length); for (const [x, z] of l) { const a = Math.round(x / q), b = Math.round(z / q); num(a - px); num(b - pz); px = a; pz = b; } } };
const at = [0], mark = () => at.push(bytes.length); lines([rings.sea]); lines(rings.water); lines(rings.islands); mark(); lines([way]); mark(); lines(woods, 2); lines(towns, 2); lines(marsh, 2); lines(sand, 2); mark(); lines(cliffs, 2); lines([farms], 2); mark(); lines(piers.map((p) => p.l)); for (const p of piers) num(p.kind); mark(); houses.sort((a, b) => Math.floor(a.x / 400) - Math.floor(b.x / 400) || a.z - b.z); lines([houses.map((h): P => [h.x, h.z])]); for (const h of houses) bytes.push(Math.round(((h.a / Math.PI) % 1 + 1) * 64) & 63); mark();
console.log('sections', at, { water: rings.water.length, islands: rings.islands.length, woods: woods.length, towns: towns.length, marsh: marsh.length, sand: sand.length, farms: farms.length, piers: piers.length, houses: houses.length, marks: marks.length, turbines: turbines.length, blocks: blocks.length, points: rings.sea.length + rings.water.flat().length });
const named = Object.entries(NAMED).map(([k, id]) => `  ${k}: [${box(id).join(', ')}],`).join('\n'), r = (v: number) => Math.round(v);
writeFileSync(new URL('../../src/sim/schlei-data.ts', import.meta.url), `// Made by tools/bake/schlei.ts, do not edit. Derived from map data © OpenStreetMap contributors (openstreetmap.org/copyright), available under the Open Database License (ODbL).
/** Metres east and south of 54.585 N 9.8275 E. Outlines, fairway, ground cover, piers and house plots, packed. */
export const PACKED = '${Buffer.from(bytes).toString('base64')}';
/** Middle, bearing of the long side, length and width of well-known buildings. */
export const PLACES: Record<string, [x: number, z: number, bearing: number, long: number, wide: number]> = {
  dom: [-16673, 7938, 86, 93, 30],
${named}
};
/** Tower blocks: the same, and floors. */
export const BLOCKS: [number, number, number, number, number, number][] = [${blocks.map((b) => `[${b.join(', ')}]`).join(', ')}];
export const TURBINES: [number, number][] = [${turbines.map((t) => `[${t.join(', ')}]`).join(', ')}];
/** Cable ferries from shore to shore: x, z, x, z. */
export const FERRIES = { arnis: [${ferry(24980628).join(', ')}], missunde: [${ferry(25000064).join(', ')}] };
/** Buoys, and beacons (|) on posts: place, kind, number, light. */
export const MARKS: [x: number, z: number, kind: string, no: string, light: string][] = [
${marks.map((m) => `  [${r(m.x)}, ${r(m.z)}, '${m.kind}', '${m.name}', '${m.light}'],`).join('\n')}
];
`); console.log('bytes', bytes.length);
