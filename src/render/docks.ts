import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { clamp } from '../sim/math.ts';
import { cleats, ends, fenderOf, halfOf, lie, type Tie } from '../sim/mooring.ts';
import { DECK, type Berth, type Port } from '../sim/ports.ts';
import type { Env } from '../sim/weather.ts';
import type { Dock } from '../game/dock.ts';
import { glowMaterial } from './assets.ts';
import { std } from './boatModel.ts';
import { V } from './boatParts.ts';
import { BOARDS, STONE, skin, type Builder } from './build.ts';
import { Ropes, SATIN, rope } from './hardware.ts';
import { lamp } from './houses.ts';

/** Guest pontoons with their gangways, and cleats or bollards at every berth. `y` is the height of what the gangway leads from. */
export function drawPort(square: (x: number, z: number) => Builder, p: Port, y: number) {
  const steel = skin(0x77736a), iron = skin(0x2b2e30), hull = skin(0x7e7d77, STONE), deck = skin(0xb3a68c, BOARDS), rail = skin(0xc9cdcd), post = skin(0xe3e5e2);
  for (const s of p.stages) {
    const b = square(s.x, s.z), n = Math.max(2, Math.round(s.len / 12.5)), l = s.len / n; b.at(s.x, 0, s.z, Math.atan2(Math.sin(s.h), -Math.cos(s.h)));
    for (let i = 0; i < n; i++) { const z = (i + 0.5 - n / 2) * l; b.box(0, -0.5, z, s.w - 0.1, DECK + 0.38, l - 0.12, hull); b.box(0, DECK - 0.12, z, s.w, 0.12, l - 0.05, skin(0x6d6253, BOARDS), deck); }
    for (let i = 0; i <= n; i++) { const z = (i - n / 2) * l * 0.985; b.lathe(s.w / 2 - 0.42, -9, z, [[0.17, 0], [0.17, 11.6], [0, 11.95]], steel, 8); }
    for (let i = 0; i < n; i++) { const z = (i + 0.5 - n / 2) * l + 1.4; b.box(0, DECK, z, 0.26, 0.95, 0.26, post); lamp(b, 0, DECK + 0.95, z, 0.2); }
    for (const [ax, az, bx, bz] of s.walks) {
      const g = square(ax, az); g.at(0, 0, 0); const L = Math.hypot(bx - ax, bz - az), k = Math.max(0.2, (L - s.w / 2) / L), ex = ax + (bx - ax) * k, ez = az + (bz - az) * k, ux = (bx - ax) / L, uz = (bz - az) / L; g.beam([ax, y - 0.08, az], [ex, DECK, ez], 1.7, deck, 0.14);
      for (const q of [-0.82, 0.82]) { const X = -uz * q, Z = ux * q; g.beam([ax + X, y + 0.95, az + Z], [ex + X, DECK + 0.98, ez + Z], 0.05, rail); for (let i = 0, m = Math.ceil(L / 2.4); i <= m; i++) { const f = i / m; g.beam([ax + (ex - ax) * f + X, y + (DECK - y) * f, az + (ez - az) * f + Z], [ax + (ex - ax) * f + X, y + (DECK - y) * f + 0.96, az + (ez - az) * f + Z], 0.045, rail); } }
      for (let d = 6; d < L - 4; d += 9) for (const q of [-0.7, 0.7]) g.lathe(ax + ux * d - uz * q, -7, az + uz * d + ux * q, [[0.13, 0], [0.13, 7 + y - 0.1], [0, 7 + y - 0.08]], steel, 7);
    }
  }
  for (const q of p.berths) {
    if (q.kind !== 'quay') continue; const b = square(q.x, q.z);
    for (const [x, z] of cleats(q)) { b.at(x, q.top, z, Math.atan2(Math.sin(q.h), -Math.cos(q.h))); if (q.top > 1.3) b.lathe(0, 0, 0, [[0.17, 0], [0.14, 0.34], [0.23, 0.37], [0.23, 0.46], [0, 0.5]], iron, 8); else { b.box(0, 0, 0, 0.12, 0.09, 0.16, iron); b.box(0, 0.09, 0, 0.07, 0.05, 0.42, iron); } }
  }
}
/** Where a line is made fast above the deck of a quay. */
const eye = (b: Berth) => b.top + (b.top > 1.3 ? 0.3 : 0.11);

