import { t } from '../ui/lang.ts';

/** Keeps the screen on while sailing. The browser drops the lock whenever the page is hidden, so it asks again when the page returns. */
export type AwakeState = 'off' | 'on' | 'waiting' | 'unsupported' | 'insecure' | 'refused';
export interface WakeEnv { nav: { wakeLock?: { request(t: 'screen'): Promise<WakeSentinel> } }; doc: Pick<Document, 'addEventListener'> & { hidden: boolean }; secure: boolean }
export interface WakeSentinel { release(): Promise<void>; addEventListener(t: 'release', f: () => void): void }

export const awakeText = (s: AwakeState) => ({
  off: t('The screen may go dark.'), on: t('The screen stays on.'), waiting: t('Waiting for the browser.'),
  unsupported: t('This browser cannot keep the screen on.'), insecure: t('The browser only allows this on https pages and on localhost.'), refused: t('The browser said no. Battery saver can do that.'),
})[s];

export class Awake {
  state: AwakeState = 'off'; onChange: () => void = () => {};
  private want = false; private lock: WakeSentinel | null = null; private asking = 0; private readonly env: WakeEnv;
  constructor(env: WakeEnv = { nav: navigator as WakeEnv['nav'], doc: document, secure: window.isSecureContext }) {
    this.env = env; env.doc.addEventListener('visibilitychange', () => { if (!env.doc.hidden) void this.sync(); });
  }
  /** True while the game wants the screen held: sailing, and the setting is on. */
  set(want: boolean) { this.want = want; void this.sync(); }
  private to(s: AwakeState) { if (s !== this.state) { this.state = s; this.onChange(); } }
  private async sync() {
    if (!this.want) { this.asking++; const l = this.lock; this.lock = null; this.to('off'); await l?.release().catch(() => {}); return; }
    if (!this.env.secure) return this.to('insecure');
    if (!this.env.nav.wakeLock) return this.to('unsupported');
    if (this.lock || this.env.doc.hidden) return;
    const mine = ++this.asking; this.to('waiting');
    try {
      const l = await this.env.nav.wakeLock.request('screen');
      if (mine !== this.asking || !this.want) { await l.release().catch(() => {}); return; }
      this.lock = l; l.addEventListener('release', () => { if (this.lock === l) { this.lock = null; if (this.want) this.to('waiting'); } }); this.to('on');
    } catch { if (mine === this.asking) this.to('refused'); }
  }
}
