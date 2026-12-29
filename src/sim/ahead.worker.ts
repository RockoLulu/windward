import { iceHere, openIce, type Zones } from './ice.ts';
import { Traffic } from './traffic.ts';
import { DepthMap, blueprint, setRegion, type Blueprint, type RegionId } from './world.ts';

/** The next region, worked out while the boat is still at sea: its ground, the depths, the ice and the ships. */
export interface Order { id: RegionId; seed: number; windFrom: number }
export interface Parcel extends Order { plan: Blueprint; ice: Zones | null; ships: Pick<Traffic, 'ships' | 'landings'> }

export function prepare({ id, seed, windFrom }: Order): Parcel {
  setRegion(id); openIce(seed, windFrom); const map = new DepthMap(windFrom), { ships, landings } = new Traffic(seed);
  return { id, seed, windFrom, plan: blueprint(map), ice: iceHere(), ships: { ships, landings } };
}
/** Everything in it that need not be copied. */
export function buffers(v: unknown, to = new Set<ArrayBuffer>(), seen = new Set<unknown>()): Set<ArrayBuffer> {
  if (!v || typeof v !== 'object' || seen.has(v)) return to; seen.add(v);
  if (ArrayBuffer.isView(v)) to.add(v.buffer as ArrayBuffer); else for (const q of Object.values(v)) buffers(q, to, seen); return to;
}
const host = globalThis as unknown as { WorkerGlobalScope?: unknown; onmessage: (e: MessageEvent<Order>) => void; postMessage(a: Parcel, t: ArrayBuffer[]): void };
if (host.WorkerGlobalScope) host.onmessage = ({ data }) => { const p = prepare(data); host.postMessage(p, [...buffers(p)]); };
