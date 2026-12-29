import { antarctic } from './antarctic.ts';
import { arctic } from './arctic.ts';
import { desert } from './desert.ts';
import type { Realm } from './realm.ts';

/** Regions with a file of their own, in the order they were added; new ones go to the end, because rooms, barrels and saved games count on it. */
export const REALMS = { arctic, antarctic, desert } satisfies Record<string, Realm>;
export type RealmId = keyof typeof REALMS;
const IDS = Object.keys(REALMS) as RealmId[];
/** One column of all of them, for the tables that hold it for every region. */
export const each = <K extends keyof Realm>(k: K) => Object.fromEntries(IDS.map((id) => [id, (REALMS as Record<RealmId, Realm>)[id][k]])) as Record<RealmId, Realm[K]>;
