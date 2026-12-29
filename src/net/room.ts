import { Peer, type DataConnection, type MediaConnection } from 'peerjs';
import { BOATS, BOAT_IDS, FLIES, type BoatId, type Upgrades } from '../sim/boats.ts';
import { offered, type EnvConfig } from '../sim/weather.ts';
import { t } from '../ui/lang.ts';
import { REGION_IDS, type RegionId } from '../sim/world.ts';
import { REALMS, type RealmId } from '../sim/realms.ts';
import type { RaceConfig } from '../sim/race.ts';
import { BARE } from '../game/dock.ts';
import { cleanUpgrades } from '../game/profile.ts';
import { Air, Bucket, cleanAir, cleanCall, cleanChannel, type OnAir } from './air.ts';
import { cleanShared, share, type Shared } from '../game/speeds.ts';
import { cleanLeg, type Leg } from './seaway.ts';
import { cleanAsk, cleanNews, type Ask, type News } from './runlink.ts';
import { cleanDeck, cleanInput, cleanShips, knows, owns, settle, without, type CrewInput, type DeckState, type Ship } from './crewlink.ts';

/**
 * Peer-to-peer rooms over WebRTC. The host is the hub: guests talk to it and it relays.
 * Every device simulates only its own boat; wind and waves come from the shared seed and clock.
 */
export interface Member { id: string; name: string; boat: BoatId; up: Upgrades; color: string; ready: boolean; /** VHF channel, 0 with the radio off. */ ch: number; /** Member whose boat to sail on when exploring. */ with?: string; /** Set by versions that can share a boat. */ share?: number; /** Set by versions that know aircraft. */ fly?: number; /** Set by versions that know the motor glider. */ soar?: number; /** Set by versions that know the racing seaplane. */ swift?: number; /** Set by versions that know missions. */ run?: number; /** How many regions the version knows; six where it does not say. They are only ever added at the end. */ lands?: number; /** Set by versions that can sail from one region to the next. */ sea?: number; /** In the RIB: only come along to a race. Missing with whoever races, also in older versions. */ watch?: boolean }
export interface StartInfo { mode: 'race' | 'cruise'; env: EnvConfig; race: RaceConfig | null; oneDesign: boolean; boat: BoatId | null; at: number; entries: Member[]; /** Who is on which boat, when boats can be shared; `entries` then lists the skippers only. */ ships?: Ship[] }
export interface BoatState { id: string; t: number; s: number[]; race?: [leg: number, finish: number | null, penalty: number, started: number]; /** People on deck of a shared boat. */ d?: DeckState; /** Made fast: berth number, at anchor, or sails down, see game/dock.ts. */ m?: number }
export interface RoomRules { mode: 'race' | 'cruise'; region: RegionId; weather: EnvConfig['weather']; course: RaceConfig['course']; laps: number; oneDesign: boolean; boat: BoatId | null; share?: boolean; /** The dark half of the year. */ dark?: boolean; /** How keen the coastguard is in missions; hosts that know no levels leave it out. */ guard?: number }

export type Msg =
  | { k: 'hello'; m: Member } | { k: 'members'; list: Member[]; rules: RoomRules } | { k: 'ping'; a: number } | { k: 'pong'; a: number; b: number }
  | { k: 'start'; info: StartInfo } | { k: 'st'; b: BoatState[] } | { k: 'bye'; id: string } | { k: 'full' } | { k: 'lobby' } | { k: 'end' }
  | { k: 'cr'; b: string; f?: string; i: CrewInput } | { k: 'ships'; list: Ship[] }
  | { k: 'fast'; l: Shared[] }
  | { k: 'key'; on: boolean; ch: number } | { k: 'air'; on: OnAir[] } | { k: 'say'; id: string; c: number; ch: number }
  | { k: 'voy'; q: Leg } | { k: 'run'; q: News } | { k: 'ask'; q: Ask };

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', PREFIX = 'windward-v1-';
export const MAX_PLAYERS = 6;
export const newCode = () => { const a = crypto.getRandomValues(new Uint8Array(5)); return Array.from(a, (v) => ALPHABET[v % 32]).join(''); };
export const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

