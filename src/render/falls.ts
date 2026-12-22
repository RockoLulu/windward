import * as THREE from 'three';
import type { Grid } from '../sim/landform.ts';
import { terrainHeight } from '../sim/world.ts';
import { hazed, type Atmosphere } from './sky.ts';

/** Waterfalls: where a stream of some size leaves its hanging valley, follow it down the wall to the fjord. */
export class Falls {
  readonly root = new THREE.Group(); private readonly u = { uFall: { value: 0 } };
  constructor(g: Grid, atm: Atmosphere) {
    const { n, h, flow, cell } = g, best: { i: number; score: number; path: [number, number, number][] }[] = [];
    const down = (i: number) => { let r = i, m = 0; for (const o of [-1, 1, -n, n]) { const d = h[i] - h[i + o]; if (d > m) { m = d; r = i + o; } } for (const o of [-n - 1, -n + 1, n - 1, n + 1]) { const d = (h[i] - h[i + o]) * 0.707; if (d > m) { m = d; r = i + o; } } return r; };
    // Streams that reach the water steeply; walk up them to the lip.
    for (let j = 4; j < n - 4; j++) for (let k = 4; k < n - 4; k++) {
      const i = j * n + k; if (flow[i] < 330 || flow[i] > 1800 || h[i] < 160 || h[i] > 620) continue; let p = i, len = 0; const path: [number, number, number][] = [];
      while (h[p] > 0 && len < 60) { const x = g.pos(p % n), z = g.pos((p / n) | 0); path.push([x, h[p], z]); const q = down(p); if (q === p) break; p = q; len++; }
      if (h[p] > 0) continue; const drop = h[i], run = path.length * cell; if (drop / run < 0.75) continue;
      best.push({ i, score: drop * Math.sqrt(flow[i]) * Math.min(1.6, drop / run), path });
    }
    best.sort((a, b) => b.score - a.score); const taken: [number, number][] = [], pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const b of best) {
      const end = b.path[b.path.length - 1], top = b.path[0]; if (taken.length > 16) break; if (Math.abs(end[0]) > 5600 || Math.abs(end[2]) > 5600 || taken.some(([x, z]) => Math.hypot(x - end[0], z - end[2]) < 520 || Math.hypot(x - top[0], z - top[2]) < 420)) continue; taken.push([end[0], end[2]]);
      const c = new THREE.CatmullRomCurve3(b.path.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal'), m = Math.min(160, Math.ceil(c.getLength() / 7)), pts = c.getSpacedPoints(m), w0 = (taken.length < 5 ? 1.9 : 1) * (4.5 + Math.sqrt(b.i % 7) + Math.min(6, Math.sqrt(top[1]) * 0.15)); let s = 0;
      for (let q = 0; q <= m; q++) {
        const p = pts[q], a = pts[Math.max(0, q - 1)], e = pts[Math.min(m, q + 1)], tx = e.x - a.x, tz = e.z - a.z, l = Math.hypot(tx, tz) || 1, w = w0 * (0.65 + 0.8 * (q / m)); if (q) s += p.distanceTo(pts[q - 1]);
        // Out from the wall far enough that ledges do not swallow it.
        for (const side of [-1, 0, 1]) { const x = p.x - (tz / l) * side * w, z = p.z + (tx / l) * side * w; pos.push(x + (tx / l) * 1.5, Math.max(terrainHeight(x, z), terrainHeight(x + (tx / l) * 4, z + (tz / l) * 4)) + (side ? 0.7 : 2.4), z + (tz / l) * 1.5); uv.push(side * 0.5 + 0.5, s); }
        if (q) { const k = pos.length / 3 - 6; for (const o of [0, 1]) idx.push(k + o, k + o + 3, k + o + 1, k + o + 1, k + o + 3, k + o + 4); }
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.6, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 }), u = this.u;
    m.onBeforeCompile = (q) => {
      Object.assign(q.uniforms, u); q.vertexShader = 'varying vec2 vF;\n' + q.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvF = uv;')
        // Nearer by a little without moving on the screen, so that the coarser wall of a distant tile does not swallow it.
        .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 p = mvPosition; p.xyz *= 1.0 - min(0.04, 45.0 / max(1.0, length(p.xyz))); gl_Position = projectionMatrix * p; }');
      q.fragmentShader = `varying vec2 vF; uniform float uFall; float fh(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); } float fn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), f.x), f.y); }\n` + q.fragmentShader.replace('#include <map_fragment>', `
        { float s = vF.y - uFall * 11.0, x = vF.x, wob = (fn(vec2(vF.y * 0.05, 3.0)) - 0.5) * 0.3, e = abs(x - 0.5 + wob * (1.0 - abs(x - 0.5) * 2.0)) * 2.0;
          float st = fn(vec2(x * 9.0, s * 0.10)) * 0.6 + fn(vec2(x * 23.0, s * 0.22)) * 0.4, k = smoothstep(1.0, 0.35, e + (st - 0.5) * 0.9); diffuseColor.a = k * mix(0.55, 1.0, smoothstep(0.3, 0.6, st)); diffuseColor.rgb *= 0.82 + 0.25 * st; }`);
    };
    const mesh = new THREE.Mesh(geo, hazed(m, atm)); mesh.renderOrder = 2; this.root.add(mesh); if (import.meta.env.DEV) console.debug('waterfalls', taken.length, JSON.stringify(taken));
  }
  update(t: number) { this.u.uFall.value = t; }
}
