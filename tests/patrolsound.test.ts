import { expect, it } from 'vitest';
import type { Sound } from '../src/game/audio.ts';
import { PatrolSound } from '../src/game/patrolSound.ts';
import type { Patrol } from '../src/sim/coastguard.ts';

/** Takes every call and connects to everything, as far as the sound of a boat needs it. */
const node = (): unknown => new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : node()), set: () => true, apply: () => node() });

it('falls silent without a stumble when only the second boat was near enough to be heard', () => {
  let now = 0; const context = new Proxy({}, { get: (_, k) => (k === 'currentTime' ? (now += 1) : k === 'sampleRate' ? 100 : k === 'createBuffer' ? () => ({ getChannelData: () => new Float32Array(200) }) : () => node()) });
  const s = new PatrolSound({ context, out: node(), ear: { x: 0, z: 0, yaw: 0 } } as unknown as Sound), boat = (x: number) => ({ x, z: 0, sog: 8, blue: false, target: '' }) as unknown as Patrol;
  s.update([boat(5000), boat(60)], 'me'); expect(() => { s.update([], 'me'); s.dispose(); }).not.toThrow();
});