// Point at your own broker with VITE_PEER_HOST/PORT/PATH; the default is the public PeerJS one.
const env = import.meta.env;
// Two devices that cannot reach each other directly (mobile networks, strict routers) need a relay: VITE_TURN_URLS (comma between several), VITE_TURN_USER, VITE_TURN_PASS.
const relay = env.VITE_TURN_URLS ? [{ urls: String(env.VITE_TURN_URLS).split(',').map((u) => u.trim()), username: String(env.VITE_TURN_USER ?? ''), credential: String(env.VITE_TURN_PASS ?? '') }] : [];
const config: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }, ...relay] };
export const opts = env.VITE_PEER_HOST ? { config, host: env.VITE_PEER_HOST as string, port: Number(env.VITE_PEER_PORT ?? 443), path: (env.VITE_PEER_PATH as string) ?? '/', secure: env.VITE_PEER_SECURE !== 'false' } : { config };
/** How long one attempt to reach the host may take, ms, and how long to go on trying. */
const ATTEMPT = 15000, GIVE_UP = 180000;
const apart = () => t('Your friend\u2019s device was found, but these two networks do not let the devices talk to each other. It works when both are on the same Wi-Fi.');

export function cleanMember(m: unknown, id: string): Member {
  const r = (m ?? {}) as Record<string, unknown>;
  return {
    id, name: String(r.name ?? 'Sailor').slice(0, 16) || 'Sailor', boat: BOAT_IDS.includes(r.boat as BoatId) ? (r.boat as BoatId) : 'laser',
    up: cleanUpgrades(r.up), color: /^#[0-9a-f]{6}$/i.test(String(r.color)) ? String(r.color) : '#1f5fbf', ready: !!r.ready, ch: cleanChannel(r.ch), ...(r.share === 1 ? { share: 1, with: typeof r.with === 'string' ? r.with.slice(0, 64) : undefined } : {}), ...(r.watch === true ? { watch: true } : {}), ...(r.fly === 1 ? { fly: 1 } : {}), ...(r.soar === 1 ? { soar: 1 } : {}), ...(r.swift === 1 ? { swift: 1 } : {}), ...(r.run === 1 ? { run: 1 } : {}), ...(r.sea === 1 ? { sea: 1 } : {}), ...(Number.isInteger(r.lands) ? { lands: r.lands as number } : {}),
  };
}
/** Does this member take part in a race? Only the coach's boat can come along without. `one` is the class, null for any boat. */
export const inRace = (m: Pick<Member, 'boat' | 'watch'>, one: BoatId | null) => !(m.watch && BOATS[one ?? m.boat].engine);
const okState = (b: unknown): b is BoatState => {
  const s = b as BoatState;
  return !!s && typeof s.id === 'string' && Number.isFinite(s.t) && Array.isArray(s.s) && s.s.length <= 40 && s.s.every((v) => Number.isFinite(v));
};
export const cleanStates = (l: BoatState[]) => l.slice(0, MAX_PLAYERS).filter(okState).map((b) => (b.d || b.m !== undefined ? { ...b, d: b.d && cleanDeck(b.d), m: Number.isInteger(b.m) && b.m! >= 0 && b.m! <= BARE ? b.m : undefined } : b));

/** Where everybody can sail together: the region itself, or the one named in its place while somebody's version does not have it. */
export const common = (id: RegionId, l: { lands?: number }[]): RegionId => (l.every((m) => REGION_IDS.indexOf(id) < (m.lands ?? 6)) ? id : REALMS[id as RealmId].stead);

/** And in what: a weather that only the region itself has stays behind with it. */
const usual = <T extends EnvConfig['weather'] | undefined>(id: RegionId, w: T) => (w && w !== 'dynamic' && !offered(id, w) ? 'fair' : w) as T;

