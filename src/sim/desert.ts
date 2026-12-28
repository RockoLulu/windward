import { txt } from '../ui/lang.ts';
import { plain, plainPlaces, type Realm } from './realm.ts';

/** Stand-in land and places; the open sea lies to the south and east. */
const P = plainPlaces('Qasr', 'Rimal', 'Zafran', 'Marsa', 'Tawila');
export const desert: Realm = {
  region: { id: 'desert', name: txt('Desert coast'), blurb: txt('Dunes down to the sea, mud-brick towns and coral in warm blue water.'), seabed: -60, rough: 0.6, shape: plain(-60, 707), quay: [8, 260], sun: [24, 4, 12.3],
    islands: [...P.islands, ...P.skerries()], harbours: P.harbours, lights: P.lights },
  stead: 'caribbean', ways: P.ways, bank: 60, strips: P.strips, course: P.course, yellow: {
    'Qasr Harbour': [[-2997, -691], [-2992, -741], [-3047, -621]],
    'Rimal Harbour': [[310, -4421], [360, -4418], [239, -4433]],
    'Zafran Harbour': [[2676, -666], [2692, -618], [2694, -750]],
    'Marsa Harbour': [[2177, 2110], [2262, 2096], [2213, 2075]],
    'Tawila Harbour': [[-330, 3155], [-380, 3145], [-266, 3212]],
  },
  cover: ({ slope }) => ({ kind: slope > 0.8 ? 'rock' : 'beach', wood: 0 }),
};
