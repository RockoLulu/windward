import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import type { Aircraft } from '../sim/wings.ts';
import { PLANE } from '../sim/seaplaneShape.ts';
import { GLIDER } from '../sim/gliderShape.ts';
import { RACER } from '../sim/racerShape.ts';
import { WHEELS } from '../sim/boats.ts';
import { clamp, lerp, smooth, wrap } from '../sim/math.ts';
import { terrainHeight } from '../sim/world.ts';

/** What the player's finger asks for. */
export interface Gaze { yaw: number; tilt: number; zoom: number }
/**
 * Where to look at an aircraft from. Outside, the camera follows where she flies and not where she points for the moment:
 * it leans into a turn a little and climbs with her, both late and gently. Inside, it is part of her.
 */
export class AirCam {
  private az = 0; private climb = 0; private lean = 0; private over = 0; private readonly up = new THREE.Vector3(); private readonly d = new THREE.Vector3();
  /** Behind her. Fills eye and target, returns the roll of the picture. */
  chase(b: BoatSim, g: Gaze, wy: number, dt: number, snap: boolean, portrait: number, e: THREE.Vector3, l: THREE.Vector3): number {
    const E = b.engine as Aircraft, wide = WHEELS(b.spec.id), v = Math.hypot(b.vx, b.vz), air = E.aloft, way = b.heading + wrap(Math.atan2(b.vx, -b.vz) - b.heading) * smooth(16, 26, v) * air, k = (r: number) => (snap ? 1 : 1 - Math.exp(-dt * r));
    this.az += wrap(way - this.az) * k(lerp(1.5, 2.4, air)); this.climb += (clamp(Math.atan2(b.vy, Math.max(20, v)), -0.6, 0.5) * air - this.climb) * k(1.3); this.lean += (Math.atan2(-b.R[5], Math.max(0.2, b.R[4])) * 0.24 * air - this.lean) * k(1.8);
    const a = this.az - g.yaw, fx = Math.sin(a), fz = -Math.cos(a), r = (wide ? (portrait > 1 ? 20.5 : 18) : 16 + 2.5 * smooth(30, 60, v) * air - (b.spec.id === 'racer' ? 3 - 2.5 * smooth(90, 200, v) : 0)) * g.zoom * lerp(1, portrait, 1.25), p = clamp(0.17 + g.tilt - this.climb * 0.8, air > 0.5 ? -1.2 : 0.02, 1.35), c = Math.cos(p), y = lerp(wy * 0.6 + 1.5, b.y + 0.6, Math.max(air, smooth(0.6, 2, b.y - b.cg0y - wy)));
    e.set(b.x - fx * r * c, y + 0.6 + r * Math.sin(p), b.z - fz * r * c);
    // Aim ahead of her and a little over her, so that the way she goes has the larger part of the picture.
    const ahead = 9 * c; l.set(b.x + fx * ahead, y + 1.1 * portrait - ahead * Math.tan(clamp(p - 0.1, -1.2, 1.2)) * 0.55, b.z + fz * ahead);
    // Ground between her and the camera: go up until the line is clear.
    if (air > 0 || wide) { let need = 0; for (const t of [1, 0.75, 0.5, 0.25]) { const x = lerp(b.x, e.x, t), z = lerp(b.z, e.z, t), h = terrainHeight(x, z) + 2.5 - lerp(b.y, e.y, t); if (h > 0) need = Math.max(need, h / Math.max(0.4, t)); } this.over += (need - this.over) * (need > this.over ? k(6) : k(1.2)); e.y += this.over; } else this.over = 0;
    return -this.lean * Math.cos(g.yaw);
  }
  /** From the pilot's eyes at `o`, in her own axes: the picture is fastened to her, only the finger turns the head. */
  cockpit(b: BoatSim, g: Gaze, o: THREE.Vector3, tall: boolean, e: THREE.Vector3, l: THREE.Vector3, up: THREE.Vector3) {
    const R = b.R, y = o.y - b.cg0y, p = clamp((tall ? -0.12 : -0.15) - g.tilt, -1.2, 1.3), a = -g.yaw, d = this.d.set(Math.cos(a) * Math.cos(p), Math.sin(p), Math.sin(a) * Math.cos(p));
    // The head leans forward over the panel or out to the window with the look.
    const x = o.x - (tall ? 0.1 : 0) - 0.05 * (1 - Math.cos(a)), z = o.z + 0.06 * Math.sin(a); this.up.set(0, 1, 0);
    e.set(b.x + R[0] * x + R[1] * y + R[2] * z, b.y + R[3] * x + R[4] * y + R[5] * z, b.z + R[6] * x + R[7] * y + R[8] * z); l.set(e.x + (R[0] * d.x + R[1] * d.y + R[2] * d.z) * 20, e.y + (R[3] * d.x + R[4] * d.y + R[5] * d.z) * 20, e.z + (R[6] * d.x + R[7] * d.y + R[8] * d.z) * 20); up.set(R[1], R[4], R[7]);
  }
  /** Where the eyes are until the pilot sits there. */
  static eye(b: BoatSim, o: THREE.Vector3) { const q = WHEELS(b.spec.id) ? GLIDER.eye : b.spec.id === 'racer' ? RACER.eye : PLANE.eye; return o.set(q.x, q.y, q.z); }
}