/** Where the racing seaplane reports her heat, below zero, and others their flaps. */
const HEAT = 30, FASTEST = 109;
const slowed = (l: number[]) => { const p = l.slice(), v = Math.hypot(p[7], p[9]); p[HEAT] = 0; if (v > FASTEST) { p[7] *= FASTEST / v; p[9] *= FASTEST / v; } return p; };
/** What a version hears that does not know a boat: another in her place, the RIB for an aircraft, the seaplane for any other where they fly already. Reports begin alike. */
export function earlier(m: Msg, to: { fly?: number; soar?: number; swift?: number; lands?: number } = {}): Msg {
  const boat = <T extends { boat: BoatId | null }>(q: T): T => (q.boat && !knows(to, q.boat) ? { ...q, boat: to.fly ? 'seaplane' : 'rib' } : q);
  if (m.k === 'members') return { ...m, list: m.list.map(boat), rules: { ...m.rules, region: common(m.rules.region, [to]), weather: usual(common(m.rules.region, [to]), m.rules.weather), ...(m.rules.boat && !knows(to, m.rules.boat) ? { boat: null } : {}) } };
  if (m.k === 'start') return { ...m, info: { ...m.info, entries: m.info.entries.map(boat) } };
  // The seaplane they draw reports three numbers less, and they count.
  // And they believe nobody who is faster than theirs: what is left is where she is, and that is right.
  if (m.k === 'st' && to.fly) return { ...m, b: m.b.map((s) => (s.s.length === 39 && !to.soar ? { ...s, s: s.s.slice(0, 36) } : s.s.length === 36 && s.s[HEAT] < 0 && !to.swift ? { ...s, s: slowed(s.s) } : s)) };
  return m;
}
/** Who sails what: aircraft do not race, and somebody whose version does not know them keeps their own boat, whatever the class. */
export function assign(info: StartInfo, all: { lands?: number }[] = info.entries): StartInfo {
  const sea = info.env?.region ?? 'sweden', i = common(sea, all) === sea ? info : { ...info, env: { ...info.env, region: common(sea, all), weather: usual(common(sea, all), info.env.weather) } };
  if (i.mode === 'race') return { ...i, boat: i.boat && FLIES(i.boat) ? null : i.boat, entries: i.entries.map((m) => (FLIES(m.boat) ? { ...m, boat: 'laser' } : m)) };
  return i.boat && i.entries.some((m) => !knows(m, i.boat!)) ? { ...i, boat: null, entries: i.entries.map((m) => (knows(m, i.boat!) ? { ...m, boat: i.boat! } : m)) } : i;
}

