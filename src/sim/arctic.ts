import { txt } from '../ui/lang.ts';
import { plain, plainPlaces, type Realm } from './realm.ts';

/** Stand-in land and places; the open sea lies to the south and east. */
const P = plainPlaces('Kolnes', 'Breidvik', 'Rennholm', 'Kvitvær', 'Tørrdal');
export const arctic: Realm = {
  region: { id: 'arctic', name: txt('Arctic'), blurb: txt('Glaciers that end in the sea, drift ice, bare mountains and a few coloured houses.'), seabed: -70, rough: 0.6, shape: plain(-70, 707), quay: [8, 260], sun: [78, 14, 12.6],
    islands: [...P.islands, ...P.skerries()], harbours: P.harbours, lights: P.lights },
  stead: 'norway', ways: P.ways, bank: 60, strips: P.strips, course: P.course, yellow: {
    'Kolnes Harbour': [[-2997, -691], [-2992, -741], [-3047, -621]],
    'Breidvik Harbour': [[310, -4421], [360, -4418], [239, -4433]],
    'Rennholm Harbour': [[2676, -666], [2692, -618], [2694, -750]],
    'Kvitvær Harbour': [[2177, 2110], [2262, 2096], [2213, 2075]],
    'Tørrdal Harbour': [[-330, 3155], [-380, 3145], [-266, 3212]],
  },
  cover: ({ h, slope }) => ({ kind: slope > 0.9 ? 'rock' : h > 14 ? 'snow' : 'grass', wood: 0 }),
};
