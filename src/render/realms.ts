import type { RealmId } from '../sim/realms.ts';
import { antarctic } from './antarctic.ts';
import { arctic } from './arctic.ts';
import { desert } from './desert.ts';
import { LOOKS, type Look } from './realm.ts';

Object.assign(LOOKS, { arctic, antarctic, desert } satisfies Record<RealmId, Look>);
export { LOOKS };
/** One column of all of them, for the tables that hold it for every region. */
export const seen = <K extends keyof Look>(k: K) => Object.fromEntries((Object.keys(LOOKS) as RealmId[]).map((id) => [id, LOOKS[id][k]])) as Record<RealmId, Look[K]>;