export class Room {
  readonly code: string; readonly host: boolean;
  /** Proves to the broker that a room code is ours, also after a reload, so that it is handed back at once. */ readonly proof: string;
  members: Member[] = [];
  rules: RoomRules = { mode: 'race', region: 'sweden', weather: 'fair', course: 'wl', laps: 1, oneDesign: true, boat: null, share: true };
  me: Member;
  /** Does everybody here know this boat? */
  known(b: BoatId) { return this.members.every((m) => knows(m, b)); }
  /** Where the room will really sail. */
  get waters() { return common(this.rules.region, this.members); }
  /** Members who race; whoever has the RIB may only come along. */
  get racers() { return this.members.filter((m) => inRace(m, this.rules.boat)).length; }
  /** Shared boats under way. Empty when everybody sails alone. */
  ships: Ship[] = [];
  onChange: () => void = () => {};
  onStart: (i: StartInfo) => void = () => {};
  onStates: (b: BoatState[]) => void = () => {};
  onLeave: (id: string, name: string) => void = () => {};
  onLobby: () => void = () => {};
  /** Somebody else has the boat now, or a boat is gone. */
  onShips: () => void = () => {};
  /** For the owner of a shared boat: what one of the crew does. */
  onCrew: (from: string, i: CrewInput) => void = () => {};
  /** Best speeds flown on the 3 km course while this room has been open. */
  best: Shared[] = []; private readonly boasts = new Bucket(0.2, 3);
  onClosed: (why: string) => void = () => {};
  /** Missions: the host's state of things, and for the host what somebody wants done. */
  onRun: (q: News) => void = () => {};
  /** On a crossing: where the host has led the room. */
  onLeg: (q: Leg) => void = () => {};
  onAsk: (from: string, q: Ask) => void = () => {};
  /** Radio: who is transmitting where, short calls, and voice connections from other members. */
  onAir: () => void = () => {};
  onSay: (id: string, call: number, ch: number) => void = () => {};
  onCall: (c: MediaConnection) => void = (c) => c.close();
  air: OnAir[] = [];
  /** Set on a guest when the host closed the room on purpose, as against vanishing. */
  ended = false;
  private readonly desk = new Air(); private readonly keyPace = new Bucket(4, 8); private readonly callPace = new Bucket(0.5, 2);
  private readonly crewPace = new Bucket(45, 60); private readonly askPace = new Bucket(6, 12); private readonly told = new Map<string, number>();
  private readonly peer: Peer;
  private readonly conns = new Map<string, DataConnection>();
  /** Host: friends on their way in, and whether the last one was kept out by the networks. */
  private readonly knocks = new Set<DataConnection>(); private apart = false;
  private hub: DataConnection | null = null;
  private offset = 0; private bestRtt = 1e9; private pinger = 0; private asking = 0; private dead = false; private readonly gone = new AbortController();
  /** When each connection was last heard from; closed tabs do not always say goodbye. */
  private readonly heard = new Map<string, number>(); private beat = performance.now();
  /** Silence tolerated, ms. Long in the lobby, where phones switch apps to share the link. */
  patience = 90000;

  private constructor(code: string, host: boolean, me: Member, peer: Peer, proof: string) { this.proof = proof; this.code = code; this.host = host; this.me = me; this.peer = peer; }

