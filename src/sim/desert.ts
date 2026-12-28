import { txt } from '../ui/lang.ts';
import { ASHARA, OASIS, desertLand, making, salt } from './desertLand.ts';
import { fbm, lerp, smooth, vnoise } from './landform.ts';
import { course, isle, land, strip, type Realm } from './realm.ts';

/** Every place here is made up. The open sea lies to the west and south-west. */
export const desert: Realm = {
  region: {
    id: 'desert', name: txt('Desert coast'), blurb: txt('Dunes that run down into the sea, a gorge of red rock, and an oasis behind it all.'), seabed: -45, rough: 1.1, shape: desertLand, quay: [7.5, 260], sun: [24, 4, 12.3],
    islands: [
      land('Tamesh', 1120, -2780, 420, 9), land('Singing Dunes', -3950, -3350, 1100, 62), land('Halfmoon', -3320, -2850, 380, 12), land('Ashara', OASIS.x, OASIS.z - 330, 520, 6), land('Red Tables', 3150, -2500, 900, 240), land('Redgate', 4215, -1890, 260, 14), land('White Pan', 4650, 2150, 900, 1), land('Nacre', 4420, 3420, 420, 8), land('Long Spit', 2190, 3480, 300, 3), land('Heron Spit', 3250, 4830, 300, 3), land('Kessim', -3330, 2300, 420, 120), land('Palm Cay', -900, 3400, 240, 3), land('Turtle Bank', 600, 4060, 240, 3),
      isle('The Needle', 1630, -1737, 16, 9, 1.1, 0.5, 0), isle('The Thimble', 1570, -1803, 16, 8, 1.1, 0.2, 0), isle('The Camels', -2050, -1720, 62, 17, 2.1, 0.35, 0), isle('Anvil Rock', 1850, 1420, 62, 24, 1.3, 1.1, 0), isle('Little Kessim', -2560, 3120, 95, 30, 1.4, 0.6, 0), isle('Tern Rock', -4550, -250, 55, 9, 1.5, 0.2, 0),
    ],
    harbours: [['Tamesh', 'Tamesh', 3.2], ['Halfmoon Landing', 'Halfmoon', 3.1], ['Redgate', 'Redgate', 3.54], ['Nacre', 'Nacre', 4.3], ['Kessim', 'Kessim', 1.25]],
    lights: [['Anvil Light', 'Anvil Rock', 4.6, 10], ['Camels Light', 'The Camels', 3.1, 8], ['Kessim Light', 'Little Kessim', 2.6, 12], ['Tern Rock Light', 'Tern Rock', 4.7, 5], ['Turtle Bank Light', 'Turtle Bank', 3.1, 1.3]],
  },
  stead: 'caribbean', bank: 45,
  ways: { iala: 'A', fairways: [
    { name: 'Redgate Entrance', pts: [[1480, -260, 100, 13], [2050, -350, 85, 12], [2420, -410, 70, 11]] },
    { name: 'The Gorge', pts: [[2420, -410, 70, 11], [2610, -495, 60, 10], [2810, -590, 50, 9.5], [3060, -546, 40, 9.3], [3240, -555, 40, 9.3], [3400, -645, 40, 9.3], [3640, -822, 46, 9.3], [3820, -1010, 50, 9.3], [3985, -1205, 55, 9.3]], to: 'Redgate', quiet: true },
    { name: 'Nacre Pass', pts: [[700, 4850, 130, 14], [1350, 4640, 110, 13], [1950, 4370, 80, 11], [2470, 4170, 62, 9.5], [2980, 4020, 60, 9], [3500, 3830, 60, 9]], to: 'Nacre' },
    { name: 'Cay Passage', pts: [[-420, 4850, 120, 14], [-330, 4200, 95, 12], [-90, 3560, 80, 11], [-60, 2950, 90, 12], [60, 1560, 120, 14]] },
    { name: 'Tamesh', pts: [[720, -1480, 100, 13], [980, -1960, 75, 10]], to: 'Tamesh' },
    { name: 'Halfmoon', pts: [[-2750, -1500, 100, 13], [-3200, -2060, 75, 10]], to: 'Halfmoon Landing' },
    { name: 'Kessim', pts: [[-2300, 1750, 100, 14]], to: 'Kessim', quiet: true },
  ], cardinals: [['south', -2050, -1560], ['west', 1690, 1420], ['west', -4730, -250]] },
  broad: (x, z) => fbm(x, z, 900, 671, 2),
  // Coral has grown up along the edges of the deep, bank behind bank; out at sea there is none.
  bed: (x, z, s, h, c, open, big) => {
    const q = 0.9 * big + 0.4 * vnoise(x / 240, z / 240, 673) + 0.5 * smooth(480, 40, c) - 0.3 - 1.6 * (1 - open) - 0.9 * smooth(1700, 900, z) - 1.4 * smooth(500, 1000, s) * smooth(260, 520, c) - 1.6 * smooth(4650, 4850, z), k = smooth(-0.1, 0.12, q);
    // In the lagoon the mud lies a hand deep over wide flats.
    if (x > 2250 && z > 2450 && z < 4850 && h > -4) { const f = smooth(-0.02, 0.16, vnoise(x / 290, z / 290, 677)) * smooth(330, 200, s) * smooth(110, 190, c); if (f > 0) h = Math.max(h, lerp(h, -0.27 + 0.09 * vnoise(x / 70, z / 70, 678), f)); }
    return k > 0 ? Math.max(h, lerp(Math.min(h, -12), -Math.min(1.5 + 0.8 * vnoise(x / 55, z / 55, 675), 0.5 + 0.03 * s), k)) : h;
  },
  strips: [strip('Ashara', ASHARA.x, ASHARA.z, 75, 6.5, 0.002, -1), strip('White Pan', 4350, 2250, 100, 1.5, 0, 1)], course: course(-1500, -300, 88),
  traffic: {
    lanes: {
      bay: [[-13500, -900], [-6200, -1100], [-3500, -1080], [-1200, -1000], [500, -1050], [950, -1080], [1150, -700], [500, 300], [-1500, 1200], [-3300, 950], [-5600, 1100], [-13500, 3500]],
      dunes: [[-13500, -1800], [-5600, -1500], [-4300, -1200], [-1900, -1220], [-900, -1250], [100, -1180], [700, -1150], [900, -600], [0, 500], [-2000, 750], [-5600, 300], [-13500, -300]],
      south: [[-900, 13500], [-450, 6000], 'Cay Passage', [100, 700], [-500, -700], [-2900, -1000], [-5600, -900], [-13500, -900]],
      outer: [[-13500, -900], [-7500, -600], [-5700, 900], [-4800, 2200], [-4350, 4200], [-4800, 6400], [-6500, 13500]],
    }, ships: [['feeder', 0.5, ['outer']], ['coaster', 0.5, ['outer']], ['yacht', 0.5, ['south']], ['dhow', 3, ['bay', 'south', 'dunes']], ['fisher', 4, ['dunes', 'bay', 'south']]],
    anchored: [['dhow', 760, -2060], ['dhow', -3590, -2130], ['fisher', -2860, -1900]],
  },
  weathers: ['sandstorm'], cycle: ['fair', 'light', 'fair', 'fresh', 'fair', 'sandstorm', 'light', 'fair', 'fresh', 'fair'], dry: 1.25,
  // The land heats up through the morning and draws the air in from the sea until the sun is low.
  breeze: (h) => 0.58 + 0.68 * smooth(8.5, 15, h) * smooth(21.5, 17.5, h),
  waters: [{ kind: 'surf', x: 150, z: -1700, dir: 0, len: 260, wide: 0, chance: 0.5 }, { kind: 'surf', x: -4300, z: -1780, dir: 0, len: 260, wide: 0, chance: 0.35 }, { kind: 'ski', x: -750, z: -1780, dir: 95, len: 420, wide: 80, chance: 0.3 }], yellow: {
    'Tamesh': [[1079, -2248], [1129, -2241], [1012, -2302]],
    'Halfmoon Landing': [[-3316, -2509], [-3388, -2556], [-3366, -2507]],
    'Redgate': [[4116, -1681], [4160, -1657], [4071, -1754]],
    'Nacre': [[3988, 3598], [4004, 3646], [3968, 3552]],
    'Kessim': [[-2899, 2167], [-2910, 2118], [-2924, 2249]],
  },
  cover: ({ x, z, h, slope }) => {
    const m = making(x, z), o = Math.hypot(x - OASIS.x, z - OASIS.z), green = smooth(OASIS.green, OASIS.green * 0.7, o);
    return { kind: m < -0.35 ? 'rock' : green > 0.4 && slope < 0.3 ? 'grass' : salt(x, z) > 0.5 || h < 2.4 && slope < 0.22 ? 'beach' : 'scrub', wood: 0 };
  },
};