/** Lines and fenders of one boat. */
class Gear {
  readonly tie: Tie | null; readonly root = new THREE.Group(); private readonly ropes: Ropes; private readonly fenders: THREE.Mesh[] = []; private readonly spots: [number, number][] = [];
  constructor(b: BoatSim, tie: Tie | null, side: number) {
    this.tie = tie; const s = b.spec, L = s.hull.loa, g = fenderOf(s), big = !!s.square, r = big ? 0.075 : clamp(0.005 + L * 0.0007, 0.008, 0.019), white = rope(0xe9e4d4, L > 9 ? 1 : 0);
    const n = !side ? 0 : L < 6 ? 2 : L < 12 ? 3 : 4; for (let i = 0; i < n; i++) { const x = s.wingBeam ? L * (i ? 0.06 : -0.32) : L * (0.24 - (0.5 * i) / (n - 1)), z = s.wingBeam ? s.wingBeam / 2 : b.d.shape.half(x / L + 0.5); this.spots.push([x, (z + g * 0.46) * side]); const geo = new THREE.CapsuleGeometry(g * 0.48, g * (L < 6 ? 1.1 : 1.8), 5, 14); const m = new THREE.Mesh(geo, L > 9 ? navy : pale); m.castShadow = true; this.fenders.push(m); this.root.add(m); }
    this.ropes = new Ropes([...(tie?.lines ?? []).map((_, i) => ({ id: `l${i}`, r, f: big ? { ...SATIN, c: 0x4a4b4c } : white, n: 12 })), ...this.spots.map((_, i) => ({ id: `f${i}`, r: 0.006, f: white }))]); this.ropes.mesh.castShadow = true; this.root.add(this.ropes.mesh);
  }
  update(b: BoatSim) {
    const t = this.tie, R = b.R, sh = b.d.shape, L = b.spec.hull.loa, at = (x: number, y: number, z: number, o: THREE.Vector3) => o.set(b.x + R[0] * x + R[1] * (y - b.cg0y) + R[2] * z, b.y + R[3] * x + R[4] * (y - b.cg0y) + R[5] * z, b.z + R[6] * x + R[7] * (y - b.cg0y) + R[8] * z);
    t?.lines.forEach((l, i) => {
      const rail = sh.sheer(clamp(l.x / L + 0.5, 0, 1)) + (b.spec.square ? -1.6 : 0.04), a = at(l.x, rail, l.z, A), d = Math.hypot(l.qx - a.x, l.qz - a.z), q = t.berth;
      if (!q) { // The chain runs into the water ahead of the bow.
        const reach = Math.min(d, (b.spec.square ? 16 : 5) + l.load / (b.mass * 0.05)); this.ropes.set(`l${i}`, a, B.set(a.x + ((l.qx - a.x) / d) * reach, -1.2, a.z + ((l.qz - a.z) / d) * reach), reach * 0.03); return; }
      if (q.kind === 'buoy') B.set(l.qx, b.waterY + 0.75, l.qz); else B.set(l.qx, eye(q), l.qz);
      const slack = Math.max(0, l.rest - Math.hypot(ends(b, l)[0] - l.qx, ends(b, l)[1] - l.qz)); this.ropes.set(`l${i}`, a, B, clamp(Math.sqrt(0.375 * d * slack), 0.018 * d, Math.max(0.05, Math.min(a.y, B.y) + 0.25 * d)));
    });
    const top = t?.berth?.top ?? DECK; this.spots.forEach(([x, z], i) => { const m = this.fenders[i], sheer = sh.sheer(clamp(x / L + 0.5, 0, 1)), y = Math.min(sheer - 0.02, Math.max(0.28, Math.min(top - 0.24, sheer - 0.18))); at(x, y, z, m.position); m.quaternion.set(b.qx, b.qy, b.qz, b.qw); this.ropes.set(`f${i}`, at(x, y + 0.1, z, A), at(x, sheer + 0.05, z * 0.96, B)); });
    this.ropes.flush();
  }
  dispose() { this.root.removeFromParent(); for (const m of this.fenders) m.geometry.dispose(); this.ropes.mesh.geometry.dispose(); }
}
const A = V(0, 0, 0), B = V(0, 0, 0), pale = std({ color: 0xe8e9e6, roughness: 0.45 }), navy = std({ color: 0x1d2c49, roughness: 0.5 });