  /** `cancel` lets the caller give up while a guest is still waiting for the host, `tell` hears how the attempts go. */
  static open(code: string, host: boolean, me: Omit<Member, 'id'>, cancel?: AbortSignal, tell: (s: string) => void = () => {}, proof = crypto.getRandomValues(new Uint32Array(3)).join('')): Promise<Room> {
    return new Promise((ok, fail) => {
      const peer = host ? new Peer(PREFIX + code, { ...opts, token: proof }) : new Peer(opts);
      let settled = false, found = false, again = 0, tried: DataConnection | null = null, room: Room | null = null;
      const end = () => { settled = true; clearTimeout(timer); clearTimeout(again); };
      const stop = (why: string) => { if (settled) return; end(); room?.close(); peer.destroy(); fail(new Error(why)); };
      const timer = setTimeout(() => stop(host ? t('Could not reach the matchmaking server. Check your connection and try again.') : found ? apart() : t('No answer from that room. Check the code, and that your friend still has the lobby open.')), host ? 15000 : GIVE_UP);
      cancel?.addEventListener('abort', () => stop(''));
      const later = (ms: number) => { if (settled) return; clearTimeout(again); again = window.setTimeout(knock, ms); };
      // One attempt can fail for many reasons, most often because the host's phone is asleep while they send the link: keep knocking.
      const knock = () => {
        const r = room; if (settled || !r || !peer.open) return;
        tried?.close(); const c = tried = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        later(ATTEMPT);
        const failed = () => { if (tried !== c || settled) return; if (c.peerConnection?.remoteDescription) { found = true; tell(t('{apart} Still trying.', { apart: apart() })); } later(1500); };
        const slow = setTimeout(failed, ATTEMPT - 1000);
        c.on('error', () => { clearTimeout(slow); failed(); });
        c.on('open', () => {
          clearTimeout(slow); if (settled || tried !== c) { c.close(); return; }
          r.hub = c; c.send({ k: 'hello', m: r.me } satisfies Msg);
          const ping = () => c.open && c.send({ k: 'ping', a: performance.now() } satisfies Msg);
          for (let i = 0; i < 6; i++) setTimeout(ping, i * 220);
        });
        c.on('data', (d) => { if (r.hub !== c) return; const k = (d as Msg)?.k; r.fromHost(d as Msg); if (settled) return; if (k === 'members') { end(); ok(r); } else if (k === 'full') stop(t('That room is full.')); });
        c.on('close', () => { if (r.hub !== c || r.dead) return; if (!settled) { r.hub = null; later(1500); return; } r.close(); r.onClosed(t('The host left the room.')); });
      };
      peer.on('error', (e) => {
        const type = (e as { type?: string }).type; if (settled) return;
        if (!room) stop(type === 'unavailable-id' ? t('That room code is taken. Try again.') : t('Could not connect. Check your internet connection and try again.'));
        else if (type === 'peer-unavailable') { tell(t('Your friend needs to have the game open on their screen.')); later(2500); }
      });
      // Opens again after every reconnection to the broker, but there is only one room.
      peer.on('open', (id) => {
        if (room) { if (!host) knock(); return; }
        const r = room = new Room(code, host, { ...me, id }, peer, proof);
        // Losing the broker does not affect connections already made; reconnect so late joiners can find us.
        peer.on('disconnected', () => { setTimeout(() => { if (peer.disconnected) r.renew(); }, 2000); });
        peer.on('call', (c) => r.onCall(c));
        r.pinger = window.setInterval(() => r.watch(), 1000);
        // A phone that was in another app comes back with a line to the broker that looks open and is not.
        let away = 0; const on = { signal: r.gone.signal };
        document.addEventListener('visibilitychange', () => { if (document.hidden) away = Date.now(); else if (Date.now() - away > 3000) r.renew(); }, on);
        addEventListener('online', () => r.renew(), on);
        if (host) { r.members = [r.me]; peer.on('connection', (c) => r.accept(c)); end(); ok(r); } else knock();
      });
    });
  }
  /** A fresh line to the broker under the same name. Connections between the devices stay as they are. */
  private renew() {
    const p = this.peer; if (this.dead || p.destroyed) return;
    if (!p.disconnected) { if (!p.open) return; p.disconnect(); }
    p.reconnect();
  }
  /** For the host's lobby: what is happening at the door. */
  get door() { return this.knocks.size && !this.apart ? t('A friend found your room and is connecting.') : this.apart ? t('A friend found your room, but your two networks do not let the devices talk to each other. It works when both are on the same Wi-Fi.') : ''; }

  private watch() {
    const n = performance.now(), slept = n - this.beat > 4000; this.beat = n;
    if (slept) { this.heard.clear(); this.bestRtt = 1e9; }
    if (this.peer.disconnected && document.visibilityState === 'visible') this.renew();
    if (this.hub?.open && Math.round(n / 1000) % 2 === 0) this.hub.send({ k: 'ping', a: n } satisfies Msg);
    if (this.host && this.desk.expire(n)) this.tellAir();
    if (this.host) this.relieve(n);
    for (const id of this.host ? [...this.conns.keys()] : this.hub ? ['host'] : []) {
      const last = this.heard.get(id); if (last === undefined) { this.heard.set(id, n); continue; }
      if (n - last < this.patience) continue;
      if (this.host) { this.conns.get(id)?.close(); this.drop(id); } else { this.close(); this.onClosed(t('Lost contact with the host.')); return; }
    }
  }

  /** Shared clock in ms (the host's performance.now()). */
  now() { return performance.now() + this.offset; }

