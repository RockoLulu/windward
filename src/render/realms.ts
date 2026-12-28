import type { RealmId } from '../sim/realms.ts';
import { antarctic } from './antarctic.ts';
import { arctic } from './arctic.ts';
import { desert } from './desert.ts';
import type { Look } from './realm.ts';

export const LOOKS: Record<RealmId, Look> = { arctic, antarctic, desert };
/** One column of all of them, for the tables that hold it for every region. */
export const seen = <K extends keyof Look>(k: K) => Object.fromEntries((Object.keys(LOOKS) as RealmId[]).map((id) => [id, LOOKS[id][k]])) as Record<RealmId, Look[K]>;
