import { Peer, type DataConnection } from 'peerjs';
import { brokerOptions } from './room.ts';

/** A connection to another device: short texts, in order. */
export interface Line { readonly from: string; readonly backlog: number; send(text: string): void; close(): void; onText: (t: unknown) => void; onClose: () => void }
/** A name on the broker under which others can reach this device, and from which it can reach them. */
export interface Door {
  onLine: (l: Line) => void;
  /** The broker has let go of the name; lines already open stay. */
  onLost: () => void;
  /** `nobody`: nobody has that name. `mute`: no answer in time. `lost`: no broker. */
  dial(id: string, ms: number): Promise<Line | 'nobody' | 'mute' | 'lost'>;
  /** Back to the broker under the same name. */
  again(): Promise<'open' | 'taken' | 'down'>;
  /** Leave the broker, which frees the name; lines stay open. */
  shut(): void;
  close(): void;
}
export interface Broker { open(id: string, ms?: number): Promise<Door | 'taken' | 'down'> }

const typeOf = (e: unknown) => (e as { type?: string }).type ?? '';
function wire(c: DataConnection): Line {
  const l: Line = {
    from: c.peer, get backlog() { return c.dataChannel?.bufferedAmount ?? 0; }, onText: () => {}, onClose: () => {},
    send: (t) => { if (c.open) c.send(t); }, close: () => c.close(),
  };
  c.on('data', (d) => l.onText(d)); c.on('close', () => l.onClose()); c.on('error', () => l.onClose()); return l;
}

/** The PeerJS broker. Texts travel raw, so that their size is known before anything is made of them. */
export const peerBroker: Broker = {
  open: (id, ms = 12000) => new Promise((done) => {
    const peer = new Peer(id, brokerOptions); let settled = false, reply: ((r: 'open' | 'taken' | 'down') => void) | null = null, quiet = false;
    const calls = new Map<string, (r: 'nobody' | 'lost') => void>(), end = (r: Door | 'taken' | 'down') => { if (settled) return; settled = true; clearTimeout(timer); if (typeof r === 'string') peer.destroy(); done(r); };
    const timer = setTimeout(() => end('down'), ms);
    const door: Door = {
      onLine: (l) => l.close(), onLost: () => {},
      dial: (to, wait) => new Promise((ok) => {
        if (peer.destroyed || peer.disconnected) { ok('lost'); return; } const c = peer.connect(to, { reliable: true, serialization: 'raw' }); if (!c) { ok('lost'); return; }
        let over = false; const say = (r: Line | 'nobody' | 'mute' | 'lost') => { if (over) return; over = true; clearTimeout(t); calls.delete(to); if (typeof r === 'string') c.close(); ok(r); }, t = setTimeout(() => say('mute'), wait);
        calls.set(to, say); c.on('open', () => say(wire(c))); c.on('error', () => say('mute')); c.on('close', () => say('mute'));
      }),
      again: () => new Promise((ok) => {
        if (peer.destroyed) { ok('down'); return; } if (!peer.disconnected) { ok('open'); return; } quiet = false;
        // Coming back while the broker still has the old entry gets no answer at all, which is good news.
        const t = setTimeout(() => reply?.(peer.disconnected ? 'down' : 'open'), 5000); reply = (r) => { reply = null; clearTimeout(t); ok(r); }; peer.reconnect();
      }),
      shut: () => { quiet = true; if (!peer.destroyed && !peer.disconnected) peer.disconnect(); }, close: () => { quiet = true; peer.destroy(); },
    };
    peer.on('open', () => { if (reply) reply('open'); else if (settled) return; else end(door); });
    peer.on('error', (e) => {
      const k = typeOf(e);
      if (k === 'peer-unavailable') { for (const [to, say] of calls) if (e.message.endsWith(` ${to}`)) say('nobody'); return; }
      if (k === 'webrtc') return;
      if (!settled) end(k === 'unavailable-id' ? 'taken' : 'down'); else if (k === 'unavailable-id') { quiet = true; reply?.('taken'); }
    });
    peer.on('disconnected', () => { for (const say of [...calls.values()]) say('lost'); if (!settled) end('down'); else if (reply) { const r = reply; setTimeout(() => { if (reply === r) r('down'); }, 0); } else if (!quiet) door.onLost(); });
    // Only plain lines come in. Closing waits a moment, as PeerJS is still setting the connection up.
    peer.on('connection', (c) => { if (c.serialization !== 'raw') { setTimeout(() => c.close(), 0); return; } const l = wire(c); let up = false; const t = setTimeout(() => { if (!up) c.close(); }, 15000); c.on('open', () => { up = true; clearTimeout(t); door.onLine(l); }); });
    peer.on('call', (c) => setTimeout(() => c.close(), 0));
  }),
};
