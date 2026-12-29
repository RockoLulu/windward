import type * as THREE from 'three';
import { finish, type Steps } from './steps.ts';

const C = 3;
/** Heights of everything built, in squares of three metres, worked out from the drawn meshes when somebody first asks. */
export class Tops {
  private readonly top = new Map<number, number>(); private readonly todo: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry) { this.todo.push(g); }
  at(x: number, z: number): number {
    if (this.todo.length) finish(this.raise()); return this.top.get(Math.floor(x / C) * 16384 + Math.floor(z / C)) ?? -1e9;
  }
  /** Work it out now rather than when somebody asks. */
  *raise(): Steps { while (this.todo.length) yield* this.enter(this.todo.pop()!); }
  private *enter(g: THREE.BufferGeometry): Steps {
    const p = g.attributes.position as THREE.BufferAttribute, I = g.index!, T = this.top;
    for (let i = 0; i < I.count; i += 3) {
      if (i % 12288 === 12285) yield; const a = I.getX(i), b = I.getX(i + 1), c = I.getX(i + 2), y = Math.max(p.getY(a), p.getY(b), p.getY(c)); if (y < 3) continue; const xa = p.getX(a), xb = p.getX(b), xc = p.getX(c), za = p.getZ(a), zb = p.getZ(b), zc = p.getZ(c);
      const x1 = Math.floor(Math.max(xa, xb, xc) / C), z0 = Math.floor(Math.min(za, zb, zc) / C), z1 = Math.floor(Math.max(za, zb, zc) / C);
      for (let u = Math.floor(Math.min(xa, xb, xc) / C); u <= x1; u++) for (let v = z0; v <= z1; v++) { const k = u * 16384 + v, o = T.get(k); if (o === undefined || o < y) T.set(k, y); }
    }
  }
}
