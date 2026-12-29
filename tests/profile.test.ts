import { describe, expect, it } from 'vitest';
import { Awake, type WakeEnv, type WakeSentinel } from '../src/game/awake.ts';
import { Profiles, cleanProfile } from '../src/game/profile.ts';

const store = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const OLD = JSON.stringify({ name: 'Ann', color: '#c8202c', credits: 1234, boat: 'moth', region: 'norway', found: [3, 4], visited: ['x'], races: 7, wins: 2, upgrades: { moth: { sails: 2 } }, settings: { steering: 'real', sound: false, units: { speed: 'kmh' } } });

describe('profiles', () => {
  it('start with one empty player', () => { const P = new Profiles(store()); expect(P.all).toHaveLength(1); expect(P.live.credits).toBe(400); expect(P.live.settings.keepAwake).toBe(true); });
  it('keep the profile of earlier versions as the first, losing nothing', () => {
    const d = store({ 'windward.profile.v1': OLD }), P = new Profiles(d), p = P.live;
    expect([p.name, p.color, p.credits, p.boat, p.region, p.races, p.wins]).toEqual(['Ann', '#c8202c', 1234, 'moth', 'norway', 7, 2]);
    expect(p.found).toEqual([3, 4]); expect(p.upgrades.moth.sails).toBe(2); expect(p.settings.steering).toBe('real'); expect(p.settings.sound).toBe(false); expect(p.settings.keepAwake).toBe(true);
    expect(p.settings.openWater).toBeNull(); expect(cleanProfile({ settings: { openWater: 'yes' } }).settings.openWater).toBeNull(); expect(cleanProfile({ settings: { openWater: true } }).settings.openWater).toBe(true);
    expect(p.settings.guard).toBe(1); expect(cleanProfile({ settings: { guard: 7 } }).settings.guard).toBe(1); expect(cleanProfile({ settings: { guard: 0 } }).settings.guard).toBe(0);
    expect(d.m.get('windward.profile.v1')).toBe(OLD);
    P.save(); expect(new Profiles(d).live.credits).toBe(1234);
  });
  it('prefer the new store once it exists, and mend a corrupt old profile', () => {
    expect(new Profiles(store({ 'windward.profile.v1': '{nope' })).live.credits).toBe(400);
    const d = store({ 'windward.profile.v1': OLD }), P = new Profiles(d); P.create('Bo'); P.live.credits = 5; P.save();
    const Q = new Profiles(d); expect(Q.all.map((p) => p.name)).toEqual(['Ann', 'Bo']); expect(Q.live.name).toBe('Bo'); expect(Q.live.credits).toBe(5);
  });
  it('survive corrupt and blocked storage', () => {
    expect(new Profiles(store({ 'windward.profiles.v2': 'garbage', 'windward.profile.v1': OLD })).live.name).toBe('Ann');
    expect(new Profiles(store({ 'windward.profiles.v2': JSON.stringify({ list: [null, 5, { credits: 'x', boat: 'ufo' }] }) })).all.every((p) => p.boat === 'laser' && p.credits === 400)).toBe(true);
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } }, P = new Profiles(blocked); P.create('Cy'); P.save(); expect(P.live.name).toBe('Cy');
    expect(new Profiles(null).all).toHaveLength(1);
  });
  it('switch in place and keep each player apart', () => {
    const d = store(), P = new Profiles(d), live = P.live, a = live.id; live.name = 'Ann'; live.credits = 900; live.settings.sound = false; live.upgrades.laser.sails = 3;
    P.create('Bo'); expect(P.live).toBe(live); expect(live.name).toBe('Bo'); expect(live.credits).toBe(400); expect(live.settings.sound).toBe(true); expect(live.upgrades.laser.sails).toBe(0);
    live.credits = 50; P.select(a); expect([live.name, live.credits, live.settings.sound, live.upgrades.laser.sails]).toEqual(['Ann', 900, false, 3]);
    P.select(P.all[1].id); expect(live.credits).toBe(50);
    expect(new Profiles(d).all.map((p) => p.credits)).toEqual([900, 50]);
  });
  it('rename, delete and keep the last one', () => {
    const P = new Profiles(store()); const a = P.live.id; P.create('Bo'); P.create('Cy'); expect(P.all).toHaveLength(3);
    P.rename(a, '  A very long name indeed '); expect(P.all[0].name).toBe('A very long name'); P.rename(a, '  '); expect(P.all[0].name).toBe('Sailor');
    const bo = P.all[1].id; P.remove(bo); expect(P.all.map((p) => p.name)).toEqual(['Sailor', 'Cy']); expect(P.live.name).toBe('Cy');
    P.remove(P.live.id); expect(P.live.id).toBe(a); P.remove(a); expect(P.all).toHaveLength(1);
  });
  it('stop at eight', () => { const P = new Profiles(store()); for (let i = 0; i < 7; i++) P.create(`P${i}`); expect(P.full).toBe(true); expect(() => P.create('x')).toThrow(); });
  it('clean what was stored', () => { const p = cleanProfile({ name: 5, color: 'red', credits: -4, found: 'x', settings: 7 }); expect([p.name, p.color, p.credits, p.found]).toEqual(['', '#1f5fbf', 400, []]); });
});

const fake = () => {
  const locks: { released: boolean; fn: (() => void) | null }[] = [], listeners: (() => void)[] = [];
  const env = { nav: { wakeLock: { request: async () => { const l = { released: false, fn: null as (() => void) | null }; locks.push(l); return { release: async () => { l.released = true; }, addEventListener: (_: 'release', f: () => void) => { l.fn = f; } } satisfies WakeSentinel; } } }, doc: { hidden: false, addEventListener: (_: string, f: () => void) => void listeners.push(f) }, secure: true } as unknown as WakeEnv & { doc: { hidden: boolean } };
  return { env, locks, show: (h: boolean) => { env.doc.hidden = h; if (!h) listeners.forEach((f) => f()); } };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('screen lock', () => {
  it('is held while wanted and asked for again when the page returns', async () => {
    const f = fake(), a = new Awake(f.env); a.set(true); await tick(); expect(a.state).toBe('on');
    f.show(true); f.locks[0].fn!(); expect(a.state).toBe('waiting'); f.show(false); await tick(); expect(a.state).toBe('on'); expect(f.locks).toHaveLength(2);
    a.set(false); await tick(); expect(a.state).toBe('off'); expect(f.locks[1].released).toBe(true);
  });
  it('says why it cannot', async () => {
    const f = fake(); f.env.secure = false; const a = new Awake(f.env); a.set(true); expect(a.state).toBe('insecure');
    const g = fake(); delete (g.env.nav as { wakeLock?: unknown }).wakeLock; const b = new Awake(g.env); b.set(true); expect(b.state).toBe('unsupported');
    const h = fake(); h.env.nav.wakeLock!.request = async () => { throw new Error('no'); }; const c = new Awake(h.env); c.set(true); await tick(); expect(c.state).toBe('refused');
  });
  it('lets go of a lock that arrives after it was no longer wanted', async () => {
    const f = fake(), a = new Awake(f.env); a.set(true); a.set(false); await tick(); await tick(); expect(a.state).toBe('off'); expect(f.locks.every((l) => l.released)).toBe(true);
  });
});
