import { expect, it } from 'vitest';
import type { Sound } from '../src/game/audio.ts';
import { PatrolSound } from '../src/game/patrolSound.ts';
import type { Patrol } from '../src/sim/coastguard.ts';

/** Takes every call and connects to everything, as far as the sound of a boat needs it. */
const node = (): unknown => new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : node()), set: () => true, apply: () => node() });

it('falls silent without a stumble when only the second boat was near enough to be heard', () => {
  let now = 0; const context = new Proxy({}, { get: (_, k) => (k === 'currentTime' ? (now += 1) : k === 'sampleRate' ? 100 : k === 'createBuffer' ? () => ({ getChannelData: () => new Float32Array(200) }) : () => node()) });
  const s = new PatrolSound({ context, out: node(), ear: { x: 0, z: 0, yaw: 0 } } as unknown as Sound), boat = (x: number, id = 0) => ({ id, x, z: 0, sog: 8, blue: false, target: '' }) as unknown as Patrol;
  s.update([boat(5000), boat(60, 1)], 'me'); expect(() => { s.update([], 'me'); s.dispose(); }).not.toThrow();
});

it('lets the nearest three of four be heard, wherever they stand in the list', () => {
  let now = 0; const loud = new Map<number, number>(); let made = 0; const gain = (n: number) => ({ connect: node, gain: { value: 0, setTargetAtTime: (v: number) => { loud.set(n, v); } } });
  const context = new Proxy({}, { get: (_, k) => (k === 'currentTime' ? (now += 1) : k === 'sampleRate' ? 100 : k === 'createBuffer' ? () => ({ getChannelData: () => new Float32Array(200) }) : k === 'createGain' ? () => gain(made++) : () => node()) });
  const s = new PatrolSound({ context, out: node(), ear: { x: 0, z: 0, az: 0 } } as unknown as Sound), boat = (id: number, x: number) => ({ id, x, z: 0, sog: 8, blue: false, target: '' }) as unknown as Patrol, heard = () => [...loud].filter(([n, v]) => n % 2 && v > 0).length;
  s.update([boat(0, 700), boat(1, 300), boat(2, 200), boat(3, 40)], 'me'); expect(made).toBe(6); expect(heard()).toBe(3); s.update([boat(0, 30), boat(1, 300), boat(2, 200), boat(3, 400)], 'me'); expect(made).toBe(8); expect(heard()).toBe(3); expect(loud.get(1)).toBe(0);
});