  private accept(c: DataConnection) {
    const settled = (apart: boolean) => { clearTimeout(slow); if (this.knocks.delete(c)) { this.apart = apart && !!c.peerConnection; this.onChange(); } };
    const slow = setTimeout(() => settled(true), ATTEMPT); this.knocks.add(c); this.onChange();
    c.on('open', () => {
      settled(false);
      if (this.members.length >= MAX_PLAYERS && !this.conns.has(c.peer)) { c.send({ k: 'full' } satisfies Msg); setTimeout(() => c.close(), 500); return; }
      this.conns.set(c.peer, c);
    });
    c.on('data', (d) => {
      const m = d as Msg, id = c.peer;
      if (!m || this.conns.get(id) !== c) return;
      this.heard.set(id, performance.now());
      if (m.k === 'ping') c.send({ k: 'pong', a: m.a, b: performance.now() } satisfies Msg);
      else if (m.k === 'hello') {
        const q = cleanMember(m.m, id), i = this.members.findIndex((x) => x.id === id);
        if (i < 0) this.members.push(q); else this.members[i] = q;
        this.sync(); if (i < 0) { c.send({ k: 'air', on: this.air } satisfies Msg); if (this.best.length) c.send({ k: 'fast', l: this.best } satisfies Msg); }
      } else if (m.k === 'st' && Array.isArray(m.b)) {
        // Guests may only report their own boat.
        const own = cleanStates(m.b).filter((b) => owns(this.ships, id, b.id));
        for (const b of own) this.told.set(b.id, performance.now());
        if (own.length) { this.onStates(own); this.fan({ k: 'st', b: own }, id); }
      } else if (m.k === 'cr') { if (this.crewPace.take(id, performance.now())) this.pass(id, m.b, m.i); }
      else if (m.k === 'fast') { const q = Array.isArray(m.l) && this.boasts.take(id, performance.now()) ? cleanShared(m.l[0], id) : null; if (q) this.boast(q); }
      else if (m.k === 'key') this.keyed(id, !!m.on, m.ch);
      else if (m.k === 'say') this.said(id, m.c, m.ch);
      else if (m.k === 'ask') { const q = this.askPace.take(id, performance.now()) && cleanAsk(m.q); if (q) this.onAsk(id, q); }
    });
    // A guest who knocked twice has a newer connection, which stays.
    const left = () => { if (this.conns.get(c.peer) === c) this.drop(c.peer); };
    c.on('close', left);
    c.on('error', () => { settled(true); left(); });
  }
  private drop(id: string) {
    if (!this.conns.delete(id)) return;
    const m = this.members.find((x) => x.id === id);
    this.members = this.members.filter((x) => x.id !== id);
    if (this.ships.some((s) => s.crew.includes(id))) this.muster(without(this.ships, id, this.fit()));
    this.fan({ k: 'bye', id }); this.sync(); this.keyed(id, false, 0);
    if (m) this.onLeave(id, m.name);
  }
  private fan(m: Msg, except = '') { for (const [id, c] of this.conns) if (id !== except && c.open) c.send(this.worded(m, id)); }
  private worded(m: Msg, id: string) { const to = this.members.find((x) => x.id === id); return to?.fly && to.soar && to.swift && (to.lands ?? 6) >= REGION_IDS.length ? m : earlier(m, to); }
  private sync() { this.members = settle(this.members, this.rules.boat); this.me.with = this.members.find((m) => m.id === this.me.id)?.with; this.fan({ k: 'members', list: this.members, rules: this.rules }); this.onChange(); }

