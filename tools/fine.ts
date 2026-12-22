import { Skipper } from '../src/sim/ai.ts';
import { simulate } from './race.ts';
import { DEG, KN } from '../src/sim/math.ts';
const [, , id, w, n, who, from, to] = process.argv;
const u = Skipper.prototype.update; let c = 0;
Skipper.prototype.update = function (this: any, dt: number) { u.call(this, dt); const t = this.race.t, b = this.r.boat; if (this.r.id !== who || t < +from || t > +to || c++ % 60) return; console.log(t.toFixed(0), 'twa', (b.twa / DEG).toFixed(0), 'v', (b.stw * KN).toFixed(1), 'st', b.c.steer.toFixed(2), 'tack', this.tack, 'want', ((b.wind.from - this.heading) / DEG % 360).toFixed(0), 'tk', this.tacking, this.tackTimer.toFixed(0), 'sheet', b.c.sheet.toFixed(2), 'auto', b.c.autoTrim, 'boom', (b.sails[0].beta / DEG).toFixed(0), 'heel', (b.heel / DEG).toFixed(0), 'board', b.board.toFixed(1), 'pen', this.r.penalty, 'xz', b.x.toFixed(0), b.z.toFixed(0)); };
simulate(id as never, w as never, 'national', +n, 0, +to + 70);
