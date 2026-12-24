import type { Session } from '../game/session.ts';
import type { Profile } from '../game/profile.ts';
import { BOATS } from '../sim/boats.ts';
import { DEG, KN } from '../sim/math.ts';
import { REGION } from '../sim/world.ts';

export type FeedbackKind = 'Problem' | 'Idea' | 'Other';
const REPO = 'https://github.com/RockoLulu/windward';
declare const __BUILD__: string;

/** What was going on in the game. Issues are public, so no names, room codes or positions. */
export function gameDetails(s: Session, p: Profile, sailing: boolean, sound: string, helm: string) {
  const S = p.settings, b = s.player, on = (v: boolean) => (v ? 'on' : 'off'), out = [`Version: ${__BUILD__}`];
  if (sailing) {
    out.push(`Sailing: ${BOATS[b.spec.id].name}, ${s.race ? `${s.boats.length}-boat race` : 'exploring'}${s.cfg.room ? ' with friends' : ''}, weather ${s.cfg.env.weather}`, `Waters: ${REGION.name}`,
      `Boat: ${(b.stw * KN).toFixed(1)} kn, wind ${(b.tws * KN).toFixed(0)} kn at ${Math.abs(b.twa / DEG).toFixed(0)}°, heel ${Math.abs(b.heel / DEG).toFixed(0)}°${b.capsized ? ', capsized' : ''}${b.aground ? ', aground' : ''}`);
  } else out.push(`Boat: ${BOATS[p.boat].name}`);
  out.push(`Settings: ${S.steering === 'real' ? 'real rudder' : 'simple'} steering, auto trim ${on(b.c.autoTrim)}, auto hiking ${on(b.c.autoHike)}, graphics ${S.quality}`, `Sound: ${sound}`, `Helm: ${helm}`,
    `Screen: ${innerWidth} × ${innerHeight} at ${+devicePixelRatio.toFixed(2)}×${matchMedia('(pointer: coarse)').matches ? ', touch' : ''}`, `Browser: ${navigator.userAgent}`);
  return out;
}
/** GitHub's new-issue page with everything filled in; the player reviews and submits it there. */
export function issueUrl(kind: FeedbackKind, text: string, details: string[]) {
  const t = text.trim(), first = t.split('\n')[0], title = `${kind}: ${first.length > 70 ? `${first.slice(0, 69).trimEnd()}…` : first}`;
  const body = details.length ? `${t}\n\n---\n${details.map((d) => `- ${d}`).join('\n')}\n` : t;
  return `${REPO}/issues/new?${new URLSearchParams({ title, body })}`;
}
