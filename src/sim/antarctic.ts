import { txt } from '../ui/lang.ts';
import { plain, plainPlaces, type Realm } from './realm.ts';

/** Stand-in land and places; the open sea lies to the south and east. */
const P = plainPlaces('Meridian', 'Shelf', 'Cinder', 'Tern', 'Halfmoon');
export const antarctic: Realm = {
  region: { id: 'antarctic', name: txt('Antarctic'), blurb: txt('Ice cliffs, table icebergs and black beaches full of penguins.'), seabed: -90, rough: 0.6, shape: plain(-90, 710), quay: [8, 260], sun: [-68, -14, 12.4],
    islands: [...P.islands, ...P.skerries()], harbours: P.harbours, lights: P.lights },
  stead: 'norway', ways: P.ways, bank: 60, strips: P.strips, course: P.course, yellow: {
    'Meridian Harbour': [[-2991, -691], [-2986, -741], [-3041, -621]],
    'Shelf Harbour': [[309, -4451], [359, -4448], [238, -4463]],
    'Cinder Harbour': [[2693, -673], [2708, -626], [2711, -758]],
    'Tern Harbour': [[2162, 2094], [2247, 2080], [2197, 2059]],
    'Halfmoon Harbour': [[-330, 3155], [-380, 3145], [-266, 3212]],
  },
  cover: ({ slope }) => ({ kind: slope > 0.9 ? 'rock' : 'snow', wood: 0 }),
};