  // Shared boats, host side. Orders go to the device that simulates the boat, and a boat always has one that does.
  private pass(from: string, boat: string, v: unknown) {
    const s = this.ships.find((q) => q.id === boat), i = cleanInput(v); if (!s || !i || s.owner === from || !s.crew.includes(from)) return;
    if (s.owner === this.me.id) this.onCrew(from, i); else this.conns.get(s.owner)?.send({ k: 'cr', b: boat, f: from, i } satisfies Msg);
  }
  private muster(l: Ship[]) { this.ships = l; for (const s of l) this.told.set(s.id, performance.now()); this.fan({ k: 'ships', list: l }); this.onShips(); }
  /** Members whose device is awake, the most recently heard first. */
  private fit() { const n = performance.now(); return [this.me.id, ...[...this.conns.keys()].filter((c) => n - (this.heard.get(c) ?? 0) < 4000).sort((a, b) => this.heard.get(b)! - this.heard.get(a)!)]; }
  /** A skipper whose device has gone to sleep hands over to somebody on board, and comes back as crew. */
  private relieve(n: number) {
    const fit = this.fit(), l = this.ships.map((s) => { const h = s.owner !== this.me.id && s.crew.length > 1 && n - (this.told.get(s.id) ?? n) > 5000 ? fit.find((f) => f !== s.owner && s.crew.includes(f)) : undefined; return h ? { ...s, owner: h } : s; });
    if (l.some((s, i) => s !== this.ships[i])) this.muster(l);
  }

  // Radio, host side: the first to press the key has the channel until they let go.
  private keyed(id: string, on: boolean, ch: number) {
    if (on && (!this.members.some((m) => m.id === id) || !this.keyPace.take(id, performance.now()))) return;
    if (this.desk.key(id, on, ch, performance.now())) this.tellAir(); else if (on) this.conns.get(id)?.send({ k: 'air', on: this.air } satisfies Msg);
  }
  private tellAir() { this.air = this.desk.list; this.fan({ k: 'air', on: this.air }); this.onAir(); }
  private said(id: string, c: number, ch: number) {
    if (cleanCall(c) < 0 || !cleanChannel(ch) || !this.members.some((m) => m.id === id) || !this.callPace.take(id, performance.now())) return;
    this.fan({ k: 'say', id, c, ch }, id); if (id !== this.me.id) this.onSay(id, c, ch);
  }

  private fromHost(m: Msg) {
    if (!m) return;
    this.heard.set('host', performance.now());
    if (m.k === 'pong') {
      const n = performance.now(), rtt = n - m.a;
      const o = m.b + rtt / 2 - n;
      // A clock that has jumped (a device slept) beats an old low-latency sample.
      if (rtt < this.bestRtt * 1.1 || Math.abs(o - this.offset) > 250 + rtt) { this.bestRtt = Math.min(rtt, this.bestRtt); this.offset = o; }
    } else if (m.k === 'members') { this.members = m.list.slice(0, MAX_PLAYERS).map((x) => cleanMember(x, String(x.id))); this.rules = m.rules; if (!this.asking) this.me.with = this.placed; this.onChange(); }
    else if (m.k === 'start') { this.ships = cleanShips(m.info.ships); this.onStart(m.info); }
    else if (m.k === 'st') this.onStates(cleanStates(m.b));
    else if (m.k === 'ships') { this.ships = cleanShips(m.list); this.onShips(); }
    else if (m.k === 'cr') { const s = this.ships.find((q) => q.id === m.b), i = cleanInput(m.i); if (i && m.f && s?.owner === this.me.id && s.crew.includes(m.f)) this.onCrew(m.f, i); }
    else if (m.k === 'fast') { if (Array.isArray(m.l)) this.best = m.l.slice(0, 24).map((q) => cleanShared(q)).filter((q): q is Shared => !!q); }
    else if (m.k === 'end') this.ended = true;
    else if (m.k === 'lobby') { this.ships = []; this.onLobby(); }
    else if (m.k === 'air') { this.air = cleanAir(m.on, (id) => this.members.some((x) => x.id === id)); this.onAir(); }
    else if (m.k === 'say') { if (cleanCall(m.c) >= 0 && cleanChannel(m.ch) && this.members.some((x) => x.id === m.id && x.id !== this.me.id)) this.onSay(m.id, m.c, m.ch); }
    else if (m.k === 'voy') { const q = cleanLeg(m.q); if (q) this.onLeg(q); }
    else if (m.k === 'run') { const q = cleanNews(m.q); if (q) this.onRun(q); }
    else if (m.k === 'bye') { const q = this.members.find((x) => x.id === m.id); this.onLeave(m.id, q?.name ?? t('A sailor')); }
  }