/** All that comes and goes in a harbour: lines, fenders, mooring buoys and the marks on free berths. */
export class Docks {
  readonly root = new THREE.Group(); private readonly gear = new Map<string, Gear>(); private readonly buoys: THREE.Group[] = []; private readonly marks: THREE.InstancedMesh; private readonly beam: THREE.Mesh; private shown = 0;
  private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion(); private readonly s = V(1, 1, 1); private readonly p = V(0, 0, 0); private readonly c = new THREE.Color();
  constructor() {
    this.marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), glowMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, fog: false }), 104); this.marks.frustumCulled = false; this.marks.renderOrder = 14;
    const g = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0), fade = new Float32Array(g.attributes.position.count * 4); for (let i = 0; i < g.attributes.position.count; i++) fade.set([1, 1, 1, g.attributes.position.getY(i) > 0.5 ? 0 : 1], i * 4); g.setAttribute('color', new THREE.BufferAttribute(fade, 4));
    this.beam = new THREE.Mesh(g, glowMaterial({ color: 0xff3fae, vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, fog: false })); this.beam.renderOrder = 14;
    const yellow = std({ color: 0xe8b51a, roughness: 0.42 }), steel = std({ color: 0x55595b, roughness: 0.5, metalness: 0.6 }), can = new THREE.CylinderGeometry(0.62, 0.72, 0.9, 20), ring = new THREE.TorusGeometry(0.16, 0.035, 8, 18);
    for (let i = 0; i < 3; i++) { const o = new THREE.Group(), a = new THREE.Mesh(can, yellow), r = new THREE.Mesh(ring, steel); a.position.y = 0.18; r.position.y = 0.76; a.castShadow = true; o.add(a, r); o.visible = false; this.buoys.push(o); this.root.add(o); }
    this.root.add(this.marks, this.beam);
  }
  update(d: Dock, boats: Iterable<BoatSim>, player: BoatSim, env: Env, t: number, cam: THREE.Vector3) {
    const live = new Set<string>();
    for (const b of boats) {
      const tie = d.ties.get(b.id) ?? null, near = Math.hypot(b.x - cam.x, b.z - cam.z) < 260; let side = tie?.side ?? 0; if (!near) continue;
      // Fenders are hung out as soon as the berth is close.
      if (!tie && b === player && d.close) side = lie(d.close, b).side; if (!tie && !side) continue;
      let g = this.gear.get(b.id); if (g && (g.tie !== tie || !tie && this.shown !== side)) { g.dispose(); this.gear.delete(b.id); g = undefined; } if (!g) { this.gear.set(b.id, (g = new Gear(b, tie, side))); this.root.add(g.root); if (b === player) this.shown = side; } g.update(b); live.add(b.id);
    }
    for (const [id, g] of this.gear) if (!live.has(id)) { g.dispose(); this.gear.delete(id); }
    const sea = (x: number, z: number) => env.waves.height(x, z, env.map.shelterAt(x, z), 1.5), yellow = d.near?.berths.filter((q) => q.kind === 'buoy') ?? []; this.buoys.forEach((o, i) => { const q = yellow[i]; o.visible = !!q; if (q) { o.position.set(q.x, sea(q.x, q.z), q.z); o.rotation.set(Math.sin(t * 1.1 + i) * 0.07, 0, Math.cos(t * 0.9 + i * 2) * 0.07); } });
    // Corners of the free places on the water, in the colour of everything that shows the way; the one a line would reach is filled in.
    let n = 0, best: Berth | null = null, least = 1e9; const w = clamp(cam.y * 0.03, 0.16, 0.5), S = player.spec;
    const put = (x: number, z: number, l: number, wide: number, h: number, on: boolean) => { if (n >= 104) return; this.q.setFromAxisAngle(UP, -h); this.m.compose(this.p.set(x, sea(x, z) + 0.12, z), this.q, this.s.set(wide, 1, l)); this.marks.setMatrixAt(n, this.m); this.marks.setColorAt(n++, this.c.setHex(on ? 0xff8fd0 : 0xe02a9a)); };
    if (!d.tie) for (const q of d.free) {
      const away = Math.hypot(q.x - player.x, q.z - player.z); if (away > 260) continue; if (away < least) { least = away; best = q; }
      if (q.kind === 'buoy') { for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; put(q.x + Math.cos(a) * 3, q.z + Math.sin(a) * 3, 1.5, w, a, q.id === d.offer); } continue; }
      const L = Math.min(q.len - 0.6, S.hull.loa + 3), W = halfOf(S) * 2 + 1.4, fx = Math.sin(q.h), fz = -Math.cos(q.h), k = Math.min(2.2, L * 0.2), e = Math.min(1.6, W * 0.35), on = q.id === d.offer, c = (a: number, o: number, l: number, wide: number) => put(q.x + fx * a + q.nx * o, q.z + fz * a + q.nz * o, l, wide, q.h, on);
      for (const a of [1, -1]) for (const o of [0.35, W]) { c(a * (L / 2 - k / 2), o, k, w); c(a * (L / 2 - w / 2), o === W ? W - e / 2 : 0.35 + e / 2, w, e); }
      if (on) c(0, W / 2 + 0.2, L * (0.5 + 0.04 * Math.sin(t * 3)), 0.12);
    }
    this.marks.count = n; this.marks.visible = n > 0; this.marks.instanceMatrix.needsUpdate = true; if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
    this.beam.visible = !!best && least > 25; if (best) { const k = clamp(Math.hypot(best.x - cam.x, best.z - cam.z) / 90, 0.8, 4), o = best.kind === 'buoy' ? 0 : halfOf(S) + 0.5; this.beam.scale.set(0.35 * k, 6 + 4 * k, 0.35 * k); this.beam.position.set(best.x + best.nx * o, 0, best.z + best.nz * o); }
  }
  clear() { for (const g of this.gear.values()) g.dispose(); this.gear.clear(); }
}
const UP = V(0, 1, 0);