  /** Whom this member sails with, as the host has it. */
  private get placed() { return this.members.find((x) => x.id === this.me.id)?.with; }
  setMe(p: Partial<Member>) {
    Object.assign(this.me, p);
    // Lists sent before the host heard of a choice must not undo it; after a moment the host's word counts again.
    if ('with' in p && !this.host) { clearTimeout(this.asking); this.asking = window.setTimeout(() => { this.asking = 0; if (this.me.with !== this.placed) { this.me.with = this.placed; this.onChange(); } }, 1500); }
    if (this.host) { this.members = this.members.map((m) => (m.id === this.me.id ? { ...this.me } : m)); this.sync(); }
    else this.hub?.send({ k: 'hello', m: this.me } satisfies Msg);
  }
  setRules(r: Partial<RoomRules>) { if (this.host) { Object.assign(this.rules, r); this.sync(); } }
  start(plan: StartInfo) { const info = assign(plan, this.members); this.ships = cleanShips(info.ships); for (const s of this.ships) this.told.set(s.id, performance.now() + 5000); this.fan({ k: 'start', info }); this.onStart(info); }
  backToLobby() { this.ships = []; if (this.host) this.fan({ k: 'lobby' }); }
  send(b: BoatState[]) { const m: Msg = { k: 'st', b }; if (this.host) this.fan(m); else if (this.hub?.open) this.hub.send(m); }
  /** A result on the speed course, for everybody in the room. */
  boast(q: Shared) { this.best = share(this.best, q); if (this.host) this.fan({ k: 'fast', l: this.best }); else if (this.hub?.open) this.hub.send({ k: 'fast', l: [q] } satisfies Msg); }
  /** What this member does on somebody else's boat. */
  crew(boat: string, i: CrewInput) { if (this.host) this.pass(this.me.id, boat, i); else if (this.hub?.open) this.hub.send({ k: 'cr', b: boat, i } satisfies Msg); }
  /** Asks for the channel, or gives it back. */
  key(on: boolean, ch: number) { if (this.host) this.keyed(this.me.id, on, ch); else if (this.hub?.open) this.hub.send({ k: 'key', on, ch } satisfies Msg); }
  say(c: number, ch: number) { if (this.host) this.said(this.me.id, c, ch); else if (this.hub?.open) this.hub.send({ k: 'say', id: this.me.id, c, ch } satisfies Msg); }
  /** Host: how the mission stands, to everybody who knows what that is. */
  tellRun(q: News) { for (const [id, c] of this.conns) if (c.open && this.members.find((m) => m.id === id)?.run) c.send({ k: 'run', q } satisfies Msg); }
  /** Host: where the room is. */
  tellLeg(q: Leg) { this.fan({ k: 'voy', q }); }
  ask(q: Ask) { if (this.hub?.open) this.hub.send({ k: 'ask', q } satisfies Msg); }
  /** Voice goes straight from one member to another; only the introduction passes through the broker. */
  call(id: string, voice: MediaStream): MediaConnection | undefined { return this.peer.disconnected || this.peer.destroyed ? undefined : this.peer.call(id, voice); }
  get peers() { return this.members.filter((m) => m.id !== this.me.id).length; }
  /** `final`: the host ends the room for good and says so, which sets it apart from a host that has merely gone. */
  close(final = false) {
    this.dead = true; this.gone.abort(); clearInterval(this.pinger); clearTimeout(this.asking);
    const wait = final && this.host ? 400 : 0; if (wait) this.fan({ k: 'end' });
    setTimeout(() => { for (const c of this.conns.values()) c.close(); this.hub?.close(); }, wait); setTimeout(() => this.peer.destroy(), wait + 200);
  }
}
